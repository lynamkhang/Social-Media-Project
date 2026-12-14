import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import {
  Globe,
  Heart,
  Lock,
  MapPin,
  MessageCircle,
  Send,
  Share2,
  Trash2,
  Users,
} from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { usePostStore } from "@/stores/usePostStore";
import type {
  Post,
  PostAuthor,
  PostComment,
  PostVisibility,
} from "@/types/post";
import { cn, formatOnlineTime } from "@/lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import UserAvatar from "../profile/UserAvatar";
import { PostMediaGrid } from "./PostMediaGrid";

const VISIBILITY_META: Record<
  PostVisibility,
  { label: string; icon: typeof Globe }
> = {
  public: { label: "Công khai", icon: Globe },
  friends: { label: "Bạn bè", icon: Users },
  private: { label: "Chỉ mình tôi", icon: Lock },
};

const EMPTY_COMMENTS: PostComment[] = [];

interface CommentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  post: Post;
  author: PostAuthor;
  isOwner: boolean;
  onShare: () => void;
}

export function CommentModal({
  open,
  onOpenChange,
  post,
  author,
  isOwner,
  onShare,
}: CommentModalProps) {
  const currentUser = useAuthStore((s) => s.user);
  const currentUserId = currentUser?._id;
  const liked = usePostStore((s) => Boolean(s.likedPostIds[post._id]));
  const comments = usePostStore(
    (s) => s.commentsByPost[post._id] ?? EMPTY_COMMENTS,
  );
  const toggleLike = usePostStore((s) => s.toggleLike);
  const addComment = usePostStore((s) => s.addComment);
  const deleteComment = usePostStore((s) => s.deleteComment);

  const [commentText, setCommentText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const endOfCommentsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  const vis = VISIBILITY_META[post.visibility] ?? VISIBILITY_META.public;
  const VisIcon = vis.icon;
  const locationName =
    typeof post.location?.name === "string" ? post.location.name : "";

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    addComment(post._id, commentText);
    setCommentText("");
    requestAnimationFrame(() => {
      endOfCommentsRef.current?.scrollIntoView({ behavior: "smooth" });
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] max-w-2xl flex-col gap-0 overflow-hidden p-0">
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
                onClick={() => onOpenChange(false)}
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
                    onClick={() => onOpenChange(false)}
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
                  <span
                    key={tag}
                    className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            ) : null}

            <PostMediaGrid media={post.media ?? []} />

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
              Bình luận ({comments.length})
            </h3>

            {comments.length > 0 ? (
              <ul className="space-y-3">
                {comments.map((comment) => {
                  const canDelete = Boolean(
                    currentUserId &&
                      (isOwner || comment.author._id === currentUserId),
                  );
                  return (
                    <li
                      key={comment._id}
                      className="flex items-start gap-2.5 text-sm"
                    >
                      <Link
                        to={`/profile/${comment.author.username || comment.author._id}`}
                        onClick={() => onOpenChange(false)}
                        className="mt-0.5 shrink-0"
                      >
                        <UserAvatar
                          type="chat"
                          name={comment.author.fullName}
                          avatarUrl={comment.author.avatarUrl}
                        />
                      </Link>
                      <div className="min-w-0 flex-1 rounded-2xl bg-muted/70 px-3.5 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <Link
                            to={`/profile/${comment.author.username || comment.author._id}`}
                            onClick={() => onOpenChange(false)}
                            className="truncate text-xs font-semibold text-foreground hover:text-primary"
                          >
                            {comment.author.fullName}
                          </Link>
                          <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                            <time dateTime={comment.createdAt}>
                              {formatOnlineTime(new Date(comment.createdAt))}
                            </time>
                            {canDelete ? (
                              <button
                                type="button"
                                aria-label="Xóa bình luận"
                                onClick={() =>
                                  deleteComment(post._id, comment._id)
                                }
                                className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-smooth hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring outline-none"
                              >
                                <Trash2
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
                              </button>
                            ) : null}
                          </div>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-foreground">
                          {comment.content}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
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
        <form
          onSubmit={handleSubmit}
          className="flex shrink-0 items-center gap-2.5 border-t border-border bg-card px-4 py-3 sm:px-6"
        >
          <UserAvatar
            type="chat"
            name={currentUser?.fullName || "UITSocial"}
            avatarUrl={currentUser?.avatarUrl}
          />
          <Input
            ref={inputRef}
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="Viết bình luận..."
            aria-label="Viết bình luận"
            className="h-10 rounded-full bg-muted/50 text-sm focus-visible:bg-card"
          />
          <Button
            type="submit"
            size="icon"
            disabled={!commentText.trim()}
            aria-label="Gửi bình luận"
            className="shrink-0 rounded-full"
          >
            <Send className="size-4" aria-hidden="true" />
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
