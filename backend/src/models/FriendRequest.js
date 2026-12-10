import mongoose from "mongoose";

const friendRequestSchema = new mongoose.Schema(
  {
    from: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    to: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    message: {
      type: String,
      trim: true,
      maxlength: 300,
    },
    // Canonical sorted "minId_maxId" key prevents bidirectional A->B & B->A race duplicates
    pairKey: {
      type: String,
    },
  },
  {
    timestamps: true,
  }
);

friendRequestSchema.pre("validate", function (next) {
  if (this.from && this.to) {
    const a = this.from.toString();
    const b = this.to.toString();
    this.pairKey = a < b ? `${a}_${b}` : `${b}_${a}`;
  }
  next();
});

friendRequestSchema.index({ from: 1, to: 1 }, { unique: true });
friendRequestSchema.index(
  { pairKey: 1 },
  {
    unique: true,
    partialFilterExpression: { pairKey: { $type: "string" } },
  }
);
friendRequestSchema.index({ to: 1 });

const FriendRequest = mongoose.model("FriendRequest", friendRequestSchema);
export default FriendRequest;
