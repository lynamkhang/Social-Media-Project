import mongoose from "mongoose";
import Friend from "../models/Friend.js";

// Accept only string ids so that objects such as { "$ne": null } can never
// reach a Mongo query as an operator.
export const isValidObjectIdString = (id) =>
  typeof id === "string" && mongoose.Types.ObjectId.isValid(id);

// Friend documents are stored with userA < userB (see models/Friend.js)
const toPair = (a, b) => (a < b ? [a, b] : [b, a]);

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
