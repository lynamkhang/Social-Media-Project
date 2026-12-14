import { create } from "zustand";
import { toast } from "sonner";
import { postService } from "@/services/postService";
import { useAuthStore } from "./useAuthStore";
import type {
  CommentReactionType,
  CreatePostPayload,
  Post,
  PostAuthor,
  PostComment,
  PostMediaItem,
  UpdatePostPayload,
} from "@/types/post";

export interface PostFocusTarget {
  postId: string;
  commentId?: string | null;
  openComments: boolean;
  seq: number;
}

interface PostState {
  posts: Post[];
  nextCursor: string | null;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  likedPostIds: Record<string, boolean>;
  commentsByPost: Record<string, PostComment[]>;
  hiddenCommentIds: Record<string, boolean>;
  loadingCommentsByPost: Record<string, boolean>;
  sharedDeltaByPost: Record<string, number>;
  focusTarget: PostFocusTarget | null;

  fetchPosts: (refresh?: boolean) => Promise<void>;
  fetchMorePosts: () => Promise<void>;
  ensurePostLoaded: (postId: string) => Promise<Post | null>;
  setFocusTarget: (
    target: Omit<PostFocusTarget, "seq"> | null,
  ) => void;
  fetchComments: (postId: string) => Promise<void>;
  createPost: (payload: CreatePostPayload) => Promise<void>;
  updatePost: (postId: string, payload: UpdatePostPayload) => Promise<void>;
  deletePost: (postId: string) => Promise<void>;
  toggleLike: (postId: string) => Promise<void>;
  addComment: (
    postId: string,
    content: string,
    replyTarget?: PostComment | null,
    files?: File[],
  ) => Promise<void>;
  editComment: (
    postId: string,
    commentId: string,
    content: string,
  ) => Promise<void>;
  toggleHideComment: (postId: string, commentId: string) => Promise<void>;
  hideCommentForMe: (commentId: string) => void;
  unhideCommentForMe: (commentId: string) => void;
  reactComment: (
    postId: string,
    commentId: string,
    reaction: CommentReactionType | null,
  ) => Promise<void>;
  deleteComment: (postId: string, commentId: string) => Promise<void>;
  sharePost: (postId: string) => void;
  reset: () => void;
}

// Per-entity sequence & baseline prevent stale responses or multi-click offline rollbacks from drifting
const likeSeq: Record<string, number> = {};
const likeBaseline: Record<string, { liked: boolean; count: number }> = {};
const reactSeq: Record<string, number> = {};
const reactBaseline: Record<
  string,
  {
    reactions: Partial<Record<CommentReactionType, number>>;
    myReaction: CommentReactionType | null;
  }
> = {};
let focusCounter = 0;

// ponytail: client-only localStorage for non-owner viewer hides; move to backend hiddenFor if multi-device sync is needed
const HIDDEN_COMMENTS_KEY = "uitsocial-hidden-comments";

const loadHiddenCommentIds = (): Record<string, boolean> => {
  try {
    const raw = localStorage.getItem(HIDDEN_COMMENTS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

const saveHiddenCommentIds = (map: Record<string, boolean>) => {
  try {
    localStorage.setItem(HIDDEN_COMMENTS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota / private mode errors
  }
};

const applyOptimisticReaction = (
  comment: PostComment,
  nextReaction: CommentReactionType | null,
): PostComment => {
  const prevReaction = comment.myReaction ?? null;
  if (prevReaction === nextReaction) return comment;
  const counts: Partial<Record<CommentReactionType, number>> = {
    ...(comment.reactions ?? {}),
  };
  if (prevReaction) {
    const nextVal = (counts[prevReaction] ?? 1) - 1;
    if (nextVal > 0) counts[prevReaction] = nextVal;
    else delete counts[prevReaction];
  }
  if (nextReaction) {
    counts[nextReaction] = (counts[nextReaction] ?? 0) + 1;
  }
  return { ...comment, reactions: counts, myReaction: nextReaction };
};

const withPopulatedAuthor = (post: Post): Post => {
  if (typeof post.userId !== "string") return post;
  const user = useAuthStore.getState().user;
  if (!user || user._id !== post.userId) return post;
  const author: PostAuthor = {
    _id: user._id,
    username: user.username,
    fullName: user.fullName,
    avatarUrl: user.avatarUrl,
  };
  return { ...post, userId: author };
};

const withLocalShareDelta = (
  post: Post,
  sharedDeltaByPost: Record<string, number>,
): Post => {
  const shareDelta = sharedDeltaByPost[post._id] ?? 0;
  return shareDelta ? { ...post, sharesCount: post.sharesCount + shareDelta } : post;
};

const extractLikedMap = (posts: Post[]): Record<string, boolean> => {
  const map: Record<string, boolean> = {};
  for (const p of posts) {
    if (typeof p.isLiked === "boolean") map[p._id] = p.isLiked;
  }
  return map;
};

export const usePostStore = create<PostState>((set, get) => ({
  posts: [],
  nextCursor: null,
  hasMore: true,
  loading: false,
  loadingMore: false,
  error: null,
  likedPostIds: {},
  commentsByPost: {},
  hiddenCommentIds: loadHiddenCommentIds(),
  loadingCommentsByPost: {},
  sharedDeltaByPost: {},
  focusTarget: null,

  setFocusTarget: (target) => {
    set({
      focusTarget: target ? { ...target, seq: ++focusCounter } : null,
    });
  },

  ensurePostLoaded: async (postId) => {
    const existing = get().posts.find((p) => p._id === postId);
    if (existing) return existing;
    try {
      const fetched = await postService.getPostById(postId);
      const hydrated = withLocalShareDelta(
        withPopulatedAuthor(fetched),
        get().sharedDeltaByPost,
      );
      set((state) => {
        if (state.posts.some((p) => p._id === hydrated._id)) return state;
        return {
          posts: [hydrated, ...state.posts],
          likedPostIds:
            typeof fetched.isLiked === "boolean"
              ? { ...state.likedPostIds, [fetched._id]: fetched.isLiked }
              : state.likedPostIds,
        };
      });
      return hydrated;
    } catch {
      toast.error("Bài viết không còn tồn tại hoặc bạn không có quyền xem.");
      return null;
    }
  },

  fetchPosts: async (refresh = false) => {
    if (get().loading) return;
    if (!refresh && get().posts.length > 0) return;

    set({ loading: true, error: null });
    try {
      const { posts, nextCursor } = await postService.getPosts(null);
      set((state) => {
        const mapped = posts.map((p) =>
          withLocalShareDelta(withPopulatedAuthor(p), state.sharedDeltaByPost),
        );
        // Preserve a focused older post if it was loaded before the feed finished
        const focusId = state.focusTarget?.postId;
        const focusedExisting =
          focusId && !mapped.some((p) => p._id === focusId)
            ? state.posts.find((p) => p._id === focusId)
            : undefined;
        return {
          posts: focusedExisting ? [focusedExisting, ...mapped] : mapped,
          likedPostIds: {
            ...(focusedExisting && focusId && focusId in state.likedPostIds
              ? { [focusId]: state.likedPostIds[focusId] }
              : {}),
            ...extractLikedMap(posts),
          },
          nextCursor,
          hasMore: Boolean(nextCursor),
        };
      });
    } catch (error) {
      console.error("Fetch posts error:", error);
      set({ error: "Không thể tải bảng tin. Vui lòng thử lại." });
    } finally {
      set({ loading: false });
    }
  },

  fetchMorePosts: async () => {
    const { nextCursor, hasMore, loading, loadingMore } = get();
    if (!hasMore || !nextCursor || loading || loadingMore) return;

    set({ loadingMore: true });
    try {
      const { posts, nextCursor: next } = await postService.getPosts(nextCursor);
      set((state) => {
        const existingIds = new Set(state.posts.map((p) => p._id));
        const uniqueNew = posts
          .map((p) =>
            withLocalShareDelta(withPopulatedAuthor(p), state.sharedDeltaByPost),
          )
          .filter((p) => !existingIds.has(p._id));
        return {
          posts: [...state.posts, ...uniqueNew],
          likedPostIds: { ...state.likedPostIds, ...extractLikedMap(posts) },
          nextCursor: next,
          hasMore: Boolean(next),
        };
      });
    } catch (error) {
      console.error("Fetch more posts error:", error);
      toast.error("Không thể tải thêm bài viết.");
    } finally {
      set({ loadingMore: false });
    }
  },

  fetchComments: async (postId) => {
    if (get().loadingCommentsByPost[postId]) return;
    set((state) => ({
      loadingCommentsByPost: { ...state.loadingCommentsByPost, [postId]: true },
    }));
    try {
      const fetched = await postService.getComments(postId);
      set((state) => {
        // Keep any still-pending optimistic comments while replacing settled ones
        const pending = (state.commentsByPost[postId] ?? []).filter((c) => c.pending);
        const merged = [...fetched, ...pending];
        const target = state.posts.find((p) => p._id === postId);
        const nextCount = target
          ? fetched.length < 200
            ? merged.length
            : Math.max(target.commentsCount, merged.length)
          : undefined;
        const countChanged = target !== undefined && nextCount !== target.commentsCount;
        return {
          commentsByPost: { ...state.commentsByPost, [postId]: merged },
          loadingCommentsByPost: { ...state.loadingCommentsByPost, [postId]: false },
          ...(countChanged
            ? {
                posts: state.posts.map((p) =>
                  p._id === postId ? { ...p, commentsCount: nextCount! } : p,
                ),
              }
            : {}),
        };
      });
    } catch (error) {
      console.error("Fetch comments error:", error);
      toast.error("Không thể tải bình luận.");
      set((state) => ({
        loadingCommentsByPost: { ...state.loadingCommentsByPost, [postId]: false },
      }));
    }
  },

  createPost: async (payload) => {
    const created = await postService.createPost(payload);
    const hydrated = withPopulatedAuthor(created);
    set((state) => ({ posts: [hydrated, ...state.posts] }));
    toast.success("Đã đăng bài viết mới!");
  },

  updatePost: async (postId, payload) => {
    const updated = await postService.updatePost(postId, payload);
    set((state) => ({
      posts: state.posts.map((p) =>
        p._id === postId
          ? {
              ...p,
              caption: updated.caption,
              visibility: updated.visibility,
              tags: updated.tags,
              location: updated.location,
              updatedAt: updated.updatedAt,
            }
          : p,
      ),
    }));
    toast.success("Đã cập nhật bài viết!");
  },

  deletePost: async (postId) => {
    await postService.deletePost(postId);
    set((state) => {
      const { [postId]: _removedLike, ...restLikes } = state.likedPostIds;
      const { [postId]: _removedComments, ...restComments } =
        state.commentsByPost;
      const { [postId]: _removedLoading, ...restLoading } =
        state.loadingCommentsByPost;
      const { [postId]: _removedShares, ...restShares } =
        state.sharedDeltaByPost;
      void _removedLike;
      void _removedComments;
      void _removedLoading;
      void _removedShares;
      return {
        posts: state.posts.filter((p) => p._id !== postId),
        likedPostIds: restLikes,
        commentsByPost: restComments,
        loadingCommentsByPost: restLoading,
        sharedDeltaByPost: restShares,
      };
    });
    toast.success("Đã xóa bài viết");
  },

  toggleLike: async (postId) => {
    const prevLiked = Boolean(get().likedPostIds[postId]);
    const prevCount = get().posts.find((p) => p._id === postId)?.likesCount ?? 0;
    if (!likeBaseline[postId]) {
      likeBaseline[postId] = { liked: prevLiked, count: prevCount };
    }
    const nextLiked = !prevLiked;
    const seq = (likeSeq[postId] ?? 0) + 1;
    likeSeq[postId] = seq;

    // Optimistic update
    set((state) => ({
      likedPostIds: { ...state.likedPostIds, [postId]: nextLiked },
      posts: state.posts.map((p) =>
        p._id === postId
          ? {
              ...p,
              likesCount: Math.max(0, p.likesCount + (nextLiked ? 1 : -1)),
            }
          : p,
      ),
    }));

    try {
      const res = await postService.toggleLike(postId, nextLiked);
      if (likeSeq[postId] !== seq) return;
      delete likeBaseline[postId];
      set((state) => ({
        likedPostIds: { ...state.likedPostIds, [postId]: res.liked },
        posts: state.posts.map((p) =>
          p._id === postId ? { ...p, likesCount: res.likesCount } : p,
        ),
      }));
    } catch {
      if (likeSeq[postId] !== seq) return;
      const base = likeBaseline[postId] ?? { liked: prevLiked, count: prevCount };
      delete likeBaseline[postId];
      set((state) => ({
        likedPostIds: { ...state.likedPostIds, [postId]: base.liked },
        posts: state.posts.map((p) =>
          p._id === postId ? { ...p, likesCount: base.count } : p,
        ),
      }));
      toast.error("Không thể cập nhật lượt thích. Vui lòng thử lại.");
    }
  },

  addComment: async (postId, content, replyTarget = null, files = []) => {
    const trimmed = content.trim();
    const hasFiles = files.length > 0;
    if (!trimmed && !hasFiles) return;
    const user = useAuthStore.getState().user;
    if (!user) return;

    const tempId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `temp-${crypto.randomUUID()}`
        : `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const resolvedParentId = replyTarget
      ? (replyTarget.parentId ?? replyTarget._id)
      : null;

    const localMedia: PostMediaItem[] = files.map((file) => ({
      url: URL.createObjectURL(file),
      type: file.type.startsWith("video/") ? "video" : "image",
      publicId: "",
    }));

    const optimistic: PostComment = {
      _id: tempId,
      author: {
        _id: user._id,
        username: user.username,
        fullName: user.fullName,
        avatarUrl: user.avatarUrl,
      },
      content: trimmed,
      media: localMedia,
      parentId: resolvedParentId,
      replyToUser: replyTarget
        ? {
            _id: replyTarget.author._id,
            username: replyTarget.author.username,
            fullName: replyTarget.author.fullName,
          }
        : null,
      reactions: {},
      myReaction: null,
      createdAt: new Date().toISOString(),
      pending: true,
    };

    // Optimistic update
    set((state) => ({
      commentsByPost: {
        ...state.commentsByPost,
        [postId]: [...(state.commentsByPost[postId] ?? []), optimistic],
      },
      posts: state.posts.map((p) =>
        p._id === postId ? { ...p, commentsCount: p.commentsCount + 1 } : p,
      ),
    }));

    try {
      const { comment, commentsCount } = await postService.createComment(
        postId,
        trimmed,
        replyTarget?._id,
        files,
      );
      set((state) => {
        const list = (state.commentsByPost[postId] ?? []).map((c) =>
          c._id === tempId ? comment : c,
        );
        const stillPending = list.filter((c) => c.pending).length;
        return {
          commentsByPost: { ...state.commentsByPost, [postId]: list },
          posts: state.posts.map((p) =>
            p._id === postId
              ? { ...p, commentsCount: commentsCount + stillPending }
              : p,
          ),
        };
      });
    } catch {
      set((state) => ({
        commentsByPost: {
          ...state.commentsByPost,
          [postId]: (state.commentsByPost[postId] ?? []).filter(
            (c) => c._id !== tempId,
          ),
        },
        posts: state.posts.map((p) =>
          p._id === postId
            ? { ...p, commentsCount: Math.max(0, p.commentsCount - 1) }
            : p,
        ),
      }));
      toast.error("Không thể gửi bình luận. Vui lòng thử lại.");
    } finally {
      localMedia.forEach((m) => URL.revokeObjectURL(m.url));
    }
  },

  editComment: async (postId, commentId, content) => {
    const current = (get().commentsByPost[postId] ?? []).find(
      (c) => c._id === commentId,
    );
    if (!current || current.pending) return;

    const trimmed = content.trim();
    const hasMedia = (current.media?.length ?? 0) > 0;
    if (!trimmed && !hasMedia) return;
    if (trimmed === current.content) return;

    const prevContent = current.content;
    const prevEditedAt = current.editedAt ?? null;
    const optimisticEditedAt = new Date().toISOString();

    set((state) => ({
      commentsByPost: {
        ...state.commentsByPost,
        [postId]: (state.commentsByPost[postId] ?? []).map((c) =>
          c._id === commentId
            ? { ...c, content: trimmed, editedAt: optimisticEditedAt }
            : c,
        ),
      },
    }));

    try {
      const updated = await postService.updateComment(postId, commentId, trimmed);
      set((state) => ({
        commentsByPost: {
          ...state.commentsByPost,
          [postId]: (state.commentsByPost[postId] ?? []).map((c) =>
            c._id === commentId
              ? { ...c, content: updated.content, editedAt: updated.editedAt }
              : c,
          ),
        },
      }));
    } catch {
      set((state) => ({
        commentsByPost: {
          ...state.commentsByPost,
          [postId]: (state.commentsByPost[postId] ?? []).map((c) =>
            c._id === commentId
              ? { ...c, content: prevContent, editedAt: prevEditedAt }
              : c,
          ),
        },
      }));
      toast.error("Không thể chỉnh sửa bình luận. Vui lòng thử lại.");
    }
  },

  toggleHideComment: async (postId, commentId) => {
    const current = (get().commentsByPost[postId] ?? []).find(
      (c) => c._id === commentId,
    );
    if (!current || current.pending) return;

    const prevHidden = Boolean(current.isHidden);
    const nextHidden = !prevHidden;

    // Optimistic update
    set((state) => ({
      commentsByPost: {
        ...state.commentsByPost,
        [postId]: (state.commentsByPost[postId] ?? []).map((c) =>
          c._id === commentId ? { ...c, isHidden: nextHidden } : c,
        ),
      },
    }));

    try {
      const res = await postService.toggleHideComment(
        postId,
        commentId,
        nextHidden,
      );
      set((state) => ({
        commentsByPost: {
          ...state.commentsByPost,
          [postId]: (state.commentsByPost[postId] ?? []).map((c) =>
            c._id === commentId ? { ...c, isHidden: res.isHidden } : c,
          ),
        },
      }));
      toast.success(
        res.isHidden ? "Đã ẩn bình luận với người khác" : "Đã hiện lại bình luận",
      );
    } catch {
      set((state) => ({
        commentsByPost: {
          ...state.commentsByPost,
          [postId]: (state.commentsByPost[postId] ?? []).map((c) =>
            c._id === commentId ? { ...c, isHidden: prevHidden } : c,
          ),
        },
      }));
      toast.error("Không thể thay đổi trạng thái ẩn bình luận.");
    }
  },

  hideCommentForMe: (commentId) => {
    set((state) => {
      const next = { ...state.hiddenCommentIds, [commentId]: true };
      saveHiddenCommentIds(next);
      return { hiddenCommentIds: next };
    });
  },

  unhideCommentForMe: (commentId) => {
    set((state) => {
      const { [commentId]: _removed, ...rest } = state.hiddenCommentIds;
      void _removed;
      saveHiddenCommentIds(rest);
      return { hiddenCommentIds: rest };
    });
  },

  reactComment: async (postId, commentId, reaction) => {
    const current = (get().commentsByPost[postId] ?? []).find(
      (c) => c._id === commentId,
    );
    if (!current || current.pending) return;

    const nextReaction =
      reaction !== null && current.myReaction === reaction ? null : reaction;

    if (!reactBaseline[commentId]) {
      reactBaseline[commentId] = {
        reactions: { ...(current.reactions ?? {}) },
        myReaction: current.myReaction ?? null,
      };
    }
    const seq = (reactSeq[commentId] ?? 0) + 1;
    reactSeq[commentId] = seq;

    // Optimistic update
    set((state) => ({
      commentsByPost: {
        ...state.commentsByPost,
        [postId]: (state.commentsByPost[postId] ?? []).map((c) =>
          c._id === commentId ? applyOptimisticReaction(c, nextReaction) : c,
        ),
      },
    }));

    try {
      const res = await postService.reactComment(postId, commentId, nextReaction);
      if (reactSeq[commentId] !== seq) return;
      delete reactBaseline[commentId];
      set((state) => ({
        commentsByPost: {
          ...state.commentsByPost,
          [postId]: (state.commentsByPost[postId] ?? []).map((c) =>
            c._id === commentId
              ? { ...c, reactions: res.reactions, myReaction: res.myReaction }
              : c,
          ),
        },
      }));
    } catch {
      if (reactSeq[commentId] !== seq) return;
      const base = reactBaseline[commentId];
      delete reactBaseline[commentId];
      if (base) {
        set((state) => ({
          commentsByPost: {
            ...state.commentsByPost,
            [postId]: (state.commentsByPost[postId] ?? []).map((c) =>
              c._id === commentId
                ? { ...c, reactions: base.reactions, myReaction: base.myReaction }
                : c,
            ),
          },
        }));
      }
      toast.error("Không thể cập nhật cảm xúc. Vui lòng thử lại.");
    }
  },

  deleteComment: async (postId, commentId) => {
    const current = get().commentsByPost[postId] ?? [];
    const target = current.find((c) => c._id === commentId);
    if (!target || target.pending) return;

    const removedEntries = current
      .map((c, idx) => ({ c, idx }))
      .filter(({ c }) => c._id === commentId || c.parentId === commentId);
    const removedIds = new Set(removedEntries.map(({ c }) => c._id));

    // Optimistic removal (includes child replies if deleting a root comment)
    set((state) => ({
      commentsByPost: {
        ...state.commentsByPost,
        [postId]: (state.commentsByPost[postId] ?? []).filter(
          (c) => !removedIds.has(c._id),
        ),
      },
      posts: state.posts.map((p) =>
        p._id === postId
          ? {
              ...p,
              commentsCount: Math.max(0, p.commentsCount - removedEntries.length),
            }
          : p,
      ),
    }));

    try {
      const { commentsCount } = await postService.deleteComment(
        postId,
        commentId,
      );
      set((state) => {
        const stillPending = (state.commentsByPost[postId] ?? []).filter(
          (c) => c.pending,
        ).length;
        return {
          posts: state.posts.map((p) =>
            p._id === postId
              ? { ...p, commentsCount: commentsCount + stillPending }
              : p,
          ),
        };
      });
    } catch {
      set((state) => {
        const list = [...(state.commentsByPost[postId] ?? [])];
        for (const { c, idx } of removedEntries) {
          if (!list.some((item) => item._id === c._id)) {
            list.splice(Math.min(idx, list.length), 0, c);
          }
        }
        return {
          commentsByPost: { ...state.commentsByPost, [postId]: list },
          posts: state.posts.map((p) =>
            p._id === postId
              ? { ...p, commentsCount: p.commentsCount + removedEntries.length }
              : p,
          ),
        };
      });
      toast.error("Không thể xóa bình luận. Vui lòng thử lại.");
    }
  },

  sharePost: (postId) => {
    set((state) => ({
      sharedDeltaByPost: {
        ...state.sharedDeltaByPost,
        [postId]: (state.sharedDeltaByPost[postId] ?? 0) + 1,
      },
      posts: state.posts.map((p) =>
        p._id === postId ? { ...p, sharesCount: p.sharesCount + 1 } : p,
      ),
    }));
  },

  reset: () => {
    for (const key of Object.keys(likeSeq)) delete likeSeq[key];
    for (const key of Object.keys(likeBaseline)) delete likeBaseline[key];
    for (const key of Object.keys(reactSeq)) delete reactSeq[key];
    for (const key of Object.keys(reactBaseline)) delete reactBaseline[key];
    set({
      posts: [],
      nextCursor: null,
      hasMore: true,
      loading: false,
      loadingMore: false,
      error: null,
      likedPostIds: {},
      commentsByPost: {},
      loadingCommentsByPost: {},
      sharedDeltaByPost: {},
      focusTarget: null,
    });
  },
}));
