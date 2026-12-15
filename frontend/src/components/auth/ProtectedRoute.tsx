import { useAuthStore } from "@/stores/useAuthStore";
import { useEffect, useState } from "react";
import { Navigate, Outlet } from "react-router";

const ProtectedRoute = () => {
  const accessToken = useAuthStore((s) => s.accessToken);
  const loading = useAuthStore((s) => s.loading);
  const [starting, setStarting] = useState(true);

  useEffect(() => {
    const init = async () => {
      if (!useAuthStore.getState().accessToken) {
        await useAuthStore.getState().refresh({ silent: true });
      }

      if (useAuthStore.getState().accessToken) {
        await useAuthStore.getState().fetchMe();
      }

      setStarting(false);
    };

    init();
  }, []);

  if (starting || loading) {
    return (
      <div
        aria-busy="true"
        className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-background"
      >
        <div className="flex size-14 items-center justify-center rounded-2xl border border-border bg-card p-2.5 shadow-sm animate-pulse">
          <img
            src="/logo.png"
            alt="UITSocial"
            className="size-full object-contain"
          />
        </div>
        <p className="text-sm font-medium text-muted-foreground">
          Đang khôi phục phiên đăng nhập...
        </p>
      </div>
    );
  }

  if (!accessToken) {
    return <Navigate to="/signin" replace />;
  }

  return <Outlet />;
};

export default ProtectedRoute;
