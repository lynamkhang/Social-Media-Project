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

const mergeIncomingMessage = (items: Message[], incoming: Message) => {
  if (items.some((m) => m._id === incoming._id)) return items;
  if (incoming.isOwn) {
    const tempIdx = items.findIndex(
      (m) => m._id.startsWith("temp-") && m.content === incoming.content,
    );
    if (tempIdx !== -1) {
      return items.map((m, i) =>
        i === tempIdx ? { ...incoming, clientKey: m.clientKey ?? m._id } : m,
      );
    }
  }
  return [...items, incoming];
};

const replaceTempMessage = (
  items: Message[],
  tempId: string,
  sent: Message,
) =>
  items.some((m) => m._id === sent._id)
    ? items.filter((m) => m._id !== tempId)
    : items.map((m) =>
        m._id === tempId ? { ...sent, clientKey: m.clientKey ?? tempId } : m,
      );

const createTempMessage = (
  conversationId: string,
  senderId: string,
  content: string,
  mediaUrls?: string[],
): Message => {
  const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    _id: tempId,
    clientKey: tempId,
    conversationId,
    senderId,
    content,
    mediaUrls,
    createdAt: new Date().toISOString(),
    isOwn: true,
  };
};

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

const bumpOwnSent = (
  conversations: Conversation[],
  convoId: string,
  msg: Message,
) =>
  bumpConversation(conversations, convoId, {
    seenBy: [],
    lastMessageAt: msg.createdAt,
    lastMessage: buildOwnLastMessage(msg),
  });

const applyOptimistic = (state: ChatState, key: string, msg: Message) => ({
  messages: {
    ...state.messages,
    [key]: {
      items: [...(state.messages[key]?.items ?? []), msg],
      hasMore: state.messages[key]?.hasMore ?? false,
      nextCursor: state.messages[key]?.nextCursor ?? null,
    },
  },
  conversations: bumpOwnSent(state.conversations, key, msg),
});

const rollbackOptimistic = (
  state: ChatState,
  key: string,
  tempId: string,
  prevConversations: Conversation[],
) => ({
  messages: {
    ...state.messages,
    [key]: {
      ...state.messages[key],
      items: (state.messages[key]?.items ?? []).filter((m) => m._id !== tempId),
    },
  },
  conversations: prevConversations,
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
      selectConversation: async (convo) => {
        const userId = useAuthStore.getState().user?._id ?? "";
        set({
          activeConversationId: convo._id,
          draftConversation: convo.isplaceholder ? convo : null,
        });
        if (convo.isplaceholder) return;

        if ((convo.unreadCounts?.[userId] ?? 0) > 0) {
          get().markAsRead(convo._id);
        }
        if (!get().messages[convo._id]) {
          await get().fetchMessages(convo._id);
        }
      },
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
        const { activeConversationId, draftConversation, conversations } =
          get();
        const userId = useAuthStore.getState().user?._id ?? "";
        const isDraft =
          !!draftConversation && activeConversationId === draftConversation._id;
        const targetKey = activeConversationId;
        const optimisticMsg = targetKey
          ? createTempMessage(targetKey, userId, content, mediaUrls)
          : null;
        const prevConversations = conversations;

        if (targetKey && optimisticMsg) {
          set((state) => applyOptimistic(state, targetKey, optimisticMsg));
        }

        try {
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

          set((state) => {
            const nextMessages = { ...state.messages };
            if (isDraft && targetKey && optimisticMsg) {
              const draftItems = replaceTempMessage(
                nextMessages[targetKey]?.items ?? [],
                optimisticMsg._id,
                sent,
              );
              delete nextMessages[targetKey];
              nextMessages[convoId] = {
                items: draftItems,
                hasMore: false,
                nextCursor: null,
              };
            } else {
              const existingItems = nextMessages[convoId]?.items ?? [];
              nextMessages[convoId] = {
                items: optimisticMsg
                  ? replaceTempMessage(existingItems, optimisticMsg._id, sent)
                  : mergeIncomingMessage(existingItems, sent),
                hasMore: nextMessages[convoId]?.hasMore ?? false,
                nextCursor: nextMessages[convoId]?.nextCursor ?? null,
              };
            }

            return {
              activeConversationId: convoId,
              draftConversation: isDraft ? null : state.draftConversation,
              messages: nextMessages,
              conversations: bumpOwnSent(state.conversations, convoId, sent),
            };
          });

          if (isDraft) {
            await get().fetchConversations();
          }
        } catch (error) {
          if (targetKey && optimisticMsg) {
            set((state) =>
              rollbackOptimistic(state, targetKey, optimisticMsg._id, prevConversations),
            );
          }
          console.error("Lỗi xảy ra khi gửi tin nhắn trực tiếp:", error);
          throw error;
        }
      },
      sendGroupMessage: async (conversationId, content, mediaUrls) => {
        const userId = useAuthStore.getState().user?._id ?? "";
        const optimisticMsg = createTempMessage(
          conversationId,
          userId,
          content,
          mediaUrls,
        );
        const prevConversations = get().conversations;

        set((state) => applyOptimistic(state, conversationId, optimisticMsg));

        try {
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
                ...state.messages[conversationId],
                items: replaceTempMessage(
                  state.messages[conversationId]?.items ?? [],
                  optimisticMsg._id,
                  sent,
                ),
              },
            },
            conversations: bumpOwnSent(state.conversations, conversationId, sent),
          }));
        } catch (error) {
          set((state) =>
            rollbackOptimistic(state, conversationId, optimisticMsg._id, prevConversations),
          );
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

        const hasFullConvo =
          !exists && Array.isArray(conversation.participants);

        set((state) => {
          const prevBucket = state.messages[convoId];
          // Only append to loaded conversations (or the currently active one) so
          // unopened chats still trigger fetchMessages() for history when clicked
          const nextMessages =
            prevBucket || convoId === state.activeConversationId
              ? {
                  ...state.messages,
                  [convoId]: {
                    items: mergeIncomingMessage(
                      prevBucket?.items ?? [],
                      normalized,
                    ),
                    hasMore: prevBucket?.hasMore ?? false,
                    nextCursor: prevBucket?.nextCursor ?? null,
                  },
                }
              : state.messages;

          const nextConversations = hasFullConvo
            ? [conversation as Conversation, ...state.conversations]
            : bumpConversation(state.conversations, convoId, {
                lastMessage: conversation.lastMessage,
                lastMessageAt:
                  conversation.lastMessageAt ?? normalized.createdAt,
                seenBy: (conversation.seenBy ?? []) as SeenUser[],
                ...(conversation.participants
                  ? { participants: conversation.participants }
                  : {}),
                ...(conversation.group ? { group: conversation.group } : {}),
                ...(unreadCounts ? { unreadCounts } : {}),
              });

          return {
            messages: nextMessages,
            conversations: nextConversations,
          };
        });

        if (!exists && !hasFullConvo) {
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

useAuthStore.subscribe((state, prev) => {
  if (prev.user && !state.user) {
    useChatStore.getState().reset();
  } else if (state.user && prev.user?._id !== state.user._id) {
    useChatStore.getState().reset();
    useChatStore.getState().fetchConversations();
  }
});
