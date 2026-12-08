import { Server } from "socket.io";
import http from "http";
import express from "express";
import { socketAuthMiddleware } from "../middlewares/socketMiddleware.js";

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL,
    credentials: true,
  },
});

io.use(socketAuthMiddleware);

// userId (string) -> Set<socketId> so closing one tab keeps other tabs online
const onlineUsers = new Map();

io.on("connection", (socket) => {
  const userId = socket.user._id.toString();

  // Personal room lets any controller emit to participants without syncing conversation rooms
  socket.join(userId);

  const wasOffline = !onlineUsers.has(userId);
  if (wasOffline) {
    onlineUsers.set(userId, new Set());
  }
  onlineUsers.get(userId).add(socket.id);

  const onlineIds = Array.from(onlineUsers.keys());
  if (wasOffline) {
    io.emit("online-users", onlineIds);
  } else {
    socket.emit("online-users", onlineIds);
  }

  socket.on("disconnect", () => {
    const sockets = onlineUsers.get(userId);
    if (!sockets) return;
    sockets.delete(socket.id);
    if (sockets.size === 0) {
      onlineUsers.delete(userId);
      io.emit("online-users", Array.from(onlineUsers.keys()));
    }
  });
});

export { io, app, server };
