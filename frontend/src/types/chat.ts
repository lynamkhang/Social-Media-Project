import type { ReactionType } from "@/lib/utils";

export interface Participant {
  _id: string;
  username?: string;
  fullName?: string;
  avatarUrl?: string | null;
  joinedAt: string;
}

export interface SeenUser {
  _id: string;
  username?: string;
  fullName?: string;
  avatarUrl?: string | null;
}

export interface Group {
  name: string;
  createdBy: string;
}

export interface LastMessage {
  _id: string;
  content: string | null;
  messageType?: "text" | "image" | "video" | "system";
  createdAt: string | null;
  senderId: {
    _id: string;
    username?: string;
    fullName?: string;
    avatarUrl?: string | null;
  } | null;
}

export interface PinnedMessage {
  messageId: string;
  senderId: string;
  senderName: string;
  content: string;
  messageType?: "text" | "image" | "video" | "system";
  pinnedBy: string;
  pinnedAt: string;
}

export interface Conversation {
  _id: string;
  type: "direct" | "group";
  group?: Group; // optional vì direct chat không có group
  groupPhoto?: string;
  participants: Participant[];
  lastMessageAt?: string;
  seenBy: SeenUser[];
  lastMessage: LastMessage | null;
  pinnedMessage?: PinnedMessage | null;
  unreadCounts: Record<string, number>;
  createdAt: string;
  updatedAt: string;
  isplaceholder?: boolean;
}

export interface ConversationResponse {
  conversations: Conversation[];
}

export interface MessageReaction {
  userId: string;
  type: ReactionType;
}

export interface MessageMediaItem {
  url: string;
  type: "image" | "video";
  publicId?: string;
}

export interface MessageReply {
  messageId: string;
  senderId: string;
  senderName: string;
  content: string;
  messageType?: "text" | "image" | "video" | "system";
}

export interface Message {
  _id: string;
  clientKey?: string;
  clientMessageId?: string;
  conversationId: string;
  senderId: string;
  content: string | null;
  messageType?: "text" | "image" | "video" | "system";
  mediaUrls?: string[];
  media?: MessageMediaItem[];
  replyTo?: MessageReply | null;
  reactions?: MessageReaction[];
  editedAt?: string | null;
  recalledAt?: string | null;
  updatedAt?: string | null;
  createdAt: string;
  isOwn?: boolean;
}
