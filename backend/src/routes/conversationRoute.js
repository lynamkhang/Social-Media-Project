import express from "express";
import {
  addGroupMembers,
  createConversation,
  getConversation,
  getMessages,
  markAsRead,
  removeGroupMember,
} from "../controllers/conversationController.js";
import { checkFriendship } from "../middlewares/friendMiddleware.js";
import { createRateLimit } from "../middlewares/rateLimit.js";

const router = express.Router();
const groupMutationRateLimit = createRateLimit(30, 15 * 60 * 1000);

router.post("/", groupMutationRateLimit, checkFriendship, createConversation);
router.get("/", getConversation);
router.get("/:conversationId/messages", getMessages);
router.patch("/:conversationId/read", markAsRead);
router.post(
  "/:conversationId/members",
  groupMutationRateLimit,
  checkFriendship,
  addGroupMembers,
);
router.delete("/:conversationId/members/:memberId", removeGroupMember);

export default router;
