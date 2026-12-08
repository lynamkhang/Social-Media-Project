import { create } from "zustand";
import { io, type Socket } from "socket.io-client";
import { refreshAccessToken } from "@/lib/axios";
import { useAuthStore } from "./useAuthStore";
import { useChatStore } from "./useChatStore";
import { useFriendStore } from "./useFriendStore";
import type { SocketState } from "@/types/store";

const baseURL = import.meta.env.VITE_SOCKET_URL || window.location.origin;

export const useSocketStore = create<SocketState>((set, get) => ({
  socket: null,
  onlineUsers: [],
  connectSocket: () => {
    const accessToken = useAuthStore.getState().accessToken;
    const existingSocket = get().socket;

    if (!accessToken || existingSocket) return;

    const socket: Socket = io(baseURL, {
      auth: (cb) => cb({ token: useAuthStore.getState().accessToken }),
      transports: ["websocket"],
    });

    set({ socket });

    socket.on("connect_error", async (err) => {
      if (err.message !== "Unauthorized") return;
      try {
        await refreshAccessToken();
        if (get().socket === socket) socket.connect();
      } catch {
        useAuthStore.getState().clearState();
      }
    });

    socket.on("online-users", (userIds: string[]) => {
      set({ onlineUsers: userIds });
    });

    socket.on("new-message", (payload) => {
      useChatStore.getState().addMessage(payload);
    });

    socket.on("read-message", (payload) => {
      useChatStore.getState().updateConversationSeen(payload);
    });

    socket.on("conversation-updated", ({ conversation }) => {
      if (conversation) {
        useChatStore.getState().addConversation(conversation);
      }
    });

    socket.on("conversation-removed", ({ conversationId }) => {
      if (conversationId) {
        useChatStore.getState().removeConversation(conversationId);
      }
    });

    socket.on("friends-updated", () => {
      useFriendStore.getState().fetchFriends();
    });
  },
  disconnectSocket: () => {
    const socket = get().socket;
    if (socket) {
      socket.disconnect();
      set({ socket: null, onlineUsers: [] });
    }
  },
}));
