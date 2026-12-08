import { chatService } from "@/services/chatService";
import { useAuthStore } from "./useAuthStore";
import type { Conversation, LastMessage, Message, SeenUser } from "@/types/chat";
import type { ChatState } from "@/types/store";
import { create } from "zustand";
import { persist } from "zustand/middleware";

const normalizeMessage = (msg: Message, currentUserId?: string): Message => {
  const senderId =
    typeof msg.senderId === "string"
      ? msg.senderId
      : (msg.senderId as unknown as { _id: string })._id;
  return { ...msg, senderId, isOwn: senderId === currentUserId };
};

const appendUnique = (items: Message[], msg: Message) =>
  items.some((m) => m._id === msg._id) ? items : [...items, msg];

const bumpConversation = (
  conversations: Conversation[],
  convoId: string,
  patch: Partial<Conversation>,
): Conversation[] => {
  const target = conversations.find((c) => c._id === convoId);
  if (!target) return conversations;
  return [
    { ...target, ...patch },
    ...conversations.filter((c) => c._id !== convoId),
  ];
};

const buildOwnLastMessage = (sent: Message): LastMessage => {
  const user = useAuthStore.getState().user;
  return {
    _id: sent._id,
    content: sent.content,
    createdAt: sent.createdAt,
    senderId: user
      ? {
          _id: user._id,
          username: user.username,
          fullName: user.fullName,
          avatarUrl: user.avatarUrl ?? null,
        }
      : { _id: sent.senderId },
  };
};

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
          const processed = fetched.map((m) => normalizeMessage(m, user?._id));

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
          const userId = useAuthStore.getState().user?._id;
          const isDraft =
            !!draftConversation &&
            activeConversationId === draftConversation._id;
          const sent = normalizeMessage(
            await chatService.sendDirectMessage(
              recipientId,
              content,
              isDraft ? undefined : (activeConversationId ?? undefined),
              mediaUrls,
            ),
            userId,
          );
          const convoId = sent.conversationId;

          set((state) => ({
            activeConversationId: convoId,
            draftConversation: isDraft ? null : state.draftConversation,
            messages: {
              ...state.messages,
              [convoId]: {
                items: appendUnique(state.messages[convoId]?.items ?? [], sent),
                hasMore: state.messages[convoId]?.hasMore ?? false,
                nextCursor: state.messages[convoId]?.nextCursor ?? null,
              },
            },
            conversations: bumpConversation(state.conversations, convoId, {
              seenBy: [],
              lastMessageAt: sent.createdAt,
              lastMessage: buildOwnLastMessage(sent),
            }),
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
          const userId = useAuthStore.getState().user?._id;
          const sent = normalizeMessage(
            await chatService.sendGroupMessage(
              conversationId,
              content,
              mediaUrls,
            ),
            userId,
          );

          set((state) => ({
            messages: {
              ...state.messages,
              [conversationId]: {
                items: appendUnique(
                  state.messages[conversationId]?.items ?? [],
                  sent,
                ),
                hasMore: state.messages[conversationId]?.hasMore ?? false,
                nextCursor: state.messages[conversationId]?.nextCursor ?? null,
              },
            },
            conversations: bumpConversation(
              state.conversations,
              conversationId,
              {
                seenBy: [],
                lastMessageAt: sent.createdAt,
                lastMessage: buildOwnLastMessage(sent),
              },
            ),
          }));
        } catch (error) {
          console.error("Lỗi xảy ra khi gửi tin nhắn nhóm:", error);
          throw error;
        }
      },
      addMessage: ({ message, conversation, unreadCounts }) => {
        const userId = useAuthStore.getState().user?._id;
        const normalized = normalizeMessage(message, userId);
        const convoId = normalized.conversationId;
        const { activeConversationId, conversations } = get();
        const exists = conversations.some((c) => c._id === convoId);

        set((state) => {
          const prevBucket = state.messages[convoId];
          // Only append to loaded conversations (or the currently active one) so
          // unopened chats still trigger fetchMessages() for history when clicked
          const nextMessages =
            prevBucket || convoId === state.activeConversationId
              ? {
                  ...state.messages,
                  [convoId]: {
                    items: appendUnique(prevBucket?.items ?? [], normalized),
                    hasMore: prevBucket?.hasMore ?? false,
                    nextCursor: prevBucket?.nextCursor ?? null,
                  },
                }
              : state.messages;

          return {
            messages: nextMessages,
            conversations: bumpConversation(state.conversations, convoId, {
              lastMessage: conversation.lastMessage,
              lastMessageAt: conversation.lastMessageAt ?? normalized.createdAt,
              seenBy: (conversation.seenBy ?? []) as SeenUser[],
              ...(unreadCounts ? { unreadCounts } : {}),
            }),
          };
        });

        if (!exists) {
          get().fetchConversations();
        }
        if (convoId === activeConversationId && !normalized.isOwn) {
          get().markAsRead(convoId);
        }
      },
      markAsRead: async (conversationId) => {
        const userId = useAuthStore.getState().user?._id;
        if (!userId || conversationId.startsWith("draft-")) return;

        set((state) => ({
          conversations: state.conversations.map((c) =>
            c._id === conversationId
              ? { ...c, unreadCounts: { ...c.unreadCounts, [userId]: 0 } }
              : c,
          ),
        }));

        try {
          await chatService.markAsRead(conversationId);
        } catch (error) {
          console.error("Lỗi khi đánh dấu đã đọc:", error);
        }
      },
      updateConversationSeen: ({ conversationId, seenBy, unreadCounts }) => {
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c._id === conversationId ? { ...c, seenBy, unreadCounts } : c,
          ),
        }));
      },
      addConversation: (convo) => {
        set((state) => ({
          conversations: state.conversations.some((c) => c._id === convo._id)
            ? state.conversations.map((c) => (c._id === convo._id ? convo : c))
            : [convo, ...state.conversations],
        }));
      },
      createConversation: async (type, name, memberIds) => {
        const convo = await chatService.createConversation(
          type,
          name,
          memberIds,
        );
        get().addConversation(convo);
        set({ activeConversationId: convo._id, draftConversation: null });
        return convo;
      },
      addGroupMembers: async (conversationId, memberIds) => {
        const convo = await chatService.addGroupMembers(
          conversationId,
          memberIds,
        );
        get().addConversation(convo);
        return convo;
      },
      removeConversation: (conversationId) => {
        set((state) => ({
          conversations: state.conversations.filter(
            (c) => c._id !== conversationId,
          ),
          activeConversationId:
            state.activeConversationId === conversationId
              ? null
              : state.activeConversationId,
        }));
      },
      removeGroupMember: async (conversationId, memberId) => {
        const userId = useAuthStore.getState().user?._id;
        const updated = await chatService.removeGroupMember(
          conversationId,
          memberId,
        );
        if (!updated || memberId === userId) {
          get().removeConversation(conversationId);
        } else {
          get().addConversation(updated);
        }
      },
    }),
    {
      name: "chat-storage",
      partialize: (state) => ({ conversations: state.conversations }),
    },
  ),
);
