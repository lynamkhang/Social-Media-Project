import fs from "fs/promises";
import Post from "../models/Post.js";
import cloudinary from "../libs/cloudinary.js";
import { getFriendIds, isValidObjectIdString } from "../utils/friendHelper.js";
import { buildCursor, parseCursorFilter } from "../utils/pagination.js";

const VALID_VISIBILITIES = ["public", "private", "friends"];
const VALID_MEDIA_TYPES = new Set(["image", "video"]);
const MAX_CAPTION_LENGTH = 5000;
const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 50;
const MAX_LOCATION_LENGTH = 200;

const tryJson = (str, fallback) => {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
};

const normalizeCaption = (raw) => {
  if (raw === undefined || raw === null) return { value: "" };
  if (typeof raw !== "string") {
    return { error: "caption phải là chuỗi văn bản" };
  }
  const trimmed = raw.trim();
  if (trimmed.length > MAX_CAPTION_LENGTH) {
    return { error: `caption không được vượt quá ${MAX_CAPTION_LENGTH} ký tự` };
  }
  return { value: trimmed };
};

const normalizeTags = (raw) => {
  if (raw === undefined || raw === null || raw === "") return { value: [] };
  let list;
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return { value: [] };
    list = trimmed.startsWith("[") ? tryJson(trimmed, null) : trimmed.split(",");
    if (!Array.isArray(list)) return { error: "tags không hợp lệ" };
  } else {
    return { error: "tags không hợp lệ" };
  }

  const normalized = [];
  const seen = new Set();
  for (const item of list) {
    if (typeof item !== "string") continue;
    const tag = item.trim();
    if (!tag) continue;
    if (tag.length > MAX_TAG_LENGTH) {
      return { error: `Mỗi tag không được vượt quá ${MAX_TAG_LENGTH} ký tự` };
    }
    if (!seen.has(tag)) {
      seen.add(tag);
      normalized.push(tag);
    }
  }
  if (normalized.length > MAX_TAGS) {
    return { error: `Tối đa ${MAX_TAGS} tags cho mỗi bài đăng` };
  }
  return { value: normalized };
};

const normalizeLocation = (raw) => {
  if (raw === undefined || raw === null || raw === "") return { value: null };
  let obj = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return { value: null };
    obj = trimmed.startsWith("{") ? tryJson(trimmed, { name: trimmed }) : { name: trimmed };
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { error: "location không hợp lệ" };
  }
  if (obj.name === undefined || obj.name === null || obj.name === "") {
    return { value: null };
  }
  if (typeof obj.name !== "string") {
    return { error: "location.name phải là chuỗi văn bản" };
  }
  const name = obj.name.trim();
  if (!name) return { value: null };
  if (name.length > MAX_LOCATION_LENGTH) {
    return { error: `Tên địa điểm tối đa ${MAX_LOCATION_LENGTH} ký tự` };
  }
  return { value: { name } };
};

const cleanupTempFiles = (files) =>
  Promise.all(files.map((f) => fs.unlink(f.path).catch(() => {})));

const destroyCloudinaryMedia = async (items) => {
  if (!items || items.length === 0) return;
  const results = await Promise.allSettled(
    items.map((m) =>
      cloudinary.uploader.destroy(m.publicId, { resource_type: m.type }),
    ),
  );
  results.forEach((res, idx) => {
    if (res.status === "rejected") {
      console.error(
        JSON.stringify({
          level: "error",
          event: "cloudinary_destroy_failed",
          publicId: items[idx]?.publicId,
          reason: res.reason?.message ?? String(res.reason),
        }),
      );
    }
  });
};

export const createPost = async (req, res) => {
  const files = req.files || [];
  let uploadedMedia = [];

  try {
    const { caption, location, tags, visibility } = req.body ?? {};
    const userId = req.user._id;
    const resolvedVisibility = visibility || "public";

    if (
      typeof resolvedVisibility !== "string" ||
      !VALID_VISIBILITIES.includes(resolvedVisibility)
    ) {
      return res.status(400).json({ message: "visibility không hợp lệ" });
    }

    const parsedCaption = normalizeCaption(caption);
    if (parsedCaption.error) {
      return res.status(400).json({ message: parsedCaption.error });
    }

    const parsedTags = normalizeTags(tags);
    if (parsedTags.error) {
      return res.status(400).json({ message: parsedTags.error });
    }

    const parsedLocation = normalizeLocation(location);
    if (parsedLocation.error) {
      return res.status(400).json({ message: parsedLocation.error });
    }

    if (!parsedCaption.value && files.length === 0) {
      return res.status(400).json({
        message: "Bài đăng ít nhất phải có caption, image hoặc video",
      });
    }

    if (files.length > 0) {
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

      if (uploadedMedia.some((m) => !VALID_MEDIA_TYPES.has(m.type))) {
        const err = new Error("Chỉ hỗ trợ tệp hình ảnh và video hợp lệ");
        err.status = 400;
        throw err;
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
      caption: parsedCaption.value,
      media: uploadedMedia,
      mediaType,
      location: parsedLocation.value,
      tags: parsedTags.value,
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
    throw error;
  } finally {
    if (files.length > 0) {
      await cleanupTempFiles(files);
    }
  }
};

export const updatePost = async (req, res) => {
  const { postId } = req.params;
  const { caption, location, tags, visibility } = req.body ?? {};
  const userId = req.user._id;

  if (!isValidObjectIdString(postId)) {
    return res.status(400).json({ message: "ID bài đăng không hợp lệ" });
  }

  if (
    visibility !== undefined &&
    (typeof visibility !== "string" || !VALID_VISIBILITIES.includes(visibility))
  ) {
    return res.status(400).json({ message: "visibility không hợp lệ" });
  }

  let nextCaption;
  if (caption !== undefined) {
    const parsed = normalizeCaption(caption);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    nextCaption = parsed.value;
  }

  let nextTags;
  if (tags !== undefined) {
    const parsed = normalizeTags(tags);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    nextTags = parsed.value;
  }

  let nextLocation;
  if (location !== undefined) {
    const parsed = normalizeLocation(location);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    nextLocation = parsed.value;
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

  const resultingCaption = nextCaption !== undefined ? nextCaption : post.caption;
  if (!resultingCaption && (!post.media || post.media.length === 0)) {
    return res.status(400).json({
      message: "Bài đăng ít nhất phải có caption, image hoặc video",
    });
  }

  if (nextCaption !== undefined) post.caption = nextCaption;
  if (location !== undefined) post.location = nextLocation;
  if (nextTags !== undefined) post.tags = nextTags;
  if (visibility !== undefined) post.visibility = visibility;

  await post.save();

  return res
    .status(200)
    .json({ message: "Đã chỉnh sửa bài đăng thành công", post });
};

export const deletePost = async (req, res) => {
  const { postId } = req.params;
  const userId = req.user._id;

  if (!isValidObjectIdString(postId)) {
    return res.status(400).json({ message: "ID bài đăng không hợp lệ" });
  }

  // Delete DB document atomically first so a DB failure never leaves broken media links
  const deleted = await Post.findOneAndDelete({ _id: postId, userId }).lean();

  if (!deleted) {
    const exists = await Post.exists({ _id: postId });
    return res.status(exists ? 403 : 404).json({
      message: exists
        ? "Bạn không có quyền xóa bài đăng"
        : "Không tìm thấy bài đăng",
    });
  }

  await destroyCloudinaryMedia(deleted.media || []);

  return res.status(200).json({ message: "Đã xóa bài đăng thành công" });
};

export const getPosts = async (req, res) => {
  const userId = req.user._id;
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
  const { cursor } = req.query;

  const friendIds = await getFriendIds(userId);
  const visibilityOr = [{ visibility: "public" }, { userId }];
  if (friendIds.length > 0) {
    visibilityOr.push({ visibility: "friends", userId: { $in: friendIds } });
  }

  const andClauses = [{ $or: visibilityOr }];

  if (cursor) {
    const cursorFilter = parseCursorFilter(cursor);
    if (!cursorFilter) {
      return res.status(400).json({ message: "Cursor không hợp lệ" });
    }
    andClauses.push(cursorFilter);
  }

  const query = { isArchived: false, $and: andClauses };

  const posts = await Post.find(query)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate("userId", "username fullName avatarUrl")
    .lean();

  let nextCursor = null;
  if (posts.length > limit) {
    posts.pop();
    nextCursor = buildCursor(posts[posts.length - 1]);
  }

  return res.status(200).json({ posts, nextCursor });
};
