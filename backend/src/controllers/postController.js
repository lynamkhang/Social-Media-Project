import mongoose from "mongoose";
import Post from "../models/Post.js";
import PostLike from "../models/PostLike.js";
import Comment, { COMMENT_REACTION_TYPES } from "../models/Comment.js";
import Notification from "../models/Notification.js";
import User from "../models/User.js";
import ScheduleNotice from "../models/ScheduleNotice.js";
import ScheduleEntry from "../models/ScheduleEntry.js";
import ScheduleOverride from "../models/ScheduleOverride.js";
import {
  cleanupTempFiles,
  destroyCloudinaryMedia,
  uploadMediaFiles,
} from "../utils/mediaHelper.js";
import {
  getBlockedUserIdsBidirectional,
  getFriendIds,
  isBlockedBetween,
  isFriend,
  isValidObjectIdString,
} from "../utils/friendHelper.js";
import {
  buildCursor,
  escapeRegex,
  parseCursorFilter,
} from "../utils/pagination.js";
import { notifyUser } from "../utils/notificationHelper.js";
import {
  FEED_RANK_CONFIG,
  buildRankedCursor,
  parseRankedCursor,
  rankFeedPosts,
} from "../utils/feedRanker.js";

const VALID_VISIBILITIES = ["public", "private", "friends"];
const VALID_FEED_SORTS = new Set(["latest", "ranked"]);
const MAX_CAPTION_LENGTH = 5000;
const MAX_COMMENT_LENGTH = 2000;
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
      uploadedMedia = await uploadMediaFiles(files, "social_media_posts");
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

  const commentsWithMedia = await Comment.find({
    postId,
    "media.0": { $exists: true },
  })
    .select("media")
    .lean();
  const commentMedia = commentsWithMedia.flatMap((c) => c.media || []);

  await Promise.all([
    destroyCloudinaryMedia([...(deleted.media || []), ...commentMedia]),
    PostLike.deleteMany({ postId }),
    Comment.deleteMany({ postId }),
    Notification.deleteMany({ postId }),
  ]);

  return res.status(200).json({ message: "Đã xóa bài đăng thành công" });
};

const attachScheduleNotices = async (posts, userId) => {
  if (!posts.length) return posts;
  const noticeIds = [
    ...new Set(posts.map((p) => p.scheduleNoticeId?.toString()).filter(Boolean)),
  ];
  if (noticeIds.length === 0) return posts;

  const notices = await ScheduleNotice.find({
    _id: { $in: noticeIds },
    status: "approved",
  })
    .populate("authorId", "username fullName avatarUrl")
    .populate("lecturerId", "username fullName avatarUrl")
    .lean();

  if (notices.length === 0) {
    return posts.map((p) => ({ ...p, scheduleNotice: null }));
  }

  const noticeMap = new Map(notices.map((n) => [n._id.toString(), n]));
  const approvedNoticeIds = notices.map((n) => n._id);
  const classSemesterFilters = [];
  const seenPairs = new Set();
  for (const n of notices) {
    const pairKey = `${n.classCode}|${n.semester}`;
    if (!seenPairs.has(pairKey)) {
      seenPairs.add(pairKey);
      classSemesterFilters.push({ classCode: n.classCode, semester: n.semester });
    }
  }

  const [enrolledEntries, appliedOverrides] = await Promise.all([
    ScheduleEntry.find({ userId, $or: classSemesterFilters })
      .select("classCode semester")
      .lean(),
    ScheduleOverride.find({ userId, noticeId: { $in: approvedNoticeIds } })
      .select("noticeId")
      .lean(),
  ]);

  const enrolledPairs = new Set(
    enrolledEntries.map((e) => `${e.classCode}|${e.semester}`),
  );
  const appliedNoticeIds = new Set(
    appliedOverrides.map((o) => o.noticeId?.toString()).filter(Boolean),
  );

  return posts.map((p) => {
    const nid = p.scheduleNoticeId?.toString();
    const noticeObj = nid ? (noticeMap.get(nid) ?? null) : null;
    if (!noticeObj) {
      return { ...p, scheduleNotice: null };
    }
    return {
      ...p,
      scheduleNotice: noticeObj,
      scheduleNoticeMeta: {
        isEnrolled: enrolledPairs.has(
          `${noticeObj.classCode}|${noticeObj.semester}`,
        ),
        isApplied: appliedNoticeIds.has(nid),
      },
    };
  });
};

export const getPosts = async (req, res) => {
  const userId = req.user._id;
  const userIdStr = userId.toString();
  const queryParams = req.query ?? {};
  const limit = Math.floor(
    Math.min(Math.max(Number(queryParams.limit) || 20, 1), 50),
  );
  const { cursor, userId: targetUserId, q, tag, sort } = queryParams;

  let resolvedSort = "latest";
  if (sort !== undefined && sort !== "") {
    if (typeof sort !== "string" || !VALID_FEED_SORTS.has(sort)) {
      return res.status(400).json({ message: "Kiểu sắp xếp không hợp lệ" });
    }
    resolvedSort = sort;
  }

  const hasTargetUser = targetUserId !== undefined && targetUserId !== "";
  const isRankedMode = resolvedSort === "ranked" && !hasTargetUser;

  let rankedCursor = null;
  let chronologicalCursorFilter = null;

  if (cursor !== undefined && cursor !== "") {
    if (typeof cursor !== "string") {
      return res.status(400).json({ message: "Cursor không hợp lệ" });
    }
    if (cursor.startsWith("r:")) {
      if (!isRankedMode) {
        return res.status(400).json({ message: "Cursor không hợp lệ" });
      }
      rankedCursor = parseRankedCursor(cursor);
      if (
        !rankedCursor ||
        Number.isNaN(new Date(rankedCursor.asOfMs).getTime())
      ) {
        return res.status(400).json({ message: "Cursor không hợp lệ" });
      }
    } else {
      chronologicalCursorFilter = parseCursorFilter(cursor);
      if (!chronologicalCursorFilter) {
        return res.status(400).json({ message: "Cursor không hợp lệ" });
      }
    }
  }

  const andClauses = [];

  if (q !== undefined && q !== "") {
    if (typeof q !== "string" || q.trim().length > 100) {
      return res.status(400).json({ message: "Từ khóa tìm kiếm tối đa 100 ký tự" });
    }
    const trimmedQ = q.trim();
    if (trimmedQ) {
      const regex = new RegExp(escapeRegex(trimmedQ), "i");
      andClauses.push({ $or: [{ caption: regex }, { tags: regex }] });
    }
  }

  if (tag !== undefined && tag !== "") {
    if (typeof tag !== "string") {
      return res.status(400).json({ message: "Thẻ tìm kiếm không hợp lệ" });
    }
    const normalizedTag = tag.replace(/^#/, "").trim();
    if (normalizedTag.length > MAX_TAG_LENGTH) {
      return res.status(400).json({ message: `Thẻ tối đa ${MAX_TAG_LENGTH} ký tự` });
    }
    if (normalizedTag) {
      andClauses.push({
        tags: new RegExp(`^${escapeRegex(normalizedTag)}$`, "i"),
      });
    }
  }

  let visibleFriendIds = [];

  if (hasTargetUser) {
    if (!isValidObjectIdString(targetUserId)) {
      return res.status(400).json({ message: "ID người dùng không hợp lệ" });
    }

    if (targetUserId === userIdStr) {
      andClauses.push({ userId });
    } else {
      const [blocked, targetUser, isFriendUser] = await Promise.all([
        isBlockedBetween(userId, targetUserId),
        User.findById(targetUserId).select("isPrivate").lean(),
        isFriend(userId, targetUserId),
      ]);

      if (blocked || !targetUser || (targetUser.isPrivate && !isFriendUser)) {
        return res.status(200).json({ posts: [], nextCursor: null });
      }

      andClauses.push({
        userId: new mongoose.Types.ObjectId(targetUserId),
        visibility: isFriendUser ? { $in: ["public", "friends"] } : "public",
      });
    }
  } else {
    const [friendIds, blockedIds] = await Promise.all([
      getFriendIds(userId),
      getBlockedUserIdsBidirectional(userId),
    ]);
    const blockedSet = new Set(blockedIds);
    visibleFriendIds = friendIds.filter((id) => !blockedSet.has(id));

    const visibilityOr = [{ visibility: "public" }, { userId }];
    if (visibleFriendIds.length > 0) {
      visibilityOr.push({
        visibility: "friends",
        userId: { $in: visibleFriendIds },
      });
    }
    andClauses.push({ $or: visibilityOr });

    if (blockedIds.length > 0) {
      andClauses.push({
        userId: {
          $nin: blockedIds.map((id) => new mongoose.Types.ObjectId(id)),
        },
      });
    }
  }

  let posts;
  let nextCursor = null;

  if (isRankedMode && !chronologicalCursorFilter) {
    const asOfMs = rankedCursor ? rankedCursor.asOfMs : Date.now();
    const offset = rankedCursor ? rankedCursor.offset : 0;
    andClauses.push({ createdAt: { $lte: new Date(asOfMs) } });

    const query = { isArchived: false, $and: andClauses };
    const candidates = await Post.find(query)
      .sort({ createdAt: -1, _id: -1 })
      .limit(FEED_RANK_CONFIG.candidatePoolSize)
      .populate("userId", "username fullName avatarUrl")
      .lean();

    const interestSet = new Set(
      (Array.isArray(req.user.interests) ? req.user.interests : [])
        .filter((s) => typeof s === "string")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    );
    const friendIdSet = new Set(visibleFriendIds);

    const ranked = rankFeedPosts(candidates, {
      nowMs: asOfMs,
      viewerId: userIdStr,
      friendIdSet,
      interestSet,
    });

    posts = ranked.slice(offset, offset + limit);

    if (offset + limit < ranked.length) {
      nextCursor = buildRankedCursor(asOfMs, offset + limit);
    } else if (candidates.length === FEED_RANK_CONFIG.candidatePoolSize) {
      nextCursor = buildCursor(candidates[candidates.length - 1]);
    }
  } else {
    if (chronologicalCursorFilter) {
      andClauses.push(chronologicalCursorFilter);
    }

    const query = { isArchived: false, $and: andClauses };
    posts = await Post.find(query)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .populate("userId", "username fullName avatarUrl")
      .lean();

    if (posts.length > limit) {
      posts.pop();
      nextCursor = buildCursor(posts[posts.length - 1]);
    }
  }

  const likedRows =
    posts.length > 0
      ? await PostLike.find({
          userId,
          postId: { $in: posts.map((p) => p._id) },
        })
          .select("postId")
          .lean()
      : [];
  const likedSet = new Set(likedRows.map((r) => r.postId.toString()));
  const enrichedPosts = await attachScheduleNotices(
    posts.map((p) => ({
      ...p,
      isLiked: likedSet.has(p._id.toString()),
    })),
    userId,
  );

  return res.status(200).json({ posts: enrichedPosts, nextCursor });
};

export const getPostById = async (req, res) => {
  const { postId } = req.params;
  const userId = req.user._id;

  if (!isValidObjectIdString(postId)) {
    return res.status(400).json({ message: "ID bài đăng không hợp lệ" });
  }

  const access = await findAccessiblePost(postId, userId);
  if (access.status) {
    return res.status(access.status).json({ message: access.message });
  }

  const [post, liked] = await Promise.all([
    Post.findOne({ _id: postId, isArchived: false })
      .populate("userId", "username fullName avatarUrl")
      .lean(),
    PostLike.exists({ postId, userId }),
  ]);

  if (!post) {
    return res.status(404).json({ message: "Không tìm thấy bài đăng" });
  }

  const [enrichedPost] = await attachScheduleNotices(
    [{ ...post, isLiked: Boolean(liked) }],
    userId,
  );

  return res.status(200).json({ post: enrichedPost });
};

export const sharePost = async (req, res) => {
  const { postId } = req.params;
  const userId = req.user._id;

  if (!isValidObjectIdString(postId)) {
    return res.status(400).json({ message: "ID bài đăng không hợp lệ" });
  }

  const access = await findAccessiblePost(postId, userId);
  if (access.status) {
    return res.status(access.status).json({ message: access.message });
  }

  const updated = await Post.findByIdAndUpdate(
    postId,
    { $inc: { sharesCount: 1 } },
    { new: true },
  )
    .select("sharesCount")
    .lean();

  if (!updated) {
    return res.status(404).json({ message: "Không tìm thấy bài đăng" });
  }

  return res.status(200).json({ sharesCount: updated.sharesCount ?? 1 });
};

export const normalizeCommentContent = (raw, hasMedia = false) => {
  if (raw === undefined || raw === null || raw === "") {
    if (hasMedia) return { value: "" };
    return { error: "Nội dung bình luận không được để trống" };
  }
  if (typeof raw !== "string") {
    return { error: "Nội dung bình luận phải là chuỗi văn bản" };
  }
  const trimmed = raw.trim();
  if (!trimmed && !hasMedia) {
    return { error: "Nội dung bình luận không được để trống" };
  }
  if (trimmed.length > MAX_COMMENT_LENGTH) {
    return {
      error: `Bình luận không được vượt quá ${MAX_COMMENT_LENGTH} ký tự`,
    };
  }
  return { value: trimmed };
};

const findAccessiblePost = async (postId, userId) => {
  const post = await Post.findOne({ _id: postId, isArchived: false })
    .select("userId visibility likesCount commentsCount")
    .lean();
  if (!post) return { status: 404, message: "Không tìm thấy bài đăng" };
  const isOwner = post.userId.toString() === userId.toString();
  if (!isOwner && (await isBlockedBetween(userId, post.userId))) {
    return { status: 404, message: "Không tìm thấy bài đăng" };
  }
  if (post.visibility === "public" || isOwner) {
    return { post };
  }
  if (post.visibility === "friends" && (await isFriend(userId, post.userId))) {
    return { post };
  }
  return {
    status: 403,
    message: "Bạn không có quyền tương tác với bài đăng này",
  };
};

const VALID_COMMENT_REACTIONS = new Set(COMMENT_REACTION_TYPES);

export const summarizeCommentReactions = (reactions, currentUserId) => {
  const counts = {};
  let myReaction = null;
  const viewerId = currentUserId ? currentUserId.toString() : null;
  for (const r of reactions || []) {
    if (!r?.type) continue;
    counts[r.type] = (counts[r.type] || 0) + 1;
    if (viewerId && r.userId?.toString() === viewerId) {
      myReaction = r.type;
    }
  }
  return { reactions: counts, myReaction };
};

export const formatComment = (
  doc,
  fallbackAuthor = { _id: "", fullName: "Thành viên UITSocial" },
  currentUserId = null,
  fallbackReplyToUser = null,
  isPostOwner = false,
) => {
  const replyUser =
    doc.replyToUserId &&
    typeof doc.replyToUserId === "object" &&
    typeof doc.replyToUserId.fullName === "string"
      ? {
          _id: doc.replyToUserId._id,
          username: doc.replyToUserId.username,
          fullName: doc.replyToUserId.fullName,
        }
      : fallbackReplyToUser;
  const { reactions, myReaction } = summarizeCommentReactions(
    doc.reactions,
    currentUserId,
  );
  return {
    _id: doc._id,
    author:
      doc.userId &&
      typeof doc.userId === "object" &&
      typeof doc.userId.fullName === "string"
        ? {
            _id: doc.userId._id,
            username: doc.userId.username,
            fullName: doc.userId.fullName,
            avatarUrl: doc.userId.avatarUrl,
          }
        : fallbackAuthor,
    content: doc.content ?? "",
    media: doc.media ?? [],
    parentId: doc.parentId ? doc.parentId.toString() : null,
    replyToUser: replyUser,
    reactions,
    myReaction,
    // Soft-moderation: only expose hidden status to the post owner, never to the comment author
    isHidden: isPostOwner ? Boolean(doc.isHidden) : false,
    isPinned: Boolean(doc.isPinned),
    editedAt: doc.editedAt ?? null,
    createdAt: doc.createdAt,
  };
};

export const toggleLike = async (req, res) => {
  const { postId } = req.params;
  const userId = req.user._id;
  const desired = req.body?.liked;

  if (!isValidObjectIdString(postId)) {
    return res.status(400).json({ message: "ID bài đăng không hợp lệ" });
  }
  if (desired !== undefined && typeof desired !== "boolean") {
    return res.status(400).json({ message: "Trạng thái liked không hợp lệ" });
  }

  const access = await findAccessiblePost(postId, userId);
  if (access.status) {
    return res.status(access.status).json({ message: access.message });
  }

  if (desired !== true) {
    const removed = await PostLike.deleteOne({ postId, userId });
    if (removed.deletedCount > 0) {
      const updated = await Post.findOneAndUpdate(
        { _id: postId, likesCount: { $gt: 0 } },
        { $inc: { likesCount: -1 } },
        { new: true },
      )
        .select("likesCount")
        .lean();
      return res.status(200).json({
        liked: false,
        likesCount: updated?.likesCount ?? 0,
      });
    }
    if (desired === false) {
      return res.status(200).json({
        liked: false,
        likesCount: access.post.likesCount ?? 0,
      });
    }
  }

  try {
    await PostLike.create({ postId, userId });
    const updated = await Post.findByIdAndUpdate(
      postId,
      { $inc: { likesCount: 1 } },
      { new: true },
    )
      .select("likesCount")
      .lean();
    notifyUser({
      recipientId: access.post.userId,
      actor: req.user,
      type: "post_like",
      postId,
    }).catch(() => {});
    return res.status(200).json({
      liked: true,
      likesCount: updated?.likesCount ?? 1,
    });
  } catch (err) {
    if (err?.code === 11000) {
      const current = await Post.findById(postId).select("likesCount").lean();
      return res.status(200).json({
        liked: true,
        likesCount: current?.likesCount ?? 1,
      });
    }
    throw err;
  }
};

export const getComments = async (req, res) => {
  const { postId } = req.params;
  const { cursor, limit = 30 } = req.query ?? {};
  const userId = req.user._id;

  if (!isValidObjectIdString(postId)) {
    return res.status(400).json({ message: "ID bài đăng không hợp lệ" });
  }

  let cursorFilter = null;
  if (cursor) {
    cursorFilter = parseCursorFilter(cursor);
    if (!cursorFilter) {
      return res.status(400).json({ message: "Cursor không hợp lệ" });
    }
  }

  const access = await findAccessiblePost(postId, userId);
  if (access.status) {
    return res.status(access.status).json({ message: access.message });
  }

  const parsedLimit = Math.min(Math.max(Number(limit) || 30, 1), 50);
  const isPostOwner = access.post.userId.toString() === userId.toString();
  const visibilityClause = isPostOwner
    ? {}
    : { $or: [{ isHidden: { $ne: true } }, { userId }] };

  const rootClauses = [{ postId, parentId: null, isPinned: { $ne: true } }];
  if (!isPostOwner) rootClauses.push(visibilityClause);
  if (cursorFilter) rootClauses.push(cursorFilter);

  const [pinnedRoot, rawRoots] = await Promise.all([
    !cursor
      ? Comment.findOne({
          postId,
          parentId: null,
          isPinned: true,
          ...visibilityClause,
        })
          .populate("userId", "username fullName avatarUrl")
          .populate("replyToUserId", "username fullName")
          .lean()
      : Promise.resolve(null),
    Comment.find({ $and: rootClauses })
      .sort({ createdAt: -1, _id: -1 })
      .limit(parsedLimit + 1)
      .populate("userId", "username fullName avatarUrl")
      .populate("replyToUserId", "username fullName")
      .lean(),
  ]);

  let nextCursor = null;
  if (rawRoots.length > parsedLimit) {
    rawRoots.pop();
    nextCursor = buildCursor(rawRoots[rawRoots.length - 1]);
  }
  rawRoots.reverse();

  const orderedRoots = pinnedRoot ? [pinnedRoot, ...rawRoots] : rawRoots;
  const rootIds = orderedRoots.map((r) => r._id);
  const rawReplies =
    rootIds.length > 0
      ? await Comment.find({
          postId,
          parentId: { $in: rootIds },
          ...visibilityClause,
        })
          .sort({ createdAt: 1, _id: 1 })
          .populate("userId", "username fullName avatarUrl")
          .populate("replyToUserId", "username fullName")
          .lean()
      : [];

  const visibleComments = [...orderedRoots, ...rawReplies];

  return res.status(200).json({
    comments: visibleComments.map((c) =>
      formatComment(c, undefined, userId, null, isPostOwner),
    ),
    nextCursor,
  });
};

export const createComment = async (req, res) => {
  const files = req.files || [];
  let uploadedMedia = [];

  try {
    const { postId } = req.params;
    const userId = req.user._id;
    const rawParentId = req.body?.parentId;

    if (!isValidObjectIdString(postId)) {
      return res.status(400).json({ message: "ID bài đăng không hợp lệ" });
    }

    if (
      rawParentId !== undefined &&
      rawParentId !== null &&
      rawParentId !== "" &&
      !isValidObjectIdString(rawParentId)
    ) {
      return res.status(400).json({ message: "ID bình luận cha không hợp lệ" });
    }

    const parsed = normalizeCommentContent(req.body?.content, files.length > 0);
    if (parsed.error) {
      return res.status(400).json({ message: parsed.error });
    }

    const access = await findAccessiblePost(postId, userId);
    if (access.status) {
      return res.status(access.status).json({ message: access.message });
    }

    let resolvedParentId = null;
    let replyToUserId = null;
    let replyToUser = null;
    if (rawParentId) {
      const target = await Comment.findOne({ _id: rawParentId, postId })
        .select("parentId userId")
        .populate("userId", "username fullName")
        .lean();
      if (!target) {
        return res
          .status(404)
          .json({ message: "Bình luận được trả lời không tồn tại" });
      }
      // Flatten replies-to-replies to 1 thread level while keeping @mention target
      resolvedParentId = target.parentId ?? target._id;
      replyToUserId = target.userId?._id ?? target.userId;
      if (target.userId && typeof target.userId.fullName === "string") {
        replyToUser = {
          _id: target.userId._id,
          username: target.userId.username,
          fullName: target.userId.fullName,
        };
      }
    }

    if (files.length > 0) {
      uploadedMedia = await uploadMediaFiles(files, "social_media_comments");
    }

    const created = await Comment.create({
      postId,
      userId,
      parentId: resolvedParentId,
      replyToUserId,
      content: parsed.value,
      media: uploadedMedia,
    });

    const updatedPost = await Post.findByIdAndUpdate(
      postId,
      { $inc: { commentsCount: 1 } },
      { new: true },
    )
      .select("commentsCount")
      .lean();

    const author = {
      _id: req.user._id,
      username: req.user.username,
      fullName: req.user.fullName,
      avatarUrl: req.user.avatarUrl,
    };

    const preview =
      parsed.value ||
      (uploadedMedia.some((m) => m.type === "video") ? "[Video]" : "[Hình ảnh]");

    notifyUser({
      recipientId: access.post.userId,
      actor: req.user,
      type: "post_comment",
      postId,
      commentId: created._id,
      preview,
    }).catch(() => {});

    if (
      replyToUserId &&
      replyToUserId.toString() !== access.post.userId.toString()
    ) {
      notifyUser({
        recipientId: replyToUserId,
        actor: req.user,
        type: "post_comment",
        postId,
        commentId: created._id,
        preview,
      }).catch(() => {});
    }

    return res.status(201).json({
      comment: formatComment(created, author, userId, replyToUser),
      commentsCount: updatedPost?.commentsCount ?? 1,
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

export const reactComment = async (req, res) => {
  const { postId, commentId } = req.params;
  const userId = req.user._id;
  const reaction = req.body?.reaction;

  if (!isValidObjectIdString(postId) || !isValidObjectIdString(commentId)) {
    return res.status(400).json({ message: "ID không hợp lệ" });
  }
  if (
    reaction !== null &&
    (typeof reaction !== "string" || !VALID_COMMENT_REACTIONS.has(reaction))
  ) {
    return res.status(400).json({ message: "Loại cảm xúc không hợp lệ" });
  }

  const access = await findAccessiblePost(postId, userId);
  if (access.status) {
    return res.status(access.status).json({ message: access.message });
  }

  let updated;
  if (reaction === null) {
    updated = await Comment.findOneAndUpdate(
      { _id: commentId, postId },
      { $pull: { reactions: { userId } } },
      { new: true },
    )
      .select("reactions")
      .lean();
  } else {
    updated = await Comment.findOneAndUpdate(
      { _id: commentId, postId, "reactions.userId": userId },
      { $set: { "reactions.$.type": reaction } },
      { new: true },
    )
      .select("reactions")
      .lean();

    if (!updated) {
      updated = await Comment.findOneAndUpdate(
        { _id: commentId, postId, "reactions.userId": { $ne: userId } },
        { $push: { reactions: { userId, type: reaction } } },
        { new: true },
      )
        .select("reactions")
        .lean();
    }

    if (!updated) {
      // Retry once if a concurrent request inserted this user's reaction between the two updates
      updated = await Comment.findOneAndUpdate(
        { _id: commentId, postId, "reactions.userId": userId },
        { $set: { "reactions.$.type": reaction } },
        { new: true },
      )
        .select("reactions")
        .lean();
    }
  }

  if (!updated) {
    return res.status(404).json({ message: "Không tìm thấy bình luận" });
  }

  return res.status(200).json(summarizeCommentReactions(updated.reactions, userId));
};

export const updateComment = async (req, res) => {
  const { postId, commentId } = req.params;
  const userId = req.user._id;

  if (!isValidObjectIdString(postId) || !isValidObjectIdString(commentId)) {
    return res.status(400).json({ message: "ID không hợp lệ" });
  }

  const postExists = await Post.exists({ _id: postId, isArchived: false });
  if (!postExists) {
    return res.status(404).json({ message: "Không tìm thấy bài đăng" });
  }

  const target = await Comment.findOne({ _id: commentId, postId })
    .select("userId content media")
    .lean();
  if (!target) {
    return res.status(404).json({ message: "Không tìm thấy bình luận" });
  }
  if (target.userId.toString() !== userId.toString()) {
    return res
      .status(403)
      .json({ message: "Bạn không có quyền chỉnh sửa bình luận này" });
  }

  const parsed = normalizeCommentContent(
    req.body?.content,
    (target.media?.length ?? 0) > 0,
  );
  if (parsed.error) {
    return res.status(400).json({ message: parsed.error });
  }

  const unchanged = parsed.value === (target.content ?? "");
  const updated = unchanged
    ? await Comment.findById(commentId)
        .populate("userId", "username fullName avatarUrl")
        .populate("replyToUserId", "username fullName")
        .lean()
    : await Comment.findOneAndUpdate(
        { _id: commentId, postId, userId },
        { $set: { content: parsed.value, editedAt: new Date() } },
        { new: true },
      )
        .populate("userId", "username fullName avatarUrl")
        .populate("replyToUserId", "username fullName")
        .lean();

  if (!updated) {
    return res.status(404).json({ message: "Không tìm thấy bình luận" });
  }

  return res.status(200).json({
    comment: formatComment(updated, undefined, userId),
  });
};

export const toggleHideComment = async (req, res) => {
  const { postId, commentId } = req.params;
  const userId = req.user._id;
  const desired = req.body?.hidden;

  if (!isValidObjectIdString(postId) || !isValidObjectIdString(commentId)) {
    return res.status(400).json({ message: "ID không hợp lệ" });
  }
  if (desired !== undefined && typeof desired !== "boolean") {
    return res.status(400).json({ message: "Trạng thái ẩn không hợp lệ" });
  }

  const post = await Post.findOne({ _id: postId, isArchived: false })
    .select("userId")
    .lean();
  if (!post) {
    return res.status(404).json({ message: "Không tìm thấy bài đăng" });
  }
  if (post.userId.toString() !== userId.toString()) {
    return res
      .status(403)
      .json({ message: "Chỉ chủ bài viết mới có quyền ẩn bình luận" });
  }

  const target = await Comment.findOne({ _id: commentId, postId })
    .select("userId isHidden")
    .lean();
  if (!target) {
    return res.status(404).json({ message: "Không tìm thấy bình luận" });
  }
  if (target.userId.toString() === userId.toString()) {
    return res
      .status(400)
      .json({ message: "Bạn không thể ẩn bình luận của chính mình" });
  }

  const nextHidden = typeof desired === "boolean" ? desired : !target.isHidden;
  await Comment.updateOne(
    { _id: commentId, postId },
    {
      $set: nextHidden
        ? { isHidden: true, isPinned: false, pinnedAt: null }
        : { isHidden: false },
    },
  );

  return res.status(200).json({ commentId, isHidden: nextHidden });
};

export const togglePinComment = async (req, res) => {
  const { postId, commentId } = req.params;
  const userId = req.user._id;
  const desired = req.body?.pinned;

  if (!isValidObjectIdString(postId) || !isValidObjectIdString(commentId)) {
    return res.status(400).json({ message: "ID không hợp lệ" });
  }
  if (desired !== undefined && typeof desired !== "boolean") {
    return res.status(400).json({ message: "Trạng thái ghim không hợp lệ" });
  }

  const post = await Post.findOne({ _id: postId, isArchived: false })
    .select("userId")
    .lean();
  if (!post) {
    return res.status(404).json({ message: "Không tìm thấy bài đăng" });
  }
  if (post.userId.toString() !== userId.toString()) {
    return res
      .status(403)
      .json({ message: "Chỉ chủ bài viết mới có quyền ghim bình luận" });
  }

  const target = await Comment.findOne({ _id: commentId, postId })
    .select("parentId isHidden isPinned")
    .lean();
  if (!target) {
    return res.status(404).json({ message: "Không tìm thấy bình luận" });
  }
  if (target.parentId) {
    return res
      .status(400)
      .json({ message: "Chỉ có thể ghim bình luận gốc" });
  }

  const nextPinned = typeof desired === "boolean" ? desired : !target.isPinned;
  if (nextPinned && target.isHidden) {
    return res
      .status(400)
      .json({ message: "Không thể ghim bình luận đang bị ẩn" });
  }

  if (nextPinned) {
    await Comment.updateMany(
      { postId, isPinned: true, _id: { $ne: commentId } },
      { $set: { isPinned: false, pinnedAt: null } },
    );
    await Comment.updateOne(
      { _id: commentId, postId },
      { $set: { isPinned: true, pinnedAt: new Date() } },
    );
  } else {
    await Comment.updateOne(
      { _id: commentId, postId },
      { $set: { isPinned: false, pinnedAt: null } },
    );
  }

  return res.status(200).json({ commentId, isPinned: nextPinned });
};

export const deleteComment = async (req, res) => {
  const { postId, commentId } = req.params;
  const userId = req.user._id;

  if (!isValidObjectIdString(postId) || !isValidObjectIdString(commentId)) {
    return res.status(400).json({ message: "ID không hợp lệ" });
  }

  const post = await Post.findOne({ _id: postId, isArchived: false })
    .select("userId")
    .lean();
  if (!post) {
    return res.status(404).json({ message: "Không tìm thấy bài đăng" });
  }

  const isPostOwner = post.userId.toString() === userId.toString();
  const deleted = await Comment.findOneAndDelete(
    isPostOwner
      ? { _id: commentId, postId }
      : { _id: commentId, postId, userId },
  ).lean();

  if (!deleted) {
    const exists = await Comment.exists({ _id: commentId, postId });
    return res.status(exists ? 403 : 404).json({
      message: exists
        ? "Bạn không có quyền xóa bình luận này"
        : "Không tìm thấy bình luận",
    });
  }

  let removedCount = 1;
  const mediaToDestroy = [...(deleted.media || [])];
  const deletedCommentIds = [deleted._id];
  if (!deleted.parentId) {
    const childComments = await Comment.find({
      postId,
      parentId: commentId,
    })
      .select("_id media")
      .lean();
    for (const c of childComments) {
      deletedCommentIds.push(c._id);
      if (c.media?.length) mediaToDestroy.push(...c.media);
    }
    const childResult = await Comment.deleteMany({ postId, parentId: commentId });
    removedCount += childResult.deletedCount ?? 0;
  }

  const [updatedPost] = await Promise.all([
    Post.findByIdAndUpdate(
      postId,
      [
        {
          $set: {
            commentsCount: {
              $max: [0, { $subtract: ["$commentsCount", removedCount] }],
            },
          },
        },
      ],
      { new: true },
    )
      .select("commentsCount")
      .lean(),
    destroyCloudinaryMedia(mediaToDestroy),
    Notification.deleteMany({ postId, commentId: { $in: deletedCommentIds } }),
  ]);

  return res.status(200).json({
    message: "Đã xóa bình luận",
    commentsCount: updatedPost?.commentsCount ?? 0,
  });
};
