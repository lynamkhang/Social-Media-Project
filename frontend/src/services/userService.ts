import axios from "axios";
import api from "@/lib/axios";
import type {
  BlockedUserItem,
  UpdateProfilePayload,
  User,
} from "@/types/user";

export interface SearchUserItem {
  _id: string;
  username: string;
  fullName: string;
  avatarUrl?: string;
  bio?: string;
  isVerified: boolean;
  isPrivate: boolean;
  isFriend: boolean;
  createdAt: string;
}

export interface ProfileResult {
  user: Partial<User> & {
    _id: string;
    username: string;
    fullName: string;
  };
  isFriend: boolean;
  isOwnProfile: boolean;
  isLockedPrivate: boolean;
  friendsCount: number;
  postsCount: number;
}

export const userService = {
  async getUserProfile(identifier: string): Promise<ProfileResult> {
    try {
      const res = await api.get(`/users/profile/${encodeURIComponent(identifier)}`);
      return {
        user: res.data.user,
        isFriend: Boolean(res.data.isFriend),
        isOwnProfile: Boolean(res.data.isOwnProfile),
        isLockedPrivate: false,
        friendsCount: Number(res.data.friendsCount ?? 0),
        postsCount: Number(res.data.postsCount ?? 0),
      };
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 403 && error.response.data?.user) {
        return {
          user: error.response.data.user,
          isFriend: false,
          isOwnProfile: false,
          isLockedPrivate: true,
          friendsCount: Number(error.response.data.friendsCount ?? 0),
          postsCount: 0,
        };
      }
      throw error;
    }
  },

  async updateProfile(payload: UpdateProfilePayload): Promise<User> {
    const res = await api.patch("/users/me", payload);
    return res.data.user;
  },

  async updateAvatar(file: File): Promise<User> {
    const formData = new FormData();
    formData.append("avatar", file);
    const res = await api.patch("/users/me/avatar", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res.data.user;
  },

  async removeAvatar(): Promise<User> {
    const res = await api.delete("/users/me/avatar");
    return res.data.user;
  },

  async updateCover(file: File): Promise<User> {
    const formData = new FormData();
    formData.append("cover", file);
    const res = await api.patch("/users/me/cover", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res.data.user;
  },

  async removeCover(): Promise<User> {
    const res = await api.delete("/users/me/cover");
    return res.data.user;
  },

  async getBlockedUsers(): Promise<BlockedUserItem[]> {
    const res = await api.get("/users/blocks");
    return res.data.blockedUsers ?? [];
  },

  async blockUser(targetUserId: string): Promise<void> {
    await api.post(`/users/blocks/${targetUserId}`);
  },

  async unblockUser(targetUserId: string): Promise<void> {
    await api.delete(`/users/blocks/${targetUserId}`);
  },

  async searchUsers(
    q: string,
    cursor?: string | null,
    limit = 15,
  ): Promise<{ users: SearchUserItem[]; nextCursor: string | null }> {
    const params: { q: string; limit: number; cursor?: string } = { q, limit };
    if (cursor) params.cursor = cursor;
    const res = await api.get("/users/search", { params });
    return {
      users: res.data.users ?? [],
      nextCursor: res.data.nextCursor ?? null,
    };
  },

  async deleteAccount(password: string): Promise<void> {
    await api.delete("/users/me", { data: { password } });
  },
};
