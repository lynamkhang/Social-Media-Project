import { create } from "zustand";
import { toast } from "sonner";
import { postService } from "@/services/postService";
import { useAuthStore } from "./useAuthStore";
import type {
  CreatePostPayload,
  Post,
  PostAuthor,
  PostComment,
  UpdatePostPayload,
} from "@/types/post";

interface PostState {
  posts: Post[];
  nextCursor: string | null;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  likedPostIds: Record<string, boolean>;
  commentsByPost: Record<string, PostComment[]>;
  sharedDeltaByPost: Record<string, number>;

  fetchPosts: (refresh?: boolean) => Promise<void>;
  fetchMorePosts: () => Promise<void>;
  createPost: (payload: CreatePostPayload) => Promise<void>;
  updatePost: (postId: string, payload: UpdatePostPayload) => Promise<void>;
  deletePost: (postId: string) => Promise<void>;
  toggleLike: (postId: string) => void;
  addComment: (postId: string, content: string) => void;
  deleteComment: (postId: string, commentId: string) => void;
  sharePost: (postId: string) => void;
  reset: () => void;
}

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

const withLocalInteractions = (
  post: Post,
  likedPostIds: Record<string, boolean>,
  commentsByPost: Record<string, PostComment[]>,
  sharedDeltaByPost: Record<string, number>,
): Post => {
  const likedDelta = likedPostIds[post._id] ? 1 : 0;
  const commentDelta = commentsByPost[post._id]?.length ?? 0;
  const shareDelta = sharedDeltaByPost[post._id] ?? 0;
  if (!likedDelta && !commentDelta && !shareDelta) return post;
  return {
    ...post,
    likesCount: post.likesCount + likedDelta,
    commentsCount: post.commentsCount + commentDelta,
    sharesCount: post.sharesCount + shareDelta,
  };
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
  sharedDeltaByPost: {},

  fetchPosts: async (refresh = false) => {
    if (get().loading) return;
    if (!refresh && get().posts.length > 0) return;

    set({ loading: true, error: null });
    try {
      const { posts, nextCursor } = await postService.getPosts(null);
      const { likedPostIds, commentsByPost, sharedDeltaByPost } = get();
      set({
        posts: posts.map((p) =>
          withLocalInteractions(
            withPopulatedAuthor(p),
            likedPostIds,
            commentsByPost,
            sharedDeltaByPost,
          ),
        ),
        nextCursor,
        hasMore: Boolean(nextCursor),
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
            withLocalInteractions(
              withPopulatedAuthor(p),
              state.likedPostIds,
              state.commentsByPost,
              state.sharedDeltaByPost,
            ),
          )
          .filter((p) => !existingIds.has(p._id));
        return {
          posts: [...state.posts, ...uniqueNew],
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
      const { [postId]: _removedShares, ...restShares } =
        state.sharedDeltaByPost;
      void _removedLike;
      void _removedComments;
      void _removedShares;
      return {
        posts: state.posts.filter((p) => p._id !== postId),
        likedPostIds: restLikes,
        commentsByPost: restComments,
        sharedDeltaByPost: restShares,
      };
    });
    toast.success("Đã xóa bài viết");
  },

  toggleLike: (postId) => {
    set((state) => {
      const nextLiked = !state.likedPostIds[postId];
      return {
        likedPostIds: { ...state.likedPostIds, [postId]: nextLiked },
        posts: state.posts.map((p) =>
          p._id === postId
            ? {
                ...p,
                likesCount: Math.max(0, p.likesCount + (nextLiked ? 1 : -1)),
              }
            : p,
        ),
      };
    });
  },

  addComment: (postId, content) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    const user = useAuthStore.getState().user;
    if (!user) return;

    const newComment: PostComment = {
      _id:
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `c-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      author: {
        _id: user._id,
        username: user.username,
        fullName: user.fullName,
        avatarUrl: user.avatarUrl,
      },
      content: trimmed,
      createdAt: new Date().toISOString(),
    };

    set((state) => ({
      commentsByPost: {
        ...state.commentsByPost,
        [postId]: [...(state.commentsByPost[postId] ?? []), newComment],
      },
      posts: state.posts.map((p) =>
        p._id === postId ? { ...p, commentsCount: p.commentsCount + 1 } : p,
      ),
    }));
  },

  deleteComment: (postId, commentId) => {
    set((state) => {
      const current = state.commentsByPost[postId] ?? [];
      const next = current.filter((c) => c._id !== commentId);
      if (next.length === current.length) return state;
      return {
        commentsByPost: { ...state.commentsByPost, [postId]: next },
        posts: state.posts.map((p) =>
          p._id === postId
            ? { ...p, commentsCount: Math.max(0, p.commentsCount - 1) }
            : p,
        ),
      };
    });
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
    set({
      posts: [],
      nextCursor: null,
      hasMore: true,
      loading: false,
      loadingMore: false,
      error: null,
      likedPostIds: {},
      commentsByPost: {},
      sharedDeltaByPost: {},
    });
  },
}));
