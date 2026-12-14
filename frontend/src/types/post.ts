export type PostVisibility = "public" | "friends" | "private";

export interface PostAuthor {
  _id: string;
  username?: string;
  fullName: string;
  avatarUrl?: string;
}

export interface PostMediaItem {
  url: string;
  type: "image" | "video";
  publicId: string;
}

export interface PostLocation {
  name?: string;
  [key: string]: unknown;
}

export interface Post {
  _id: string;
  userId: PostAuthor | string;
  caption: string;
  media: PostMediaItem[];
  mediaType: "none" | "image" | "video" | "mixed";
  location: PostLocation | null;
  tags: string[];
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  isLiked?: boolean;
  visibility: PostVisibility;
  isArchived?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePostPayload {
  caption: string;
  files: File[];
  visibility: PostVisibility;
  tags: string[];
  location: string;
}

export type CommentReactionType =
  | "like"
  | "love"
  | "haha"
  | "wow"
  | "sad"
  | "angry";

export interface PostComment {
  _id: string;
  author: PostAuthor;
  content: string;
  media?: PostMediaItem[];
  parentId?: string | null;
  replyToUser?: {
    _id: string;
    username?: string;
    fullName: string;
  } | null;
  reactions?: Partial<Record<CommentReactionType, number>>;
  myReaction?: CommentReactionType | null;
  isHidden?: boolean;
  editedAt?: string | null;
  createdAt: string;
  pending?: boolean;
}

export interface UpdatePostPayload {
  caption: string;
  visibility: PostVisibility;
  tags: string[];
  location: PostLocation | null;
}
