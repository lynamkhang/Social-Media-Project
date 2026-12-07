import fs from "fs/promises";
import Post from "../models/Post.js";
import cloudinary from "../libs/cloudinary.js";
import { isValidObjectIdString } from "../utils/friendHelper.js";

const VALID_VISIBILITIES = ["public", "private", "friends"];

const tryJson = (str, fallback) => {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
};

const parseTags = (raw) => {
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  if (typeof raw !== "string" || !raw.trim()) return [];
  const parsed = raw.trim().startsWith("[") ? tryJson(raw, []) : raw.split(",");
  return Array.isArray(parsed) ? parsed.map((t) => String(t).trim()).filter(Boolean) : [];
};

const parseLocation = (raw) =>
  !raw ? null : typeof raw === "string" ? tryJson(raw, { name: raw.trim() }) : raw;

const destroyCloudinaryMedia = (items) =>
  Promise.allSettled(
    items.map((m) =>
      cloudinary.uploader.destroy(m.publicId, { resource_type: m.type }),
    ),
  );

export const createPost = async (req, res) => {
  const files = req.files || [];
  let uploadedMedia = [];
  try {
    const { caption, location, tags, visibility } = req.body;
    const userId = req.user._id;
    const resolvedVisibility = visibility || "public";

    if (!VALID_VISIBILITIES.includes(resolvedVisibility)) {
      await Promise.all(files.map((f) => fs.unlink(f.path).catch(() => {})));
      return res.status(400).json({ message: "visibility không hợp lệ" });
    }

    // Check if post is not empty
    if ((!caption || caption.trim() === "") && files.length === 0) {
      return res.status(400).json({
        message: "Bài đăng ít nhất phải có caption, image hoặc video",
      });
    }

    // Upload files to Cloudinary (rollback succeeded ones if any upload fails)
    if (files.length > 0) {
      try {
        const settled = await Promise.allSettled(
          files.map((file) =>
            cloudinary.uploader.upload(file.path, {
              folder: "social_media_posts",
              resource_type: "auto",
            }),
          ),
        );
        uploadedMedia = settled
          .filter((r) => r.status === "fulfilled")
          .map((r) => ({
            url: r.value.secure_url,
            type: r.value.resource_type,
            publicId: r.value.public_id,
          }));
        const failed = settled.find((r) => r.status === "rejected");
        if (failed) {
          throw failed.reason;
        }
      } finally {
        await Promise.all(
          files.map((file) => fs.unlink(file.path).catch(() => {})),
        );
      }
    }

    const hasImage = uploadedMedia.some((m) => m.type === "image");
    const hasVideo = uploadedMedia.some((m) => m.type === "video");
    const mediaType =
      hasImage && hasVideo
        ? "mixed"
        : hasVideo
          ? "video"
          : hasImage
            ? "image"
            : "none";

    const newPost = await Post.create({
      userId,
      caption,
      media: uploadedMedia,
      mediaType,
      location: parseLocation(location),
      tags: parseTags(tags),
      visibility: resolvedVisibility,
    });

    return res.status(201).json({
      message: "Post created successfully",
      post: newPost,
    });
  } catch (error) {
    if (uploadedMedia.length > 0) {
      await destroyCloudinaryMedia(uploadedMedia);
    }
    console.log("Error when create post", error);
    return res.status(500).json({ message: "System error" });
  }
};

export const updatePost = async (req, res) => {
  try {
    const { postId } = req.params;
    const { caption, location, tags, visibility } = req.body;
    const userId = req.user._id;

    if (!isValidObjectIdString(postId)) {
      return res.status(400).json({ message: "ID bài đăng không hợp lệ" });
    }

    if (visibility !== undefined && !VALID_VISIBILITIES.includes(visibility)) {
      return res.status(400).json({ message: "visibility không hợp lệ" });
    }

    const post = await Post.findById(postId);

    if (!post) {
      return res.status(404).json({ message: "Không tìm thấy bài đăng" });
    }

    if (post.userId.toString() !== userId.toString()) {
      return res
        .status(403)
        .json({ message: "Bạn không có quyền chỉnh sửa bài đăng" });
    }

    if (caption !== undefined) post.caption = caption;
    if (location !== undefined) post.location = location;
    if (tags !== undefined) post.tags = tags;
    if (visibility !== undefined) post.visibility = visibility;

    await post.save();

    return res
      .status(200)
      .json({ message: "Đã chỉnh sửa bài đăng thành công", post });
  } catch (error) {
    console.log("Error when update post", error);
    return res.status(500).json({ message: "System error" });
  }
};

export const deletePost = async (req, res) => {
  try {
    const { postId } = req.params;
    const userId = req.user._id;

    if (!isValidObjectIdString(postId)) {
      return res.status(400).json({ message: "ID bài đăng không hợp lệ" });
    }

    const post = await Post.findById(postId);

    if (!post) {
      return res.status(404).json({ message: "Không tìm thấy bài đăng" });
    }

    if (post.userId.toString() !== userId.toString()) {
      return res
        .status(403)
        .json({ message: "Bạn không có quyền xóa bài đăng" });
    }

    await destroyCloudinaryMedia(post.media || []);

    await Post.findByIdAndDelete(postId);

    return res.status(200).json({ message: "Đã xóa bài đăng thành công" });
  } catch (error) {
    console.log("Error when delete post", error);
    return res.status(500).json({ message: "System error" });
  }
};

export const getPosts = async (req, res) => {
  try {
    const userId = req.user._id;
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
    const { cursor } = req.query;

    // ponytail: basic public + own feed; add friends-visibility filter once Friend/Follow model is finalized
    const query = {
      isArchived: false,
      $or: [{ visibility: "public" }, { userId }],
    };

    if (cursor) {
      const cursorDate = new Date(cursor);
      if (Number.isNaN(cursorDate.getTime())) {
        return res.status(400).json({ message: "Cursor không hợp lệ" });
      }
      query.createdAt = { $lt: cursorDate };
    }

    const posts = await Post.find(query)
      .sort({ createdAt: -1 })
      .limit(limit + 1)
      .populate("userId", "username fullName avatarUrl")
      .lean();

    let nextCursor = null;
    if (posts.length > limit) {
      nextCursor = posts[posts.length - 1].createdAt.toISOString();
      posts.pop();
    }

    return res.status(200).json({ posts, nextCursor });
  } catch (error) {
    console.log("Error when get post", error);
    return res.status(500).json({ message: "System error" });
  }
};
