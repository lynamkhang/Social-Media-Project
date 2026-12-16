import { create } from "zustand";
import { io, type Socket } from "socket.io-client";
import { refreshAccessToken } from "@/lib/axios";
import { useAuthStore } from "./useAuthStore";
import { useChatStore } from "./useChatStore";
import { useFriendStore } from "./useFriendStore";
import { useNotificationStore } from "./useNotificationStore";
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

    socket.io.on("reconnect", () => {
      const chat = useChatStore.getState();
      void chat.fetchConversations();
      if (chat.activeConversationId && !chat.activeConversationId.startsWith("draft-")) {
        void chat.syncActiveMessages(chat.activeConversationId);
      }
      void useNotificationStore.getState().fetchNotifications();
      void useFriendStore.getState().fetchFriends();
      void useFriendStore.getState().fetchRequests();
    });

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

    socket.on("message-reacted", (payload) => {
      if (payload?.conversationId && payload?.messageId) {
        useChatStore.getState().updateMessageReactions(payload);
      }
    });

    socket.on("message-updated", (payload) => {
      if (payload?.conversationId && payload?.messageId) {
        useChatStore.getState().applyMessageEdited(payload);
      }
    });

    socket.on("message-recalled", (payload) => {
      if (payload?.conversationId && payload?.messageId) {
        useChatStore.getState().applyMessageRecalled(payload);
      }
    });

    socket.on("message-deleted-for-me", (payload) => {
      if (payload?.conversationId && payload?.messageId) {
        useChatStore.getState().applyMessageDeletedForMe(payload);
      }
    });

    socket.on("message-pinned", (payload) => {
      if (payload?.conversationId) {
        useChatStore.getState().applyMessagePinned(payload);
      }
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
      useFriendStore.getState().fetchRequests();
    });

    socket.on("friend-request-received", ({ request }) => {
      if (request) {
        useFriendStore.getState().receiveRequest(request);
      }
    });

    socket.on("friend-request-declined", ({ requestId }) => {
      if (requestId) {
        useFriendStore.getState().removeRequest(requestId);
      }
    });

    socket.on("friend-request-cancelled", ({ requestId }) => {
      if (requestId) {
        useFriendStore.getState().removeRequest(requestId);
      }
    });

    socket.on("notification:new", ({ notification }) => {
      if (notification) {
        useNotificationStore.getState().addNotification(notification);
      }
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
