import Conversation from "../models/Conversation.js";
import {
  findNonFriendIds,
  isValidObjectIdString,
} from "../utils/friendHelper.js";

/**
 * Verify that EVERY user the controller is going to use is a friend of the
 * current user. Both `recipientId` and `memberIds` are checked together so a
 * valid `recipientId` can no longer be used to smuggle strangers in `memberIds`.
 */
export const checkFriendship = async (req, res, next) => {
  try {
    const me = req.user._id.toString();
    const { recipientId, memberIds, conversationId } = req.body ?? {};

    if (memberIds !== undefined && !Array.isArray(memberIds)) {
      return res.status(400).json({ message: "memberIds phải là một mảng" });
    }

    const targetIds = [
      ...(recipientId !== undefined && recipientId !== null
        ? [recipientId]
        : []),
      ...(memberIds ?? []),
    ];

    if (targetIds.length === 0) {
      // Sending into an existing direct conversation: sendDirectMessage
      // verifies the friendship with the other participant itself.
      if (conversationId) return next();

      return res
        .status(400)
        .json({ message: "Cần cung cấp recipientId hoặc memberIds" });
    }

    if (!targetIds.every(isValidObjectIdString)) {
      return res.status(400).json({ message: "ID người dùng không hợp lệ" });
    }

    if (targetIds.includes(me)) {
      return res
        .status(400)
        .json({ message: "Không thể tự thêm chính mình vào danh sách" });
    }

    const notFriends = await findNonFriendIds(me, targetIds);

    if (notFriends.length > 0) {
      return res.status(403).json({
        message: "Bạn chỉ có thể trò chuyện hoặc thêm bạn bè vào nhóm",
        notFriends,
      });
    }

    return next();
  } catch (error) {
    console.error("Lỗi xảy ra khi checkFriendship", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const checkGroupMembership = async (req, res, next) => {
  try {
    const { conversationId } = req.body ?? {};
    const userId = req.user._id;

    if (!isValidObjectIdString(conversationId)) {
      return res
        .status(400)
        .json({ message: "ID cuộc trò chuyện không hợp lệ" });
    }

    const conversation = await Conversation.findById(conversationId);

    if (!conversation || conversation.type !== "group") {
      return res
        .status(404)
        .json({ message: "Không tìm thấy cuộc trò chuyện" });
    }

    const isMember = conversation.participants.some(
      (p) => p.userId.toString() === userId.toString(),
    );

    if (!isMember) {
      return res.status(403).json({ message: "Bạn không thuộc group này." });
    }

    req.conversation = conversation;

    return next();
  } catch (error) {
    console.error("Lỗi checkGroupMembership:", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
