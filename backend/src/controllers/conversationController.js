import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import Notification from "../models/Notification.js";
import User from "../models/User.js";
import { io, refreshUserPresence } from "../socket/index.js";
import { findOrCreateDirectConversation } from "../utils/messageHelper.js";
import { isValidObjectIdString } from "../utils/friendHelper.js";
import { buildCursor, parseCursorFilter } from "../utils/pagination.js";
import { notifyUser } from "../utils/notificationHelper.js";
import { destroyCloudinaryMedia } from "../utils/mediaHelper.js";
import { MAX_GROUP_MEMBERS } from "../middlewares/friendMiddleware.js";

const MAX_GROUP_NAME_LENGTH = 100;

export const CONVO_POPULATE = [
  { path: "participants.userId", select: "username fullName avatarUrl" },
  { path: "seenBy", select: "username fullName avatarUrl" },
  { path: "lastMessage.senderId", select: "username fullName avatarUrl" },
];

export const formatConversation = (convo) => {
  const obj =
    typeof convo.toObject === "function"
      ? convo.toObject({ flattenMaps: true })
      : convo;

  const participants = (obj.participants || []).map((p) => {
    const populated =
      p.userId && typeof p.userId === "object" && "username" in p.userId;
    return {
      _id: populated ? p.userId._id : p.userId,
      username: populated ? p.userId.username : "deleted",
      fullName: populated ? p.userId.fullName : "Người dùng đã xóa",
      avatarUrl: populated ? (p.userId.avatarUrl ?? null) : null,
      joinedAt: p.joinedAt,
    };
  });

  const seenBy = (obj.seenBy || []).filter(Boolean);

  return {
    ...obj,
    unreadCounts: obj.unreadCounts || {},
    seenBy,
    participants,
  };
};

const populateFormatAndEmit = async (conversation) => {
  await conversation.populate(CONVO_POPULATE);
  const formatted = formatConversation(conversation);
  const participantIds = formatted.participants
    .map((p) => p._id?.toString())
    .filter(Boolean);
  if (participantIds.length > 0) {
    io.to(participantIds).emit("conversation-updated", {
      conversation: formatted,
    });
  }
  return { formatted, participantIds };
};

export const saveWithSystemMessage = async (conversationId, senderId, content) => {
  const systemMessage = await Message.create({
    conversationId,
    senderId,
    content,
    messageType: "system",
  });

  const updated = await Conversation.findByIdAndUpdate(
    conversationId,
    {
      $set: {
        lastMessageAt: systemMessage.createdAt,
        lastMessage: {
          _id: systemMessage._id,
          content: systemMessage.content,
          senderId,
          messageType: "system",
          createdAt: systemMessage.createdAt,
        },
      },
    },
    { new: true },
  ).populate(CONVO_POPULATE);

  if (!updated) return null;

  const formatted = formatConversation(updated);
  const participantIds = formatted.participants
    .map((p) => p._id?.toString())
    .filter(Boolean);

  if (participantIds.length > 0) {
    io.to(participantIds).emit("new-message", {
      message: systemMessage,
      conversation: formatted,
      unreadCounts: formatted.unreadCounts ?? {},
    });
  }
  return formatted;
};

export const createConversation = async (req, res) => {
  const { type, name, memberIds } = req.body ?? {};
  const userId = req.user._id;

  if (
    !type ||
    (type === "group" && (typeof name !== "string" || !name.trim())) ||
    !Array.isArray(memberIds) ||
    memberIds.length === 0
  ) {
    return res
      .status(400)
      .json({ message: "Tên nhóm và danh sách thành viên là bắt buộc" });
  }

  if (type !== "direct" && type !== "group") {
    return res
      .status(400)
      .json({ message: "Conversation type không hợp lệ" });
  }

  const uniqueMemberIds = [...new Set(memberIds.map(String))];

  if (type === "direct" && uniqueMemberIds.length !== 1) {
    return res.status(400).json({
      message: "Cuộc trò chuyện trực tiếp phải có đúng 1 người nhận",
    });
  }

  if (type === "group") {
    if (name.trim().length > MAX_GROUP_NAME_LENGTH) {
      return res.status(400).json({
        message: `Tên nhóm không được vượt quá ${MAX_GROUP_NAME_LENGTH} ký tự`,
      });
    }
    if (uniqueMemberIds.length + 1 > MAX_GROUP_MEMBERS) {
      return res.status(400).json({
        message: `Nhóm tối đa ${MAX_GROUP_MEMBERS} thành viên`,
      });
    }
  }

  const trimmedGroupName = type === "group" ? name.trim() : "";

  const conversation =
    type === "direct"
      ? await findOrCreateDirectConversation(userId, uniqueMemberIds[0])
      : await Conversation.create({
          type: "group",
          participants: [{ userId }],
          group: { name: trimmedGroupName, createdBy: userId },
          lastMessageAt: new Date(),
        });

  const { formatted, participantIds } = await populateFormatAndEmit(conversation);
  refreshUserPresence(participantIds);

  let invitedCount = 0;
  if (type === "group") {
    const invites = await Promise.all(
      uniqueMemberIds.map((memberId) =>
        notifyUser({
          recipientId: memberId,
          actor: req.user,
          type: "group_invite",
          conversationId: conversation._id,
          preview: trimmedGroupName,
          status: "pending",
        }),
      ),
    );
    invitedCount = invites.filter(Boolean).length;
  }

  return res.status(201).json({ conversation: formatted, invitedCount });
};

export const getConversation = async (req, res) => {
  const userId = req.user._id;
  const conversations = await Conversation.find({
    "participants.userId": userId,
  })
    .sort({ lastMessageAt: -1, updatedAt: -1 })
    .populate(CONVO_POPULATE);

  const formatted = conversations.map(formatConversation);

  // Replace sidebar lastMessage if the viewer recalled that message for themselves
  const lastMsgIds = formatted
    .map((c) => c.lastMessage?._id)
    .filter(Boolean);
  if (lastMsgIds.length > 0) {
    const hiddenLast = await Message.find({
      _id: { $in: lastMsgIds },
      deletedFor: userId,
    })
      .select("_id conversationId")
      .lean();

    if (hiddenLast.length > 0) {
      const hiddenConvoIds = new Set(
        hiddenLast.map((m) => m.conversationId.toString()),
      );
      await Promise.all(
        formatted.map(async (c) => {
          if (!hiddenConvoIds.has(c._id.toString())) return;
          const fallback = await Message.findOne({
            conversationId: c._id,
            deletedFor: { $ne: userId },
          })
            .sort({ createdAt: -1, _id: -1 })
            .select("_id content senderId messageType createdAt recalledAt")
            .populate("senderId", "username fullName avatarUrl")
            .lean();
          c.lastMessage = fallback
            ? {
                _id: fallback._id,
                content: fallback.recalledAt
                  ? "Tin nhắn đã được thu hồi"
                  : fallback.content,
                senderId: fallback.senderId ?? null,
                messageType: fallback.messageType || "text",
                createdAt: fallback.createdAt,
              }
            : null;
        }),
      );
    }
  }

  return res.status(200).json({ conversations: formatted });
};

export const getMessages = async (req, res) => {
  const { conversationId } = req.params;
  const { limit = 50, cursor } = req.query;
  const userId = req.user._id;

  if (!isValidObjectIdString(conversationId)) {
    return res
      .status(400)
      .json({ message: "ID cuộc trò chuyện không hợp lệ" });
  }

  const conversation = await Conversation.findById(conversationId)
    .select("participants.userId")
    .lean();

  if (!conversation) {
    return res
      .status(404)
      .json({ message: "Không tìm thấy cuộc trò chuyện" });
  }

  const isMember = conversation.participants.some(
    (p) => p.userId.toString() === userId.toString(),
  );

  if (!isMember) {
    return res.status(403).json({
      message: "Bạn không có quyền xem tin nhắn của cuộc trò chuyện này",
    });
  }

  const parsedLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const query = { conversationId, deletedFor: { $ne: userId } };

  if (cursor) {
    const cursorFilter = parseCursorFilter(cursor);
    if (!cursorFilter) {
      return res.status(400).json({ message: "Cursor không hợp lệ" });
    }
    Object.assign(query, cursorFilter);
  }

  let messages = await Message.find(query)
    .select("-deletedFor")
    .sort({ createdAt: -1, _id: -1 })
    .limit(parsedLimit + 1)
    .lean();

  let nextCursor = null;
  if (messages.length > parsedLimit) {
    messages.pop();
    nextCursor = buildCursor(messages[messages.length - 1]);
  }

  messages = messages.reverse();

  return res.status(200).json({
    messages,
    nextCursor,
  });
};

export const markAsRead = async (req, res) => {
  const { conversationId } = req.params;
  const userId = req.user._id;
  const userIdStr = userId.toString();

  if (!isValidObjectIdString(conversationId)) {
    return res
      .status(400)
      .json({ message: "ID cuộc trò chuyện không hợp lệ" });
  }

  // Only mutate & emit socket event when unread count > 0 or user is not yet in seenBy
  const modified = await Conversation.findOneAndUpdate(
    {
      _id: conversationId,
      "participants.userId": userId,
      $or: [
        { seenBy: { $ne: userId } },
        { [`unreadCounts.${userIdStr}`]: { $gt: 0 } },
      ],
    },
    {
      $set: { [`unreadCounts.${userIdStr}`]: 0 },
      $addToSet: { seenBy: userId },
    },
    { new: true },
  )
    .select("_id participants unreadCounts seenBy")
    .populate("seenBy", "username fullName avatarUrl")
    .lean();

  if (modified) {
    const seenBy = (modified.seenBy ?? []).filter(Boolean);
    const participantIds = (modified.participants || []).map((p) =>
      p.userId.toString(),
    );
    if (participantIds.length > 0) {
      io.to(participantIds).emit("read-message", {
        conversationId: modified._id.toString(),
        seenBy,
        unreadCounts: modified.unreadCounts ?? {},
      });
    }

    return res.status(200).json({
      conversation: {
        _id: modified._id,
        unreadCounts: modified.unreadCounts ?? {},
        seenBy,
      },
    });
  }

  // Already marked as read (or conversation missing / unauthorized)
  const existing = await Conversation.findOne({
    _id: conversationId,
    "participants.userId": userId,
  })
    .select("_id unreadCounts seenBy")
    .populate("seenBy", "username fullName avatarUrl")
    .lean();

  if (!existing) {
    return res.status(404).json({
      message: "Không tìm thấy cuộc trò chuyện hoặc bạn không có quyền",
    });
  }

  return res.status(200).json({
    conversation: {
      _id: existing._id,
      unreadCounts: existing.unreadCounts ?? {},
      seenBy: (existing.seenBy ?? []).filter(Boolean),
    },
  });
};

export const addGroupMembers = async (req, res) => {
  const { conversationId } = req.params;
  const { memberIds } = req.body ?? {};
  const userId = req.user._id;

  if (!isValidObjectIdString(conversationId)) {
    return res
      .status(400)
      .json({ message: "ID cuộc trò chuyện không hợp lệ" });
  }

  if (!Array.isArray(memberIds) || memberIds.length === 0) {
    return res
      .status(400)
      .json({ message: "Danh sách thành viên là bắt buộc" });
  }

  const conversation = await Conversation.findById(conversationId).populate(
    CONVO_POPULATE,
  );

  if (!conversation || conversation.type !== "group") {
    return res
      .status(404)
      .json({ message: "Không tìm thấy nhóm trò chuyện" });
  }

  const existingIds = new Set(
    conversation.participants.map((p) => (p.userId?._id ?? p.userId).toString()),
  );

  if (!existingIds.has(userId.toString())) {
    return res.status(403).json({
      message: "Bạn không có quyền thêm thành viên vào nhóm này",
    });
  }

  const newIds = [...new Set(memberIds.map(String))].filter(
    (id) => !existingIds.has(id),
  );

  if (newIds.length === 0) {
    return res
      .status(400)
      .json({ message: "Các thành viên đã có trong nhóm" });
  }

  if (existingIds.size + newIds.length > MAX_GROUP_MEMBERS) {
    return res.status(400).json({
      message: `Nhóm tối đa ${MAX_GROUP_MEMBERS} thành viên`,
    });
  }

  const invites = await Promise.all(
    newIds.map((memberId) =>
      notifyUser({
        recipientId: memberId,
        actor: req.user,
        type: "group_invite",
        conversationId: conversation._id,
        preview: conversation.group?.name || "",
        status: "pending",
      }),
    ),
  );
  const invitedCount = invites.filter(Boolean).length;

  if (invitedCount === 0) {
    return res.status(409).json({
      message: "Đã gửi lời mời vào nhóm cho các thành viên này trước đó",
    });
  }

  return res.status(200).json({
    conversation: formatConversation(conversation),
    invitedCount,
  });
};

export const removeGroupMember = async (req, res) => {
  const { conversationId, memberId } = req.params;
  const userId = req.user._id.toString();

  if (
    !isValidObjectIdString(conversationId) ||
    !isValidObjectIdString(memberId)
  ) {
    return res.status(400).json({ message: "ID không hợp lệ" });
  }

  const conversation = await Conversation.findById(conversationId)
    .select("type group.name group.createdBy participants.userId")
    .lean();

  if (!conversation || conversation.type !== "group") {
    return res
      .status(404)
      .json({ message: "Không tìm thấy nhóm trò chuyện" });
  }

  const isMember = conversation.participants.some(
    (p) => p.userId.toString() === userId,
  );
  const isTargetInGroup = conversation.participants.some(
    (p) => p.userId.toString() === memberId,
  );

  if (!isMember) {
    return res
      .status(403)
      .json({ message: "Bạn không thuộc nhóm trò chuyện này" });
  }

  if (!isTargetInGroup) {
    return res
      .status(404)
      .json({ message: "Thành viên không thuộc nhóm này" });
  }

  const isCreator = conversation.group?.createdBy?.toString() === userId;
  const isSelf = memberId === userId;

  if (!isCreator && !isSelf) {
    return res
      .status(403)
      .json({ message: "Chỉ trưởng nhóm mới có quyền xóa thành viên khác" });
  }

  const memberObjectId = new mongoose.Types.ObjectId(memberId);

  // Atomic pull/unset avoids lost updates under concurrent member changes
  const updated = await Conversation.findOneAndUpdate(
    {
      _id: conversationId,
      type: "group",
      "participants.userId": memberObjectId,
    },
    {
      $pull: {
        participants: { userId: memberObjectId },
        seenBy: memberObjectId,
      },
      $unset: { [`unreadCounts.${memberId}`]: "" },
    },
    { new: true },
  ).lean();

  if (!updated) {
    return res
      .status(404)
      .json({ message: "Thành viên không thuộc nhóm này" });
  }

  if (updated.participants.length === 0) {
    const deleted = await Conversation.deleteOne({
      _id: conversationId,
      participants: { $size: 0 },
    });
    if (deleted.deletedCount > 0) {
      const messagesWithMedia = await Message.find({
        conversationId,
        "media.0": { $exists: true },
      })
        .select("media")
        .lean();
      const groupMedia = messagesWithMedia.flatMap((m) => m.media || []);

      await Promise.all([
        destroyCloudinaryMedia(groupMedia),
        Message.deleteMany({ conversationId }),
        Notification.deleteMany({
          conversationId,
          type: "group_invite",
          status: "pending",
        }),
      ]);
    }
    io.to(memberId).emit("conversation-removed", { conversationId });
    return res.status(200).json({ conversation: null });
  }

  if (updated.group?.createdBy?.toString() === memberId) {
    await Conversation.updateOne(
      { _id: conversationId, "group.createdBy": memberObjectId },
      { $set: { "group.createdBy": updated.participants[0].userId } },
    );
  }

  const removedUser = await User.findById(memberId).select("fullName").lean();
  const removedName = removedUser?.fullName || "Thành viên";

  // Actor (req.user._id) is the sender of the system message, not the kicked member
  const formatted = await saveWithSystemMessage(
    conversationId,
    req.user._id,
    isSelf
      ? `${removedName} đã rời khỏi nhóm`
      : `${removedName} đã bị xóa khỏi nhóm`,
  );

  io.to(memberId).emit("conversation-removed", { conversationId });
  if (!isSelf) {
    notifyUser({
      recipientId: memberId,
      actor: req.user,
      type: "group_removed",
      conversationId,
      preview: conversation.group?.name || "",
    }).catch(() => {});
  }
  refreshUserPresence([
    memberId,
    ...updated.participants.map((p) => p.userId.toString()),
  ]);

  return res.status(200).json({ conversation: formatted });
};
