import { verifyUserFromToken } from "./authMiddleware.js";

export const socketAuthMiddleware = async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) {
      return next(new Error("Unauthorized - Token không tồn tại"));
    }

    const user = await verifyUserFromToken(token);
    if (!user) {
      return next(new Error("User không tồn tại"));
    }

    socket.user = user;
    return next();
  } catch (error) {
    if (error?.name !== "TokenExpiredError") {
      console.error("Lỗi khi verify JWT trong socketMiddleware", error);
    }
    return next(new Error("Unauthorized"));
  }
};
