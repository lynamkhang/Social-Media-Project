import Conversation from "../models/Conversation.js";
import Message, { MESSAGE_REACTION_TYPES } from "../models/Message.js";
import {
  emitNewMessage,
  findOrCreateDirectConversation,
  updateConversationAfterCreateMessage,
} from "../utils/messageHelper.js";
import {
  isBlockedBetween,
  isFriend,
  isValidObjectIdString,
} from "../utils/friendHelper.js";
import {
  cleanupTempFiles,
  destroyCloudinaryMedia,
  uploadMediaFiles,
} from "../utils/mediaHelper.js";
import { io } from "../socket/index.js";

const VALID_MESSAGE_TYPES = ["text", "image", "video"];
const VALID_MESSAGE_REACTIONS = new Set(MESSAGE_REACTION_TYPES);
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
  files = [],
  clientMessageId,
  replyToId,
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

  const hasMediaUrls = mediaUrls.length > 0;
  const hasFiles = files.length > 0;
  const hasMedia = hasMediaUrls || hasFiles;

  if (
    hasMediaUrls &&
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

  let replyTo = null;
  if (replyToId !== undefined && replyToId !== null && replyToId !== "") {
    if (!isValidObjectIdString(replyToId)) {
      return { error: { status: 400, message: "ID tin nhắn trả lời không hợp lệ" } };
    }
    const target = await Message.findOne({
      _id: replyToId,
      conversationId: conversation._id,
      deletedFor: { $ne: senderId },
    })
      .select("senderId content messageType recalledAt")
      .populate("senderId", "fullName")
      .lean();
    if (!target) {
      return {
        error: { status: 404, message: "Tin nhắn được trả lời không tồn tại" },
      };
    }
    if (target.messageType === "system") {
      return {
        error: { status: 400, message: "Không thể trả lời tin nhắn hệ thống" },
      };
    }
    if (target.recalledAt) {
      return {
        error: { status: 400, message: "Không thể trả lời tin nhắn đã thu hồi" },
      };
    }
    replyTo = {
      messageId: target._id,
      senderId: target.senderId?._id ?? target.senderId,
      senderName: target.senderId?.fullName || "Thành viên",
      content: (target.content || "").slice(0, 200),
      messageType: target.messageType || "text",
    };
  }

  let uploadedMedia = [];
  let message;
  try {
    if (hasFiles) {
      uploadedMedia = await uploadMediaFiles(files, "social_media_messages");
    }

    const resolvedMediaUrls = hasFiles
      ? uploadedMedia.map((m) => m.url)
      : hasMediaUrls
        ? mediaUrls
        : [];
    const resolvedType = hasFiles
      ? uploadedMedia.some((m) => m.type === "video")
        ? "video"
        : "image"
      : messageType;

    message = await Message.create({
      conversationId: conversation._id,
      senderId,
      content: trimmedContent,
      messageType: resolvedType,
      mediaUrls: resolvedMediaUrls,
      media: uploadedMedia,
      ...(normalizedClientId ? { clientMessageId: normalizedClientId } : {}),
      ...(replyTo ? { replyTo } : {}),
    });
  } catch (error) {
    // Idempotency retry: return the already-created message instead of duplicating
    if (error?.code === 11000 && normalizedClientId) {
      if (uploadedMedia.length > 0) await destroyCloudinaryMedia(uploadedMedia);
      const existing = await Message.findOne({
        conversationId: conversation._id,
        senderId,
        clientMessageId: normalizedClientId,
      }).populate("senderId", "fullName avatarUrl username");
      if (existing) return { message: existing, deduplicated: true };
    }
    if (uploadedMedia.length > 0) await destroyCloudinaryMedia(uploadedMedia);
    throw error;
  } finally {
    if (hasFiles) await cleanupTempFiles(files);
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
    replyToId,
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
      (await isBlockedBetween(senderId, otherParticipant.userId)) ||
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
      files: req.files || [],
      clientMessageId,
      replyToId,
    });

  if (error) {
    return res.status(error.status).json({ message: error.message });
  }

  return res.status(deduplicated ? 200 : 201).json({ success: true, data: message });
};

export const sendGroupMessage = async (req, res) => {
  const { content, messageType, mediaUrls, clientMessageId, replyToId } =
    req.body ?? {};
  const senderId = req.user._id;
  const conversation = req.conversation;

  const { message, error, deduplicated } =
    await createMessageAndUpdateConversation({
      conversation,
      senderId,
      content,
      messageType,
      mediaUrls,
      files: req.files || [],
      clientMessageId,
      replyToId,
    });

  if (error) {
    return res.status(error.status).json({ message: error.message });
  }

  return res.status(deduplicated ? 200 : 201).json({ success: true, data: message });
};

export const reactMessage = async (req, res) => {
  const { messageId } = req.params;
  const userId = req.user._id;
  const reaction = req.body?.reaction;

  if (!isValidObjectIdString(messageId)) {
    return res.status(400).json({ message: "ID tin nhắn không hợp lệ" });
  }
  if (
    reaction !== null &&
    (typeof reaction !== "string" || !VALID_MESSAGE_REACTIONS.has(reaction))
  ) {
    return res.status(400).json({ message: "Loại cảm xúc không hợp lệ" });
  }

  const target = await Message.findById(messageId)
    .select("conversationId messageType recalledAt")
    .lean();
  if (!target) {
    return res.status(404).json({ message: "Không tìm thấy tin nhắn" });
  }
  if (target.messageType === "system") {
    return res
      .status(400)
      .json({ message: "Không thể thả cảm xúc tin nhắn hệ thống" });
  }
  if (target.recalledAt) {
    return res
      .status(400)
      .json({ message: "Không thể thả cảm xúc tin nhắn đã thu hồi" });
  }

  const conversation = await Conversation.findOne({
    _id: target.conversationId,
    "participants.userId": userId,
  })
    .select("participants.userId")
    .lean();
  if (!conversation) {
    return res
      .status(403)
      .json({ message: "Bạn không thuộc cuộc trò chuyện này" });
  }

  let updated;
  if (reaction === null) {
    updated = await Message.findByIdAndUpdate(
      messageId,
      { $pull: { reactions: { userId } } },
      { new: true },
    )
      .select("reactions")
      .lean();
  } else {
    updated = await Message.findOneAndUpdate(
      { _id: messageId, "reactions.userId": userId },
      { $set: { "reactions.$.type": reaction } },
      { new: true },
    )
      .select("reactions")
      .lean();

    if (!updated) {
      updated = await Message.findOneAndUpdate(
        { _id: messageId, "reactions.userId": { $ne: userId } },
        { $push: { reactions: { userId, type: reaction } } },
        { new: true },
      )
        .select("reactions")
        .lean();
    }

    if (!updated) {
      updated = await Message.findOneAndUpdate(
        { _id: messageId, "reactions.userId": userId },
        { $set: { "reactions.$.type": reaction } },
        { new: true },
      )
        .select("reactions")
        .lean();
    }
  }

  if (!updated) {
    return res.status(404).json({ message: "Không tìm thấy tin nhắn" });
  }

  const reactions = (updated.reactions || []).map((r) => ({
    userId: r.userId.toString(),
    type: r.type,
  }));
  const payload = {
    conversationId: target.conversationId.toString(),
    messageId,
    reactions,
  };

  const participantIds = (conversation.participants || []).map((p) =>
    p.userId.toString(),
  );
  if (participantIds.length > 0) {
    io.to(participantIds).emit("message-reacted", payload);
  }

  return res.status(200).json({ success: true, data: payload });
};

export const editMessage = async (req, res) => {
  const { messageId } = req.params;
  const userId = req.user._id;
  const rawContent = req.body?.content;

  if (!isValidObjectIdString(messageId)) {
    return res.status(400).json({ message: "ID tin nhắn không hợp lệ" });
  }
  if (typeof rawContent !== "string") {
    return res.status(400).json({ message: "Nội dung tin nhắn không hợp lệ" });
  }
  const trimmed = rawContent.trim();
  if (!trimmed) {
    return res.status(400).json({ message: "Tin nhắn không được để trống" });
  }
  if (trimmed.length > MAX_CONTENT_LENGTH) {
    return res.status(400).json({
      message: `Tin nhắn không được vượt quá ${MAX_CONTENT_LENGTH} ký tự`,
    });
  }

  const target = await Message.findById(messageId)
    .select("conversationId senderId messageType content media mediaUrls recalledAt editedAt")
    .lean();
  if (!target) {
    return res.status(404).json({ message: "Không tìm thấy tin nhắn" });
  }
  if (target.messageType === "system") {
    return res
      .status(400)
      .json({ message: "Không thể chỉnh sửa tin nhắn hệ thống" });
  }
  if (target.senderId.toString() !== userId.toString()) {
    return res
      .status(403)
      .json({ message: "Bạn không có quyền chỉnh sửa tin nhắn này" });
  }
  if (target.recalledAt) {
    return res
      .status(400)
      .json({ message: "Không thể chỉnh sửa tin nhắn đã thu hồi" });
  }

  const conversation = await Conversation.findOne({
    _id: target.conversationId,
    "participants.userId": userId,
  })
    .select("participants.userId lastMessage pinnedMessage")
    .lean();
  if (!conversation) {
    return res
      .status(403)
      .json({ message: "Bạn không thuộc cuộc trò chuyện này" });
  }

  const unchanged = trimmed === (target.content ?? "");
  const editedAt = unchanged ? target.editedAt ?? null : new Date();

  if (!unchanged) {
    const updated = await Message.findOneAndUpdate(
      { _id: messageId, senderId: userId, recalledAt: null },
      { $set: { content: trimmed, editedAt } },
      { new: true },
    )
      .select("_id")
      .lean();
    if (!updated) {
      return res
        .status(400)
        .json({ message: "Không thể chỉnh sửa tin nhắn đã thu hồi" });
    }

    const convoSet = {};
    if (conversation.lastMessage?._id?.toString() === messageId) {
      convoSet["lastMessage.content"] = trimmed;
    }
    if (conversation.pinnedMessage?.messageId?.toString() === messageId) {
      convoSet["pinnedMessage.content"] = trimmed.slice(0, 200);
    }
    if (Object.keys(convoSet).length > 0) {
      await Conversation.updateOne({ _id: conversation._id }, { $set: convoSet });
    }
  }

  const payload = {
    conversationId: target.conversationId.toString(),
    messageId,
    content: trimmed,
    editedAt,
  };

  if (!unchanged) {
    const participantIds = (conversation.participants || []).map((p) =>
      p.userId.toString(),
    );
    if (participantIds.length > 0) {
      io.to(participantIds).emit("message-updated", payload);
    }
  }

  return res.status(200).json({ success: true, data: payload });
};

export const recallMessage = async (req, res) => {
  const { messageId } = req.params;
  const userId = req.user._id;
  const scope = req.body?.scope;

  if (!isValidObjectIdString(messageId)) {
    return res.status(400).json({ message: "ID tin nhắn không hợp lệ" });
  }
  if (scope !== "me" && scope !== "everyone") {
    return res.status(400).json({ message: "Phạm vi thu hồi không hợp lệ" });
  }

  const target = await Message.findById(messageId)
    .select("conversationId senderId messageType media recalledAt")
    .lean();
  if (!target) {
    return res.status(404).json({ message: "Không tìm thấy tin nhắn" });
  }
  if (target.messageType === "system") {
    return res
      .status(400)
      .json({ message: "Không thể thu hồi tin nhắn hệ thống" });
  }

  const conversation = await Conversation.findOne({
    _id: target.conversationId,
    "participants.userId": userId,
  })
    .select("participants.userId lastMessage pinnedMessage")
    .lean();
  if (!conversation) {
    return res
      .status(403)
      .json({ message: "Bạn không thuộc cuộc trò chuyện này" });
  }

  const convoIdStr = target.conversationId.toString();

  if (scope === "me") {
    await Message.updateOne(
      { _id: messageId },
      { $addToSet: { deletedFor: userId } },
    );

    let nextLastMessage;
    if (conversation.lastMessage?._id?.toString() === messageId) {
      const fallback = await Message.findOne({
        conversationId: target.conversationId,
        deletedFor: { $ne: userId },
      })
        .sort({ createdAt: -1, _id: -1 })
        .select("_id content senderId messageType createdAt recalledAt")
        .populate("senderId", "username fullName avatarUrl")
        .lean();
      nextLastMessage = fallback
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
    }

    const payload = {
      scope: "me",
      conversationId: convoIdStr,
      messageId,
      ...(nextLastMessage !== undefined ? { nextLastMessage } : {}),
    };
    io.to(userId.toString()).emit("message-deleted-for-me", payload);
    return res.status(200).json({ success: true, data: payload });
  }

  // scope === "everyone": sender only
  if (target.senderId.toString() !== userId.toString()) {
    return res
      .status(403)
      .json({ message: "Chỉ người gửi mới có quyền thu hồi với mọi người" });
  }

  const recalledAt = target.recalledAt ?? new Date();
  if (!target.recalledAt) {
    await Message.updateOne(
      { _id: messageId, senderId: userId, recalledAt: null },
      {
        $set: {
          content: "",
          mediaUrls: [],
          media: [],
          reactions: [],
          replyTo: null,
          recalledAt,
        },
      },
    );

    const updates = [
      destroyCloudinaryMedia(target.media || []),
      Message.updateMany(
        { conversationId: target.conversationId, "replyTo.messageId": target._id },
        { $set: { "replyTo.content": "Tin nhắn đã được thu hồi" } },
      ),
    ];
    const convoSet = {};
    if (conversation.lastMessage?._id?.toString() === messageId) {
      convoSet["lastMessage.content"] = "Tin nhắn đã được thu hồi";
    }
    if (conversation.pinnedMessage?.messageId?.toString() === messageId) {
      convoSet.pinnedMessage = null;
    }
    if (Object.keys(convoSet).length > 0) {
      updates.push(
        Conversation.updateOne({ _id: conversation._id }, { $set: convoSet }),
      );
    }
    await Promise.all(updates);
  }

  const payload = {
    scope: "everyone",
    conversationId: convoIdStr,
    messageId,
    recalledAt,
  };
  const participantIds = (conversation.participants || []).map((p) =>
    p.userId.toString(),
  );
  if (participantIds.length > 0) {
    io.to(participantIds).emit("message-recalled", payload);
  }

  return res.status(200).json({ success: true, data: payload });
};

export const togglePinMessage = async (req, res) => {
  const { messageId } = req.params;
  const userId = req.user._id;
  const desired = req.body?.pinned;

  if (!isValidObjectIdString(messageId)) {
    return res.status(400).json({ message: "ID tin nhắn không hợp lệ" });
  }
  if (desired !== undefined && typeof desired !== "boolean") {
    return res.status(400).json({ message: "Trạng thái ghim không hợp lệ" });
  }

  const target = await Message.findOne({
    _id: messageId,
    deletedFor: { $ne: userId },
  })
    .select("conversationId senderId content messageType recalledAt")
    .populate("senderId", "fullName")
    .lean();
  if (!target) {
    return res.status(404).json({ message: "Không tìm thấy tin nhắn" });
  }
  if (target.messageType === "system") {
    return res
      .status(400)
      .json({ message: "Không thể ghim tin nhắn hệ thống" });
  }
  if (target.recalledAt) {
    return res
      .status(400)
      .json({ message: "Không thể ghim tin nhắn đã thu hồi" });
  }

  const conversation = await Conversation.findOne({
    _id: target.conversationId,
    "participants.userId": userId,
  })
    .select("participants.userId pinnedMessage")
    .lean();
  if (!conversation) {
    return res
      .status(403)
      .json({ message: "Bạn không thuộc cuộc trò chuyện này" });
  }

  const currentlyPinned =
    conversation.pinnedMessage?.messageId?.toString() === messageId;
  const nextPinned = typeof desired === "boolean" ? desired : !currentlyPinned;

  let nextPinnedMessage = conversation.pinnedMessage ?? null;
  if (nextPinned) {
    const preview =
      target.content ||
      (target.messageType === "video"
        ? "[Video]"
        : target.messageType === "image"
          ? "[Hình ảnh]"
          : "");
    nextPinnedMessage = {
      messageId: target._id,
      senderId: target.senderId?._id ?? target.senderId,
      senderName: target.senderId?.fullName || "Thành viên",
      content: preview.slice(0, 200),
      messageType: target.messageType || "text",
      pinnedBy: userId,
      pinnedAt: new Date(),
    };
  } else if (currentlyPinned) {
    nextPinnedMessage = null;
  }

  await Conversation.updateOne(
    { _id: conversation._id },
    { $set: { pinnedMessage: nextPinnedMessage } },
  );

  const payload = {
    conversationId: target.conversationId.toString(),
    pinnedMessage: nextPinnedMessage,
  };
  const participantIds = (conversation.participants || []).map((p) =>
    p.userId.toString(),
  );
  if (participantIds.length > 0) {
    io.to(participantIds).emit("message-pinned", payload);
  }

  return res.status(200).json({ success: true, data: payload });
};