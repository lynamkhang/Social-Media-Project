import api from "@/lib/axios";
import type { UserRole } from "@/types/schedule";

export const authService = {
  signUp: async (
    username: string,
    password: string,
    email: string,
    fullName: string,
    role?: UserRole,
  ) => {
    const res = await api.post(
      "/auth/signup",
      { username, password, email, fullName, ...(role ? { role } : {}) },
      { withCredentials: true }
    );

    return res.data;
  },

  signIn: async (identifier: string, password: string) => {
    const res = await api.post(
      "/auth/signin",
      { identifier, password },
      { withCredentials: true }
    );

    return res.data; //accessToken
  },

  signOut: async () => {
    return api.post("/auth/signout", {}, { withCredentials: true });
  },

  fetchMe: async () => {
    const res = await api.get("/users/me", { withCredentials: true });
    return res.data.user;
  },

  refresh: async () => {
    const res = await api.post("/auth/refresh", {}, { withCredentials: true });
    return res.data.accessToken;
  },

  changePassword: async (currentPassword: string, newPassword: string) => {
    const res = await api.patch("/auth/password", {
      currentPassword,
      newPassword,
    });
    return res.data;
  },
};
