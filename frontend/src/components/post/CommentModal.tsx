import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { Link } from "react-router";
import {
  EyeOff,
  Flag,
  Globe,
  Heart,
  ImagePlus,
  Lock,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Pin,
  PinOff,
  Reply,
  Send,
  Share2,
  SmilePlus,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/useAuthStore";
import { usePostStore } from "@/stores/usePostStore";
import type {
  Post,
  PostAuthor,
  PostComment,
  PostMediaItem,
  PostVisibility,
} from "@/types/post";
import {
  cn,
  formatOnlineTime,
  getEmojiSizeClass,
  isOversizedMediaFile,
  normalizeMediaFile,
  REACTION_OPTIONS,
  type ReactionType,
} from "@/lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import UserAvatar from "../profile/UserAvatar";
import EmojiPicker from "../chat/EmojiPicker";
import { PostMediaGrid } from "./PostMediaGrid";

const VISIBILITY_META: Record<
  PostVisibility,
  { label: string; icon: typeof Globe }
> = {
  public: { label: "Công khai", icon: Globe },
  friends: { label: "Bạn bè", icon: Users },
  private: { label: "Chỉ mình tôi", icon: Lock },
};

const REACTION_MAP = Object.fromEntries(
  REACTION_OPTIONS.map((r) => [r.type, r]),
) as Record<ReactionType, (typeof REACTION_OPTIONS)[number]>;

const EMPTY_COMMENTS: PostComment[] = [];
const EMPTY_MEDIA: PostMediaItem[] = [];
const MAX_COMMENT_MEDIA = 4;

interface PreviewFile {
  file: File;
  url: string;
  isVideo: boolean;
}

interface CommentItemProps {
  comment: PostComment;
  isPostAuthor: boolean;
  isCommentAuthor: boolean;
  isPostOwner: boolean;
  hidden?: boolean;
  canEdit: boolean;
  isReply?: boolean;
  highlighted?: boolean;
  onEdit: (commentId: string, content: string) => void;
  onDelete: (commentId: string) => void;
  onPin: (commentId: string) => void;
  onHide: (commentId: string) => void;
  onUnhide: (commentId: string) => void;
  onReport: () => void;
  onReply: (comment: PostComment) => void;
  onReact: (commentId: string, reaction: ReactionType | null) => void;
  onPreviewImage: (url: string) => void;
  onNavigateProfile: () => void;
}

const CommentItem = memo(function CommentItem({
  comment,
  isPostAuthor,
  isCommentAuthor,
  isPostOwner,
  hidden = false,
  canEdit,
  isReply = false,
  highlighted = false,
  onEdit,
  onDelete,
  onPin,
  onHide,
  onUnhide,
  onReport,
  onReply,
  onReact,
  onPreviewImage,
  onNavigateProfile,
}: CommentItemProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(comment.content);
  const hoverTimerRef = useRef<number | null>(null);
  const emojiSizeClass = getEmojiSizeClass(comment.content);

  const canPin = !comment.pending && isPostOwner && !isReply && !comment.isHidden;
  const canDelete = !comment.pending && (isCommentAuthor || isPostOwner);
  const canHide = !comment.pending && !isCommentAuthor;
  const canReport = !comment.pending && !isCommentAuthor;
  const showMenu = canPin || canDelete || canHide || canReport;

  const clearHoverTimer = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearHoverTimer, [clearHoverTimer]);

  const scheduleOpen = () => {
    if (comment.pending) return;
    clearHoverTimer();
    hoverTimerRef.current = window.setTimeout(() => setPickerOpen(true), 250);
  };

  const scheduleClose = () => {
    clearHoverTimer();
    hoverTimerRef.current = window.setTimeout(() => setPickerOpen(false), 200);
  };

  const activeReaction = comment.myReaction
    ? REACTION_MAP[comment.myReaction]
    : null;
  const reactionEntries = REACTION_OPTIONS.filter(
    (opt) => (comment.reactions?.[opt.type] ?? 0) > 0,
  ).sort(
    (a, b) => (comment.reactions?.[b.type] ?? 0) - (comment.reactions?.[a.type] ?? 0),
  );
  const totalReactions = reactionEntries.reduce(
    (sum, opt) => sum + (comment.reactions?.[opt.type] ?? 0),
    0,
  );
  const reactionSummary = reactionEntries
    .map((r) => `${r.label}: ${comment.reactions?.[r.type] ?? 0}`)
    .join(" · ");

  if (hidden) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <span>Đã ẩn bình luận này</span>
        <button
          type="button"
          onClick={() => onUnhide(comment._id)}
          className="cursor-pointer font-medium text-primary hover:underline"
        >
          Hoàn tác
        </button>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex items-start gap-2.5 text-sm transition-opacity",
        (comment.pending || (isPostOwner && comment.isHidden)) && "opacity-60",
      )}
    >
      <Link
        to={`/profile/${comment.author.username || comment.author._id}`}
        onClick={onNavigateProfile}
        className="mt-0.5 shrink-0"
      >
        <UserAvatar
          type="chat"
          name={comment.author.fullName}
          avatarUrl={comment.author.avatarUrl}
        />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col items-start">
        <div
          className={cn(
            "w-fit max-w-full transition-smooth",
            emojiSizeClass
              ? "px-1 py-0.5 rounded-2xl"
              : "rounded-2xl bg-muted/70 px-3.5 py-2",
            isPostOwner && comment.isHidden && "border border-dashed border-border",
            highlighted && "ring-2 ring-primary bg-primary/10",
          )}
        >
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Link
                to={`/profile/${comment.author.username || comment.author._id}`}
                onClick={onNavigateProfile}
                className="truncate text-xs font-semibold text-foreground hover:text-primary"
              >
                {comment.author.fullName}
              </Link>
              {isPostAuthor ? (
                <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary">
                  Tác giả
                </span>
              ) : null}
              {comment.isPinned ? (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-600 dark:text-amber-400">
                  <Pin className="size-2.5" aria-hidden="true" />
                  <span>Đã ghim</span>
                </span>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
              <time dateTime={comment.createdAt}>
                {formatOnlineTime(new Date(comment.createdAt))}
              </time>
              {comment.editedAt ? (
                <span
                  title={`Chỉnh sửa lúc ${new Date(comment.editedAt).toLocaleString("vi-VN")}`}
                  className="italic text-muted-foreground/85"
                >
                  · Đã chỉnh sửa
                </span>
              ) : null}
              {isPostOwner && comment.isHidden ? (
                <span className="inline-flex items-center gap-0.5 italic text-muted-foreground">
                  · <EyeOff className="size-3" aria-hidden="true" /> Đã ẩn
                </span>
              ) : null}
              {showMenu ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Tùy chọn bình luận"
                      className="flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-smooth hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none"
                    >
                      <MoreHorizontal className="size-3.5" aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    {canPin ? (
                      <DropdownMenuItem onSelect={() => onPin(comment._id)}>
                        {comment.isPinned ? (
                          <PinOff aria-hidden="true" />
                        ) : (
                          <Pin aria-hidden="true" />
                        )}
                        <span>
                          {comment.isPinned
                            ? "Bỏ ghim bình luận"
                            : "Ghim bình luận"}
                        </span>
                      </DropdownMenuItem>
                    ) : null}
                    {canDelete ? (
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => onDelete(comment._id)}
                      >
                        <Trash2 aria-hidden="true" />
                        <span>Xóa bình luận</span>
                      </DropdownMenuItem>
                    ) : null}
                    {canHide ? (
                      <DropdownMenuItem
                        onSelect={() =>
                          isPostOwner && comment.isHidden
                            ? onUnhide(comment._id)
                            : onHide(comment._id)
                        }
                      >
                        <EyeOff aria-hidden="true" />
                        <span>
                          {isPostOwner && comment.isHidden
                            ? "Hiện lại bình luận"
                            : "Ẩn bình luận"}
                        </span>
                      </DropdownMenuItem>
                    ) : null}
                    {canReport ? (
                      <DropdownMenuItem onSelect={onReport}>
                        <Flag aria-hidden="true" />
                        <span>Báo cáo bình luận</span>
                      </DropdownMenuItem>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          </div>
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = editText.trim();
                const hasMedia = (comment.media?.length ?? 0) > 0;
                if (!trimmed && !hasMedia) return;
                onEdit(comment._id, trimmed);
                setEditing(false);
              }}
              className="mt-1.5 flex items-center gap-1.5"
            >
              <Input
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setEditText(comment.content);
                    setEditing(false);
                  }
                }}
                autoFocus
                aria-label="Chỉnh sửa bình luận"
                className="h-8 min-w-[200px] bg-card text-sm"
              />
              <Button
                type="submit"
                size="xs"
                disabled={!editText.trim() && (comment.media?.length ?? 0) === 0}
              >
                Lưu
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => {
                  setEditText(comment.content);
                  setEditing(false);
                }}
              >
                Huỷ
              </Button>
            </form>
          ) : emojiSizeClass ? (
            <>
              {isReply && comment.replyToUser?.fullName ? (
                <p className="mt-1 text-xs font-semibold text-primary">
                  @{comment.replyToUser.fullName}
                </p>
              ) : null}
              <p className={cn("mt-1.5", emojiSizeClass)}>{comment.content}</p>
            </>
          ) : comment.content || (isReply && comment.replyToUser?.fullName) ? (
            <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-foreground">
              {isReply && comment.replyToUser?.fullName ? (
                <span className="mr-1.5 font-semibold text-primary">
                  @{comment.replyToUser.fullName}
                </span>
              ) : null}
              {comment.content}
            </p>
          ) : null}
        </div>

        {comment.media && comment.media.length > 0 ? (
          <div
            className={cn(
              "mt-1.5 grid gap-1.5 max-w-xs",
              comment.media.length > 1 ? "grid-cols-2" : "grid-cols-1",
            )}
          >
            {comment.media.map((item, idx) =>
              item.type === "video" ? (
                <video
                  key={item.publicId || item.url || idx}
                  src={item.url}
                  controls
                  preload="metadata"
                  className="max-h-56 w-full rounded-xl bg-slate-950 object-contain"
                />
              ) : (
                <button
                  key={item.publicId || item.url || idx}
                  type="button"
                  onClick={() => onPreviewImage(item.url)}
                  aria-label={`Xem ảnh bình luận ${idx + 1}`}
                  className="overflow-hidden rounded-xl border border-border/60 bg-muted/40 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <img
                    src={item.url}
                    alt={`Ảnh bình luận ${idx + 1}`}
                    loading="lazy"
                    className={cn(
                      "w-full object-cover",
                      comment.media!.length > 1 ? "aspect-square" : "max-h-56",
                    )}
                  />
                </button>
              ),
            )}
          </div>
        ) : null}

        {/* Reaction + Reply bar */}
        <div className="mt-1 flex max-w-full flex-wrap items-center gap-3 px-2">
          <div className="flex items-center gap-2 text-xs">
            <PopoverPrimitive.Root
              open={pickerOpen && !comment.pending}
              onOpenChange={(next) => {
                clearHoverTimer();
                setPickerOpen(next);
              }}
            >
              <PopoverPrimitive.Anchor asChild>
                <div
                  className="inline-flex items-center gap-1"
                  onMouseEnter={scheduleOpen}
                  onMouseLeave={scheduleClose}
                >
                  <button
                    type="button"
                    disabled={comment.pending}
                    aria-pressed={Boolean(activeReaction)}
                    onClick={() => {
                      clearHoverTimer();
                      setPickerOpen(false);
                      onReact(comment._id, activeReaction ? null : "like");
                    }}
                    className={cn(
                      "cursor-pointer font-medium transition-smooth hover:underline disabled:cursor-default disabled:no-underline",
                      activeReaction
                        ? activeReaction.colorClass
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {activeReaction
                      ? `${activeReaction.emoji} ${activeReaction.label}`
                      : "Thích"}
                  </button>

                  {!comment.pending ? (
                    <PopoverPrimitive.Trigger asChild>
                      <button
                        type="button"
                        aria-label="Chọn cảm xúc khác"
                        className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-smooth hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none"
                      >
                        <SmilePlus className="size-3.5" aria-hidden="true" />
                      </button>
                    </PopoverPrimitive.Trigger>
                  ) : null}
                </div>
              </PopoverPrimitive.Anchor>

              <PopoverPrimitive.Portal>
                <PopoverPrimitive.Content
                  side="top"
                  align="start"
                  sideOffset={6}
                  collisionPadding={8}
                  onOpenAutoFocus={(e) => e.preventDefault()}
                  onMouseEnter={clearHoverTimer}
                  onMouseLeave={scheduleClose}
                  role="group"
                  aria-label="Chọn cảm xúc bình luận"
                  className="z-50 flex items-center gap-1 rounded-full border border-border bg-popover px-2 py-1.5 shadow-[var(--shadow-popover)] outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 duration-150"
                >
                  {REACTION_OPTIONS.map((opt) => (
                    <button
                      key={opt.type}
                      type="button"
                      title={opt.label}
                      aria-label={opt.label}
                      aria-pressed={comment.myReaction === opt.type}
                      onClick={() => {
                        clearHoverTimer();
                        onReact(comment._id, opt.type);
                        setPickerOpen(false);
                      }}
                      className={cn(
                        "flex size-8 cursor-pointer items-center justify-center rounded-full text-lg transition-transform hover:scale-125 focus-visible:ring-2 focus-visible:ring-ring outline-none",
                        comment.myReaction === opt.type && "bg-primary/15",
                      )}
                    >
                      {opt.emoji}
                    </button>
                  ))}
                </PopoverPrimitive.Content>
              </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>

            {!comment.pending ? (
              <button
                type="button"
                onClick={() => onReply(comment)}
                className="cursor-pointer font-medium text-muted-foreground transition-smooth hover:text-foreground hover:underline"
              >
                Trả lời
              </button>
            ) : null}

            {canEdit && !editing ? (
              <button
                type="button"
                onClick={() => {
                  setEditText(comment.content);
                  setEditing(true);
                }}
                className="cursor-pointer font-medium text-muted-foreground transition-smooth hover:text-foreground hover:underline"
              >
                Sửa
              </button>
            ) : null}
          </div>

          {totalReactions > 0 ? (
            <span
              title={reactionSummary}
              aria-label={`${totalReactions} cảm xúc — ${reactionSummary}`}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                activeReaction
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border bg-card text-muted-foreground",
              )}
            >
              <span aria-hidden="true">
                {reactionEntries
                  .slice(0, 3)
                  .map((r) => r.emoji)
                  .join("")}
              </span>
              <span>{totalReactions}</span>
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
});

interface CommentComposerProps {
  inputRef: RefObject<HTMLInputElement | null>;
  replyingTo: PostComment | null;
  onCancelReply: () => void;
  onSubmitComment: (content: string, files: File[]) => void;
}

const CommentComposer = memo(function CommentComposer({
  inputRef,
  replyingTo,
  onCancelReply,
  onSubmitComment,
}: CommentComposerProps) {
  const fullName = useAuthStore((s) => s.user?.fullName);
  const avatarUrl = useAuthStore((s) => s.user?.avatarUrl);
  const [commentText, setCommentText] = useState("");
  const [previews, setPreviews] = useState<PreviewFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewsRef = useRef<PreviewFile[]>([]);
  previewsRef.current = previews;

  useEffect(() => {
    return () => {
      previewsRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, []);

  const clearPreviews = () => {
    setPreviews((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.url));
      return [];
    });
  };

  const addFiles = (incoming: File[]) => {
    if (incoming.length === 0) return;

    const validType = incoming.filter(
      (f) => f.type.startsWith("image/") || f.type.startsWith("video/"),
    );
    if (validType.length < incoming.length) {
      toast.warning("Chỉ hỗ trợ tệp hình ảnh hoặc video.");
    }
    const media = validType
      .filter((f) => !isOversizedMediaFile(f))
      .map(normalizeMediaFile);
    if (media.length < validType.length) {
      toast.warning("Mỗi tệp hình ảnh hoặc video tối đa 20MB.");
    }
    if (media.length === 0) return;

    const available = MAX_COMMENT_MEDIA - previewsRef.current.length;
    if (available <= 0) {
      toast.warning(`Mỗi bình luận tối đa ${MAX_COMMENT_MEDIA} ảnh hoặc video.`);
      return;
    }

    const accepted = media.slice(0, available);
    if (media.length > available) {
      toast.warning(`Chỉ thêm tối đa ${MAX_COMMENT_MEDIA} tệp media.`);
    }

    const mapped: PreviewFile[] = accepted.map((file) => ({
      file,
      url: URL.createObjectURL(file),
      isVideo: file.type.startsWith("video/"),
    }));
    setPreviews((prev) => [...prev, ...mapped]);
  };

  const removePreview = (index: number) => {
    setPreviews((prev) => {
      const target = prev[index];
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((_, i) => i !== index);
    });
  };

  const handleSelectFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files ?? []);
    e.target.value = "";
    addFiles(selected);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    addFiles(Array.from(e.dataTransfer.files));
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const fromItems = Array.from(e.clipboardData.items)
      .filter(
        (item) =>
          item.kind === "file" &&
          (item.type.startsWith("image/") || item.type.startsWith("video/")),
      )
      .map((item) => item.getAsFile())
      .filter((f): f is File => Boolean(f));
    const pasted =
      fromItems.length > 0
        ? fromItems
        : Array.from(e.clipboardData.files).filter(
            (f) => f.type.startsWith("image/") || f.type.startsWith("video/"),
          );
    if (pasted.length === 0) return;
    e.preventDefault();
    addFiles(pasted);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!commentText.trim() && previews.length === 0) return;
    const files = previews.map((p) => p.file);
    onSubmitComment(commentText, files);
    setCommentText("");
    clearPreviews();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && replyingTo) {
      e.stopPropagation();
      onCancelReply();
    }
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPaste={handlePaste}
      className={cn(
        "shrink-0 border-t border-border bg-card transition-smooth",
        isDragging && "bg-primary/5 ring-2 ring-inset ring-primary",
      )}
    >
      {replyingTo ? (
        <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/40 px-4 py-1.5 text-xs sm:px-6">
          <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <Reply className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">
              Đang trả lời{" "}
              <strong className="font-semibold text-foreground">
                {replyingTo.author.fullName}
              </strong>
            </span>
          </div>
          <button
            type="button"
            aria-label="Hủy trả lời bình luận"
            onClick={onCancelReply}
            className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {previews.length > 0 ? (
        <div className="flex items-center gap-2 overflow-x-auto border-b border-border/70 bg-muted/30 px-4 py-2 sm:px-6">
          {previews.map((item, idx) => (
            <div
              key={item.url}
              className="relative size-14 shrink-0 overflow-hidden rounded-lg border border-border bg-muted"
            >
              {item.isVideo ? (
                <video src={item.url} className="h-full w-full object-cover" />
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
                className="absolute top-0.5 right-0.5 flex size-5 cursor-pointer items-center justify-center rounded-full bg-slate-950/75 text-white hover:bg-slate-950"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 px-4 py-3 sm:px-6"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          onChange={handleSelectFiles}
          className="hidden"
        />
        <UserAvatar
          type="chat"
          name={fullName || "UITSocial"}
          avatarUrl={avatarUrl}
        />
        <div className="flex flex-1 items-center gap-0.5 rounded-full border border-input bg-muted/50 pr-1.5 transition-smooth focus-within:border-ring focus-within:bg-card focus-within:ring-[3px] focus-within:ring-ring/25">
          <Input
            ref={inputRef}
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isDragging
                ? "Thả ảnh / video vào đây..."
                : replyingTo
                  ? `Trả lời ${replyingTo.author.fullName}... (dán hoặc kéo thả ảnh/video)`
                  : "Viết bình luận... (dán hoặc kéo thả ảnh/video)"
            }
            aria-label="Viết bình luận"
            className="h-10 border-0 bg-transparent shadow-none focus-visible:ring-0 text-sm"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={previews.length >= MAX_COMMENT_MEDIA}
            onClick={() => fileInputRef.current?.click()}
            aria-label="Đính kèm ảnh hoặc video"
            className="rounded-full text-muted-foreground hover:text-foreground"
          >
            <ImagePlus className="size-4" aria-hidden="true" />
          </Button>
          <EmojiPicker
            onChange={(emoji) => {
              setCommentText((prev) => prev + emoji);
              inputRef.current?.focus();
            }}
          />
        </div>
        <Button
          type="submit"
          size="icon"
          disabled={!commentText.trim() && previews.length === 0}
          aria-label="Gửi bình luận"
          className="shrink-0 rounded-full"
        >
          <Send className="size-4" aria-hidden="true" />
        </Button>
      </form>
    </div>
  );
});

interface CommentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  post: Post;
  author: PostAuthor;
  isOwner: boolean;
  onShare: () => void;
  highlightCommentId?: string | null;
  focusSeq?: number | null;
}

export function CommentModal({
  open,
  onOpenChange,
  post,
  author,
  isOwner,
  onShare,
  highlightCommentId = null,
  focusSeq = null,
}: CommentModalProps) {
  const currentUserId = useAuthStore((s) => s.user?._id);
  const liked = usePostStore((s) => Boolean(s.likedPostIds[post._id]));
  const comments = usePostStore(
    (s) => s.commentsByPost[post._id] ?? EMPTY_COMMENTS,
  );
  const hiddenCommentIds = usePostStore((s) => s.hiddenCommentIds);
  const loadingComments = usePostStore((s) =>
    Boolean(s.loadingCommentsByPost[post._id]),
  );
  const hasMoreComments = usePostStore((s) =>
    Boolean(s.commentCursorsByPost[post._id]),
  );
  const loadingMoreComments = usePostStore((s) =>
    Boolean(s.loadingMoreCommentsByPost[post._id]),
  );
  const fetchComments = usePostStore((s) => s.fetchComments);
  const fetchMoreComments = usePostStore((s) => s.fetchMoreComments);
  const toggleLike = usePostStore((s) => s.toggleLike);
  const addComment = usePostStore((s) => s.addComment);
  const editComment = usePostStore((s) => s.editComment);
  const toggleHideComment = usePostStore((s) => s.toggleHideComment);
  const togglePinComment = usePostStore((s) => s.togglePinComment);
  const hideCommentForMe = usePostStore((s) => s.hideCommentForMe);
  const unhideCommentForMe = usePostStore((s) => s.unhideCommentForMe);
  const reactComment = usePostStore((s) => s.reactComment);
  const deleteComment = usePostStore((s) => s.deleteComment);

  const [replyingTo, setReplyingTo] = useState<PostComment | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const endOfCommentsRef = useRef<HTMLDivElement>(null);
  const handledFocusSeqRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) {
      setReplyingTo(null);
      setLightboxUrl(null);
      setActiveHighlightId(null);
      handledFocusSeqRef.current = null;
      return;
    }
    void fetchComments(post._id);
  }, [open, post._id, focusSeq, fetchComments]);

  useEffect(() => {
    if (!activeHighlightId) return;
    const timer = setTimeout(() => setActiveHighlightId(null), 2500);
    return () => clearTimeout(timer);
  }, [activeHighlightId]);

  useEffect(() => {
    if (!open || focusSeq === null || handledFocusSeqRef.current === focusSeq) {
      return;
    }

    if (highlightCommentId) {
      const targetEl = document.getElementById(`comment-${highlightCommentId}`);
      if (!targetEl) return;
      handledFocusSeqRef.current = focusSeq;
      setActiveHighlightId(highlightCommentId);
      requestAnimationFrame(() => {
        targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      return;
    }

    if (!loadingComments && comments.length > 0) {
      handledFocusSeqRef.current = focusSeq;
      requestAnimationFrame(() => {
        endOfCommentsRef.current?.scrollIntoView({ behavior: "smooth" });
      });
    }
  }, [open, focusSeq, highlightCommentId, loadingComments, comments]);

  const closeModal = useCallback(() => onOpenChange(false), [onOpenChange]);
  const cancelReply = useCallback(() => setReplyingTo(null), []);
  const handlePreviewImage = useCallback((url: string) => setLightboxUrl(url), []);

  const handleReplyComment = useCallback((comment: PostComment) => {
    setReplyingTo(comment);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const handleEditComment = useCallback(
    (commentId: string, content: string) => {
      void editComment(post._id, commentId, content);
    },
    [editComment, post._id],
  );

  const handleReactComment = useCallback(
    (commentId: string, reaction: ReactionType | null) => {
      void reactComment(post._id, commentId, reaction);
    },
    [reactComment, post._id],
  );

  const handleDeleteComment = useCallback(
    (commentId: string) => {
      setReplyingTo((prev) => (prev?._id === commentId ? null : prev));
      void deleteComment(post._id, commentId);
    },
    [deleteComment, post._id],
  );

  const handlePinComment = useCallback(
    (commentId: string) => {
      void togglePinComment(post._id, commentId);
    },
    [togglePinComment, post._id],
  );

  const handleHideComment = useCallback(
    (commentId: string) => {
      if (isOwner) {
        void toggleHideComment(post._id, commentId);
      } else {
        hideCommentForMe(commentId);
      }
    },
    [isOwner, toggleHideComment, post._id, hideCommentForMe],
  );

  const handleUnhideComment = useCallback(
    (commentId: string) => {
      if (isOwner) {
        void toggleHideComment(post._id, commentId);
      } else {
        unhideCommentForMe(commentId);
      }
    },
    [isOwner, toggleHideComment, post._id, unhideCommentForMe],
  );

  const handleReportComment = useCallback(() => {
    toast.success("Đã gửi báo cáo bình luận. Cảm ơn bạn đã phản hồi!");
  }, []);

  const handleSubmitComment = useCallback(
    (content: string, files: File[]) => {
      const target = replyingTo;
      setReplyingTo(null);
      void addComment(post._id, content, target, files);
      if (!target) {
        requestAnimationFrame(() => {
          endOfCommentsRef.current?.scrollIntoView({ behavior: "smooth" });
        });
      }
    },
    [addComment, post._id, replyingTo],
  );

  const { rootComments, repliesByParent } = useMemo(() => {
    const idSet = new Set(comments.map((c) => c._id));
    const roots: PostComment[] = [];
    const byParent = new Map<string, PostComment[]>();
    for (const c of comments) {
      if (c.parentId && idSet.has(c.parentId)) {
        const list = byParent.get(c.parentId);
        if (list) list.push(c);
        else byParent.set(c.parentId, [c]);
      } else {
        roots.push(c);
      }
    }
    roots.sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)));
    return { rootComments: roots, repliesByParent: byParent };
  }, [comments]);

  const vis = VISIBILITY_META[post.visibility] ?? VISIBILITY_META.public;
  const VisIcon = vis.icon;
  const locationName =
    typeof post.location?.name === "string" ? post.location.name : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          inputRef.current?.focus({ preventScroll: true });
        }}
        className="flex max-h-[90dvh] max-w-2xl flex-col gap-0 overflow-hidden p-0"
      >
        {/* Sticky Modal Header */}
        <DialogHeader className="shrink-0 border-b border-border px-5 py-3.5 sm:px-6">
          <DialogTitle className="truncate text-base">
            Bài viết của {author.fullName}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Xem đầy đủ bài viết và thảo luận bình luận cùng mọi người
          </DialogDescription>
        </DialogHeader>

        {/* Scrollable Post + Comments Body */}
        <div className="flex-1 overflow-y-auto beautiful-scrollbar">
          {/* Post Content */}
          <article className="px-5 pt-4 pb-3 sm:px-6">
            <div className="flex items-center gap-3">
              <Link
                to={`/profile/${author.username || author._id}`}
                onClick={closeModal}
                className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <UserAvatar
                  type="card"
                  name={author.fullName}
                  avatarUrl={author.avatarUrl}
                />
              </Link>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2">
                  <Link
                    to={`/profile/${author.username || author._id}`}
                    onClick={closeModal}
                    className="truncate text-[15px] font-semibold text-foreground hover:text-primary transition-smooth"
                  >
                    {author.fullName}
                  </Link>
                  {author.username ? (
                    <span className="truncate text-xs text-muted-foreground">
                      @{author.username}
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <time dateTime={post.createdAt}>
                    {formatOnlineTime(new Date(post.createdAt))}
                  </time>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <VisIcon className="size-3" aria-hidden="true" />
                    <span>{vis.label}</span>
                  </span>
                  {locationName ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-0.5 truncate max-w-[200px]">
                        <MapPin className="size-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{locationName}</span>
                      </span>
                    </>
                  ) : null}
                </div>
              </div>
            </div>

            {post.caption ? (
              <p className="mt-3.5 text-[15px] leading-relaxed text-foreground whitespace-pre-wrap break-words">
                {post.caption}
              </p>
            ) : null}

            {post.tags && post.tags.length > 0 ? (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {post.tags.map((tag) => (
                  <Link
                    key={tag}
                    to={`/?tag=${encodeURIComponent(tag)}`}
                    onClick={closeModal}
                    className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground hover:bg-primary/15 hover:text-primary transition-smooth"
                  >
                    #{tag}
                  </Link>
                ))}
              </div>
            ) : null}

            <PostMediaGrid media={post.media ?? EMPTY_MEDIA} />

            {/* Action Row */}
            <div className="mt-3 flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={liked ? "Bỏ thích bài viết" : "Thích bài viết"}
                aria-pressed={liked}
                onClick={() => toggleLike(post._id)}
                className={cn(
                  "h-9 gap-1.5 rounded-lg px-2.5 text-muted-foreground hover:text-foreground",
                  liked && "text-engagement hover:text-engagement/90",
                )}
              >
                <Heart
                  className={cn("size-4", liked && "fill-current")}
                  aria-hidden="true"
                />
                {post.likesCount > 0 ? <span>{post.likesCount}</span> : null}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="Tập trung vào ô bình luận"
                onClick={() => inputRef.current?.focus()}
                className="h-9 gap-1.5 rounded-lg px-2.5 text-primary hover:text-primary"
              >
                <MessageCircle className="size-4" aria-hidden="true" />
                {post.commentsCount > 0 ? (
                  <span>{post.commentsCount}</span>
                ) : null}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="Chia sẻ bài viết"
                onClick={onShare}
                className="h-9 gap-1.5 rounded-lg px-2.5 text-muted-foreground hover:text-foreground"
              >
                <Share2 className="size-4" aria-hidden="true" />
                {post.sharesCount > 0 ? <span>{post.sharesCount}</span> : null}
              </Button>
            </div>
          </article>

          {/* Comments List */}
          <section
            aria-label="Danh sách bình luận"
            className="border-t border-border px-5 py-4 sm:px-6"
          >
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Bình luận ({Math.max(post.commentsCount, comments.length)})
            </h3>

            {loadingComments && comments.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Đang tải bình luận...
              </p>
            ) : rootComments.length > 0 ? (
              <>
                {hasMoreComments ? (
                  <div className="mb-3 flex justify-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      loading={loadingMoreComments}
                      onClick={() => void fetchMoreComments(post._id)}
                      className="text-xs text-primary hover:text-primary"
                    >
                      Xem các bình luận trước đó
                    </Button>
                  </div>
                ) : null}
                <ul className="space-y-3">
                {rootComments.map((comment) => {
                  const isCommentAuthor = Boolean(
                    currentUserId && comment.author._id === currentUserId,
                  );
                  const canEdit = Boolean(!comment.pending && isCommentAuthor);
                  const replies = repliesByParent.get(comment._id) ?? EMPTY_COMMENTS;
                  return (
                    <li key={comment._id} id={`comment-${comment._id}`}>
                      <CommentItem
                        comment={comment}
                        isPostAuthor={comment.author._id === author._id}
                        isCommentAuthor={isCommentAuthor}
                        isPostOwner={isOwner}
                        hidden={Boolean(!isOwner && hiddenCommentIds[comment._id])}
                        canEdit={canEdit}
                        highlighted={activeHighlightId === comment._id}
                        onEdit={handleEditComment}
                        onDelete={handleDeleteComment}
                        onPin={handlePinComment}
                        onHide={handleHideComment}
                        onUnhide={handleUnhideComment}
                        onReport={handleReportComment}
                        onReply={handleReplyComment}
                        onReact={handleReactComment}
                        onPreviewImage={handlePreviewImage}
                        onNavigateProfile={closeModal}
                      />
                      {replies.length > 0 ? (
                        <ul className="mt-2 ml-9 space-y-2.5 border-l-2 border-border/60 pl-3">
                          {replies.map((reply) => {
                            const isReplyAuthor = Boolean(
                              currentUserId && reply.author._id === currentUserId,
                            );
                            const canEditReply = Boolean(
                              !reply.pending && isReplyAuthor,
                            );
                            return (
                              <li key={reply._id} id={`comment-${reply._id}`}>
                                <CommentItem
                                  comment={reply}
                                  isPostAuthor={reply.author._id === author._id}
                                  isCommentAuthor={isReplyAuthor}
                                  isPostOwner={isOwner}
                                  hidden={Boolean(!isOwner && hiddenCommentIds[reply._id])}
                                  canEdit={canEditReply}
                                  isReply
                                  highlighted={activeHighlightId === reply._id}
                                  onEdit={handleEditComment}
                                  onDelete={handleDeleteComment}
                                  onPin={handlePinComment}
                                  onHide={handleHideComment}
                                  onUnhide={handleUnhideComment}
                                  onReport={handleReportComment}
                                  onReply={handleReplyComment}
                                  onReact={handleReactComment}
                                  onPreviewImage={handlePreviewImage}
                                  onNavigateProfile={closeModal}
                                />
                              </li>
                            );
                          })}
                        </ul>
                      ) : null}
                    </li>
                  );
                })}
                </ul>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <MessageCircle
                  className="mb-2 size-7 text-muted-foreground/50"
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-foreground">
                  Chưa có bình luận nào
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Hãy là người đầu tiên chia sẻ suy nghĩ về bài viết này.
                </p>
              </div>
            )}
            <div ref={endOfCommentsRef} />
          </section>
        </div>

        {/* Sticky Comment Composer */}
        <CommentComposer
          inputRef={inputRef}
          replyingTo={replyingTo}
          onCancelReply={cancelReply}
          onSubmitComment={handleSubmitComment}
        />
      </DialogContent>

      {lightboxUrl ? (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next) setLightboxUrl(null);
          }}
        >
          <DialogContent className="max-w-4xl border-border/40 bg-slate-950/95 p-2 sm:p-4 text-white">
            <DialogTitle className="sr-only">Xem ảnh bình luận</DialogTitle>
            <img
              src={lightboxUrl}
              alt="Ảnh bình luận phóng to"
              className="mx-auto max-h-[80dvh] w-auto rounded-lg object-contain"
            />
          </DialogContent>
        </Dialog>
      ) : null}
    </Dialog>
  );
}
