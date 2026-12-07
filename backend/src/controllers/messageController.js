import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import {
  emitNewMessage,
  updateConversationAfterCreateMessage,
} from "../utils/messageHelper.js";
import { isFriend, isValidObjectIdString } from "../utils/friendHelper.js";
import { io } from "../socket/index.js";

const VALID_MESSAGE_TYPES = ["text", "image", "video"];
const MAX_MEDIA_URLS = 10;

const isAllowedMediaUrl = (url) => {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  return (
    typeof url === "string" &&
    Boolean(cloud) &&
    url.startsWith(`https://res.cloudinary.com/${cloud}/`)
  );
};

const createMessageAndUpdateConversation = async ({
  conversation,
  senderId,
  content,
  messageType = "text",
  mediaUrls = [],
}) => {
  const trimmedContent = typeof content === "string" ? content.trim() : "";

  if (mediaUrls !== undefined && !Array.isArray(mediaUrls)) {
    return { error: { status: 400, message: "mediaUrls phải là một mảng" } };
  }

  const hasMedia = mediaUrls.length > 0;

  if (hasMedia && (mediaUrls.length > MAX_MEDIA_URLS || !mediaUrls.every(isAllowedMediaUrl))) {
    return { error: { status: 400, message: "mediaUrls không hợp lệ" } };
  }

  if (!trimmedContent && !hasMedia) {
    return { error: { status: 400, message: "Tin nhắn không được để trống" } };
  }

  if (!VALID_MESSAGE_TYPES.includes(messageType)) {
    return { error: { status: 400, message: "Loại tin nhắn không hợp lệ" } };
  }

  const message = await Message.create({
    conversationId: conversation._id,
    senderId,
    content: trimmedContent,
    messageType,
    mediaUrls: hasMedia ? mediaUrls : [],
  });

  // Chạy song song 2 thao tác DB độc lập để giảm latency (atomic $inc cho unreadCounts)
  const [updatedConversation] = await Promise.all([
    updateConversationAfterCreateMessage(conversation, message, senderId),
    message.populate("senderId", "fullName avatarUrl username"),
  ]);

  emitNewMessage(io, updatedConversation, message);

  return { message };
};

export const sendDirectMessage = async (req, res) => {
  try {
    const { recipientId, content, conversationId, messageType, mediaUrls } =
      req.body;
    const senderId = req.user?._id;

    if (!senderId) {
      return res.status(401).json({ message: "Yêu cầu đăng nhập" });
    }

    let conversation;

    if (conversationId) {
      if (!mongoose.Types.ObjectId.isValid(conversationId)) {
        return res
          .status(400)
          .json({ message: "ID cuộc trò chuyện không hợp lệ" });
      }

      conversation = await Conversation.findById(conversationId);

      if (!conversation || conversation.type !== "direct") {
        return res
          .status(404)
          .json({ message: "Không tìm thấy cuộc trò chuyện" });
      }

      const isMember = conversation.participants.some(
        (p) => p.userId.toString() === senderId.toString()
      );

      if (!isMember) {
        return res.status(403).json({
          message: "Bạn không có quyền gửi tin nhắn trong cuộc trò chuyện này",
        });
      }

      // The friendship must be checked against the real other participant,
      // not against whatever recipientId the client sent.
      const otherParticipant = conversation.participants.find(
        (p) => p.userId.toString() !== senderId.toString()
      );

      if (
        !otherParticipant ||
        !(await isFriend(senderId, otherParticipant.userId))
      ) {
        return res
          .status(403)
          .json({ message: "Bạn chưa kết bạn với người này" });
      }
    } else {
      if (!isValidObjectIdString(recipientId)) {
        return res
          .status(400)
          .json({ message: "ID người nhận không hợp lệ hoặc bị thiếu" });
      }

      if (recipientId.toString() === senderId.toString()) {
        return res
          .status(400)
          .json({ message: "Không thể tự gửi tin nhắn cho chính mình" });
      }

      conversation = await Conversation.findOne({
        type: "direct",
        "participants.userId": { $all: [senderId, recipientId] },
      });

      if (!conversation) {
        conversation = await Conversation.create({
          type: "direct",
          participants: [
            { userId: senderId, joinedAt: new Date() },
            { userId: recipientId, joinedAt: new Date() },
          ],
          lastMessageAt: new Date(),
          unreadCounts: new Map([
            [senderId.toString(), 0],
            [recipientId.toString(), 0],
          ]),
        });
      }
    }

    const { message, error } = await createMessageAndUpdateConversation({
      conversation,
      senderId,
      content,
      messageType,
      mediaUrls,
    });

    if (error) {
      return res.status(error.status).json({ message: error.message });
    }

    return res.status(201).json({ success: true, data: message });
  } catch (error) {
    console.error("Lỗi xảy ra khi gửi tin nhắn trực tiếp:", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const sendGroupMessage = async (req, res) => {
  try {
    const { content, messageType, mediaUrls } = req.body;
    const senderId = req.user._id;
    const conversation = req.conversation;

    const { message, error } = await createMessageAndUpdateConversation({
      conversation,
      senderId,
      content,
      messageType,
      mediaUrls,
    });

    if (error) {
      return res.status(error.status).json({ message: error.message });
    }

    return res.status(201).json({ success: true, data: message });
  } catch (error) {
    console.error("Lỗi xảy ra khi gửi tin nhắn nhóm:", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};