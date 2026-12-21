import { create } from "zustand";
import { toast } from "sonner";
import {
  notificationService,
  type AppNotification,
} from "@/services/notificationService";
import { scheduleService } from "@/services/scheduleService";
import { extractApiErrorMessage } from "@/lib/utils";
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
  approveScheduleNotice: (notificationId: string, noticeId: string) => Promise<void>;
  rejectScheduleNotice: (notificationId: string, noticeId: string) => Promise<void>;
  applyScheduleNotice: (notificationId: string, noticeId: string) => Promise<void>;
  dismissScheduleNotice: (notificationId: string, noticeId: string) => Promise<void>;
  reset: () => void;
}

const MAX_ITEMS = 30;

type NotificationStoreSet = (
  partial:
    | Partial<NotificationState>
    | ((state: NotificationState) => Partial<NotificationState>),
) => void;

const runScheduleAction = async (
  set: NotificationStoreSet,
  get: () => NotificationState,
  notificationId: string,
  nextStatus: "accepted" | "declined",
  fn: () => Promise<unknown>,
  onSuccess: () => void,
  errorFallback: string,
) => {
  if (get().actingId) return;
  set({ actingId: notificationId });
  try {
    await fn();
    set((state) => {
      const wasUnread = state.notifications.some(
        (n) => n._id === notificationId && !n.read,
      );
      return {
        notifications: state.notifications.map((n) =>
          n._id === notificationId
            ? { ...n, status: nextStatus, read: true }
            : n,
        ),
        unreadCount: Math.max(0, state.unreadCount - (wasUnread ? 1 : 0)),
      };
    });
    onSuccess();
  } catch (error) {
    console.error("Schedule notification action error:", error);
    toast.error(extractApiErrorMessage(error, errorFallback));
  } finally {
    set({ actingId: null });
  }
};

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

  approveScheduleNotice: (notificationId, noticeId) =>
    runScheduleAction(
      set,
      get,
      notificationId,
      "accepted",
      () => scheduleService.approveNotice(noticeId),
      () => toast.success("Đã duyệt và gửi thông báo tới lớp"),
      "Không thể duyệt đề xuất đổi lịch",
    ),

  rejectScheduleNotice: (notificationId, noticeId) =>
    runScheduleAction(
      set,
      get,
      notificationId,
      "declined",
      () => scheduleService.rejectNotice(noticeId),
      () => toast.success("Đã từ chối đề xuất đổi lịch"),
      "Không thể từ chối đề xuất đổi lịch",
    ),

  applyScheduleNotice: (notificationId, noticeId) =>
    runScheduleAction(
      set,
      get,
      notificationId,
      "accepted",
      () => scheduleService.applyNotice(noticeId),
      () => toast.success("Đã áp dụng thay đổi vào lịch học của bạn"),
      "Không thể áp dụng thay đổi lịch học",
    ),

  dismissScheduleNotice: (notificationId, noticeId) =>
    runScheduleAction(
      set,
      get,
      notificationId,
      "declined",
      () => scheduleService.dismissNotice(noticeId),
      () => toast.info("Đã bỏ qua thông báo lịch học"),
      "Không thể bỏ qua thông báo lịch học",
    ),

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
