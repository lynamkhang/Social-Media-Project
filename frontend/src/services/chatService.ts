import api from "@/lib/axios";
import type { ReactionType } from "@/lib/utils";
import type {
  Conversation,
  ConversationResponse,
  Message,
  MessageReaction,
  PinnedMessage,
} from "@/types/chat";

interface FetchMessageProps {
  messages: Message[];
  cursor: string | null;
}

const pageLimit = 50;

const postChatMessage = async (
  endpoint: string,
  fields: Record<string, string | undefined>,
  files?: File[],
): Promise<Message> => {
  if (files && files.length > 0) {
    const formData = new FormData();
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined) formData.append(k, v);
    }
    for (const file of files) formData.append("media", file);
    const res = await api.post(endpoint, formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res.data.data;
  }

  const body = Object.fromEntries(
    Object.entries(fields).filter(([, v]) => v !== undefined),
  );
  const res = await api.post(endpoint, body);
  return res.data.data;
};

export const chatService = {
  async fetchConversations(): Promise<ConversationResponse> {
    const res = await api.get("/conversations");
    return res.data;
  },

  async fetchMessages(id: string, cursor?: string): Promise<FetchMessageProps> {
    const params: { limit: number; cursor?: string } = { limit: pageLimit };
    if (cursor) {
      params.cursor = cursor;
    }

    const res = await api.get(`/conversations/${id}/messages`, { params });

    return {
      messages: res.data.messages,
      cursor: res.data.nextCursor ?? null,
    };
  },

  async sendDirectMessage(
    recipientId: string,
    content: string = "",
    conversationId?: string,
    files?: File[],
    replyToId?: string,
    clientMessageId?: string,
  ): Promise<Message> {
    return postChatMessage(
      "/messages/direct",
      {
        recipientId,
        content,
        conversationId,
        replyToId,
        clientMessageId,
      },
      files,
    );
  },

  async sendGroupMessage(
    conversationId: string,
    content: string = "",
    files?: File[],
    replyToId?: string,
    clientMessageId?: string,
  ): Promise<Message> {
    return postChatMessage(
      "/messages/group",
      {
        conversationId,
        content,
        replyToId,
        clientMessageId,
      },
      files,
    );
  },

  async reactMessage(
    messageId: string,
    reaction: ReactionType | null,
  ): Promise<{
    conversationId: string;
    messageId: string;
    reactions: MessageReaction[];
  }> {
    const res = await api.post(`/messages/${messageId}/react`, { reaction });
    return res.data.data;
  },

  async editMessage(
    messageId: string,
    content: string,
  ): Promise<{
    conversationId: string;
    messageId: string;
    content: string;
    editedAt: string | null;
  }> {
    const res = await api.patch(`/messages/${messageId}`, { content });
    return res.data.data;
  },

  async recallMessage(
    messageId: string,
    scope: "me" | "everyone",
  ): Promise<{
    scope: "me" | "everyone";
    conversationId: string;
    messageId: string;
    recalledAt?: string;
    nextLastMessage?: Conversation["lastMessage"];
  }> {
    const res = await api.post(`/messages/${messageId}/recall`, { scope });
    return res.data.data;
  },

  async togglePinMessage(
    messageId: string,
    pinned?: boolean,
  ): Promise<{
    conversationId: string;
    pinnedMessage: PinnedMessage | null;
  }> {
    const res = await api.post(
      `/messages/${messageId}/pin`,
      pinned === undefined ? {} : { pinned },
    );
    return res.data.data;
  },

  async markAsRead(conversationId: string) {
    const res = await api.patch(`/conversations/${conversationId}/read`);
    return res.data.conversation;
  },

  async createConversation(
    type: "direct" | "group",
    name: string,
    memberIds: string[],
  ): Promise<Conversation> {
    const res = await api.post("/conversations", { type, name, memberIds });
    return res.data.conversation;
  },

  async addGroupMembers(
    conversationId: string,
    memberIds: string[],
  ): Promise<Conversation> {
    const res = await api.post(`/conversations/${conversationId}/members`, {
      memberIds,
    });
    return res.data.conversation;
  },

  async removeGroupMember(
    conversationId: string,
    memberId: string,
  ): Promise<Conversation | null> {
    const res = await api.delete(
      `/conversations/${conversationId}/members/${memberId}`,
    );
    return res.data.conversation;
  },
};
