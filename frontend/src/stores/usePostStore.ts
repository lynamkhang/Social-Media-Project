import { create } from "zustand";
import { toast } from "sonner";
import { postService, type FeedSort } from "@/services/postService";
import type { ReactionType } from "@/lib/utils";
import { useAuthStore } from "./useAuthStore";
import type {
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

export interface UserPostsBucket {
  items: Post[];
  nextCursor: string | null;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
}

interface FeedFilters {
  q?: string;
  tag?: string;
  sort?: FeedSort;
}

interface PostState {
  posts: Post[];
  profilePostsByUser: Record<string, UserPostsBucket>;
  standalonePosts: Record<string, Post>;
  activeFilters: FeedFilters;
  nextCursor: string | null;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  likedPostIds: Record<string, boolean>;
  commentsByPost: Record<string, PostComment[]>;
  commentCursorsByPost: Record<string, string | null>;
  hiddenCommentIds: Record<string, boolean>;
  loadingCommentsByPost: Record<string, boolean>;
  loadingMoreCommentsByPost: Record<string, boolean>;
  focusTarget: PostFocusTarget | null;

  fetchPosts: (refresh?: boolean, filters?: FeedFilters) => Promise<void>;
  fetchMorePosts: () => Promise<void>;
  fetchUserPosts: (userId: string, refresh?: boolean) => Promise<void>;
  fetchMoreUserPosts: (userId: string) => Promise<void>;
  ensurePostLoaded: (postId: string) => Promise<Post | null>;
  loadStandalonePost: (postId: string) => Promise<Post | null>;
  setFocusTarget: (
    target: Omit<PostFocusTarget, "seq"> | null,
  ) => void;
  fetchComments: (postId: string) => Promise<void>;
  fetchMoreComments: (postId: string) => Promise<void>;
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
  togglePinComment: (postId: string, commentId: string) => Promise<void>;
  hideCommentForMe: (commentId: string) => void;
  unhideCommentForMe: (commentId: string) => void;
  reactComment: (
    postId: string,
    commentId: string,
    reaction: ReactionType | null,
  ) => Promise<void>;
  deleteComment: (postId: string, commentId: string) => Promise<void>;
  sharePost: (postId: string) => Promise<void>;
  reset: () => void;
}

// Per-entity sequence & baseline prevent stale responses or multi-click offline rollbacks from drifting
const likeSeq: Record<string, number> = {};
const likeBaseline: Record<string, { liked: boolean; count: number }> = {};
const reactSeq: Record<string, number> = {};
const reactBaseline: Record<
  string,
  {
    reactions: Partial<Record<ReactionType, number>>;
    myReaction: ReactionType | null;
  }
> = {};
let focusCounter = 0;
let feedFetchSeq = 0;

// ponytail: client-only localStorage for non-owner viewer hides; move to backend hiddenFor if multi-device sync is needed
const HIDDEN_COMMENTS_PREFIX = "uitsocial-hidden-comments";

const hiddenCommentsKeyFor = (userId?: string | null) =>
  userId ? `${HIDDEN_COMMENTS_PREFIX}:${userId}` : null;

const loadHiddenCommentIds = (userId?: string | null): Record<string, boolean> => {
  const key = hiddenCommentsKeyFor(userId ?? useAuthStore.getState().user?._id);
  if (!key) return {};
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

const saveHiddenCommentIds = (map: Record<string, boolean>) => {
  const key = hiddenCommentsKeyFor(useAuthStore.getState().user?._id);
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // Ignore storage quota / private mode errors
  }
};

const applyOptimisticReaction = (
  comment: PostComment,
  nextReaction: ReactionType | null,
): PostComment => {
  const prevReaction = comment.myReaction ?? null;
  if (prevReaction === nextReaction) return comment;
  const counts: Partial<Record<ReactionType, number>> = {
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

const extractLikedMap = (posts: Post[]): Record<string, boolean> => {
  const map: Record<string, boolean> = {};
  for (const p of posts) {
    if (typeof p.isLiked === "boolean") map[p._id] = p.isLiked;
  }
  return map;
};

const patchPostInAllLists = (
  state: Pick<PostState, "posts" | "profilePostsByUser" | "standalonePosts">,
  postId: string,
  updater: (p: Post) => Post,
): Pick<PostState, "posts" | "profilePostsByUser" | "standalonePosts"> => {
  const nextPosts = state.posts.map((p) => (p._id === postId ? updater(p) : p));
  let profileChanged = false;
  const nextProfile: Record<string, UserPostsBucket> = {};
  for (const [uid, bucket] of Object.entries(state.profilePostsByUser)) {
    if (bucket.items.some((p) => p._id === postId)) {
      profileChanged = true;
      nextProfile[uid] = {
        ...bucket,
        items: bucket.items.map((p) => (p._id === postId ? updater(p) : p)),
      };
    } else {
      nextProfile[uid] = bucket;
    }
  }
  const standaloneChanged = postId in state.standalonePosts;
  return {
    posts: nextPosts,
    profilePostsByUser: profileChanged ? nextProfile : state.profilePostsByUser,
    standalonePosts: standaloneChanged
      ? {
          ...state.standalonePosts,
          [postId]: updater(state.standalonePosts[postId]),
        }
      : state.standalonePosts,
  };
};

const removePostFromAllLists = (
  state: Pick<PostState, "posts" | "profilePostsByUser" | "standalonePosts">,
  postId: string,
): Pick<PostState, "posts" | "profilePostsByUser" | "standalonePosts"> => {
  const nextPosts = state.posts.filter((p) => p._id !== postId);
  let profileChanged = false;
  const nextProfile: Record<string, UserPostsBucket> = {};
  for (const [uid, bucket] of Object.entries(state.profilePostsByUser)) {
    const filtered = bucket.items.filter((p) => p._id !== postId);
    if (filtered.length !== bucket.items.length) {
      profileChanged = true;
      nextProfile[uid] = { ...bucket, items: filtered };
    } else {
      nextProfile[uid] = bucket;
    }
  }
  const hasStandalone = postId in state.standalonePosts;
  let nextStandalone = state.standalonePosts;
  if (hasStandalone) {
    const { [postId]: _removedStandalone, ...restStandalone } = state.standalonePosts;
    void _removedStandalone;
    nextStandalone = restStandalone;
  }
  return {
    posts: nextPosts,
    profilePostsByUser: profileChanged ? nextProfile : state.profilePostsByUser,
    standalonePosts: nextStandalone,
  };
};

const findPostInStore = (
  state: Pick<PostState, "posts" | "profilePostsByUser" | "standalonePosts">,
  postId: string,
): Post | undefined => {
  const inFeed = state.posts.find((p) => p._id === postId);
  if (inFeed) return inFeed;
  if (state.standalonePosts[postId]) return state.standalonePosts[postId];
  for (const bucket of Object.values(state.profilePostsByUser)) {
    const found = bucket.items.find((p) => p._id === postId);
    if (found) return found;
  }
  return undefined;
};

export const usePostStore = create<PostState>((set, get) => ({
  posts: [],
  profilePostsByUser: {},
  standalonePosts: {},
  activeFilters: {},
  nextCursor: null,
  hasMore: true,
  loading: false,
  loadingMore: false,
  error: null,
  likedPostIds: {},
  commentsByPost: {},
  commentCursorsByPost: {},
  hiddenCommentIds: loadHiddenCommentIds(),
  loadingCommentsByPost: {},
  loadingMoreCommentsByPost: {},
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
      const hydrated = withPopulatedAuthor(fetched);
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

  loadStandalonePost: async (postId) => {
    try {
      const fetched = await postService.getPostById(postId);
      const hydrated = withPopulatedAuthor(fetched);
      set((state) => ({
        standalonePosts: { ...state.standalonePosts, [postId]: hydrated },
        likedPostIds:
          typeof fetched.isLiked === "boolean"
            ? { ...state.likedPostIds, [fetched._id]: fetched.isLiked }
            : state.likedPostIds,
      }));
      return hydrated;
    } catch {
      return null;
    }
  },

  fetchPosts: async (refresh = false, filters) => {
    const resolvedFilters = filters ?? get().activeFilters;
    const filtersChanged =
      (resolvedFilters.q ?? "") !== (get().activeFilters.q ?? "") ||
      (resolvedFilters.tag ?? "") !== (get().activeFilters.tag ?? "") ||
      (resolvedFilters.sort ?? "latest") !==
        (get().activeFilters.sort ?? "latest");

    if (get().loading && !filtersChanged) return;
    if (!refresh && !filtersChanged && get().posts.length > 0) return;

    const seq = ++feedFetchSeq;
    set({
      loading: true,
      loadingMore: false,
      error: null,
      activeFilters: resolvedFilters,
      ...(filtersChanged ? { posts: [], nextCursor: null, hasMore: true } : {}),
    });
    try {
      const { posts, nextCursor } = await postService.getPosts(
        null,
        15,
        resolvedFilters,
      );
      if (seq !== feedFetchSeq) return;
      set((state) => {
        const mapped = posts.map(withPopulatedAuthor);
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
      if (seq !== feedFetchSeq) return;
      console.error("Fetch posts error:", error);
      set({ error: "Không thể tải bảng tin. Vui lòng thử lại." });
    } finally {
      if (seq === feedFetchSeq) {
        set({ loading: false });
      }
    }
  },

  fetchMorePosts: async () => {
    const { nextCursor, hasMore, loading, loadingMore, activeFilters } = get();
    if (!hasMore || !nextCursor || loading || loadingMore) return;

    const seq = feedFetchSeq;
    set({ loadingMore: true });
    try {
      const { posts, nextCursor: next } = await postService.getPosts(
        nextCursor,
        15,
        activeFilters,
      );
      if (seq !== feedFetchSeq) return;
      set((state) => {
        const existingIds = new Set(state.posts.map((p) => p._id));
        const uniqueNew = posts
          .map(withPopulatedAuthor)
          .filter((p) => !existingIds.has(p._id));
        return {
          posts: [...state.posts, ...uniqueNew],
          likedPostIds: { ...state.likedPostIds, ...extractLikedMap(posts) },
          nextCursor: next,
          hasMore: Boolean(next),
        };
      });
    } catch (error) {
      if (seq !== feedFetchSeq) return;
      console.error("Fetch more posts error:", error);
      toast.error("Không thể tải thêm bài viết.");
    } finally {
      if (seq === feedFetchSeq) {
        set({ loadingMore: false });
      }
    }
  },

  fetchUserPosts: async (userId, refresh = false) => {
    const existing = get().profilePostsByUser[userId];
    if (existing?.loading) return;
    if (!refresh && existing && existing.items.length > 0) return;

    set((state) => ({
      profilePostsByUser: {
        ...state.profilePostsByUser,
        [userId]: {
          items: existing?.items ?? [],
          nextCursor: existing?.nextCursor ?? null,
          hasMore: existing?.hasMore ?? true,
          loading: true,
          loadingMore: false,
        },
      },
    }));

    try {
      const { posts, nextCursor } = await postService.getPosts(null, 15, {
        userId,
      });
      set((state) => ({
        profilePostsByUser: {
          ...state.profilePostsByUser,
          [userId]: {
            items: posts.map(withPopulatedAuthor),
            nextCursor,
            hasMore: Boolean(nextCursor),
            loading: false,
            loadingMore: false,
          },
        },
        likedPostIds: { ...state.likedPostIds, ...extractLikedMap(posts) },
      }));
    } catch (error) {
      console.error("Fetch user posts error:", error);
      set((state) => ({
        profilePostsByUser: {
          ...state.profilePostsByUser,
          [userId]: {
            items: state.profilePostsByUser[userId]?.items ?? [],
            nextCursor: state.profilePostsByUser[userId]?.nextCursor ?? null,
            hasMore: false,
            loading: false,
            loadingMore: false,
          },
        },
      }));
    }
  },

  fetchMoreUserPosts: async (userId) => {
    const bucket = get().profilePostsByUser[userId];
    if (!bucket || !bucket.hasMore || !bucket.nextCursor || bucket.loading || bucket.loadingMore) {
      return;
    }

    set((state) => ({
      profilePostsByUser: {
        ...state.profilePostsByUser,
        [userId]: { ...state.profilePostsByUser[userId], loadingMore: true },
      },
    }));

    try {
      const { posts, nextCursor } = await postService.getPosts(
        bucket.nextCursor,
        15,
        { userId },
      );
      set((state) => {
        const current = state.profilePostsByUser[userId];
        const prevItems = current?.items ?? [];
        const existingIds = new Set(prevItems.map((p) => p._id));
        const uniqueNew = posts
          .map(withPopulatedAuthor)
          .filter((p) => !existingIds.has(p._id));
        return {
          profilePostsByUser: {
            ...state.profilePostsByUser,
            [userId]: {
              items: [...prevItems, ...uniqueNew],
              nextCursor,
              hasMore: Boolean(nextCursor),
              loading: false,
              loadingMore: false,
            },
          },
          likedPostIds: { ...state.likedPostIds, ...extractLikedMap(posts) },
        };
      });
    } catch (error) {
      console.error("Fetch more user posts error:", error);
      toast.error("Không thể tải thêm bài viết.");
      set((state) => ({
        profilePostsByUser: {
          ...state.profilePostsByUser,
          [userId]: { ...state.profilePostsByUser[userId], loadingMore: false },
        },
      }));
    }
  },

  fetchComments: async (postId) => {
    if (get().loadingCommentsByPost[postId]) return;
    set((state) => ({
      loadingCommentsByPost: { ...state.loadingCommentsByPost, [postId]: true },
    }));
    try {
      const { comments: fetched, nextCursor } = await postService.getComments(postId);
      set((state) => {
        // Keep any still-pending optimistic comments while replacing settled ones
        const pending = (state.commentsByPost[postId] ?? []).filter((c) => c.pending);
        const merged = [...fetched, ...pending];
        const target = findPostInStore(state, postId);
        const nextCount = target
          ? !nextCursor
            ? merged.length
            : Math.max(target.commentsCount, merged.length)
          : undefined;
        const countChanged = target !== undefined && nextCount !== target.commentsCount;
        return {
          commentsByPost: { ...state.commentsByPost, [postId]: merged },
          commentCursorsByPost: { ...state.commentCursorsByPost, [postId]: nextCursor },
          loadingCommentsByPost: { ...state.loadingCommentsByPost, [postId]: false },
          ...(countChanged
            ? patchPostInAllLists(state, postId, (p) => ({
                ...p,
                commentsCount: nextCount!,
              }))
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

  fetchMoreComments: async (postId) => {
    const cursor = get().commentCursorsByPost[postId];
    if (!cursor || get().loadingMoreCommentsByPost[postId] || get().loadingCommentsByPost[postId]) {
      return;
    }
    set((state) => ({
      loadingMoreCommentsByPost: { ...state.loadingMoreCommentsByPost, [postId]: true },
    }));
    try {
      const { comments: older, nextCursor } = await postService.getComments(postId, cursor);
      set((state) => {
        const current = state.commentsByPost[postId] ?? [];
        const existingIds = new Set(current.map((c) => c._id));
        const uniqueOlder = older.filter((c) => !existingIds.has(c._id));
        return {
          commentsByPost: {
            ...state.commentsByPost,
            [postId]: [...uniqueOlder, ...current],
          },
          commentCursorsByPost: { ...state.commentCursorsByPost, [postId]: nextCursor },
          loadingMoreCommentsByPost: { ...state.loadingMoreCommentsByPost, [postId]: false },
        };
      });
    } catch (error) {
      console.error("Fetch more comments error:", error);
      toast.error("Không thể tải thêm bình luận.");
      set((state) => ({
        loadingMoreCommentsByPost: { ...state.loadingMoreCommentsByPost, [postId]: false },
      }));
    }
  },

  createPost: async (payload) => {
    const created = await postService.createPost(payload);
    const hydrated = withPopulatedAuthor(created);
    const authorId =
      typeof hydrated.userId === "string" ? hydrated.userId : hydrated.userId._id;
    set((state) => {
      const existingBucket = state.profilePostsByUser[authorId];
      return {
        posts: [hydrated, ...state.posts],
        ...(existingBucket
          ? {
              profilePostsByUser: {
                ...state.profilePostsByUser,
                [authorId]: {
                  ...existingBucket,
                  items: [hydrated, ...existingBucket.items],
                },
              },
            }
          : {}),
      };
    });
    toast.success("Đã đăng bài viết mới!");
  },

  updatePost: async (postId, payload) => {
    const updated = await postService.updatePost(postId, payload);
    set((state) =>
      patchPostInAllLists(state, postId, (p) => ({
        ...p,
        caption: updated.caption,
        visibility: updated.visibility,
        tags: updated.tags,
        location: updated.location,
        updatedAt: updated.updatedAt,
      })),
    );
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
      void _removedLike;
      void _removedComments;
      void _removedLoading;
      return {
        ...removePostFromAllLists(state, postId),
        likedPostIds: restLikes,
        commentsByPost: restComments,
        loadingCommentsByPost: restLoading,
      };
    });
    toast.success("Đã xóa bài viết");
  },

  toggleLike: async (postId) => {
    const prevLiked = Boolean(get().likedPostIds[postId]);
    const prevCount = findPostInStore(get(), postId)?.likesCount ?? 0;
    if (!likeBaseline[postId]) {
      likeBaseline[postId] = { liked: prevLiked, count: prevCount };
    }
    const nextLiked = !prevLiked;
    const seq = (likeSeq[postId] ?? 0) + 1;
    likeSeq[postId] = seq;

    // Optimistic update
    set((state) => ({
      likedPostIds: { ...state.likedPostIds, [postId]: nextLiked },
      ...patchPostInAllLists(state, postId, (p) => ({
        ...p,
        likesCount: Math.max(0, p.likesCount + (nextLiked ? 1 : -1)),
      })),
    }));

    try {
      const res = await postService.toggleLike(postId, nextLiked);
      if (likeSeq[postId] !== seq) return;
      delete likeBaseline[postId];
      set((state) => ({
        likedPostIds: { ...state.likedPostIds, [postId]: res.liked },
        ...patchPostInAllLists(state, postId, (p) => ({
          ...p,
          likesCount: res.likesCount,
        })),
      }));
    } catch {
      if (likeSeq[postId] !== seq) return;
      const base = likeBaseline[postId] ?? { liked: prevLiked, count: prevCount };
      delete likeBaseline[postId];
      set((state) => ({
        likedPostIds: { ...state.likedPostIds, [postId]: base.liked },
        ...patchPostInAllLists(state, postId, (p) => ({
          ...p,
          likesCount: base.count,
        })),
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
      ...patchPostInAllLists(state, postId, (p) => ({
        ...p,
        commentsCount: p.commentsCount + 1,
      })),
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
          ...patchPostInAllLists(state, postId, (p) => ({
            ...p,
            commentsCount: commentsCount + stillPending,
          })),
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
        ...patchPostInAllLists(state, postId, (p) => ({
          ...p,
          commentsCount: Math.max(0, p.commentsCount - 1),
        })),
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
    const prevPinned = Boolean(current.isPinned);
    const nextHidden = !prevHidden;

    // Optimistic update
    set((state) => ({
      commentsByPost: {
        ...state.commentsByPost,
        [postId]: (state.commentsByPost[postId] ?? []).map((c) =>
          c._id === commentId
            ? { ...c, isHidden: nextHidden, ...(nextHidden ? { isPinned: false } : {}) }
            : c,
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
            c._id === commentId
              ? { ...c, isHidden: res.isHidden, ...(res.isHidden ? { isPinned: false } : {}) }
              : c,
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
            c._id === commentId
              ? { ...c, isHidden: prevHidden, isPinned: prevPinned }
              : c,
          ),
        },
      }));
      toast.error("Không thể thay đổi trạng thái ẩn bình luận.");
    }
  },

  togglePinComment: async (postId, commentId) => {
    const list = get().commentsByPost[postId] ?? [];
    const current = list.find((c) => c._id === commentId);
    if (!current || current.pending || current.parentId || current.isHidden) return;

    const prevPinnedId = list.find((c) => c.isPinned)?._id ?? null;
    const nextPinned = !current.isPinned;

    // Optimistic update (1 pinned root comment per post)
    set((state) => ({
      commentsByPost: {
        ...state.commentsByPost,
        [postId]: (state.commentsByPost[postId] ?? []).map((c) => ({
          ...c,
          isPinned: nextPinned ? c._id === commentId : false,
        })),
      },
    }));

    try {
      const res = await postService.togglePinComment(
        postId,
        commentId,
        nextPinned,
      );
      set((state) => ({
        commentsByPost: {
          ...state.commentsByPost,
          [postId]: (state.commentsByPost[postId] ?? []).map((c) => ({
            ...c,
            isPinned: res.isPinned ? c._id === res.commentId : false,
          })),
        },
      }));
      toast.success(
        res.isPinned ? "Đã ghim bình luận" : "Đã bỏ ghim bình luận",
      );
    } catch {
      set((state) => ({
        commentsByPost: {
          ...state.commentsByPost,
          [postId]: (state.commentsByPost[postId] ?? []).map((c) => ({
            ...c,
            isPinned: prevPinnedId !== null && c._id === prevPinnedId,
          })),
        },
      }));
      toast.error("Không thể thay đổi trạng thái ghim bình luận.");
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
      ...patchPostInAllLists(state, postId, (p) => ({
        ...p,
        commentsCount: Math.max(0, p.commentsCount - removedEntries.length),
      })),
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
        return patchPostInAllLists(state, postId, (p) => ({
          ...p,
          commentsCount: commentsCount + stillPending,
        }));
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
          ...patchPostInAllLists(state, postId, (p) => ({
            ...p,
            commentsCount: p.commentsCount + removedEntries.length,
          })),
        };
      });
      toast.error("Không thể xóa bình luận. Vui lòng thử lại.");
    }
  },

  sharePost: async (postId) => {
    set((state) =>
      patchPostInAllLists(state, postId, (p) => ({
        ...p,
        sharesCount: p.sharesCount + 1,
      })),
    );
    try {
      const { sharesCount } = await postService.sharePost(postId);
      set((state) =>
        patchPostInAllLists(state, postId, (p) => ({ ...p, sharesCount })),
      );
    } catch {
      set((state) =>
        patchPostInAllLists(state, postId, (p) => ({
          ...p,
          sharesCount: Math.max(0, p.sharesCount - 1),
        })),
      );
    }
  },

  reset: () => {
    feedFetchSeq += 1;
    for (const key of Object.keys(likeSeq)) delete likeSeq[key];
    for (const key of Object.keys(likeBaseline)) delete likeBaseline[key];
    for (const key of Object.keys(reactSeq)) delete reactSeq[key];
    for (const key of Object.keys(reactBaseline)) delete reactBaseline[key];
    set({
      posts: [],
      profilePostsByUser: {},
      standalonePosts: {},
      activeFilters: {},
      nextCursor: null,
      hasMore: true,
      loading: false,
      loadingMore: false,
      error: null,
      likedPostIds: {},
      commentsByPost: {},
      commentCursorsByPost: {},
      hiddenCommentIds: loadHiddenCommentIds(useAuthStore.getState().user?._id),
      loadingCommentsByPost: {},
      loadingMoreCommentsByPost: {},
      focusTarget: null,
    });
  },
}));

useAuthStore.subscribe((state, prev) => {
  if (prev.user && !state.user) {
    usePostStore.getState().reset();
  } else if (state.user && prev.user?._id !== state.user._id) {
    usePostStore.getState().reset();
  }
});
