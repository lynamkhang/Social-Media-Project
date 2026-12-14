import express from "express";
import {
  sendDirectMessage,
  sendGroupMessage,
  reactMessage,
  editMessage,
  recallMessage,
} from "../controllers/messageController.js";
import {
  checkDirectMessageFriendship,
  checkGroupMembership,
} from "../middlewares/friendMiddleware.js";
import upload from "../middlewares/multer.js";
import { createRateLimit } from "../middlewares/rateLimit.js";
import { cleanupTempFiles } from "../utils/mediaHelper.js";

const router = express.Router();
const messageRateLimit = createRateLimit(120, 60 * 1000);

// Ensure temp files are cleaned up even if downstream auth/friendship middleware rejects
const cleanupOnFinish = (req, res, next) => {
  res.on("finish", () => {
    if (req.files?.length) void cleanupTempFiles(req.files);
  });
  next();
};

router.post(
  "/direct",
  messageRateLimit,
  upload.array("media", 4),
  cleanupOnFinish,
  checkDirectMessageFriendship,
  sendDirectMessage,
);
router.post(
  "/group",
  messageRateLimit,
  upload.array("media", 4),
  cleanupOnFinish,
  checkGroupMembership,
  sendGroupMessage,
);
router.post("/:messageId/react", messageRateLimit, reactMessage);
router.patch("/:messageId", messageRateLimit, editMessage);
router.post("/:messageId/recall", messageRateLimit, recallMessage);

export default router;
