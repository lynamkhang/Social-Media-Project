import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  AlertTriangle,
  Ban,
  CalendarDays,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Shield,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/useAuthStore";
import { authService } from "@/services/authService";
import { scheduleService } from "@/services/scheduleService";
import { userService } from "@/services/userService";
import type { ScheduleVisibility } from "@/types/schedule";
import type { BlockedUserItem } from "@/types/user";
import { extractApiErrorMessage } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import UserAvatar from "@/components/profile/UserAvatar";

const SCHEDULE_VISIBILITY_OPTIONS: {
  value: ScheduleVisibility;
  label: string;
}[] = [
  { value: "friends_summary", label: "Bạn bè — tóm tắt (mặc định)" },
  { value: "friends_full", label: "Bạn bè — chi tiết (kèm phòng & GV)" },
  { value: "private", label: "Riêng tư (ẩn với mọi người)" },
];

const SettingsPage = () => {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const clearState = useAuthStore((s) => s.clearState);

  // Privacy & Blocks
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [savingScheduleVisibility, setSavingScheduleVisibility] =
    useState(false);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUserItem[]>([]);
  const [loadingBlocks, setLoadingBlocks] = useState(true);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  // Password Change
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  // Account Deletion
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoadingBlocks(true);
    void userService
      .getBlockedUsers()
      .then((list) => {
        if (!cancelled) setBlockedUsers(list);
      })
      .catch(() => {
        if (!cancelled) setBlockedUsers([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingBlocks(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleTogglePrivate = async () => {
    if (!user || savingPrivacy) return;
    setSavingPrivacy(true);
    try {
      const updated = await userService.updateProfile({
        isPrivate: !user.isPrivate,
      });
      setUser(updated);
      toast.success(
        updated.isPrivate
          ? "Đã chuyển tài khoản sang chế độ riêng tư."
          : "Đã chuyển tài khoản sang chế độ công khai.",
      );
    } catch (error) {
      toast.error(
        extractApiErrorMessage(error, "Không thể cập nhật quyền riêng tư."),
      );
    } finally {
      setSavingPrivacy(false);
    }
  };

  const currentScheduleVisibility: ScheduleVisibility =
    user?.scheduleVisibility ?? "friends_summary";

  const handleScheduleVisibilityChange = async (next: ScheduleVisibility) => {
    if (!user || savingScheduleVisibility || next === currentScheduleVisibility) {
      return;
    }
    setSavingScheduleVisibility(true);
    try {
      const updated = await scheduleService.updateVisibility(next);
      useAuthStore
        .getState()
        .setUser({ ...user, scheduleVisibility: updated });
      toast.success("Đã cập nhật quyền riêng tư thời khóa biểu.");
    } catch (error) {
      toast.error(
        extractApiErrorMessage(
          error,
          "Không thể cập nhật quyền riêng tư thời khóa biểu.",
        ),
      );
    } finally {
      setSavingScheduleVisibility(false);
    }
  };

  const handleUnblock = async (target: BlockedUserItem) => {
    if (unblockingId) return;
    setUnblockingId(target._id);
    try {
      await userService.unblockUser(target._id);
      setBlockedUsers((prev) => prev.filter((u) => u._id !== target._id));
      toast.success(`Đã bỏ chặn ${target.fullName}`);
    } catch (error) {
      toast.error(extractApiErrorMessage(error, "Không thể bỏ chặn người dùng."));
    } finally {
      setUnblockingId(null);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changingPassword) return;
    if (newPassword.length < 6) {
      toast.warning("Mật khẩu mới cần ít nhất 6 ký tự.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.warning("Xác nhận mật khẩu mới không khớp.");
      return;
    }

    setChangingPassword(true);
    try {
      await authService.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success(
        "Đổi mật khẩu thành công! Các phiên đăng nhập trên thiết bị khác đã được đăng xuất.",
      );
    } catch (error) {
      toast.error(
        extractApiErrorMessage(error, "Không thể đổi mật khẩu. Vui lòng thử lại."),
      );
    } finally {
      setChangingPassword(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletePassword || deletingAccount) return;

    setDeletingAccount(true);
    try {
      await userService.deleteAccount(deletePassword);
      setDeleteDialogOpen(false);
      clearState();
      toast.success("Tài khoản của bạn đã được xóa vĩnh viễn.");
      navigate("/signin", { replace: true });
    } catch (error) {
      toast.error(
        extractApiErrorMessage(error, "Không thể xóa tài khoản. Kiểm tra lại mật khẩu."),
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6 sm:px-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Cài đặt & Quyền riêng tư
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Quản lý bảo mật tài khoản, quyền riêng tư và danh sách người dùng đã chặn.
        </p>
      </div>

      {/* Section 1: Privacy & Blocked Users */}
      <Card className="space-y-5 p-5 sm:p-6">
        <div className="flex items-center gap-2.5">
          <Shield className="size-5 text-primary" aria-hidden="true" />
          <h2 className="text-base font-semibold text-foreground">
            Quyền riêng tư & Chặn người dùng
          </h2>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border p-4">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
              <Lock className="size-4 text-muted-foreground" aria-hidden="true" />
              <span>Tài khoản riêng tư</span>
            </p>
            <p className="text-xs text-muted-foreground">
              Khi bật, chỉ bạn bè mới có thể xem hồ sơ chi tiết và bài viết của bạn.
            </p>
          </div>
          <Button
            type="button"
            variant={user?.isPrivate ? "default" : "outline"}
            size="sm"
            loading={savingPrivacy}
            onClick={() => void handleTogglePrivate()}
          >
            {user?.isPrivate ? "Đang bật" : "Đang tắt"}
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border p-4">
          <div className="max-w-lg space-y-1">
            <label
              htmlFor="settings-schedule-visibility"
              className="flex items-center gap-1.5 text-sm font-medium text-foreground"
            >
              <CalendarDays
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <span>Quyền riêng tư thời khóa biểu</span>
            </label>
            <p className="text-xs text-muted-foreground">
              Bạn bè có thể tìm bạn cùng lớp và giờ rảnh chung; người lạ chỉ thấy
              gợi ý cùng lớp (không lộ phòng học hay giờ học). Chọn Riêng tư sẽ ẩn
              hoàn toàn.
            </p>
          </div>
          <select
            id="settings-schedule-visibility"
            aria-label="Quyền riêng tư thời khóa biểu"
            value={currentScheduleVisibility}
            disabled={savingScheduleVisibility || !user}
            onChange={(e) =>
              void handleScheduleVisibilityChange(
                e.target.value as ScheduleVisibility,
              )
            }
            className="h-9 w-full sm:w-auto rounded-lg border border-input bg-background px-3 text-xs font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"
          >
            {SCHEDULE_VISIBILITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-3 border-t border-border pt-4">
          <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
            <Ban className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>Danh sách đã chặn ({blockedUsers.length})</span>
          </p>

          {loadingBlocks ? (
            <p className="text-xs text-muted-foreground">Đang tải danh sách...</p>
          ) : blockedUsers.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Bạn chưa chặn người dùng nào.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {blockedUsers.map((blocked) => (
                <li
                  key={blocked._id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <UserAvatar
                      type="chat"
                      name={blocked.fullName}
                      avatarUrl={blocked.avatarUrl}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {blocked.fullName}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        @{blocked.username}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    loading={unblockingId === blocked._id}
                    onClick={() => void handleUnblock(blocked)}
                  >
                    Bỏ chặn
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      {/* Section 2: Change Password */}
      <Card className="space-y-4 p-5 sm:p-6">
        <div className="flex items-center gap-2.5">
          <KeyRound className="size-5 text-primary" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Đổi mật khẩu
            </h2>
            <p className="text-xs text-muted-foreground">
              Đổi mật khẩu sẽ tự động đăng xuất các phiên trên thiết bị khác.
            </p>
          </div>
        </div>

        <form onSubmit={handleChangePassword} className="space-y-3.5">
          <div className="space-y-1.5">
            <label
              htmlFor="settings-current-password"
              className="text-xs font-medium text-foreground"
            >
              Mật khẩu hiện tại
            </label>
            <div className="relative">
              <Input
                id="settings-current-password"
                type={showCurrent ? "text" : "password"}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="pr-10"
              />
              <button
                type="button"
                aria-label={showCurrent ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                onClick={() => setShowCurrent((p) => !p)}
                className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
              >
                {showCurrent ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="settings-new-password"
                className="text-xs font-medium text-foreground"
              >
                Mật khẩu mới (tối thiểu 6 ký tự)
              </label>
              <div className="relative">
                <Input
                  id="settings-new-password"
                  type={showNew ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={6}
                  required
                  autoComplete="new-password"
                  className="pr-10"
                />
                <button
                  type="button"
                  aria-label={showNew ? "Ẩn mật khẩu mới" : "Hiện mật khẩu mới"}
                  onClick={() => setShowNew((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
                >
                  {showNew ? (
                    <EyeOff className="size-4" aria-hidden="true" />
                  ) : (
                    <Eye className="size-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="settings-confirm-password"
                className="text-xs font-medium text-foreground"
              >
                Nhập lại mật khẩu mới
              </label>
              <Input
                id="settings-confirm-password"
                type={showNew ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={6}
                required
                autoComplete="new-password"
              />
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <Button
              type="submit"
              loading={changingPassword}
              disabled={!currentPassword || !newPassword || !confirmPassword}
            >
              Cập nhật mật khẩu
            </Button>
          </div>
        </form>
      </Card>

      {/* Section 3: Danger Zone */}
      <Card className="space-y-4 border-destructive/30 p-5 sm:p-6">
        <div className="flex items-center gap-2.5 text-destructive">
          <AlertTriangle className="size-5" aria-hidden="true" />
          <h2 className="text-base font-semibold">Vùng nguy hiểm</h2>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-lg space-y-1">
            <p className="text-sm font-medium text-foreground">
              Xóa vĩnh viễn tài khoản
            </p>
            <p className="text-xs text-muted-foreground">
              Toàn bộ hồ sơ, bài viết, bình luận, lượt thích, danh sách bạn bè và tệp
              ảnh/video của bạn sẽ bị xóa vĩnh viễn và không thể khôi phục.
            </p>
          </div>
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              setDeletePassword("");
              setDeleteDialogOpen(true);
            }}
          >
            <Trash2 className="size-4" aria-hidden="true" />
            <span>Xóa tài khoản</span>
          </Button>
        </div>
      </Card>

      <Dialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          if (!deletingAccount) setDeleteDialogOpen(open);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive">
              Xác nhận xóa tài khoản vĩnh viễn
            </DialogTitle>
            <DialogDescription>
              Hành động này không thể hoàn tác. Vui lòng nhập mật khẩu hiện tại để xác
              nhận xóa tài khoản @{user?.username}.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleDeleteAccount} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="delete-account-password"
                className="text-xs font-medium text-foreground"
              >
                Mật khẩu xác nhận
              </label>
              <Input
                id="delete-account-password"
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                required
                autoFocus
                placeholder="Nhập mật khẩu hiện tại"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                disabled={deletingAccount}
                onClick={() => setDeleteDialogOpen(false)}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                variant="destructive"
                loading={deletingAccount}
                disabled={!deletePassword}
              >
                Xóa vĩnh viễn
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default SettingsPage;
