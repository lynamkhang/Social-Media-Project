import bcrypt from "bcrypt";
import mongoose from "mongoose";
import User from "../models/User.js";
import Friend from "../models/Friend.js";
import FriendRequest from "../models/FriendRequest.js";
import Post from "../models/Post.js";
import PostLike from "../models/PostLike.js";
import Comment from "../models/Comment.js";
import Notification from "../models/Notification.js";
import Session from "../models/Session.js";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import Block from "../models/Block.js";
import ScheduleEntry from "../models/ScheduleEntry.js";
import ScheduleNotice from "../models/ScheduleNotice.js";
import ScheduleOverride from "../models/ScheduleOverride.js";
import { REFRESH_COOKIE_OPTIONS } from "./authController.js";
import { CONVO_POPULATE, formatConversation } from "./conversationController.js";
import {
  getBlockedUserIdsBidirectional,
  getFriendIds,
  isBlockedBetween,
  isFriend,
  isValidObjectIdString,
  toPair,
} from "../utils/friendHelper.js";
import {
  buildCursor,
  escapeRegex,
  parseCursorFilter,
} from "../utils/pagination.js";
import {
  cleanupTempFiles,
  destroyCloudinaryMedia,
  uploadMediaFiles,
} from "../utils/mediaHelper.js";
import {
  disconnectUserSockets,
  io,
  refreshUserPresence,
} from "../socket/index.js";

const VALID_GENDERS = new Set(["", "male", "female", "other"]);
const MAX_FULLNAME_LENGTH = 100;
const MAX_BIO_LENGTH = 500;
const MAX_LOCATION_FIELD_LENGTH = 100;
const MAX_INTERESTS = 15;
const MAX_INTEREST_LENGTH = 40;

const pickPublicUser = (u) => ({
  _id: u._id,
  username: u.username,
  fullName: u.fullName,
  bio: u.bio,
  avatarUrl: u.avatarUrl,
  coverPhotoUrl: u.coverPhotoUrl,
  gender: u.gender,
  interests: u.interests,
  location: u.location,
  isVerified: u.isVerified,
  isPrivate: u.isPrivate,
  createdAt: u.createdAt,
});

export const authMe = (req, res) => res.status(200).json({ user: req.user });

export const searchUsers = async (req, res) => {
  const userId = req.user._id;
  const userIdStr = userId.toString();
  const { q, cursor, limit = 15 } = req.query ?? {};

  if (q !== undefined && typeof q !== "string") {
    return res.status(400).json({ message: "Từ khóa tìm kiếm không hợp lệ" });
  }
  const trimmed = typeof q === "string" ? q.trim() : "";
  if (!trimmed) {
    return res.status(200).json({ users: [], nextCursor: null });
  }
  if (trimmed.length > 80) {
    return res
      .status(400)
      .json({ message: "Từ khóa tìm kiếm tối đa 80 ký tự" });
  }

  let cursorFilter = null;
  if (cursor) {
    cursorFilter = parseCursorFilter(cursor);
    if (!cursorFilter) {
      return res.status(400).json({ message: "Cursor không hợp lệ" });
    }
  }

  const parsedLimit = Math.min(Math.max(Number(limit) || 15, 1), 30);
  const [blockedIds, friendIds] = await Promise.all([
    getBlockedUserIdsBidirectional(userId),
    getFriendIds(userId),
  ]);
  const friendSet = new Set(friendIds);
  const excludedObjectIds = [...new Set([userIdStr, ...blockedIds])].map(
    (id) => new mongoose.Types.ObjectId(id),
  );

  const regex = new RegExp(escapeRegex(trimmed.replace(/^@/, "")), "i");
  const andClauses = [
    { _id: { $nin: excludedObjectIds } },
    { $or: [{ username: regex }, { fullName: regex }] },
  ];
  if (cursorFilter) andClauses.push(cursorFilter);

  const rows = await User.find({ $and: andClauses })
    .sort({ createdAt: -1, _id: -1 })
    .limit(parsedLimit + 1)
    .select("_id username fullName avatarUrl bio isVerified isPrivate createdAt")
    .lean();

  let nextCursor = null;
  if (rows.length > parsedLimit) {
    rows.pop();
    nextCursor = buildCursor(rows[rows.length - 1]);
  }

  const users = rows.map((u) => ({
    ...u,
    isFriend: friendSet.has(u._id.toString()),
  }));

  return res.status(200).json({ users, nextCursor });
};

export const getUserProfile = async (req, res) => {
  const { identifier } = req.params;
  const currentUserId = req.user._id;

  const normalized = identifier.toLowerCase();
  const query = isValidObjectIdString(identifier)
    ? { $or: [{ username: normalized }, { _id: identifier }] }
    : { username: normalized };

  const user = await User.findOne(query)
    .select("-passwordHash -avatarId -coverPhotoId -__v")
    .lean();

  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  const isOwnProfile = currentUserId.toString() === user._id.toString();

  if (!isOwnProfile && (await isBlockedBetween(currentUserId, user._id))) {
    return res.status(404).json({ message: "User not found" });
  }

  const [isFriendUser, friendsCount] = await Promise.all([
    isOwnProfile ? Promise.resolve(false) : isFriend(currentUserId, user._id),
    Friend.countDocuments({
      $or: [{ userA: user._id }, { userB: user._id }],
    }),
  ]);

  const canViewProfile = isOwnProfile || !user.isPrivate || isFriendUser;

  if (!canViewProfile) {
    return res.status(403).json({
      message: "This profile is private",
      user: {
        _id: user._id,
        username: user.username,
        fullName: user.fullName,
        avatarUrl: user.avatarUrl,
        coverPhotoUrl: user.coverPhotoUrl,
        isVerified: user.isVerified,
        isPrivate: user.isPrivate,
      },
      isFriend: false,
      isOwnProfile: false,
      friendsCount,
      postsCount: 0,
    });
  }

  const postVisibilityFilter = isOwnProfile
    ? {}
    : isFriendUser
      ? { visibility: { $in: ["public", "friends"] } }
      : { visibility: "public" };

  const postsCount = await Post.countDocuments({
    userId: user._id,
    isArchived: false,
    ...postVisibilityFilter,
  });

  return res.status(200).json({
    user: isOwnProfile ? user : pickPublicUser(user),
    isFriend: isFriendUser,
    isOwnProfile,
    friendsCount,
    postsCount,
  });
};

export const updateProfile = async (req, res) => {
  const { fullName, bio, gender, dateOfBirth, location, interests, isPrivate } =
    req.body ?? {};
  const updates = {};

  if (fullName !== undefined) {
    if (typeof fullName !== "string") {
      return res.status(400).json({ message: "Họ và tên không hợp lệ" });
    }
    const trimmed = fullName.trim();
    if (!trimmed || trimmed.length > MAX_FULLNAME_LENGTH) {
      return res.status(400).json({
        message: `Họ và tên phải từ 1 đến ${MAX_FULLNAME_LENGTH} ký tự`,
      });
    }
    updates.fullName = trimmed;
  }

  if (bio !== undefined) {
    if (bio !== null && typeof bio !== "string") {
      return res.status(400).json({ message: "Tiểu sử không hợp lệ" });
    }
    const trimmed = typeof bio === "string" ? bio.trim() : "";
    if (trimmed.length > MAX_BIO_LENGTH) {
      return res
        .status(400)
        .json({ message: `Tiểu sử tối đa ${MAX_BIO_LENGTH} ký tự` });
    }
    updates.bio = trimmed;
  }

  if (gender !== undefined) {
    if (gender !== null && typeof gender !== "string") {
      return res.status(400).json({ message: "Giới tính không hợp lệ" });
    }
    const normalized = typeof gender === "string" ? gender.trim().toLowerCase() : "";
    if (!VALID_GENDERS.has(normalized)) {
      return res.status(400).json({ message: "Giới tính không hợp lệ" });
    }
    updates.gender = normalized;
  }

  if (dateOfBirth !== undefined) {
    if (dateOfBirth === null || dateOfBirth === "") {
      updates.dateOfBirth = null;
    } else if (typeof dateOfBirth === "string") {
      const parsed = new Date(dateOfBirth);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() > Date.now()) {
        return res.status(400).json({ message: "Ngày sinh không hợp lệ" });
      }
      updates.dateOfBirth = parsed;
    } else {
      return res.status(400).json({ message: "Ngày sinh không hợp lệ" });
    }
  }

  if (location !== undefined) {
    if (location === null) {
      updates.location = { city: "", country: "" };
    } else if (typeof location === "object" && !Array.isArray(location)) {
      const city = typeof location.city === "string" ? location.city.trim() : "";
      const country =
        typeof location.country === "string" ? location.country.trim() : "";
      if (
        city.length > MAX_LOCATION_FIELD_LENGTH ||
        country.length > MAX_LOCATION_FIELD_LENGTH
      ) {
        return res.status(400).json({
          message: `Địa điểm tối đa ${MAX_LOCATION_FIELD_LENGTH} ký tự mỗi trường`,
        });
      }
      updates.location = { city, country };
    } else {
      return res.status(400).json({ message: "Địa điểm không hợp lệ" });
    }
  }

  if (interests !== undefined) {
    if (!Array.isArray(interests)) {
      return res.status(400).json({ message: "Sở thích phải là một mảng" });
    }
    const cleaned = [];
    const seen = new Set();
    for (const item of interests) {
      if (typeof item !== "string") {
        return res.status(400).json({ message: "Mỗi sở thích phải là chuỗi" });
      }
      const trimmed = item.trim();
      if (!trimmed) continue;
      if (trimmed.length > MAX_INTEREST_LENGTH) {
        return res.status(400).json({
          message: `Mỗi sở thích tối đa ${MAX_INTEREST_LENGTH} ký tự`,
        });
      }
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        cleaned.push(trimmed);
      }
    }
    if (cleaned.length > MAX_INTERESTS) {
      return res
        .status(400)
        .json({ message: `Tối đa ${MAX_INTERESTS} sở thích` });
    }
    updates.interests = cleaned;
  }

  if (isPrivate !== undefined) {
    if (typeof isPrivate !== "boolean") {
      return res
        .status(400)
        .json({ message: "Trạng thái riêng tư phải là boolean" });
    }
    updates.isPrivate = isPrivate;
  }

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ message: "Không có thông tin nào để cập nhật" });
  }

  const updated = await User.findByIdAndUpdate(
    req.user._id,
    { $set: updates },
    { new: true, runValidators: true },
  )
    .select("-passwordHash -avatarId -coverPhotoId -__v")
    .lean();

  if (!updated) {
    return res.status(404).json({ message: "User not found" });
  }

  return res.status(200).json({
    message: "Cập nhật hồ sơ thành công",
    user: updated,
  });
};

const createProfileImageUpdater =
  ({ urlField, idField, folder }) =>
  async (req, res) => {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ message: "Vui lòng chọn một tệp hình ảnh" });
    }
    if (!file.mimetype?.startsWith("image/")) {
      return res.status(400).json({ message: "Chỉ hỗ trợ tệp hình ảnh" });
    }

    let uploaded = [];
    try {
      uploaded = await uploadMediaFiles([file], folder);
      const image = uploaded[0];
      if (!image || image.type !== "image") {
        await destroyCloudinaryMedia(uploaded);
        return res.status(400).json({ message: "Chỉ hỗ trợ tệp hình ảnh" });
      }

      const current = await User.findById(req.user._id).select(idField).lean();
      if (!current) {
        await destroyCloudinaryMedia(uploaded);
        return res.status(404).json({ message: "User not found" });
      }

      const oldPublicId = current[idField];
      const updated = await User.findByIdAndUpdate(
        req.user._id,
        { $set: { [urlField]: image.url, [idField]: image.publicId } },
        { new: true },
      )
        .select("-passwordHash -avatarId -coverPhotoId -__v")
        .lean();

      if (oldPublicId && oldPublicId !== image.publicId) {
        void destroyCloudinaryMedia([{ publicId: oldPublicId, type: "image" }]);
      }

      return res.status(200).json({
        message: "Cập nhật hình ảnh thành công",
        user: updated,
      });
    } catch (error) {
      if (uploaded.length > 0) await destroyCloudinaryMedia(uploaded);
      throw error;
    } finally {
      await cleanupTempFiles([file]);
    }
  };

const createProfileImageRemover =
  ({ urlField, idField }) =>
  async (req, res) => {
    const current = await User.findById(req.user._id).select(idField).lean();
    if (!current) {
      return res.status(404).json({ message: "User not found" });
    }

    const oldPublicId = current[idField];
    const updated = await User.findByIdAndUpdate(
      req.user._id,
      { $unset: { [urlField]: "", [idField]: "" } },
      { new: true },
    )
      .select("-passwordHash -avatarId -coverPhotoId -__v")
      .lean();

    if (oldPublicId) {
      void destroyCloudinaryMedia([{ publicId: oldPublicId, type: "image" }]);
    }

    return res.status(200).json({
      message: "Đã gỡ hình ảnh",
      user: updated,
    });
  };

export const updateAvatar = createProfileImageUpdater({
  urlField: "avatarUrl",
  idField: "avatarId",
  folder: "social_media_avatars",
});

export const removeAvatar = createProfileImageRemover({
  urlField: "avatarUrl",
  idField: "avatarId",
});

export const updateCover = createProfileImageUpdater({
  urlField: "coverPhotoUrl",
  idField: "coverPhotoId",
  folder: "social_media_covers",
});

export const removeCover = createProfileImageRemover({
  urlField: "coverPhotoUrl",
  idField: "coverPhotoId",
});

export const getBlockedUsers = async (req, res) => {
  const rows = await Block.find({ blockerId: req.user._id })
    .sort({ createdAt: -1 })
    .populate("blockedId", "_id username fullName avatarUrl")
    .lean();

  const blockedUsers = rows
    .filter((r) => Boolean(r.blockedId))
    .map((r) => ({
      ...r.blockedId,
      blockedAt: r.createdAt,
    }));

  return res.status(200).json({ blockedUsers });
};

export const blockUser = async (req, res) => {
  const { targetUserId } = req.params;
  const userId = req.user._id.toString();

  if (!isValidObjectIdString(targetUserId)) {
    return res.status(400).json({ message: "ID người dùng không hợp lệ" });
  }
  if (targetUserId === userId) {
    return res.status(400).json({ message: "Không thể tự chặn chính mình" });
  }

  const targetExists = await User.exists({ _id: targetUserId });
  if (!targetExists) {
    return res.status(404).json({ message: "Người dùng không tồn tại" });
  }

  const [userA, userB] = toPair(userId, targetUserId);
  const pairKey = `${userA}_${userB}`;

  await Promise.all([
    Block.updateOne(
      { blockerId: userId, blockedId: targetUserId },
      { $setOnInsert: { blockerId: userId, blockedId: targetUserId } },
      { upsert: true },
    ),
    Friend.deleteOne({ userA, userB }),
    FriendRequest.deleteMany({ pairKey }),
  ]);

  const pairIds = [userId, targetUserId];
  io.to(pairIds).emit("friends-updated");
  refreshUserPresence(pairIds);

  return res.status(200).json({
    message: "Đã chặn người dùng",
    blockedUserId: targetUserId,
  });
};

export const unblockUser = async (req, res) => {
  const { targetUserId } = req.params;
  const userId = req.user._id;

  if (!isValidObjectIdString(targetUserId)) {
    return res.status(400).json({ message: "ID người dùng không hợp lệ" });
  }

  const deleted = await Block.findOneAndDelete({
    blockerId: userId,
    blockedId: targetUserId,
  }).lean();

  if (!deleted) {
    return res
      .status(404)
      .json({ message: "Người dùng này không có trong danh sách chặn" });
  }

  return res.status(200).json({
    message: "Đã bỏ chặn người dùng",
    unblockedUserId: targetUserId,
  });
};

export const deleteAccount = async (req, res) => {
  const { password } = req.body ?? {};
  const userId = req.user._id;
  const userIdStr = userId.toString();

  if (typeof password !== "string" || !password) {
    return res
      .status(400)
      .json({ message: "Vui lòng nhập mật khẩu để xác nhận xóa tài khoản" });
  }

  const user = await User.findById(userId)
    .select("passwordHash avatarId coverPhotoId")
    .lean();
  if (!user) {
    return res.status(404).json({ message: "Người dùng không tồn tại" });
  }

  const tooLong = Buffer.byteLength(password, "utf8") > 72;
  const isMatch = tooLong
    ? false
    : await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    return res.status(401).json({ message: "Mật khẩu không chính xác" });
  }

  const mediaToDestroy = [];
  if (user.avatarId) {
    mediaToDestroy.push({ publicId: user.avatarId, type: "image" });
  }
  if (user.coverPhotoId) {
    mediaToDestroy.push({ publicId: user.coverPhotoId, type: "image" });
  }

  const [formerFriendIds, ownPosts, ownLikes, ownComments, ownMediaMessages, userGroups] =
    await Promise.all([
      getFriendIds(userId),
      Post.find({ userId }).select("_id media").lean(),
      PostLike.find({ userId }).select("postId").lean(),
      Comment.find({ userId }).select("_id postId parentId media").lean(),
      Message.find({ senderId: userId, "media.0": { $exists: true } })
        .select("_id media")
        .lean(),
      Conversation.find({ type: "group", "participants.userId": userId })
        .select("_id group.createdBy participants.userId")
        .lean(),
    ]);

  const ownPostIds = ownPosts.map((p) => p._id);
  const ownPostIdSet = new Set(ownPostIds.map((id) => id.toString()));
  for (const p of ownPosts) {
    if (p.media?.length) mediaToDestroy.push(...p.media);
  }

  // Media on comments belonging to the user's own posts
  if (ownPostIds.length > 0) {
    const commentsOnOwnPosts = await Comment.find({
      postId: { $in: ownPostIds },
      "media.0": { $exists: true },
    })
      .select("media")
      .lean();
    for (const c of commentsOnOwnPosts) {
      if (c.media?.length) mediaToDestroy.push(...c.media);
    }
  }

  // User's comments on other users' posts (+ their child replies)
  const otherPostComments = ownComments.filter(
    (c) => !ownPostIdSet.has(c.postId.toString()),
  );
  const otherRootCommentIds = otherPostComments
    .filter((c) => !c.parentId)
    .map((c) => c._id);

  const childRepliesOfOwnRoots =
    otherRootCommentIds.length > 0
      ? await Comment.find({ parentId: { $in: otherRootCommentIds } })
          .select("_id postId media")
          .lean()
      : [];

  const commentDecrementByPost = new Map();
  const commentIdsToDelete = [];
  for (const c of [...otherPostComments, ...childRepliesOfOwnRoots]) {
    commentIdsToDelete.push(c._id);
    if (c.media?.length) mediaToDestroy.push(...c.media);
    const pid = c.postId.toString();
    commentDecrementByPost.set(pid, (commentDecrementByPost.get(pid) ?? 0) + 1);
  }

  const otherLikedPostIds = ownLikes
    .map((l) => l.postId)
    .filter((pid) => !ownPostIdSet.has(pid.toString()));

  // Strip Cloudinary media from messages sent by the deleted user so no broken URLs remain
  for (const m of ownMediaMessages) {
    if (m.media?.length) mediaToDestroy.push(...m.media);
  }

  const dbOps = [
    Session.deleteMany({ userId }),
    Friend.deleteMany({ $or: [{ userA: userId }, { userB: userId }] }),
    FriendRequest.deleteMany({ $or: [{ from: userId }, { to: userId }] }),
    Block.deleteMany({ $or: [{ blockerId: userId }, { blockedId: userId }] }),
    Notification.deleteMany({
      $or: [
        { recipientId: userId },
        { actorId: userId },
        ...(ownPostIds.length > 0 ? [{ postId: { $in: ownPostIds } }] : []),
      ],
    }),
    PostLike.deleteMany({
      $or: [
        { userId },
        ...(ownPostIds.length > 0 ? [{ postId: { $in: ownPostIds } }] : []),
      ],
    }),
    Post.deleteMany({ userId }),
    ScheduleEntry.deleteMany({ userId }),
    ScheduleOverride.deleteMany({ userId }),
    ScheduleNotice.deleteMany({
      $or: [
        { authorId: userId },
        { lecturerId: userId, status: "pending_approval" },
      ],
    }),
  ];

  if (ownPostIds.length > 0 || commentIdsToDelete.length > 0) {
    dbOps.push(
      Comment.deleteMany({
        $or: [
          ...(ownPostIds.length > 0 ? [{ postId: { $in: ownPostIds } }] : []),
          ...(commentIdsToDelete.length > 0
            ? [{ _id: { $in: commentIdsToDelete } }]
            : []),
        ],
      }),
    );
  }

  if (ownMediaMessages.length > 0) {
    dbOps.push(
      Message.updateMany(
        { _id: { $in: ownMediaMessages.map((m) => m._id) } },
        { $set: { media: [], mediaUrls: [] } },
      ),
    );
  }

  if (otherLikedPostIds.length > 0) {
    dbOps.push(
      Post.bulkWrite(
        otherLikedPostIds.map((pid) => ({
          updateOne: {
            filter: { _id: pid, likesCount: { $gt: 0 } },
            update: { $inc: { likesCount: -1 } },
          },
        })),
      ),
    );
  }

  if (commentDecrementByPost.size > 0) {
    dbOps.push(
      Post.bulkWrite(
        Array.from(commentDecrementByPost.entries()).map(([pid, count]) => ({
          updateOne: {
            filter: { _id: new mongoose.Types.ObjectId(pid) },
            update: [
              {
                $set: {
                  commentsCount: {
                    $max: [0, { $subtract: ["$commentsCount", count] }],
                  },
                },
              },
            ],
          },
        })),
      ),
    );
  }

  await Promise.all(dbOps);

  // Pull user from group conversations; transfer admin or delete empty groups
  const affectedPeerIds = new Set(formerFriendIds);
  for (const grp of userGroups) {
    const updated = await Conversation.findOneAndUpdate(
      { _id: grp._id, type: "group" },
      {
        $pull: {
          participants: { userId },
          seenBy: userId,
        },
        $unset: { [`unreadCounts.${userIdStr}`]: "" },
      },
      { new: true },
    );
    if (!updated) continue;

    if (updated.participants.length === 0) {
      const grpMsgsWithMedia = await Message.find({
        conversationId: grp._id,
        "media.0": { $exists: true },
      })
        .select("media")
        .lean();
      for (const m of grpMsgsWithMedia) {
        if (m.media?.length) mediaToDestroy.push(...m.media);
      }
      await Promise.all([
        Conversation.deleteOne({ _id: grp._id, participants: { $size: 0 } }),
        Message.deleteMany({ conversationId: grp._id }),
        Notification.deleteMany({
          conversationId: grp._id,
          type: "group_invite",
          status: "pending",
        }),
      ]);
    } else {
      if (updated.group?.createdBy?.toString() === userIdStr) {
        updated.group.createdBy = updated.participants[0].userId;
        await updated.save();
      }
      await updated.populate(CONVO_POPULATE);
      const formatted = formatConversation(updated);
      const memberIds = formatted.participants
        .map((p) => p._id?.toString())
        .filter(Boolean);
      for (const mid of memberIds) affectedPeerIds.add(mid);
      if (memberIds.length > 0) {
        io.to(memberIds).emit("conversation-updated", { conversation: formatted });
      }
    }
  }

  await User.deleteOne({ _id: userId });

  res.clearCookie("refreshToken", REFRESH_COOKIE_OPTIONS);
  disconnectUserSockets(userId);
  if (formerFriendIds.length > 0) {
    io.to(formerFriendIds).emit("friends-updated");
  }
  if (affectedPeerIds.size > 0) {
    void refreshUserPresence([...affectedPeerIds]);
  }
  void destroyCloudinaryMedia(mediaToDestroy);

  return res.status(200).json({ message: "Tài khoản đã được xóa vĩnh viễn" });
};
