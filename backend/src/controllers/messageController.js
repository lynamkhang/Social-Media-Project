import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import {
  emitNewMessage,
  findOrCreateDirectConversation,
  updateConversationAfterCreateMessage,
} from "../utils/messageHelper.js";
import { isFriend, isValidObjectIdString } from "../utils/friendHelper.js";
import { io } from "../socket/index.js";

const VALID_MESSAGE_TYPES = ["text", "image", "video"];
const MAX_MEDIA_URLS = 10;
const MAX_CONTENT_LENGTH = 5000;
const MAX_CLIENT_MESSAGE_ID_LENGTH = 100;

const isAllowedMediaUrl = (url) => {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  if (typeof url !== "string" || !cloud || url.length > 2048) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "res.cloudinary.com" &&
      parsed.pathname.startsWith(`/${cloud}/`) &&
      !parsed.pathname.includes("..")
    );
  } catch {
    return false;
  }
};

const createMessageAndUpdateConversation = async ({
  conversation,
  senderId,
  content,
  messageType = "text",
  mediaUrls = [],
  clientMessageId,
}) => {
  if (content !== undefined && content !== null && typeof content !== "string") {
    return { error: { status: 400, message: "Nội dung tin nhắn không hợp lệ" } };
  }

  const trimmedContent = typeof content === "string" ? content.trim() : "";

  if (trimmedContent.length > MAX_CONTENT_LENGTH) {
    return {
      error: {
        status: 400,
        message: `Tin nhắn không được vượt quá ${MAX_CONTENT_LENGTH} ký tự`,
      },
    };
  }

  if (mediaUrls !== undefined && !Array.isArray(mediaUrls)) {
    return { error: { status: 400, message: "mediaUrls phải là một mảng" } };
  }

  const hasMedia = mediaUrls.length > 0;

  if (
    hasMedia &&
    (mediaUrls.length > MAX_MEDIA_URLS || !mediaUrls.every(isAllowedMediaUrl))
  ) {
    return { error: { status: 400, message: "mediaUrls không hợp lệ" } };
  }

  if (!trimmedContent && !hasMedia) {
    return { error: { status: 400, message: "Tin nhắn không được để trống" } };
  }

  if (!VALID_MESSAGE_TYPES.includes(messageType)) {
    return { error: { status: 400, message: "Loại tin nhắn không hợp lệ" } };
  }

  let normalizedClientId;
  if (clientMessageId !== undefined && clientMessageId !== null && clientMessageId !== "") {
    if (
      typeof clientMessageId !== "string" ||
      clientMessageId.trim().length > MAX_CLIENT_MESSAGE_ID_LENGTH
    ) {
      return { error: { status: 400, message: "clientMessageId không hợp lệ" } };
    }
    normalizedClientId = clientMessageId.trim();
  }

  let message;
  try {
    message = await Message.create({
      conversationId: conversation._id,
      senderId,
      content: trimmedContent,
      messageType,
      mediaUrls: hasMedia ? mediaUrls : [],
      ...(normalizedClientId ? { clientMessageId: normalizedClientId } : {}),
    });
  } catch (error) {
    // Idempotency retry: return the already-created message instead of duplicating
    if (error?.code === 11000 && normalizedClientId) {
      const existing = await Message.findOne({
        conversationId: conversation._id,
        senderId,
        clientMessageId: normalizedClientId,
      }).populate("senderId", "fullName avatarUrl username");
      if (existing) return { message: existing, deduplicated: true };
    }
    throw error;
  }

  const [updatedConversation] = await Promise.all([
    updateConversationAfterCreateMessage(conversation, message, senderId),
    message.populate("senderId", "fullName avatarUrl username"),
  ]);

  emitNewMessage(io, updatedConversation, message);

  return { message };
};

export const sendDirectMessage = async (req, res) => {
  const {
    recipientId,
    content,
    conversationId,
    messageType,
    mediaUrls,
    clientMessageId,
  } = req.body ?? {};
  const senderId = req.user._id;

  let conversation;

  if (conversationId) {
    if (!isValidObjectIdString(conversationId)) {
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
      (p) => p.userId.toString() === senderId.toString(),
    );

    if (!isMember) {
      return res.status(403).json({
        message: "Bạn không có quyền gửi tin nhắn trong cuộc trò chuyện này",
      });
    }

    // Verify friendship against the real other participant, not client-supplied recipientId
    const otherParticipant = conversation.participants.find(
      (p) => p.userId.toString() !== senderId.toString(),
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

    if (recipientId === senderId.toString()) {
      return res
        .status(400)
        .json({ message: "Không thể tự gửi tin nhắn cho chính mình" });
    }

    conversation = await findOrCreateDirectConversation(senderId, recipientId);
  }

  const { message, error, deduplicated } =
    await createMessageAndUpdateConversation({
      conversation,
      senderId,
      content,
      messageType,
      mediaUrls,
      clientMessageId,
    });

  if (error) {
    return res.status(error.status).json({ message: error.message });
  }

  return res.status(deduplicated ? 200 : 201).json({ success: true, data: message });
};

export const sendGroupMessage = async (req, res) => {
  const { content, messageType, mediaUrls, clientMessageId } = req.body ?? {};
  const senderId = req.user._id;
  const conversation = req.conversation;

  const { message, error, deduplicated } =
    await createMessageAndUpdateConversation({
      conversation,
      senderId,
      content,
      messageType,
      mediaUrls,
      clientMessageId,
    });

  if (error) {
    return res.status(error.status).json({ message: error.message });
  }

  return res.status(deduplicated ? 200 : 201).json({ success: true, data: message });
};