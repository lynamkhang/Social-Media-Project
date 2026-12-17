import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import ProtectedRoute from "./components/auth/ProtectedRoute";
import Layout from "./components/layout/Layout";
import { useAuthStore } from "./stores/useAuthStore";
import { usePostStore } from "./stores/usePostStore";
import { useSocketStore } from "./stores/useSocketStore";
import { useTheme } from "./hooks/use-theme";

const SigninPage = lazy(() => import("./pages/SigninPage"));
const SignupPage = lazy(() => import("./pages/SignupPage"));
const HomePage = lazy(() => import("./pages/HomePage"));
const FriendPage = lazy(() => import("./pages/FriendPage"));
const ChatPage = lazy(() => import("./pages/ChatPage"));
const Profile = lazy(() => import("./pages/Profile"));
const PostDetailPage = lazy(() => import("./pages/PostDetailPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const SchedulePage = lazy(() => import("./pages/SchedulePage"));
const NotFoundPage = lazy(() => import("./pages/NotFoundPage"));

function App() {
  const isAuthenticated = useAuthStore((s) => Boolean(s.accessToken));
  const connectSocket = useSocketStore((s) => s.connectSocket);
  const disconnectSocket = useSocketStore((s) => s.disconnectSocket);
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (isAuthenticated) {
      connectSocket();
    } else {
      usePostStore.getState().reset();
    }

    return () => disconnectSocket();
  }, [isAuthenticated, connectSocket, disconnectSocket]);

  return (
    <>
      <Toaster richColors theme={resolvedTheme} position="top-right" />
      <BrowserRouter>
        <Suspense
          fallback={
            <div
              aria-busy="true"
              className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-background"
            >
              <div className="flex size-12 items-center justify-center rounded-2xl border border-border bg-card p-2 animate-pulse">
                <img
                  src="/logo.png"
                  alt="UITSocial"
                  className="size-full object-contain"
                />
              </div>
              <span className="text-sm text-muted-foreground">Đang tải...</span>
            </div>
          }
        >
          <Routes>
            {/* public routes */}
            <Route path="/signin" element={<SigninPage />} />
            <Route path="/signup" element={<SignupPage />} />

            {/* protected routes */}
            <Route element={<ProtectedRoute />}>
              <Route element={<Layout />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/friends" element={<FriendPage />} />
                <Route path="/chat" element={<ChatPage />} />
                <Route path="/schedule" element={<SchedulePage />} />
                <Route path="/profile" element={<Profile />} />
                <Route path="/profile/:identifier" element={<Profile />} />
                <Route path="/posts/:postId" element={<PostDetailPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </>
  );
}

export default App;
