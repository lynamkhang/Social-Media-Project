import api from "@/lib/axios";
import type { Conversation, ConversationResponse, Message } from "@/types/chat";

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
    mediaUrls?: string[],
  ): Promise<Message> {
    const res = await api.post("/messages/direct", {
      recipientId,
      content,
      conversationId,
      mediaUrls,
    });
    return res.data.data;
  },

  async sendGroupMessage(
    conversationId: string,
    content: string = "",
    mediaUrls?: string[],
  ): Promise<Message> {
    const res = await api.post("/messages/group", {
      conversationId,
      content,
      mediaUrls,
    });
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
