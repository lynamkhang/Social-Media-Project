import { create } from "zustand";
import { toast } from "sonner";
import api from "@/lib/axios";
import type { FriendState } from "@/types/friend";
import { extractApiErrorMessage } from "@/lib/utils";
import { useAuthStore } from "./useAuthStore";

export const useFriendStore = create<FriendState>((set, get) => ({
  friends: [],
  receivedRequests: [],
  sentRequests: [],
  suggestions: [],
  loading: false,
  friendsLoading: false,
  requestsLoading: false,
  suggestionsLoading: false,

  fetchFriends: async () => {
    try {
      set({ loading: true, friendsLoading: true });
      const { data } = await api.get("/friends");
      set({ friends: data.friends ?? [] });
    } catch (error) {
      console.error("Fetch friends error:", error);
      toast.error("Không thể tải danh sách bạn bè");
    } finally {
      set((s) => ({
        friendsLoading: false,
        loading: s.requestsLoading || s.suggestionsLoading,
      }));
    }
  },

  fetchRequests: async () => {
    try {
      set({ loading: true, requestsLoading: true });
      const { data } = await api.get("/friends/requests");
      set({ sentRequests: data.sent ?? [], receivedRequests: data.received ?? [] });
    } catch (error) {
      console.error("Fetch requests error:", error);
      toast.error("Không thể tải lời mời kết bạn");
    } finally {
      set((s) => ({
        requestsLoading: false,
        loading: s.friendsLoading || s.suggestionsLoading,
      }));
    }
  },

  fetchSuggestions: async () => {
    try {
      set({ loading: true, suggestionsLoading: true });
      const { data } = await api.get("/friends/suggestions", {
        params: { limit: 10 },
      });
      set({ suggestions: data.suggestions ?? [] });
    } catch (error) {
      console.error("Fetch suggestions error:", error);
      toast.error("Không thể tải gợi ý bạn bè");
    } finally {
      set((s) => ({
        suggestionsLoading: false,
        loading: s.friendsLoading || s.requestsLoading,
      }));
    }
  },

  sendRequest: async (toUserId, message) => {
    try {
      const {
        data: { request },
      } = await api.post("/friends/requests", { to: toUserId, message });
      set({
        suggestions: get().suggestions.filter((u) => u._id !== toUserId),
        sentRequests: [request, ...get().sentRequests],
      });
      toast.success("Đã gửi lời mời kết bạn");
    } catch (error) {
      console.error("Send request error:", error);
      toast.error(extractApiErrorMessage(error, "Gửi lời mời thất bại"));
    }
  },

  acceptRequest: async (requestId) => {
    try {
      const {
        data: { newFriend },
      } = await api.post(`/friends/requests/${requestId}/accept`);
      set({
        receivedRequests: get().receivedRequests.filter(
          (r) => r._id !== requestId,
        ),
        friends: newFriend ? [newFriend, ...get().friends] : get().friends,
      });
      toast.success("Đã chấp nhận lời mời kết bạn");
    } catch (error) {
      console.error("Accept request error:", error);
      toast.error("Chấp nhận lời mời thất bại");
    }
  },

  declineRequest: async (requestId) => {
    try {
      await api.post(`/friends/requests/${requestId}/decline`);
      set({
        receivedRequests: get().receivedRequests.filter(
          (r) => r._id !== requestId,
        ),
      });
      toast.success("Đã từ chối lời mời");
    } catch (error) {
      console.error("Decline request error:", error);
      toast.error(extractApiErrorMessage(error, "Từ chối lời mời thất bại"));
    }
  },

  cancelRequest: async (requestId) => {
    try {
      await api.delete(`/friends/requests/${requestId}`);
      set({
        sentRequests: get().sentRequests.filter((r) => r._id !== requestId),
      });
      toast.success("Đã thu hồi lời mời kết bạn");
    } catch (error) {
      console.error("Cancel request error:", error);
      toast.error(extractApiErrorMessage(error, "Thu hồi lời mời thất bại"));
    }
  },

  unfriend: async (friendId) => {
    try {
      await api.delete(`/friends/${friendId}`);
      set({
        friends: get().friends.filter((f) => f._id !== friendId),
      });
      toast.success("Đã hủy kết bạn");
    } catch (error) {
      console.error("Unfriend error:", error);
      toast.error("Hủy kết bạn thất bại");
    }
  },

  receiveRequest: (request) => {
    set((state) => {
      if (state.receivedRequests.some((r) => r._id === request._id)) {
        return state;
      }
      return {
        receivedRequests: [request, ...state.receivedRequests],
      };
    });
  },

  removeRequest: (requestId) => {
    set((state) => ({
      sentRequests: state.sentRequests.filter((r) => r._id !== requestId),
      receivedRequests: state.receivedRequests.filter((r) => r._id !== requestId),
    }));
  },

  reset: () => {
    set({
      friends: [],
      receivedRequests: [],
      sentRequests: [],
      suggestions: [],
      loading: false,
      friendsLoading: false,
      requestsLoading: false,
      suggestionsLoading: false,
    });
  },
}));

useAuthStore.subscribe((state, prev) => {
  if (prev.user && !state.user) {
    useFriendStore.getState().reset();
  } else if (state.user && prev.user?._id !== state.user._id) {
    useFriendStore.getState().reset();
  }
});
