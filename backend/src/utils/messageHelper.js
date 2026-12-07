import Conversation from "../models/Conversation.js";

export const updateConversationAfterCreateMessage = (
  conversation,
  message,
  senderId,
) => {
  const senderStr = senderId.toString();
  const incUnread = {};

  for (const p of conversation.participants) {
    const memberId = p.userId.toString();
    if (memberId !== senderStr) {
      incUnread[`unreadCounts.${memberId}`] = 1;
    }
  }

  const update = {
    $set: {
      seenBy: [senderId],
      lastMessageAt: message.createdAt,
      lastMessage: {
        _id: message._id,
        content: message.content,
        senderId,
        createdAt: message.createdAt,
      },
      [`unreadCounts.${senderStr}`]: 0,
    },
  };

  if (Object.keys(incUnread).length > 0) {
    update.$inc = incUnread;
  }

  return Conversation.updateOne({ _id: conversation._id }, update);
};
