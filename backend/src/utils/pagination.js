import mongoose from "mongoose";
import { isValidObjectIdString } from "./friendHelper.js";

/**
 * Parse composite cursor "<ISO>|<ObjectId>" (or legacy plain "<ISO>").
 * Returns a Mongo filter object or null if invalid.
 */
export const parseCursorFilter = (cursor) => {
  if (typeof cursor !== "string" || !cursor.trim()) return null;

  const [dateStr, idStr] = cursor.split("|");
  const cursorDate = new Date(dateStr);
  if (Number.isNaN(cursorDate.getTime())) return null;

  if (idStr !== undefined) {
    if (!isValidObjectIdString(idStr)) return null;
    return {
      $or: [
        { createdAt: { $lt: cursorDate } },
        { createdAt: cursorDate, _id: { $lt: new mongoose.Types.ObjectId(idStr) } },
      ],
    };
  }

  return { createdAt: { $lt: cursorDate } };
};

export const buildCursor = (doc) =>
  `${doc.createdAt.toISOString()}|${doc._id.toString()}`;

export const escapeRegex = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
