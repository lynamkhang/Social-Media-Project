import { memo, useEffect, useState } from "react";
import { Link } from "react-router";
import {
  CalendarDays,
  CheckCircle2,
  Globe,
  Heart,
  Lock,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Share2,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/useAuthStore";
import { usePostStore } from "@/stores/usePostStore";
import { scheduleService } from "@/services/scheduleService";
import type { Post, PostAuthor, PostMediaItem, PostVisibility } from "@/types/post";
import { formatDateDMY, UIT_PERIODS } from "@/types/schedule";
import { cn, extractApiErrorMessage, formatOnlineTime } from "@/lib/utils";
import { Card } from "../ui/card";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { ConfirmDialog } from "../ui/confirm-dialog";
import UserAvatar from "../profile/UserAvatar";
import { PostMediaGrid } from "./PostMediaGrid";
import { CreatePostModal } from "./CreatePostModal";
import { CommentModal } from "./CommentModal";

const VISIBILITY_META: Record<
  PostVisibility,
  { label: string; icon: typeof Globe }
> = {
  public: { label: "Công khai", icon: Globe },
  friends: { label: "Bạn bè", icon: Users },
  private: { label: "Chỉ mình tôi", icon: Lock },
};

const CAPTION_TRUNCATE_LIMIT = 280;
const EMPTY_MEDIA: PostMediaItem[] = [];

const getPeriodTimeRange = (start: number, end: number): string => {
  const startTime = UIT_PERIODS.find((p) => p.period === start)?.start;
  const endTime = UIT_PERIODS.find((p) => p.period === end)?.end;
  return startTime && endTime ? `${startTime}–${endTime}` : "";
};

interface PostCardProps {
  post: Post;
}

const PostCardBase = ({ post }: PostCardProps) => {
  const currentUserId = useAuthStore((s) => s.user?._id);
  const deletePost = usePostStore((s) => s.deletePost);
  const liked = usePostStore((s) => Boolean(s.likedPostIds[post._id]));
  const toggleLike = usePostStore((s) => s.toggleLike);
  const sharePost = usePostStore((s) => s.sharePost);
  const focusedCommentSeq = usePostStore((s) =>
    s.focusTarget?.postId === post._id && s.focusTarget.openComments
      ? s.focusTarget.seq
      : null,
  );
  const focusedCommentId = usePostStore((s) =>
    s.focusTarget?.postId === post._id && s.focusTarget.openComments
      ? (s.focusTarget.commentId ?? null)
      : null,
  );

  const [expanded, setExpanded] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [highlightComment, setHighlightComment] = useState<{
    id: string | null;
    seq: number;
  } | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [appliedNotice, setAppliedNotice] = useState(
    Boolean(post.scheduleNoticeMeta?.isApplied),
  );
  const [applyingNotice, setApplyingNotice] = useState(false);

  useEffect(() => {
    if (post.scheduleNoticeMeta?.isApplied) {
      setAppliedNotice(true);
    }
  }, [post.scheduleNoticeMeta?.isApplied]);

  useEffect(() => {
    if (focusedCommentSeq === null) return;
    requestAnimationFrame(() => {
      document
        .getElementById(`post-${post._id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    setHighlightComment({ id: focusedCommentId, seq: focusedCommentSeq });
    setCommentsOpen(true);
    usePostStore.getState().setFocusTarget(null);
  }, [focusedCommentSeq, focusedCommentId, post._id]);

  const author: PostAuthor =
    typeof post.userId === "string"
      ? { _id: post.userId, fullName: "Thành viên UITSocial" }
      : post.userId;

  const isOwner = Boolean(currentUserId && author._id === currentUserId);
  const vis = VISIBILITY_META[post.visibility] ?? VISIBILITY_META.public;
  const VisIcon = vis.icon;

  const caption = post.caption ?? "";
  const isLongCaption = caption.length > CAPTION_TRUNCATE_LIMIT;
  const displayedCaption =
    isLongCaption && !expanded
      ? `${caption.slice(0, CAPTION_TRUNCATE_LIMIT).trimEnd()}...`
      : caption;

  const locationName =
    typeof post.location?.name === "string" ? post.location.name : "";

  const notice = post.scheduleNotice;
  const lecturerName =
    notice && typeof notice.lecturerId === "object" && notice.lecturerId !== null
      ? notice.lecturerId.fullName
      : "";
  const cancelPeriodText = (() => {
    if (!notice?.cancelStartPeriod) return "";
    const start = notice.cancelStartPeriod;
    const end =
      notice.cancelEndPeriod && notice.cancelEndPeriod >= start
        ? notice.cancelEndPeriod
        : start;
    const label = start === end ? `Tiết ${start}` : `Tiết ${start}–${end}`;
    const timeRange = getPeriodTimeRange(start, end);
    return timeRange ? `${label} (${timeRange})` : label;
  })();
  const makeupTimeText = notice?.makeup
    ? getPeriodTimeRange(notice.makeup.startPeriod, notice.makeup.endPeriod)
    : "";

  const handleApplyNotice = async () => {
    if (!notice || applyingNotice || appliedNotice) return;
    setApplyingNotice(true);
    try {
      await scheduleService.applyNotice(notice._id);
      setAppliedNotice(true);
      toast.success("Đã áp dụng thay đổi vào lịch học của bạn");
    } catch (error) {
      toast.error(
        extractApiErrorMessage(error, "Không thể áp dụng thay đổi lịch học."),
      );
    } finally {
      setApplyingNotice(false);
    }
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await deletePost(post._id);
      setDeleteOpen(false);
    } catch {
      toast.error("Không thể xóa bài viết. Vui lòng thử lại.");
    } finally {
      setDeleting(false);
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/posts/${post._id}`;
    const shareTitle = `Bài viết của ${author.fullName} trên UITSocial`;

    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({
          title: shareTitle,
          text: caption.slice(0, 120) || shareTitle,
          url: shareUrl,
        });
        void sharePost(post._id);
        return;
      }

      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        void sharePost(post._id);
        toast.success("Đã sao chép liên kết bài viết!");
        return;
      }

      toast.info(shareUrl);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast.error("Không thể chia sẻ bài viết lúc này.");
    }
  };

  return (
    <>
      <Card id={`post-${post._id}`} className="p-5 sm:p-6">
        {/* Header */}
        <header className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <Link
              to={`/profile/${author.username || author._id}`}
              className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <UserAvatar
                type="sidebar"
                name={author.fullName}
                avatarUrl={author.avatarUrl}
              />
            </Link>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2">
                <Link
                  to={`/profile/${author.username || author._id}`}
                  className="truncate text-base font-semibold text-foreground hover:text-primary transition-smooth"
                >
                  {author.fullName}
                </Link>
                {author.username ? (
                  <span className="truncate text-xs text-muted-foreground">
                    @{author.username}
                  </span>
                ) : null}
              </div>

              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
                <time dateTime={post.createdAt}>
                  {formatOnlineTime(new Date(post.createdAt))}
                </time>
                <span aria-hidden="true">·</span>
                <span
                  title={vis.label}
                  className="inline-flex items-center gap-1"
                >
                  <VisIcon className="size-3" aria-hidden="true" />
                  <span>{vis.label}</span>
                </span>
                {locationName ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-0.5 truncate max-w-[180px]">
                      <MapPin className="size-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{locationName}</span>
                    </span>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          {isOwner ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Tùy chọn bài viết"
                  className="rounded-full text-muted-foreground hover:text-foreground"
                >
                  <MoreHorizontal className="size-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-44">
                <DropdownMenuItem onSelect={() => setEditOpen(true)}>
                  <Pencil aria-hidden="true" />
                  <span>Chỉnh sửa</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => setDeleteOpen(true)}
                >
                  <Trash2 aria-hidden="true" />
                  <span>Xóa bài viết</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </header>

        {/* Body */}
        {caption ? (
          <div className="mt-3.5 text-base leading-relaxed text-foreground whitespace-pre-wrap break-words">
            {displayedCaption}
            {isLongCaption ? (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="ml-1.5 cursor-pointer text-sm font-medium text-primary hover:underline"
              >
                {expanded ? "Thu gọn" : "Xem thêm"}
              </button>
            ) : null}
          </div>
        ) : null}

        {post.tags && post.tags.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {post.tags.map((tag) => (
              <Link
                key={tag}
                to={`/?tag=${encodeURIComponent(tag)}`}
                className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground hover:bg-primary/15 hover:text-primary transition-smooth"
              >
                #{tag}
              </Link>
            ))}
          </div>
        ) : null}

        {notice ? (
          <div className="mt-3 rounded-xl border border-primary/25 bg-secondary/55 p-3.5 text-sm dark:border-primary/30 dark:bg-secondary/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Đã được giảng viên xác nhận · {notice.classCode}
                  {lecturerName ? ` · ${lecturerName}` : ""}
                </span>
              </span>
              <Link
                to="/schedule"
                className="text-xs font-medium text-primary hover:underline"
              >
                Mở lịch học
              </Link>
            </div>

            {notice.cancelDate || notice.makeup ? (
              <div className="mt-2 space-y-1 text-xs text-foreground">
                {notice.cancelDate ? (
                  <p>
                    <span className="font-semibold text-destructive">Nghỉ:</span>{" "}
                    {formatDateDMY(notice.cancelDate)}
                    {cancelPeriodText ? ` · ${cancelPeriodText}` : ""}
                  </p>
                ) : null}
                {notice.makeup ? (
                  <p>
                    <span className="font-semibold text-success">Học bù:</span>{" "}
                    {formatDateDMY(notice.makeup.date)} · Tiết{" "}
                    {notice.makeup.startPeriod}–{notice.makeup.endPeriod}
                    {makeupTimeText ? ` (${makeupTimeText})` : ""}
                    {notice.makeup.room ? ` · Phòng ${notice.makeup.room}` : ""}
                  </p>
                ) : null}
              </div>
            ) : null}

            {post.scheduleNoticeMeta?.isEnrolled ? (
              <div className="mt-2.5 flex items-center justify-end">
                {appliedNotice ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2.5 py-1 text-xs font-semibold text-success">
                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    <span>Đã áp dụng</span>
                  </span>
                ) : (
                  <Button
                    type="button"
                    size="xs"
                    loading={applyingNotice}
                    onClick={() => void handleApplyNotice()}
                  >
                    Áp dụng vào lịch
                  </Button>
                )}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Media */}
        <PostMediaGrid media={post.media ?? EMPTY_MEDIA} />

        {/* Actions */}
        <footer className="mt-3 flex items-center gap-1">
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
            aria-label="Mở bình luận"
            aria-haspopup="dialog"
            onClick={() => setCommentsOpen(true)}
            className={cn(
              "h-9 gap-1.5 rounded-lg px-2.5 text-muted-foreground hover:text-foreground",
              commentsOpen && "text-primary hover:text-primary",
            )}
          >
            <MessageCircle className="size-4" aria-hidden="true" />
            {post.commentsCount > 0 ? <span>{post.commentsCount}</span> : null}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Chia sẻ bài viết"
            onClick={handleShare}
            className="h-9 gap-1.5 rounded-lg px-2.5 text-muted-foreground hover:text-foreground"
          >
            <Share2 className="size-4" aria-hidden="true" />
            {post.sharesCount > 0 ? <span>{post.sharesCount}</span> : null}
          </Button>
        </footer>
      </Card>

      {commentsOpen ? (
        <CommentModal
          open={commentsOpen}
          onOpenChange={(next) => {
            setCommentsOpen(next);
            if (!next) setHighlightComment(null);
          }}
          post={post}
          author={author}
          isOwner={isOwner}
          onShare={handleShare}
          highlightCommentId={highlightComment?.id ?? null}
          focusSeq={highlightComment?.seq ?? null}
        />
      ) : null}

      {isOwner && editOpen ? (
        <CreatePostModal
          open={editOpen}
          onOpenChange={setEditOpen}
          editingPost={post}
        />
      ) : null}

      {isOwner && deleteOpen ? (
        <ConfirmDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          title="Xóa bài viết này?"
          description="Bài viết cùng toàn bộ ảnh/video đính kèm sẽ bị xóa vĩnh viễn và không thể khôi phục."
          confirmLabel="Xóa bài viết"
          loading={deleting}
          onConfirm={handleConfirmDelete}
        />
      ) : null}
    </>
  );
};

export const PostCard = memo(PostCardBase);
