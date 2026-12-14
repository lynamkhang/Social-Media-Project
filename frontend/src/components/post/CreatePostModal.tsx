import { useEffect, useRef, useState } from "react";
import { Globe, ImagePlus, Lock, MapPin, Tag, Users, X } from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/useAuthStore";
import { usePostStore } from "@/stores/usePostStore";
import type { Post, PostVisibility } from "@/types/post";
import { cn } from "@/lib/utils";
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
import UserAvatar from "../profile/UserAvatar";

interface CreatePostModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingPost?: Post | null;
}

interface PreviewFile {
  file: File;
  url: string;
  isVideo: boolean;
}

const VISIBILITY_OPTIONS: {
  value: PostVisibility;
  label: string;
  icon: typeof Globe;
}[] = [
  { value: "public", label: "Công khai", icon: Globe },
  { value: "friends", label: "Bạn bè", icon: Users },
  { value: "private", label: "Chỉ mình tôi", icon: Lock },
];

const MAX_MEDIA = 10;

// ponytail: mime/ext check mirrors multer.js; server remains source of truth
const normalizeMediaFile = (file: File) => {
  if (file.name && /\.[a-z0-9]+$/i.test(file.name)) return file;
  const ext = file.type.split("/")[1]?.split(";")[0]?.replace("jpeg", "jpg") || "png";
  return new File([file], `pasted-${Date.now()}.${ext}`, { type: file.type || "image/png" });
};

export function CreatePostModal({
  open,
  onOpenChange,
  editingPost,
}: CreatePostModalProps) {
  const user = useAuthStore((s) => s.user);
  const createPost = usePostStore((s) => s.createPost);
  const updatePost = usePostStore((s) => s.updatePost);

  const isEditMode = Boolean(editingPost);

  const [caption, setCaption] = useState("");
  const [visibility, setVisibility] = useState<PostVisibility>("public");
  const [tagsInput, setTagsInput] = useState("");
  const [locationInput, setLocationInput] = useState("");
  const [previews, setPreviews] = useState<PreviewFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewsRef = useRef<PreviewFile[]>([]);
  previewsRef.current = previews;

  useEffect(() => {
    if (!open) return;
    if (editingPost) {
      setCaption(editingPost.caption ?? "");
      setVisibility(editingPost.visibility ?? "public");
      setTagsInput((editingPost.tags ?? []).join(", "));
      setLocationInput(
        typeof editingPost.location?.name === "string"
          ? editingPost.location.name
          : "",
      );
    } else {
      setCaption("");
      setVisibility("public");
      setTagsInput("");
      setLocationInput("");
    }
  }, [open, editingPost]);

  const clearPreviews = () => {
    setPreviews((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.url));
      return [];
    });
  };

  useEffect(() => {
    return () => {
      previewsRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, []);

  const handleClose = () => {
    if (submitting) return;
    setIsDragging(false);
    clearPreviews();
    onOpenChange(false);
  };

  const addFiles = (incoming: File[]) => {
    if (isEditMode || incoming.length === 0) return;

    const media = incoming
      .filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/"))
      .map(normalizeMediaFile);

    if (media.length < incoming.length) {
      toast.warning("Chỉ hỗ trợ tệp hình ảnh hoặc video.");
    }
    if (media.length === 0) return;

    const available = MAX_MEDIA - previews.length;
    if (available <= 0) {
      toast.warning(`Mỗi bài viết tối đa ${MAX_MEDIA} ảnh hoặc video.`);
      return;
    }

    const accepted = media.slice(0, available);
    if (media.length > available) {
      toast.warning(`Chỉ thêm tối đa ${MAX_MEDIA} tệp media.`);
    }

    const mapped: PreviewFile[] = accepted.map((file) => ({
      file,
      url: URL.createObjectURL(file),
      isVideo: file.type.startsWith("video/"),
    }));
    setPreviews((prev) => [...prev, ...mapped]);
  };

  const handleSelectFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files ?? []);
    e.target.value = "";
    addFiles(selected);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (isEditMode || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (isEditMode) return;
    e.preventDefault();
    setIsDragging(false);
    addFiles(Array.from(e.dataTransfer.files));
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    if (isEditMode) return;
    const pasted = Array.from(e.clipboardData.items)
      .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter((f): f is File => Boolean(f));
    if (pasted.length === 0) return;
    e.preventDefault();
    addFiles(pasted);
  };

  const removePreview = (index: number) => {
    setPreviews((prev) => {
      const target = prev[index];
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((_, i) => i !== index);
    });
  };

  const parseTags = () =>
    tagsInput
      .split(/[,\s]+/)
      .map((t) => t.replace(/^#/, "").trim())
      .filter(Boolean);

  const canSubmit = isEditMode
    ? caption.trim().length > 0 || (editingPost?.media.length ?? 0) > 0
    : caption.trim().length > 0 || previews.length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || submitting) return;

    setSubmitting(true);
    try {
      const tags = parseTags();
      if (isEditMode && editingPost) {
        await updatePost(editingPost._id, {
          caption: caption.trim(),
          visibility,
          tags,
          location: locationInput.trim()
            ? { name: locationInput.trim() }
            : null,
        });
      } else {
        await createPost({
          caption: caption.trim(),
          files: previews.map((p) => p.file),
          visibility,
          tags,
          location: locationInput.trim(),
        });
      }
      clearPreviews();
      onOpenChange(false);
    } catch {
      toast.error(
        isEditMode
          ? "Không thể cập nhật bài viết. Vui lòng thử lại."
          : "Không thể đăng bài viết. Vui lòng thử lại.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? handleClose() : onOpenChange(true))}>
      <DialogContent
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onPaste={handlePaste}
        className={cn(
          "max-w-xl p-0 overflow-hidden gap-0",
          isDragging && "ring-2 ring-primary",
        )}
      >
        <DialogHeader className="border-b border-border px-5 py-4">
          <DialogTitle>
            {isEditMode ? "Chỉnh sửa bài viết" : "Tạo bài viết mới"}
          </DialogTitle>
          <DialogDescription>
            {isEditMode
              ? "Cập nhật nội dung, thẻ hoặc quyền riêng tư cho bài viết của bạn."
              : "Chia sẻ khoảnh khắc, hình ảnh hoặc video cùng cộng đồng UITSocial."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {/* Author + Visibility */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <UserAvatar
                type="card"
                name={user?.fullName ?? ""}
                avatarUrl={user?.avatarUrl}
              />
              <div>
                <p className="text-sm font-semibold text-foreground">
                  {user?.fullName}
                </p>
                {user?.username ? (
                  <p className="text-xs text-muted-foreground">
                    @{user.username}
                  </p>
                ) : null}
              </div>
            </div>

            <div
              role="radiogroup"
              aria-label="Quyền riêng tư bài viết"
              className="inline-flex rounded-full border border-border bg-muted/60 p-0.5"
            >
              {VISIBILITY_OPTIONS.map(({ value, label, icon: Icon }) => {
                const selected = visibility === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setVisibility(value)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-smooth",
                      selected
                        ? "bg-card text-primary shadow-2xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Caption */}
          <textarea
            rows={4}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Bạn đang nghĩ gì hôm nay?"
            aria-label="Nội dung bài viết"
            autoFocus
            className="w-full resize-none rounded-xl border border-input bg-card px-3.5 py-3 text-[15px] leading-relaxed text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 dark:bg-muted/30"
          />

          {/* Metadata inputs */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="relative">
              <Tag
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="Thẻ (vd: uit, cntt, chia-se)"
                aria-label="Thẻ bài viết"
                className="h-9 pl-9 text-xs"
              />
            </div>

            <div className="relative">
              <MapPin
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={locationInput}
                onChange={(e) => setLocationInput(e.target.value)}
                placeholder="Địa điểm (tùy chọn)"
                aria-label="Địa điểm"
                className="h-9 pl-9 text-xs"
              />
            </div>
          </div>

          {/* Media picker (create mode only — backend PUT updates metadata/caption only) */}
          {!isEditMode ? (
            <div className="space-y-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                onChange={handleSelectFiles}
                className="hidden"
              />

              {previews.length > 0 ? (
                <div className="grid max-h-48 grid-cols-3 gap-2 overflow-y-auto rounded-xl border border-border bg-muted/30 p-2 beautiful-scrollbar sm:grid-cols-4">
                  {previews.map((item, idx) => (
                    <div
                      key={item.url}
                      className="relative aspect-square overflow-hidden rounded-lg bg-muted"
                    >
                      {item.isVideo ? (
                        <video
                          src={item.url}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <img
                          src={item.url}
                          alt={`Xem trước ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => removePreview(idx)}
                        aria-label={`Xóa tệp ${idx + 1}`}
                        className="absolute top-1 right-1 flex size-6 cursor-pointer items-center justify-center rounded-full bg-slate-950/75 text-white hover:bg-slate-950"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}

              <div
                className={cn(
                  "flex items-center justify-between gap-2 rounded-xl border border-dashed px-3.5 py-2.5 transition-smooth",
                  isDragging
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-muted/30 text-muted-foreground",
                )}
              >
                <span className="text-xs">
                  {isDragging
                    ? "Thả ảnh / video vào đây..."
                    : `Kéo thả, dán (Ctrl+V) hoặc chọn ảnh / video (${previews.length}/${MAX_MEDIA})`}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={previews.length >= MAX_MEDIA}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImagePlus className="size-4" aria-hidden="true" />
                  <span>Thêm ảnh / video</span>
                </Button>
              </div>
            </div>
          ) : null}

          <DialogFooter className="border-t border-border pt-3">
            <Button
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={handleClose}
            >
              Huỷ
            </Button>
            <Button
              type="submit"
              loading={submitting}
              disabled={!canSubmit || submitting}
            >
              {submitting
                ? isEditMode
                  ? "Đang lưu..."
                  : "Đang đăng..."
                : isEditMode
                  ? "Lưu thay đổi"
                  : "Đăng bài"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
