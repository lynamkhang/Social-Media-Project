import api from "@/lib/axios";
import type { ReactionType } from "@/lib/utils";
import type {
  CreatePostPayload,
  Post,
  PostComment,
  UpdatePostPayload,
} from "@/types/post";

export type FeedSort = "ranked" | "latest";

export interface FetchPostsResponse {
  posts: Post[];
  nextCursor: string | null;
}

export interface GetPostsFilters {
  userId?: string;
  q?: string;
  tag?: string;
  sort?: FeedSort;
}

export const postService = {
  async getPosts(
    cursor?: string | null,
    limit = 15,
    filters?: GetPostsFilters,
  ): Promise<FetchPostsResponse> {
    const params: {
      limit: number;
      cursor?: string;
      userId?: string;
      q?: string;
      tag?: string;
      sort?: FeedSort;
    } = { limit };
    if (cursor) params.cursor = cursor;
    if (filters?.userId) params.userId = filters.userId;
    if (filters?.q) params.q = filters.q;
    if (filters?.tag) params.tag = filters.tag;
    if (filters?.sort) params.sort = filters.sort;
    const res = await api.get("/posts", { params });
    return res.data;
  },

  async getPostById(postId: string): Promise<Post> {
    const res = await api.get(`/posts/${postId}`);
    return res.data.post;
  },

  async createPost(payload: CreatePostPayload): Promise<Post> {
    const formData = new FormData();
    formData.append("caption", payload.caption);
    formData.append("visibility", payload.visibility);
    if (payload.tags.length > 0) {
      formData.append("tags", JSON.stringify(payload.tags));
    }
    if (payload.location.trim()) {
      formData.append("location", JSON.stringify({ name: payload.location.trim() }));
    }
    for (const file of payload.files) {
      formData.append("media", file);
    }

    const res = await api.post("/posts", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res.data.post;
  },

  async updatePost(postId: string, payload: UpdatePostPayload): Promise<Post> {
    const res = await api.put(`/posts/${postId}/update`, payload);
    return res.data.post;
  },

  async deletePost(postId: string): Promise<void> {
    await api.delete(`/posts/${postId}/delete`);
  },

  async toggleLike(
    postId: string,
    liked: boolean,
  ): Promise<{ liked: boolean; likesCount: number }> {
    const res = await api.post(`/posts/${postId}/like`, { liked });
    return res.data;
  },

  async sharePost(postId: string): Promise<{ sharesCount: number }> {
    const res = await api.post(`/posts/${postId}/share`);
    return res.data;
  },

  async getComments(
    postId: string,
    cursor?: string | null,
    limit = 30,
  ): Promise<{ comments: PostComment[]; nextCursor: string | null }> {
    const params: { limit: number; cursor?: string } = { limit };
    if (cursor) params.cursor = cursor;
    const res = await api.get(`/posts/${postId}/comments`, { params });
    return {
      comments: res.data.comments ?? [],
      nextCursor: res.data.nextCursor ?? null,
    };
  },

  async createComment(
    postId: string,
    content: string,
    parentId?: string,
    files?: File[],
  ): Promise<{ comment: PostComment; commentsCount: number }> {
    if (files && files.length > 0) {
      const formData = new FormData();
      formData.append("content", content);
      if (parentId) formData.append("parentId", parentId);
      for (const file of files) {
        formData.append("media", file);
      }
      const res = await api.post(`/posts/${postId}/comments`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return res.data;
    }

    const res = await api.post(`/posts/${postId}/comments`, {
      content,
      ...(parentId ? { parentId } : {}),
    });
    return res.data;
  },

  async updateComment(
    postId: string,
    commentId: string,
    content: string,
  ): Promise<PostComment> {
    const res = await api.put(`/posts/${postId}/comments/${commentId}`, {
      content,
    });
    return res.data.comment;
  },

  async toggleHideComment(
    postId: string,
    commentId: string,
    hidden: boolean,
  ): Promise<{ commentId: string; isHidden: boolean }> {
    const res = await api.patch(`/posts/${postId}/comments/${commentId}/hide`, {
      hidden,
    });
    return res.data;
  },

  async togglePinComment(
    postId: string,
    commentId: string,
    pinned: boolean,
  ): Promise<{ commentId: string; isPinned: boolean }> {
    const res = await api.patch(`/posts/${postId}/comments/${commentId}/pin`, {
      pinned,
    });
    return res.data;
  },

  async reactComment(
    postId: string,
    commentId: string,
    reaction: ReactionType | null,
  ): Promise<{
    reactions: Partial<Record<ReactionType, number>>;
    myReaction: ReactionType | null;
  }> {
    const res = await api.post(
      `/posts/${postId}/comments/${commentId}/react`,
      { reaction },
    );
    return res.data;
  },

  async deleteComment(
    postId: string,
    commentId: string,
  ): Promise<{ commentsCount: number }> {
    const res = await api.delete(`/posts/${postId}/comments/${commentId}`);
    return res.data;
  },
};
