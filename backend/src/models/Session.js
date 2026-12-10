import crypto from "crypto";
import mongoose from "mongoose";

const sessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    familyId: {
      type: String,
      required: true,
      default: () => crypto.randomUUID(),
      index: true,
    },
    refreshToken: {
      type: String,
      required: true,
      unique: true,
    },
    previousRefreshToken: {
      type: String,
      default: null,
      index: true,
    },
    previousTokenExpiresAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

// Delete when expired
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("Session", sessionSchema);