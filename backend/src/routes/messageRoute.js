import express from "express";
import {
  sendDirectMessage,
  sendGroupMessage,
} from "../controllers/messageController.js";
import {
  checkDirectMessageFriendship,
  checkGroupMembership,
} from "../middlewares/friendMiddleware.js";
import { createRateLimit } from "../middlewares/rateLimit.js";

const router = express.Router();
const messageRateLimit = createRateLimit(120, 60 * 1000);

router.post(
  "/direct",
  messageRateLimit,
  checkDirectMessageFriendship,
  sendDirectMessage,
);
router.post("/group", messageRateLimit, checkGroupMembership, sendGroupMessage);

export default router;
