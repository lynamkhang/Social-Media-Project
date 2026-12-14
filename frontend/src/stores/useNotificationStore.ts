import { create } from "zustand";
import { toast } from "sonner";
import {
  notificationService,
  type AppNotification,
} from "@/services/notificationService";
import type { Conversation } from "@/types/chat";
import { useAuthStore } from "./useAuthStore";
import { useChatStore } from "./useChatStore";

interface NotificationState {
  notifications: AppNotification[];
  unreadCount: number;
  loading: boolean;
  actingId: string | null;

  fetchNotifications: () => Promise<void>;
  addNotification: (notification: AppNotification) => void;
  markRead: (notificationId: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  acceptGroupInvite: (notificationId: string) => Promise<Conversation | null>;
  declineGroupInvite: (notificationId: string) => Promise<void>;
  reset: () => void;
}

const MAX_ITEMS = 30;

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],
  unreadCount: 0,
  loading: false,
  actingId: null,

  fetchNotifications: async () => {
    if (get().loading) return;
    set({ loading: true });
    try {
      const { notifications, unreadCount } =
        await notificationService.getNotifications();
      set({ notifications: notifications ?? [], unreadCount: unreadCount ?? 0 });
    } catch (error) {
      console.error("Fetch notifications error:", error);
    } finally {
      set({ loading: false });
    }
  },

  addNotification: (notification) => {
    set((state) => {
      if (state.notifications.some((n) => n._id === notification._id)) {
        return state;
      }
      return {
        notifications: [notification, ...state.notifications].slice(0, MAX_ITEMS),
        unreadCount: state.unreadCount + (notification.read ? 0 : 1),
      };
    });
  },

  markRead: async (notificationId) => {
    const target = get().notifications.find((n) => n._id === notificationId);
    if (!target || target.read) return;

    set((state) => ({
      notifications: state.notifications.map((n) =>
        n._id === notificationId ? { ...n, read: true } : n,
      ),
      unreadCount: Math.max(0, state.unreadCount - 1),
    }));

    try {
      const { unreadCount } = await notificationService.markRead(notificationId);
      set({ unreadCount });
    } catch (error) {
      console.error("Mark notification read error:", error);
    }
  },

  markAllRead: async () => {
    if (get().unreadCount === 0) return;

    set((state) => ({
      notifications: state.notifications.map((n) => ({ ...n, read: true })),
      unreadCount: 0,
    }));

    try {
      await notificationService.markRead();
    } catch (error) {
      console.error("Mark all notifications read error:", error);
      void get().fetchNotifications();
    }
  },

  acceptGroupInvite: async (notificationId) => {
    if (get().actingId) return null;
    set({ actingId: notificationId });
    try {
      const { notification, conversation } =
        await notificationService.acceptGroupInvite(notificationId);

      set((state) => {
        const wasUnread = state.notifications.some(
          (n) => n._id === notificationId && !n.read,
        );
        return {
          notifications: state.notifications.map((n) =>
            n._id === notificationId ? notification : n,
          ),
          unreadCount: Math.max(0, state.unreadCount - (wasUnread ? 1 : 0)),
        };
      });

      if (conversation) {
        useChatStore.getState().addConversation(conversation);
        useChatStore.getState().selectConversation(conversation);
      }

      toast.success(
        conversation?.group?.name
          ? `Đã tham gia nhóm "${conversation.group.name}"`
          : "Đã tham gia nhóm trò chuyện",
      );
      return conversation;
    } catch (error) {
      console.error("Accept group invite error:", error);
      toast.error("Không thể chấp nhận lời mời vào nhóm");
      return null;
    } finally {
      set({ actingId: null });
    }
  },

  declineGroupInvite: async (notificationId) => {
    if (get().actingId) return;
    set({ actingId: notificationId });
    try {
      const { notification } =
        await notificationService.declineGroupInvite(notificationId);

      set((state) => {
        const wasUnread = state.notifications.some(
          (n) => n._id === notificationId && !n.read,
        );
        return {
          notifications: state.notifications.map((n) =>
            n._id === notificationId ? notification : n,
          ),
          unreadCount: Math.max(0, state.unreadCount - (wasUnread ? 1 : 0)),
        };
      });

      toast.success("Đã từ chối lời mời vào nhóm");
    } catch (error) {
      console.error("Decline group invite error:", error);
      toast.error("Không thể từ chối lời mời vào nhóm");
    } finally {
      set({ actingId: null });
    }
  },

  reset: () => {
    set({
      notifications: [],
      unreadCount: 0,
      loading: false,
      actingId: null,
    });
  },
}));

useAuthStore.subscribe((state, prev) => {
  if (prev.user && !state.user) {
    useNotificationStore.getState().reset();
  } else if (state.user && prev.user?._id !== state.user._id) {
    useNotificationStore.getState().reset();
  }
});
