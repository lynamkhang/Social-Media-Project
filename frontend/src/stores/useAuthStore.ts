import { create } from "zustand";
import { toast } from "sonner";
import { authService } from "@/services/authService";
import type { AuthState } from "@/types/store";
import { persist } from "zustand/middleware";
import { useChatStore } from "./useChatStore";

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      accessToken: null,
      user: null,
      loading: false,

      setAccessToken: (accessToken: string) => {
        set({ accessToken });
      },

      clearState: () => {
        set({ accessToken: null, user: null, loading: false });
        localStorage.removeItem("auth-storage");
        localStorage.removeItem("chat-storage");
        useChatStore.getState().reset();
      },

      signUp: async (username, password, email, fullname) => {
        try {
          set({ loading: true });

          await authService.signUp(username, password, email, fullname);

          toast.success("Đăng ký thành công! Vui lòng đăng nhập.");
        } catch (error) {
          console.error("Sign up error:", error);
          toast.error("Đăng ký thất bại. Vui lòng thử lại.");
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
          useChatStore.getState().reset();

          const { accessToken } = await authService.signIn(
            identifier,
            password,
          );
          get().setAccessToken(accessToken);

          await get().fetchMe();
          useChatStore.getState().fetchConversations();

          toast.success("Đăng nhập thành công!");
        } catch (error) {
          console.error("Sign in error:", error);
          toast.error("Đăng nhập thất bại. Vui lòng thử lại.");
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
      refresh: async () => {
        try {
          set({ loading: true });
          const { user, fetchMe, setAccessToken } = get();
          const accessToken = await authService.refresh();

          setAccessToken(accessToken);

          if (!user) {
            await fetchMe();
          }
        } catch (error) {
          console.error("Refresh token error:", error);
          toast.error("Session expired. Please sign in again.");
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
