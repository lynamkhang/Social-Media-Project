import User from "../models/User.js";
import { isFriend, isValidObjectIdString } from "../utils/friendHelper.js";

const pickPublicUser = (u) => ({
  _id: u._id,
  username: u.username,
  fullName: u.fullName,
  bio: u.bio,
  avatarUrl: u.avatarUrl,
  coverPhotoUrl: u.coverPhotoUrl,
  gender: u.gender,
  interests: u.interests,
  location: u.location,
  isVerified: u.isVerified,
  isPrivate: u.isPrivate,
  followersCount: u.followersCount,
  followingCount: u.followingCount,
  createdAt: u.createdAt,
});

export const authMe = (req, res) => res.status(200).json({ user: req.user });

export const getUserProfile = async (req, res) => {
  const { identifier } = req.params;
  const currentUserId = req.user._id;

  const normalized = identifier.toLowerCase();
  const query = isValidObjectIdString(identifier)
    ? { $or: [{ username: normalized }, { _id: identifier }] }
    : { username: normalized };

  const user = await User.findOne(query)
    .select("-passwordHash -avatarId -coverPhotoId -__v")
    .lean();

  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  const isOwnProfile = currentUserId.toString() === user._id.toString();
  const isFriendUser = isOwnProfile
    ? false
    : await isFriend(currentUserId, user._id);
  const canViewProfile = isOwnProfile || !user.isPrivate || isFriendUser;

  if (!canViewProfile) {
    return res.status(403).json({
      message: "This profile is private",
      user: {
        _id: user._id,
        username: user.username,
        fullName: user.fullName,
        avatarUrl: user.avatarUrl,
        isPrivate: user.isPrivate,
        followersCount: user.followersCount,
        followingCount: user.followingCount,
      },
      isFollowing: false,
      isOwnProfile: false,
    });
  }

  return res.status(200).json({
    user: isOwnProfile ? user : pickPublicUser(user),
    isFollowing: isFriendUser,
    isOwnProfile,
  });
};
