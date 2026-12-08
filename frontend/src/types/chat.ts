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

export interface Conversation {
  _id: string;
  type: "direct" | "group";
  group?: Group; // optional vì direct chat không có group
  groupPhoto?: string;
  participants: Participant[];
  lastMessageAt?: string;
  seenBy: SeenUser[];
  lastMessage: LastMessage | null;
  unreadCounts: Record<string, number>;
  createdAt: string;
  updatedAt: string;
  isplaceholder?: boolean;
}

export interface ConversationResponse {
  conversations: Conversation[];
}

export interface Message {
  _id: string;
  clientKey?: string;
  conversationId: string;
  senderId: string;
  content: string | null;
  messageType?: "text" | "image" | "video" | "system";
  mediaUrls?: string[];
  updatedAt?: string | null;
  createdAt: string;
  isOwn?: boolean;
}
