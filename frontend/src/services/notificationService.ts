import api from "@/lib/axios";
import type { Conversation } from "@/types/chat";

export type NotificationType =
  | "post_like"
  | "post_comment"
  | "friend_accepted"
  | "group_invite"
  | "group_invite_accepted"
  | "group_removed"
  | "schedule_approval_request"
  | "schedule_change"
  | "schedule_notice_reviewed";

export interface NotificationActor {
  _id: string;
  username?: string;
  fullName: string;
  avatarUrl?: string | null;
}

export interface AppNotification {
  _id: string;
  type: NotificationType;
  actor: NotificationActor;
  postId: string | null;
  commentId?: string | null;
  conversationId: string | null;
  scheduleNoticeId?: string | null;
  preview: string;
  status: "pending" | "accepted" | "declined" | null;
  read: boolean;
  createdAt: string;
}

export const notificationService = {
  async getNotifications(): Promise<{
    notifications: AppNotification[];
    unreadCount: number;
  }> {
    const res = await api.get("/notifications");
    return res.data;
  },

  async markRead(notificationId?: string): Promise<{ unreadCount: number }> {
    const res = await api.patch(
      "/notifications/read",
      notificationId ? { notificationId } : {},
    );
    return res.data;
  },

  async acceptGroupInvite(notificationId: string): Promise<{
    notification: AppNotification;
    conversation: Conversation | null;
  }> {
    const res = await api.post(`/notifications/${notificationId}/accept`);
    return res.data;
  },

  async declineGroupInvite(
    notificationId: string,
  ): Promise<{ notification: AppNotification }> {
    const res = await api.post(`/notifications/${notificationId}/decline`);
    return res.data;
  },
};
