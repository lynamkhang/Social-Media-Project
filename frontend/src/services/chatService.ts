import api from "@/lib/axios";
import type { ConversationResponse, Message } from "@/types/chat";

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
};
