import api from "@/lib/axios";

export const friendService = {
  getAllFriends: async () => {
    const res = await api.get("/friends");
    return res.data.friends;
  },

  getFriendRequests: async () => {
    const res = await api.get("/friends/requests");
    return res.data; // { sent, received }
  },

  getSuggestions: async (limit = 10) => {
    const res = await api.get(`/friends/suggestions?limit=${limit}`);
    return res.data.suggestions;
  },

  sendRequest: async (to: string, message?: string) => {
    const res = await api.post("/friends/requests", { to, message });
    return res.data;
  },

  acceptRequest: async (requestId: string) => {
    const res = await api.post(`/friends/requests/${requestId}/accept`);
    return res.data; // { newFriend }
  },

  declineRequest: async (requestId: string) => {
    await api.post(`/friends/requests/${requestId}/decline`);
  },

  cancelRequest: async (requestId: string) => {
    await api.delete(`/friends/requests/${requestId}`);
  },

  unfriend: async (friendId: string) => {
    const res = await api.delete(`/friends/${friendId}`);
    return res.data;
  },
};
