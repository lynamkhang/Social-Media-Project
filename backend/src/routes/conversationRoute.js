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

const router = express.Router();

router.post("/", checkFriendship, createConversation);
router.get("/", getConversation);
router.get("/:conversationId/messages", getMessages);
router.patch("/:conversationId/read", markAsRead);
router.post("/:conversationId/members", checkFriendship, addGroupMembers);
router.delete("/:conversationId/members/:memberId", removeGroupMember);

export default router;
