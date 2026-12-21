import type { Socket } from "socket.io-client";
import type { ReactionType } from "@/lib/utils";
import type {
  Conversation,
  LastMessage,
  Message,
  MessageReaction,
  MessageReply,
  PinnedMessage,
  SeenUser,
} from "./chat";
import type { UserRole } from "./schedule";
import type { User } from "./user";

export interface AuthState {
  accessToken: string | null;
  user: User | null;
  loading: boolean;

  setAccessToken: (accessToken: string) => void;
  setUser: (user: User | null) => void;
  clearState: () => void;

  signUp: (
    username: string,
    password: string,
    email: string,
    fullname: string,
    role?: UserRole,
  ) => Promise<void>;

  signIn: (identifier: string, password: string) => Promise<void>;

  signOut: () => Promise<void>;
  fetchMe: () => Promise<void>;
  refresh: (options?: { silent?: boolean }) => Promise<void>;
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
  replyingTo: Message | null;
  dockOpen: boolean;
  dockMinimized: boolean;
  convoLoading: boolean;
  messageLoading: boolean;
  reset: () => void;

  setReplyingTo: (message: Message | null) => void;
  openChatDock: (convo?: Conversation) => boolean;
  openDirectChat: (target: {
    _id: string;
    username?: string;
    fullName: string;
    avatarUrl?: string | null;
  }) => boolean;
  closeChatDock: () => void;
  setDockMinimized: (minimized: boolean) => void;
  selectConversation: (convo: Conversation) => Promise<void>;
  fetchConversations: () => Promise<void>;
  fetchMessages: (conversationId?: string) => Promise<void>;
  syncActiveMessages: (conversationId?: string) => Promise<void>;
  sendDirectMessage: (
    recipientId: string,
    content: string,
    files?: File[],
    replyTo?: MessageReply | null,
  ) => Promise<void>;
  sendGroupMessage: (
    conversationId: string,
    content: string,
    files?: File[],
    replyTo?: MessageReply | null,
  ) => Promise<void>;
  reactMessage: (
    conversationId: string,
    messageId: string,
    reaction: ReactionType | null,
  ) => Promise<void>;
  editMessage: (
    conversationId: string,
    messageId: string,
    content: string,
  ) => Promise<void>;
  recallMessage: (
    conversationId: string,
    messageId: string,
    scope: "me" | "everyone",
  ) => Promise<void>;
  togglePinMessage: (
    conversationId: string,
    messageId: string,
    pinned?: boolean,
  ) => Promise<void>;
  updateMessageReactions: (payload: {
    conversationId: string;
    messageId: string;
    reactions: MessageReaction[];
  }) => void;
  applyMessagePinned: (payload: {
    conversationId: string;
    pinnedMessage: PinnedMessage | null;
  }) => void;
  applyMessageEdited: (payload: {
    conversationId: string;
    messageId: string;
    content: string;
    editedAt: string | null;
  }) => void;
  applyMessageRecalled: (payload: {
    conversationId: string;
    messageId: string;
    recalledAt: string;
  }) => void;
  applyMessageDeletedForMe: (payload: {
    conversationId: string;
    messageId: string;
    nextLastMessage?: LastMessage | null;
  }) => void;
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
