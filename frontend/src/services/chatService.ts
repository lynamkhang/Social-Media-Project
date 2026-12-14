import api from "@/lib/axios";
import type { ReactionType } from "@/lib/utils";
import type {
  Conversation,
  ConversationResponse,
  Message,
  MessageReaction,
} from "@/types/chat";

interface FetchMessageProps {
  messages: Message[];
  cursor: string | null;
}

const pageLimit = 50;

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
    if (files && files.length > 0) {
      const formData = new FormData();
      formData.append("recipientId", recipientId);
      formData.append("content", content);
      if (conversationId) formData.append("conversationId", conversationId);
      if (replyToId) formData.append("replyToId", replyToId);
      if (clientMessageId) formData.append("clientMessageId", clientMessageId);
      for (const file of files) {
        formData.append("media", file);
      }
      const res = await api.post("/messages/direct", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return res.data.data;
    }

    const res = await api.post("/messages/direct", {
      recipientId,
      content,
      conversationId,
      ...(replyToId ? { replyToId } : {}),
      ...(clientMessageId ? { clientMessageId } : {}),
    });
    return res.data.data;
  },

  async sendGroupMessage(
    conversationId: string,
    content: string = "",
    files?: File[],
    replyToId?: string,
    clientMessageId?: string,
  ): Promise<Message> {
    if (files && files.length > 0) {
      const formData = new FormData();
      formData.append("conversationId", conversationId);
      formData.append("content", content);
      if (replyToId) formData.append("replyToId", replyToId);
      if (clientMessageId) formData.append("clientMessageId", clientMessageId);
      for (const file of files) {
        formData.append("media", file);
      }
      const res = await api.post("/messages/group", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return res.data.data;
    }

    const res = await api.post("/messages/group", {
      conversationId,
      content,
      ...(replyToId ? { replyToId } : {}),
      ...(clientMessageId ? { clientMessageId } : {}),
    });
    return res.data.data;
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
