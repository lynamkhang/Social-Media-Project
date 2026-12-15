import Conversation from "../models/Conversation.js";
import {
  findNonFriendIds,
  getBlockedUserIdsBidirectional,
  isValidObjectIdString,
} from "../utils/friendHelper.js";

export const MAX_GROUP_MEMBERS = 100;

/**
 * Verify that EVERY target user is a friend of the current user.
 * Only direct-message routes should pass `allowExistingConversation: true`
 * (where sendDirectMessage verifies the real other participant itself).
 */
export const createCheckFriendship =
  ({ allowExistingConversation = false } = {}) =>
  async (req, res, next) => {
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
      if (allowExistingConversation && conversationId) return next();

      return res
        .status(400)
        .json({ message: "Cần cung cấp recipientId hoặc memberIds" });
    }

    if (targetIds.length > MAX_GROUP_MEMBERS) {
      return res.status(400).json({
        message: `Tối đa ${MAX_GROUP_MEMBERS} thành viên mỗi lần thao tác`,
      });
    }

    if (!targetIds.every(isValidObjectIdString)) {
      return res.status(400).json({ message: "ID người dùng không hợp lệ" });
    }

    if (targetIds.includes(me)) {
      return res
        .status(400)
        .json({ message: "Không thể tự thêm chính mình vào danh sách" });
    }

    const [notFriends, blockedIds] = await Promise.all([
      findNonFriendIds(me, targetIds),
      getBlockedUserIdsBidirectional(me),
    ]);
    const blockedSet = new Set(blockedIds);
    const blockedTargets = targetIds.filter((id) => blockedSet.has(id));

    if (blockedTargets.length > 0) {
      return res.status(403).json({
        message: "Không thể tương tác với người dùng đã bị chặn",
      });
    }

    if (notFriends.length > 0) {
      return res.status(403).json({
        message: "Bạn chỉ có thể trò chuyện hoặc thêm bạn bè vào nhóm",
        notFriends,
      });
    }

    return next();
  };

export const checkFriendship = createCheckFriendship();
export const checkDirectMessageFriendship = createCheckFriendship({
  allowExistingConversation: true,
});

export const checkGroupMembership = async (req, res, next) => {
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
};
