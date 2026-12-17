import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      minlength: 3,
      maxlength: 30,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    bio: {
      type: String,
      maxlength: 500,
    },
    avatarUrl: {
      type: String, //CDN link
    },
    avatarId: {
      type: String, // Cloudinary public_id
    },
    coverPhotoUrl: {
      type: String,
    },
    coverPhotoId: {
      type: String,
    },
    dateOfBirth: Date,
    gender: String,
    interests: [String],
    location: {
      city: String,
      country: String,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    isPrivate: {
      type: Boolean,
      default: false,
    },
    followersCount: {
      type: Number,
      default: 0,
    },
    followingCount: {
      type: Number,
      default: 0,
    },
    role: {
      type: String,
      enum: ["student", "lecturer"],
      default: "student",
    },
    scheduleVisibility: {
      type: String,
      enum: ["friends_summary", "friends_full", "private"],
      default: "friends_summary",
    },
  },
  {
    timestamps: true,
  }
);

userSchema.index({ fullName: 1 });
userSchema.index({ createdAt: -1, _id: -1 });

const User = mongoose.model("User", userSchema);
export default User;
