import express from "express";
import {
  authMe,
  blockUser,
  deleteAccount,
  getBlockedUsers,
  getUserProfile,
  removeAvatar,
  removeCover,
  searchUsers,
  unblockUser,
  updateAvatar,
  updateCover,
  updateProfile,
} from "../controllers/userController.js";
import upload, { cleanupOnFinish } from "../middlewares/multer.js";
import { createRateLimit } from "../middlewares/rateLimit.js";

const router = express.Router();
const profileMutationRateLimit = createRateLimit(30, 15 * 60 * 1000);
const imageUploadRateLimit = createRateLimit(15, 15 * 60 * 1000);
const deleteAccountRateLimit = createRateLimit(5, 15 * 60 * 1000);

router.get("/me", authMe);
router.patch("/me", profileMutationRateLimit, updateProfile);
router.delete("/me", deleteAccountRateLimit, deleteAccount);
router.patch(
  "/me/avatar",
  imageUploadRateLimit,
  upload.single("avatar"),
  cleanupOnFinish,
  updateAvatar,
);
router.delete("/me/avatar", profileMutationRateLimit, removeAvatar);
router.patch(
  "/me/cover",
  imageUploadRateLimit,
  upload.single("cover"),
  cleanupOnFinish,
  updateCover,
);
router.delete("/me/cover", profileMutationRateLimit, removeCover);

router.get("/search", searchUsers);
router.get("/blocks", getBlockedUsers);
router.post("/blocks/:targetUserId", profileMutationRateLimit, blockUser);
router.delete("/blocks/:targetUserId", profileMutationRateLimit, unblockUser);

router.get("/profile/:identifier", getUserProfile);

export default router;
