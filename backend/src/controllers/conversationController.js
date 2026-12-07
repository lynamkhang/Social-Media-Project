import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import { io } from "../socket/index.js";

export const createConversation = async (req, res) => {
  try {
    const { type, name, memberIds } = req.body;
    const userId = req.user._id;

    if (
      !type ||
      (type === "group" && !name) ||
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
        group: { name, createdBy: userId },
        lastMessageAt: new Date(),
      });

      await conversation.save();
    }

    if (!conversation) {
      return res
        .status(400)
        .json({ message: "Conversation type không hợp lệ" });
    }

    await conversation.populate([
      { path: "participants.userId", select: "username fullName avatarUrl" },
      {
        path: "seenBy",
        select: "username fullName avatarUrl",
      },
      {
        path: "lastMessage.senderId",
        select: "username fullName avatarUrl",
      },
    ]);

    return res.status(201).json({ conversation });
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
      .populate({
        path: "participants.userId",
        select: "username fullName avatarUrl",
      })
      .populate({
        path: "lastMessage.senderId",
        select: "username fullName avatarUrl",
      })
      .populate({
        path: "seenBy",
        select: "username fullName avatarUrl",
      });

    const formatted = conversations.map((convo) => {
      const participants = (convo.participants || []).map((p) => ({
        _id: p.userId?._id,
        username: p.userId?.username,
        fullName: p.userId?.fullName,
        avatarUrl: p.userId?.avatarUrl ?? null,
        joinedAt: p.joinedAt,
      }));

      return {
        ...convo.toObject(),
        unreadCounts: convo.unreadCounts || {},
        participants,
      };
    });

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
