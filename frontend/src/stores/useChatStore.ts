import { chatService } from "@/services/chatService";
import { useAuthStore } from "./useAuthStore";
import type { Message } from "@/types/chat";
import type { ChatState } from "@/types/store";
import { create } from "zustand";
import { persist } from "zustand/middleware";

const normalizeSentMessage = (msg: Message): Message => ({
  ...msg,
  senderId:
    typeof msg.senderId === "string"
      ? msg.senderId
      : (msg.senderId as unknown as { _id: string })._id,
  isOwn: true,
});

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
      conversations: [],
      messages: {},
      activeConversationId: null,
      draftConversation: null,
      convoLoading: false,
      messageLoading: false,

      setActiveConversation: (id) => set({ activeConversationId: id }),
      setDraftConversation: (convo) => set({ draftConversation: convo }),
      reset: () => {
        set({
          conversations: [],
          messages: {},
          activeConversationId: null,
          draftConversation: null,
          convoLoading: false,
          messageLoading: false,
        });
      },
      fetchConversations: async () => {
        try {
          set({ convoLoading: true });
          const { conversations } = await chatService.fetchConversations();

          set({ conversations, convoLoading: false });
        } catch (error) {
          console.error("Lỗi xảy ra khi fetchConversations:", error);
          set({ convoLoading: false });
        }
      },
      fetchMessages: async (conversationId) => {
        const { activeConversationId, messages } = get();
        const { user } = useAuthStore.getState();

        const convoId = conversationId ?? activeConversationId;

        if (!convoId) return;

        const current = messages?.[convoId];
        const nextCursor =
          current?.nextCursor === undefined ? "" : current?.nextCursor;

        if (nextCursor === null) return;

        set({ messageLoading: true });

        try {
          const { messages: fetched, cursor } = await chatService.fetchMessages(
            convoId,
            nextCursor,
          );

          const processed = fetched.map((m) => ({
            ...m,
            isOwn: m.senderId === user?._id,
          }));

          set((state) => {
            const prev = state.messages[convoId]?.items ?? [];
            const merged =
              prev.length > 0 ? [...processed, ...prev] : processed;

            return {
              messages: {
                ...state.messages,
                [convoId]: {
                  items: merged,
                  hasMore: !!cursor,
                  nextCursor: cursor ?? null,
                },
              },
            };
          });
        } catch (error) {
          console.error("Lỗi xảy ra khi fetchMessages:", error);
        } finally {
          set({ messageLoading: false });
        }
      },
      sendDirectMessage: async (recipientId, content, mediaUrls) => {
        try {
          const { activeConversationId, draftConversation } = get();
          const isDraft =
            !!draftConversation &&
            activeConversationId === draftConversation._id;
          const sent = normalizeSentMessage(
            await chatService.sendDirectMessage(
              recipientId,
              content,
              isDraft ? undefined : (activeConversationId ?? undefined),
              mediaUrls,
            ),
          );
          const convoId = sent.conversationId;

          set((state) => ({
            activeConversationId: convoId,
            draftConversation: isDraft ? null : state.draftConversation,
            messages: {
              ...state.messages,
              [convoId]: {
                items: [...(state.messages[convoId]?.items ?? []), sent],
                hasMore: state.messages[convoId]?.hasMore ?? false,
                nextCursor: state.messages[convoId]?.nextCursor ?? null,
              },
            },
            conversations: state.conversations.map((c) =>
              c._id === convoId
                ? { ...c, seenBy: [], lastMessageAt: sent.createdAt }
                : c,
            ),
          }));

          if (isDraft) {
            await get().fetchConversations();
          }
        } catch (error) {
          console.error("Lỗi xảy ra khi gửi tin nhắn trực tiếp:", error);
          throw error;
        }
      },
      sendGroupMessage: async (conversationId, content, mediaUrls) => {
        try {
          const sent = normalizeSentMessage(
            await chatService.sendGroupMessage(
              conversationId,
              content,
              mediaUrls,
            ),
          );

          set((state) => ({
            messages: {
              ...state.messages,
              [conversationId]: {
                items: [...(state.messages[conversationId]?.items ?? []), sent],
                hasMore: state.messages[conversationId]?.hasMore ?? false,
                nextCursor: state.messages[conversationId]?.nextCursor ?? null,
              },
            },
            conversations: state.conversations.map((c) =>
              c._id === conversationId
                ? { ...c, seenBy: [], lastMessageAt: sent.createdAt }
                : c,
            ),
          }));
        } catch (error) {
          console.error("Lỗi xảy ra khi gửi tin nhắn nhóm:", error);
          throw error;
        }
      },
    }),
    {
      name: "chat-storage",
      partialize: (state) => ({ conversations: state.conversations }),
    },
  ),
);
