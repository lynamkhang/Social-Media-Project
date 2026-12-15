import Friend from "../models/Friend.js";
import Block from "../models/Block.js";

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

// Strict 24-hex check: rejects Mongo operator objects AND 12-char strings
// that mongoose.Types.ObjectId.isValid() falsely accepts.
export const isValidObjectIdString = (id) =>
  typeof id === "string" && OBJECT_ID_RE.test(id);

// Canonical sorted pair: Friend documents always store userA < userB
export const toPair = (a, b) => {
  const sa = a.toString();
  const sb = b.toString();
  return sa < sb ? [sa, sb] : [sb, sa];
};

export const isBlockedBetween = async (userA, userB) => {
  if (!userA || !userB || userA.toString() === userB.toString()) return false;
  return Boolean(
    await Block.exists({
      $or: [
        { blockerId: userA, blockedId: userB },
        { blockerId: userB, blockedId: userA },
      ],
    }),
  );
};

export const getBlockedUserIdsBidirectional = async (userId) => {
  const me = userId.toString();
  const rows = await Block.find({
    $or: [{ blockerId: userId }, { blockedId: userId }],
  })
    .select("blockerId blockedId")
    .lean();
  const blocked = new Set();
  for (const row of rows) {
    const a = row.blockerId.toString();
    const b = row.blockedId.toString();
    blocked.add(a === me ? b : a);
  }
  return [...blocked];
};

export const getFriendIds = async (userId) => {
  const me = userId.toString();
  const friendships = await Friend.find({
    $or: [{ userA: userId }, { userB: userId }],
  })
    .select("userA userB")
    .lean();

  return friendships.map((f) =>
    f.userA.toString() === me ? f.userB.toString() : f.userA.toString(),
  );
};

/**
 * Return the ids in `otherIds` that are NOT friends with `userId`.
 * Uses a single query regardless of the number of ids.
 */
export const findNonFriendIds = async (userId, otherIds) => {
  const me = userId.toString();
  const ids = [...new Set(otherIds.map((id) => id.toString()))];

  if (ids.length === 0) return [];

  const pairs = ids.map((id) => {
    const [userA, userB] = toPair(me, id);
    return { userA, userB };
  });

  const friendships = await Friend.find({ $or: pairs })
    .select("userA userB")
    .lean();

  const friendIds = new Set(
    friendships.map((f) =>
      f.userA.toString() === me ? f.userB.toString() : f.userA.toString(),
    ),
  );

  return ids.filter((id) => !friendIds.has(id));
};

export const isFriend = async (userId, otherId) =>
  (await findNonFriendIds(userId, [otherId])).length === 0;
