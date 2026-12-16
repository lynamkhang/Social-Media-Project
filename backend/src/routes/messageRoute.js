import express from "express";
import {
  sendDirectMessage,
  sendGroupMessage,
  reactMessage,
  editMessage,
  recallMessage,
  togglePinMessage,
} from "../controllers/messageController.js";
import {
  checkDirectMessageFriendship,
  checkGroupMembership,
} from "../middlewares/friendMiddleware.js";
import upload, { cleanupOnFinish } from "../middlewares/multer.js";
import { createRateLimit } from "../middlewares/rateLimit.js";

const router = express.Router();
const messageRateLimit = createRateLimit(120, 60 * 1000);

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
router.post("/:messageId/pin", messageRateLimit, togglePinMessage);

export default router;
