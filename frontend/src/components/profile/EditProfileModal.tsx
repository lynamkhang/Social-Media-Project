import { useEffect, useRef, useState } from "react";
import { Camera, Lock, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { userService } from "@/services/userService";
import { useAuthStore } from "@/stores/useAuthStore";
import type { User } from "@/types/user";
import {
  extractApiErrorMessage,
  isOversizedMediaFile,
  normalizeMediaFile,
} from "@/lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import UserAvatar from "./UserAvatar";

interface EditProfileModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: Partial<User> & { _id: string; username: string; fullName: string };
  onUpdated: (user: User) => void;
}

const toDateInputValue = (raw?: string | null) => {
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
};

export function EditProfileModal({
  open,
  onOpenChange,
  user,
  onUpdated,
}: EditProfileModalProps) {
  const setUser = useAuthStore((s) => s.setUser);
  const [fullName, setFullName] = useState("");
  const [bio, setBio] = useState("");
  const [gender, setGender] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");
  const [interestsInput, setInterestsInput] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);

  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(undefined);
  const [coverPhotoUrl, setCoverPhotoUrl] = useState<string | undefined>(undefined);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [saving, setSaving] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setFullName(user.fullName ?? "");
    setBio(user.bio ?? "");
    setGender(user.gender ?? "");
    setDateOfBirth(toDateInputValue(user.dateOfBirth));
    setCity(user.location?.city ?? "");
    setCountry(user.location?.country ?? "");
    setInterestsInput((user.interests ?? []).join(", "));
    setIsPrivate(Boolean(user.isPrivate));
    setAvatarUrl(user.avatarUrl);
    setCoverPhotoUrl(user.coverPhotoUrl);
  }, [open, user]);

  const busy = saving || uploadingAvatar || uploadingCover;

  const handleImageChange = async (
    kind: "avatar" | "cover",
    file: File | undefined,
  ) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.warning("Chỉ hỗ trợ tệp hình ảnh (JPG, PNG, GIF, WEBP).");
      return;
    }
    if (isOversizedMediaFile(file)) {
      toast.warning("Kích thước ảnh tối đa 20MB.");
      return;
    }

    const setBusy = kind === "avatar" ? setUploadingAvatar : setUploadingCover;
    setBusy(true);
    try {
      const normalized = normalizeMediaFile(file);
      const updated =
        kind === "avatar"
          ? await userService.updateAvatar(normalized)
          : await userService.updateCover(normalized);
      setAvatarUrl(updated.avatarUrl);
      setCoverPhotoUrl(updated.coverPhotoUrl);
      setUser(updated);
      onUpdated(updated);
      toast.success(
        kind === "avatar"
          ? "Đã cập nhật ảnh đại diện!"
          : "Đã cập nhật ảnh bìa!",
      );
    } catch (error) {
      toast.error(
        extractApiErrorMessage(error, "Không thể tải ảnh lên. Vui lòng thử lại."),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveImage = async (kind: "avatar" | "cover") => {
    const setBusy = kind === "avatar" ? setUploadingAvatar : setUploadingCover;
    setBusy(true);
    try {
      const updated =
        kind === "avatar"
          ? await userService.removeAvatar()
          : await userService.removeCover();
      setAvatarUrl(updated.avatarUrl);
      setCoverPhotoUrl(updated.coverPhotoUrl);
      setUser(updated);
      onUpdated(updated);
      toast.success(
        kind === "avatar" ? "Đã gỡ ảnh đại diện." : "Đã gỡ ảnh bìa.",
      );
    } catch (error) {
      toast.error(extractApiErrorMessage(error, "Không thể gỡ hình ảnh."));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = fullName.trim();
    if (!trimmedName || busy) return;

    const interests = interestsInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      const updated = await userService.updateProfile({
        fullName: trimmedName,
        bio: bio.trim(),
        gender,
        dateOfBirth: dateOfBirth || null,
        location: { city: city.trim(), country: country.trim() },
        interests,
        isPrivate,
      });
      setUser(updated);
      onUpdated(updated);
      toast.success("Đã cập nhật hồ sơ cá nhân!");
      onOpenChange(false);
    } catch (error) {
      toast.error(
        extractApiErrorMessage(
          error,
          "Không thể lưu thay đổi hồ sơ. Vui lòng thử lại.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto p-0 gap-0 beautiful-scrollbar">
        <DialogHeader className="border-b border-border px-5 py-4">
          <DialogTitle>Chỉnh sửa hồ sơ</DialogTitle>
          <DialogDescription>
            Cập nhật ảnh đại diện, ảnh bìa, thông tin giới thiệu và quyền riêng tư của bạn.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 p-5">
          {/* Cover + Avatar Uploaders */}
          <div className="space-y-3">
            <div className="relative aspect-[3/1] w-full overflow-hidden rounded-xl border border-border bg-gradient-to-br from-primary/20 via-accent-teal/15 to-muted">
              {coverPhotoUrl ? (
                <img
                  src={coverPhotoUrl}
                  alt="Ảnh bìa hiện tại"
                  className="h-full w-full object-cover"
                />
              ) : null}
              <div className="absolute right-2.5 bottom-2.5 flex items-center gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  loading={uploadingCover}
                  disabled={busy}
                  onClick={() => coverInputRef.current?.click()}
                >
                  <Camera className="size-3.5" aria-hidden="true" />
                  <span>Đổi ảnh bìa</span>
                </Button>
                {coverPhotoUrl ? (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="secondary"
                    disabled={busy}
                    aria-label="Gỡ ảnh bìa"
                    onClick={() => void handleRemoveImage("cover")}
                  >
                    <Trash2 className="size-3.5 text-destructive" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/jpeg,image/png,image/gif,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  void handleImageChange("cover", f);
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-3">
              <div className="flex items-center gap-3">
                <UserAvatar
                  type="sidebar"
                  name={fullName || user.fullName}
                  avatarUrl={avatarUrl}
                />
                <div className="text-xs">
                  <p className="font-semibold text-foreground">Ảnh đại diện</p>
                  <p className="text-muted-foreground">JPG, PNG, GIF hoặc WEBP (tối đa 20MB)</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  loading={uploadingAvatar}
                  disabled={busy}
                  onClick={() => avatarInputRef.current?.click()}
                >
                  <Camera className="size-3.5" aria-hidden="true" />
                  <span>Tải ảnh lên</span>
                </Button>
                {avatarUrl ? (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    disabled={busy}
                    aria-label="Gỡ ảnh đại diện"
                    onClick={() => void handleRemoveImage("avatar")}
                  >
                    <Trash2 className="size-3.5 text-destructive" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/jpeg,image/png,image/gif,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  void handleImageChange("avatar", f);
                }}
              />
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="edit-profile-fullname"
                className="text-xs font-medium text-foreground"
              >
                Họ và tên *
              </label>
              <Input
                id="edit-profile-fullname"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                maxLength={100}
                required
                placeholder="Nhập họ và tên của bạn"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="edit-profile-bio"
                  className="text-xs font-medium text-foreground"
                >
                  Tiểu sử
                </label>
                <span className="text-[11px] text-muted-foreground">
                  {bio.length}/500
                </span>
              </div>
              <textarea
                id="edit-profile-bio"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                maxLength={500}
                rows={3}
                placeholder="Giới thiệu ngắn về bạn..."
                className="w-full resize-none rounded-lg border border-input bg-transparent px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-profile-gender"
                  className="text-xs font-medium text-foreground"
                >
                  Giới tính
                </label>
                <select
                  id="edit-profile-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  <option value="">Không hiển thị</option>
                  <option value="male">Nam</option>
                  <option value="female">Nữ</option>
                  <option value="other">Khác</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-profile-dob"
                  className="text-xs font-medium text-foreground"
                >
                  Ngày sinh
                </label>
                <Input
                  id="edit-profile-dob"
                  type="date"
                  max={new Date().toISOString().slice(0, 10)}
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-profile-city"
                  className="text-xs font-medium text-foreground"
                >
                  Thành phố
                </label>
                <Input
                  id="edit-profile-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  maxLength={100}
                  placeholder="VD: TP. Hồ Chí Minh"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-profile-country"
                  className="text-xs font-medium text-foreground"
                >
                  Quốc gia
                </label>
                <Input
                  id="edit-profile-country"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  maxLength={100}
                  placeholder="VD: Việt Nam"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edit-profile-interests"
                className="text-xs font-medium text-foreground"
              >
                Sở thích (cách nhau bằng dấu phẩy, tối đa 15 mục)
              </label>
              <Input
                id="edit-profile-interests"
                value={interestsInput}
                onChange={(e) => setInterestsInput(e.target.value)}
                placeholder="VD: Lập trình, Âm nhạc, Bóng đá"
              />
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3.5 hover:bg-muted/40 transition-smooth">
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
                className="mt-0.5 size-4 accent-primary"
              />
              <div className="space-y-0.5 text-sm">
                <span className="flex items-center gap-1.5 font-medium text-foreground">
                  <Lock className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  Tài khoản riêng tư
                </span>
                <p className="text-xs text-muted-foreground">
                  Chỉ bạn bè mới xem được thông tin chi tiết và bài viết trên trang cá nhân của bạn.
                </p>
              </div>
            </label>

            <DialogFooter className="border-t border-border pt-4">
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => onOpenChange(false)}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                loading={saving}
                disabled={!fullName.trim() || busy}
              >
                Lưu thay đổi
              </Button>
            </DialogFooter>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
