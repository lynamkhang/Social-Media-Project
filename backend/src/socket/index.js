import { Server } from "socket.io";
import http from "http";
import express from "express";
import { verifyUserFromToken } from "../middlewares/authMiddleware.js";
import Conversation from "../models/Conversation.js";
import {
  getBlockedUserIdsBidirectional,
  getFriendIds,
} from "../utils/friendHelper.js";

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL,
    credentials: true,
  },
});

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error("Unauthorized - Token không tồn tại"));
    const user = await verifyUserFromToken(token);
    if (!user) return next(new Error("User không tồn tại"));
    socket.user = user;
    return next();
  } catch (error) {
    if (error?.name !== "TokenExpiredError") {
      console.error("Lỗi khi verify JWT trong socketMiddleware", error);
    }
    return next(new Error("Unauthorized"));
  }
});

// userId -> Set<socketId> so closing one tab keeps other tabs online
const onlineUsers = new Map();
// userId -> Set<contactUserId> (friends + conversation peers) for scoped presence broadcasts
const onlineContactsCache = new Map();

const getVisibleContactIds = async (userId) => {
  const [friendIds, conversations, blockedIds] = await Promise.all([
    getFriendIds(userId),
    Conversation.find({ "participants.userId": userId })
      .select("participants.userId")
      .lean(),
    getBlockedUserIdsBidirectional(userId),
  ]);

  const blockedSet = new Set(blockedIds);
  const contacts = new Set(friendIds);
  for (const convo of conversations) {
    for (const p of convo.participants || []) {
      const id = p.userId?.toString();
      if (id && id !== userId) contacts.add(id);
    }
  }
  for (const bid of blockedSet) contacts.delete(bid);
  contacts.delete(userId);
  return contacts;
};

const getOnlineListFor = (userId) => {
  const contacts = onlineContactsCache.get(userId);
  if (!contacts) return [];
  const online = [];
  for (const cid of contacts) {
    if (onlineUsers.has(cid)) online.push(cid);
  }
  return online;
};

export const refreshUserPresence = async (userIds) => {
  const uniqueIds = [...new Set(userIds.map(String))];
  await Promise.all(
    uniqueIds.map(async (uid) => {
      if (!onlineUsers.has(uid)) return;
      try {
        const contacts = await getVisibleContactIds(uid);
        if (!onlineUsers.has(uid)) return;
        onlineContactsCache.set(uid, contacts);
        io.to(uid).emit("online-users", getOnlineListFor(uid));
      } catch {
        // Presence refresh is best-effort
      }
    }),
  );
};

export const disconnectUserSockets = (userId) => {
  io.in(userId.toString()).disconnectSockets(true);
};

io.on("connection", (socket) => {
  const userId = socket.user._id.toString();

  // Personal room lets any controller emit to participants without syncing conversation rooms
  socket.join(userId);

  const wasOffline = !onlineUsers.has(userId);
  if (wasOffline) {
    onlineUsers.set(userId, new Set());
  }
  onlineUsers.get(userId).add(socket.id);

  if (wasOffline) {
    getVisibleContactIds(userId)
      .then((contacts) => {
        if (!onlineUsers.has(userId)) return;
        onlineContactsCache.set(userId, contacts);
        io.to(userId).emit("online-users", getOnlineListFor(userId));

        for (const cid of contacts) {
          if (!onlineUsers.has(cid)) continue;
          const peerContacts = onlineContactsCache.get(cid);
          if (peerContacts) peerContacts.add(userId);
          io.to(cid).emit("online-users", getOnlineListFor(cid));
        }
      })
      .catch(() => {});
  } else if (onlineContactsCache.has(userId)) {
    socket.emit("online-users", getOnlineListFor(userId));
  }

  socket.on("disconnect", () => {
    const sockets = onlineUsers.get(userId);
    if (!sockets) return;
    sockets.delete(socket.id);
    if (sockets.size === 0) {
      onlineUsers.delete(userId);
      const contacts = onlineContactsCache.get(userId);
      onlineContactsCache.delete(userId);
      if (contacts) {
        for (const cid of contacts) {
          if (!onlineUsers.has(cid)) continue;
          io.to(cid).emit("online-users", getOnlineListFor(cid));
        }
      }
    }
  });
});

export { io, app, server };
