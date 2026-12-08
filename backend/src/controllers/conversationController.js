import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import User from "../models/User.js";
import { io } from "../socket/index.js";

const CONVO_POPULATE = [
  { path: "participants.userId", select: "username fullName avatarUrl" },
  { path: "seenBy", select: "username fullName avatarUrl" },
  { path: "lastMessage.senderId", select: "username fullName avatarUrl" },
];

const formatConversation = (convo) => {
  const obj = convo.toObject({ flattenMaps: true });
  const participants = (convo.participants || []).map((p) => ({
    _id: p.userId?._id,
    username: p.userId?.username,
    fullName: p.userId?.fullName,
    avatarUrl: p.userId?.avatarUrl ?? null,
    joinedAt: p.joinedAt,
  }));

  return {
    ...obj,
    unreadCounts: obj.unreadCounts || {},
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

const saveWithSystemMessage = async (conversation, senderId, content) => {
  const systemMessage = await Message.create({
    conversationId: conversation._id,
    senderId,
    content,
    messageType: "system",
  });

  conversation.lastMessageAt = systemMessage.createdAt;
  conversation.lastMessage = {
    _id: systemMessage._id,
    content: systemMessage.content,
    senderId,
    messageType: "system",
    createdAt: systemMessage.createdAt,
  };

  await conversation.save();

  const { formatted, participantIds } = await populateFormatAndEmit(conversation);
  if (participantIds.length > 0) {
    io.to(participantIds).emit("new-message", {
      message: systemMessage,
      conversation: {
        _id: formatted._id,
        lastMessage: formatted.lastMessage,
        lastMessageAt: formatted.lastMessageAt,
        seenBy: formatted.seenBy ?? [],
      },
      unreadCounts: formatted.unreadCounts ?? {},
    });
  }
  return formatted;
};

export const createConversation = async (req, res) => {
  try {
    const { type, name, memberIds } = req.body;
    const userId = req.user._id;

    if (
      !type ||
      (type === "group" && (typeof name !== "string" || !name.trim())) ||
      !memberIds ||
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

    // checkFriendship has already validated every id; remove duplicates here
    const uniqueMemberIds = [...new Set(memberIds.map(String))];

    if (type === "direct" && uniqueMemberIds.length !== 1) {
      return res.status(400).json({
        message: "Cuộc trò chuyện trực tiếp phải có đúng 1 người nhận",
      });
    }

    let conversation;

    if (type === "direct") {
      const participantId = uniqueMemberIds[0];

      conversation = await Conversation.findOne({
        type: "direct",
        "participants.userId": { $all: [userId, participantId] },
      });

      if (!conversation) {
        conversation = new Conversation({
          type: "direct",
          participants: [{ userId }, { userId: participantId }],
          lastMessageAt: new Date(),
        });

        await conversation.save();
      }
    }

    if (type === "group") {
      conversation = new Conversation({
        type: "group",
        participants: [
          { userId },
          ...uniqueMemberIds.map((id) => ({ userId: id })),
        ],
        group: { name: name.trim(), createdBy: userId },
        lastMessageAt: new Date(),
      });

      await conversation.save();
    }

    if (!conversation) {
      return res
        .status(400)
        .json({ message: "Conversation type không hợp lệ" });
    }

    const { formatted } = await populateFormatAndEmit(conversation);

    return res.status(201).json({ conversation: formatted });
  } catch (error) {
    console.error("Lỗi khi tạo conversation", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const getConversation = async (req, res) => {
  try {
    const userId = req.user._id;
    const conversations = await Conversation.find({
      "participants.userId": userId,
    })
      .sort({ lastMessageAt: -1, updatedAt: -1 })
      .populate(CONVO_POPULATE);

    const formatted = conversations.map(formatConversation);

    return res.status(200).json({ conversations: formatted });
  } catch (error) {
    console.error("Lỗi khi lấy conversations", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const getMessages = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { limit = 50, cursor } = req.query;
    const userId = req.user._id;

    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res
        .status(400)
        .json({ message: "ID cuộc trò chuyện không hợp lệ" });
    }

    const conversation =
      await Conversation.findById(conversationId).select("participants");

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
    const query = { conversationId };

    if (cursor) {
      const cursorDate = new Date(cursor);
      if (Number.isNaN(cursorDate.getTime())) {
        return res.status(400).json({ message: "Cursor không hợp lệ" });
      }
      query.createdAt = { $lt: cursorDate };
    }

    let messages = await Message.find(query)
      .sort({ createdAt: -1 })
      .limit(parsedLimit + 1);

    let nextCursor = null;

    if (messages.length > parsedLimit) {
      const nextMessage = messages[messages.length - 1];
      nextCursor = nextMessage.createdAt.toISOString();
      messages.pop();
    }

    messages = messages.reverse();

    return res.status(200).json({
      messages,
      nextCursor,
    });
  } catch (error) {
    console.error("Lỗi xảy ra khi lấy messages", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const markAsRead = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user._id;

    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res
        .status(400)
        .json({ message: "ID cuộc trò chuyện không hợp lệ" });
    }

    const updated = await Conversation.findOneAndUpdate(
      { _id: conversationId, "participants.userId": userId },
      {
        $set: { [`unreadCounts.${userId.toString()}`]: 0 },
        $addToSet: { seenBy: userId },
      },
      { new: true },
    )
      .select("_id participants unreadCounts seenBy")
      .populate("seenBy", "username fullName avatarUrl")
      .lean();

    if (!updated) {
      return res.status(404).json({
        message: "Không tìm thấy cuộc trò chuyện hoặc bạn không có quyền",
      });
    }

    const participantIds = (updated.participants || []).map((p) =>
      p.userId.toString(),
    );
    if (participantIds.length > 0) {
      io.to(participantIds).emit("read-message", {
        conversationId: updated._id.toString(),
        seenBy: updated.seenBy ?? [],
        unreadCounts: updated.unreadCounts ?? {},
      });
    }

    return res.status(200).json({
      conversation: {
        _id: updated._id,
        unreadCounts: updated.unreadCounts ?? {},
        seenBy: updated.seenBy ?? [],
      },
    });
  } catch (error) {
    console.error("Lỗi khi đánh dấu đã đọc", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const addGroupMembers = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { memberIds } = req.body;
    const userId = req.user._id;

    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res
        .status(400)
        .json({ message: "ID cuộc trò chuyện không hợp lệ" });
    }

    const conversation = await Conversation.findById(conversationId);

    if (!conversation || conversation.type !== "group") {
      return res
        .status(404)
        .json({ message: "Không tìm thấy nhóm trò chuyện" });
    }

    const existingIds = new Set(
      conversation.participants.map((p) => p.userId.toString()),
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

    newIds.forEach((id) => conversation.participants.push({ userId: id }));

    const addedUsers = await User.find({ _id: { $in: newIds } })
      .select("fullName")
      .lean();
    const addedNames =
      addedUsers.map((u) => u.fullName).join(", ") || "thành viên mới";
    const formatted = await saveWithSystemMessage(
      conversation,
      userId,
      `${req.user.fullName} đã thêm ${addedNames} vào nhóm`,
    );

    return res.status(200).json({ conversation: formatted });
  } catch (error) {
    console.error("Lỗi khi thêm thành viên nhóm", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const removeGroupMember = async (req, res) => {
  try {
    const { conversationId, memberId } = req.params;
    const userId = req.user._id.toString();

    if (
      !mongoose.Types.ObjectId.isValid(conversationId) ||
      !mongoose.Types.ObjectId.isValid(memberId)
    ) {
      return res.status(400).json({ message: "ID không hợp lệ" });
    }

    const conversation = await Conversation.findById(conversationId);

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

    conversation.participants = conversation.participants.filter(
      (p) => p.userId.toString() !== memberId,
    );
    conversation.seenBy = conversation.seenBy.filter(
      (id) => id.toString() !== memberId,
    );
    conversation.unreadCounts?.delete(memberId);

    if (conversation.participants.length === 0) {
      await Conversation.findByIdAndDelete(conversationId);
      io.to(memberId).emit("conversation-removed", { conversationId });
      return res.status(200).json({ conversation: null });
    }

    if (conversation.group?.createdBy?.toString() === memberId) {
      conversation.group.createdBy = conversation.participants[0].userId;
    }

    const removedUser = await User.findById(memberId).select("fullName").lean();
    const removedName = removedUser?.fullName || "Thành viên";
    const formatted = await saveWithSystemMessage(
      conversation,
      memberId,
      isSelf
        ? `${removedName} đã rời khỏi nhóm`
        : `${removedName} đã bị xóa khỏi nhóm`,
    );
    io.to(memberId).emit("conversation-removed", { conversationId });

    return res.status(200).json({ conversation: formatted });
  } catch (error) {
    console.error("Lỗi khi xóa thành viên nhóm", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
