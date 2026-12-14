import api from "@/lib/axios";
import type {
  CreatePostPayload,
  Post,
  UpdatePostPayload,
} from "@/types/post";

export interface FetchPostsResponse {
  posts: Post[];
  nextCursor: string | null;
}

export const postService = {
  async getPosts(cursor?: string | null, limit = 15): Promise<FetchPostsResponse> {
    const params: { limit: number; cursor?: string } = { limit };
    if (cursor) params.cursor = cursor;
    const res = await api.get("/posts", { params });
    return res.data;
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
};
