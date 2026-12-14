import axios from "axios";
import api from "@/lib/axios";
import type { User } from "@/types/user";

export interface ProfileResult {
  user: Partial<User> & {
    _id: string;
    username: string;
    fullName: string;
  };
  isFollowing: boolean;
  isOwnProfile: boolean;
  isLockedPrivate: boolean;
}

export const userService = {
  async getUserProfile(identifier: string): Promise<ProfileResult> {
    try {
      const res = await api.get(`/users/profile/${encodeURIComponent(identifier)}`);
      return {
        user: res.data.user,
        isFollowing: Boolean(res.data.isFollowing),
        isOwnProfile: Boolean(res.data.isOwnProfile),
        isLockedPrivate: false,
      };
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 403 && error.response.data?.user) {
        return {
          user: error.response.data.user,
          isFollowing: false,
          isOwnProfile: false,
          isLockedPrivate: true,
        };
      }
      throw error;
    }
  },
};
