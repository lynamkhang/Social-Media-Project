import { create } from "zustand";
import { toast } from "sonner";
import { authService } from "@/services/authService";
import { refreshAccessToken } from "@/lib/axios";
import { extractApiErrorMessage } from "@/lib/utils";
import type { AuthState } from "@/types/store";
import { persist } from "zustand/middleware";

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      accessToken: null,
      user: null,
      loading: false,

      setAccessToken: (accessToken: string) => {
        set({ accessToken });
      },

      setUser: (user) => {
        set({ user });
      },

      clearState: () => {
        set({ accessToken: null, user: null, loading: false });
        localStorage.removeItem("auth-storage");
        localStorage.removeItem("chat-storage");
      },

      signUp: async (username, password, email, fullname, role) => {
        try {
          set({ loading: true });

          await authService.signUp(username, password, email, fullname, role);

          toast.success("Đăng ký thành công! Vui lòng đăng nhập.");
        } catch (error) {
          console.error("Sign up error:", error);
          toast.error(
            extractApiErrorMessage(error, "Đăng ký thất bại. Vui lòng thử lại."),
          );
          throw error;
        } finally {
          set({ loading: false });
        }
      },

      signIn: async (identifier, password) => {
        try {
          set({ loading: true });

          localStorage.removeItem("auth-storage");
          localStorage.removeItem("chat-storage");

          const { accessToken } = await authService.signIn(
            identifier,
            password,
          );
          get().setAccessToken(accessToken);

          await get().fetchMe();

          toast.success("Đăng nhập thành công!");
        } catch (error) {
          console.error("Sign in error:", error);
          toast.error(
            extractApiErrorMessage(error, "Đăng nhập thất bại. Vui lòng thử lại."),
          );
          throw error;
        } finally {
          set({ loading: false });
        }
      },

      signOut: async () => {
        try {
          get().clearState();
          await authService.signOut();
          toast.success("Đăng xuất thành công!");
        } catch (error) {
          console.error("Sign out error:", error);
          toast.error("Đăng xuất thất bại. Vui lòng thử lại.");
        }
      },

      fetchMe: async () => {
        try {
          set({ loading: true });
          const user = await authService.fetchMe();
          set({ user });
        } catch (error) {
          console.error("Fetch me error:", error);
          set({ user: null, accessToken: null });
          toast.error("Error fetching user data.");
        } finally {
          set({ loading: false });
        }
      },
      refresh: async (options) => {
        try {
          set({ loading: true });
          const accessToken = await refreshAccessToken();
          get().setAccessToken(accessToken);
        } catch (error) {
          if (!options?.silent) {
            console.error("Refresh token error:", error);
            toast.error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
          }
          get().clearState();
        } finally {
          set({ loading: false });
        }
      },
    }),
    {
      name: "auth-storage",
      partialize: (state) => ({ user: state.user }),
    },
  ),
);
