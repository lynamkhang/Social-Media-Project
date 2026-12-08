import type { Socket } from "socket.io-client";
import type { Conversation, LastMessage, Message, SeenUser } from "./chat";
import type { User } from "./user";

export interface AuthState {
  accessToken: string | null;
  user: User | null;
  loading: boolean;

  setAccessToken: (accessToken: string) => void;
  clearState: () => void;

  signUp: (
    username: string,
    password: string,
    email: string,
    fullname: string,
  ) => Promise<void>;

  signIn: (identifier: string, password: string) => Promise<void>;

  signOut: () => Promise<void>;
  fetchMe: () => Promise<void>;
  refresh: () => Promise<void>;
}

export interface ChatState {
  conversations: Conversation[];
  messages: Record<
    string,
    {
      items: Message[];
      hasMore: boolean;
      nextCursor?: string | null;
    }
  >;
  activeConversationId: string | null;
  draftConversation: Conversation | null;
  convoLoading: boolean;
  messageLoading: boolean;
  reset: () => void;

  setActiveConversation: (id: string | null) => void;
  setDraftConversation: (convo: Conversation | null) => void;
  selectConversation: (convo: Conversation) => Promise<void>;
  fetchConversations: () => Promise<void>;
  fetchMessages: (conversationId?: string) => Promise<void>;
  sendDirectMessage: (
    recipientId: string,
    content: string,
    mediaUrls?: string[],
  ) => Promise<void>;
  sendGroupMessage: (
    conversationId: string,
    content: string,
    mediaUrls?: string[],
  ) => Promise<void>;
  addMessage: (payload: {
    message: Message;
    conversation: Partial<Conversation> & {
      _id: string;
      lastMessage: LastMessage | null;
      lastMessageAt?: string;
      seenBy?: SeenUser[];
    };
    unreadCounts?: Record<string, number>;
  }) => void;
  markAsRead: (conversationId: string) => Promise<void>;
  updateConversationSeen: (payload: {
    conversationId: string;
    seenBy: SeenUser[];
    unreadCounts: Record<string, number>;
  }) => void;
  addConversation: (convo: Conversation) => void;
  createConversation: (
    type: "direct" | "group",
    name: string,
    memberIds: string[],
  ) => Promise<Conversation>;
  addGroupMembers: (
    conversationId: string,
    memberIds: string[],
  ) => Promise<Conversation>;
  removeGroupMember: (
    conversationId: string,
    memberId: string,
  ) => Promise<void>;
  removeConversation: (conversationId: string) => void;
}

export interface SocketState {
  socket: Socket | null;
  onlineUsers: string[];
  connectSocket: () => void;
  disconnectSocket: () => void;
}
