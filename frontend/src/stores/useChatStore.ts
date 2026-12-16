import { chatService } from "@/services/chatService";
import { toast } from "sonner";
import { useAuthStore } from "./useAuthStore";
import type { ReactionType } from "@/lib/utils";
import type {
  Conversation,
  LastMessage,
  Message,
  MessageMediaItem,
  MessageReaction,
  MessageReply,
  PinnedMessage,
  SeenUser,
} from "@/types/chat";
import type { ChatState } from "@/types/store";
import { create } from "zustand";
import { persist } from "zustand/middleware";

const msgReactSeq: Record<string, number> = {};
const msgReactBaseline: Record<string, MessageReaction[]> = {};
const fetchingMessagesConvoIds = new Set<string>();

const normalizeReactions = (raw?: MessageReaction[]): MessageReaction[] =>
  (raw ?? []).map((r) => ({
    userId:
      typeof r.userId === "string"
        ? r.userId
        : (r.userId as unknown as { _id?: string })?._id ?? String(r.userId),
    type: r.type,
  }));

const applyOptimisticMsgReaction = (
  reactions: MessageReaction[],
  userId: string,
  nextReaction: ReactionType | null,
): MessageReaction[] => {
  const withoutMine = reactions.filter((r) => r.userId !== userId);
  return nextReaction ? [...withoutMine, { userId, type: nextReaction }] : withoutMine;
};

const normalizeMessage = (msg: Message, currentUserId?: string): Message => {
  const senderId =
    typeof msg.senderId === "string"
      ? msg.senderId
      : (msg.senderId as unknown as { _id: string })._id;
  return {
    ...msg,
    senderId,
    reactions: normalizeReactions(msg.reactions),
    isOwn: senderId === currentUserId,
  };
};

const mergeIncomingMessage = (items: Message[], incoming: Message) => {
  if (items.some((m) => m._id === incoming._id)) return items;
  if (incoming.isOwn) {
    const tempIdx = items.findIndex(
      (m) =>
        m._id.startsWith("temp-") &&
        ((incoming.clientMessageId && m._id === incoming.clientMessageId) ||
          m.content === incoming.content),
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
  localMedia?: MessageMediaItem[],
  replyTo?: MessageReply | null,
): Message => {
  const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const hasMedia = (localMedia?.length ?? 0) > 0;
  const messageType = hasMedia
    ? localMedia!.some((m) => m.type === "video")
      ? "video"
      : "image"
    : "text";
  return {
    _id: tempId,
    clientKey: tempId,
    conversationId,
    senderId,
    content,
    messageType,
    media: localMedia ?? [],
    mediaUrls: (localMedia ?? []).map((m) => m.url),
    replyTo: replyTo ?? null,
    createdAt: new Date().toISOString(),
    isOwn: true,
  };
};

const buildLocalMedia = (files?: File[]): MessageMediaItem[] =>
  (files ?? []).map((file) => ({
    url: URL.createObjectURL(file),
    type: file.type.startsWith("video/") ? "video" : "image",
  }));

const revokeLocalMedia = (items: MessageMediaItem[]) => {
  items.forEach((m) => URL.revokeObjectURL(m.url));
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
  const preview =
    sent.content ||
    (sent.messageType === "video"
      ? "[Video]"
      : sent.messageType === "image"
        ? "[Hình ảnh]"
        : "");
  return {
    _id: sent._id,
    content: preview,
    messageType: sent.messageType,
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
      replyingTo: null,
      dockOpen: false,
      dockMinimized: false,
      convoLoading: false,
      messageLoading: false,

      setReplyingTo: (message) => set({ replyingTo: message }),
      openChatDock: (convo) => {
        const isDesktop =
          typeof window !== "undefined" &&
          window.matchMedia("(min-width: 768px)").matches;
        if (convo) {
          void get().selectConversation(convo);
        } else {
          const active = get().conversations.find(
            (c) => c._id === get().activeConversationId,
          );
          const uid = useAuthStore.getState().user?._id ?? "";
          if (active && (active.unreadCounts?.[uid] ?? 0) > 0) {
            void get().markAsRead(active._id);
          }
        }
        if (isDesktop) {
          set({ dockOpen: true, dockMinimized: false });
          return true;
        }
        return false;
      },
      openDirectChat: (target) => {
        const currentUser = useAuthStore.getState().user;
        if (!currentUser) return false;
        const existing = get().conversations.find(
          (c) =>
            c.type === "direct" &&
            c.participants.some((p) => p._id === target._id),
        );
        const convo: Conversation = existing ?? {
          _id: `draft-${target._id}`,
          type: "direct",
          participants: [
            {
              _id: currentUser._id,
              username: currentUser.username,
              fullName: currentUser.fullName,
              avatarUrl: currentUser.avatarUrl ?? null,
              joinedAt: "",
            },
            {
              _id: target._id,
              username: target.username,
              fullName: target.fullName,
              avatarUrl: target.avatarUrl ?? null,
              joinedAt: "",
            },
          ],
          seenBy: [],
          lastMessage: null,
          unreadCounts: {},
          createdAt: "",
          updatedAt: "",
          isplaceholder: true,
        };
        return get().openChatDock(convo);
      },
      closeChatDock: () => set({ dockOpen: false, dockMinimized: false }),
      setDockMinimized: (minimized) => {
        set({ dockMinimized: minimized });
        if (!minimized) {
          const active = get().conversations.find(
            (c) => c._id === get().activeConversationId,
          );
          const uid = useAuthStore.getState().user?._id ?? "";
          if (active && (active.unreadCounts?.[uid] ?? 0) > 0) {
            void get().markAsRead(active._id);
          }
        }
      },
      selectConversation: async (convo) => {
        const userId = useAuthStore.getState().user?._id ?? "";
        set({
          activeConversationId: convo._id,
          draftConversation: convo.isplaceholder ? convo : null,
          replyingTo: null,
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
        for (const k of Object.keys(msgReactSeq)) delete msgReactSeq[k];
        for (const k of Object.keys(msgReactBaseline)) delete msgReactBaseline[k];
        fetchingMessagesConvoIds.clear();
        set({
          conversations: [],
          messages: {},
          activeConversationId: null,
          draftConversation: null,
          replyingTo: null,
          dockOpen: false,
          dockMinimized: false,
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
        if (!convoId || fetchingMessagesConvoIds.has(convoId)) return;

        const current = messages?.[convoId];
        const nextCursor =
          current?.nextCursor === undefined ? "" : current?.nextCursor;
        if (nextCursor === null) return;

        fetchingMessagesConvoIds.add(convoId);
        set({ messageLoading: true });

        try {
          const { messages: fetched, cursor } = await chatService.fetchMessages(
            convoId,
            nextCursor,
          );
          const processed = fetched.map((m) => normalizeMessage(m, user?._id));

          set((state) => {
            const prev = state.messages[convoId]?.items ?? [];
            const prevIds = new Set(prev.map((m) => m._id));
            const uniqueProcessed = processed.filter((m) => !prevIds.has(m._id));
            const merged =
              prev.length > 0 ? [...uniqueProcessed, ...prev] : processed;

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
          fetchingMessagesConvoIds.delete(convoId);
          set({ messageLoading: fetchingMessagesConvoIds.size > 0 });
        }
      },
      syncActiveMessages: async (conversationId) => {
        const convoId = conversationId ?? get().activeConversationId;
        const userId = useAuthStore.getState().user?._id;
        if (!convoId || convoId.startsWith("draft-") || fetchingMessagesConvoIds.has(convoId)) {
          return;
        }
        fetchingMessagesConvoIds.add(convoId);
        try {
          const { messages: latest, cursor } = await chatService.fetchMessages(convoId, "");
          const processed = latest.map((m) => normalizeMessage(m, userId));
          set((state) => {
            const prevBucket = state.messages[convoId];
            if (!prevBucket) {
              return {
                messages: {
                  ...state.messages,
                  [convoId]: {
                    items: processed,
                    hasMore: !!cursor,
                    nextCursor: cursor ?? null,
                  },
                },
              };
            }
            const latestById = new Map(processed.map((m) => [m._id, m]));
            const updatedPrev = prevBucket.items.map((m) => latestById.get(m._id) ?? m);
            const existingIds = new Set(updatedPrev.map((m) => m._id));
            const newlyArrived = processed.filter((m) => !existingIds.has(m._id));
            return {
              messages: {
                ...state.messages,
                [convoId]: {
                  ...prevBucket,
                  items: [...updatedPrev, ...newlyArrived],
                },
              },
            };
          });
        } catch (error) {
          console.error("Lỗi đồng bộ tin nhắn sau kết nối lại:", error);
        } finally {
          fetchingMessagesConvoIds.delete(convoId);
        }
      },
      sendDirectMessage: async (recipientId, content, files, replyTo) => {
        const { activeConversationId, draftConversation, conversations } =
          get();
        const userId = useAuthStore.getState().user?._id ?? "";
        const isDraft =
          !!draftConversation && activeConversationId === draftConversation._id;
        const targetKey = activeConversationId;
        const localMedia = buildLocalMedia(files);
        const optimisticMsg = targetKey
          ? createTempMessage(targetKey, userId, content, localMedia, replyTo)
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
              files,
              replyTo?.messageId,
              optimisticMsg?._id,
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

            const alreadyInList = state.conversations.some(
              (c) => c._id === convoId,
            );
            const nextConversations =
              isDraft && draftConversation && !alreadyInList
                ? [
                    {
                      ...draftConversation,
                      _id: convoId,
                      isplaceholder: false,
                      seenBy: [],
                      lastMessageAt: sent.createdAt,
                      lastMessage: buildOwnLastMessage(sent),
                      createdAt: sent.createdAt,
                      updatedAt: sent.createdAt,
                    },
                    ...state.conversations,
                  ]
                : bumpOwnSent(state.conversations, convoId, sent);

            return {
              activeConversationId: convoId,
              draftConversation: isDraft ? null : state.draftConversation,
              messages: nextMessages,
              conversations: nextConversations,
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
        } finally {
          revokeLocalMedia(localMedia);
        }
      },
      sendGroupMessage: async (conversationId, content, files, replyTo) => {
        const userId = useAuthStore.getState().user?._id ?? "";
        const localMedia = buildLocalMedia(files);
        const optimisticMsg = createTempMessage(
          conversationId,
          userId,
          content,
          localMedia,
          replyTo,
        );
        const prevConversations = get().conversations;

        set((state) => applyOptimistic(state, conversationId, optimisticMsg));

        try {
          const sent = normalizeMessage(
            await chatService.sendGroupMessage(
              conversationId,
              content,
              files,
              replyTo?.messageId,
              optimisticMsg._id,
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
        } finally {
          revokeLocalMedia(localMedia);
        }
      },
      reactMessage: async (conversationId, messageId, reaction) => {
        const userId = useAuthStore.getState().user?._id;
        if (!userId || messageId.startsWith("temp-")) return;

        const bucket = get().messages[conversationId];
        const target = bucket?.items.find((m) => m._id === messageId);
        if (!target || target.messageType === "system") return;

        const currentReactions = target.reactions ?? [];
        const prevMine =
          currentReactions.find((r) => r.userId === userId)?.type ?? null;
        const nextReaction =
          reaction !== null && prevMine === reaction ? null : reaction;

        if (!msgReactBaseline[messageId]) {
          msgReactBaseline[messageId] = currentReactions;
        }
        const seq = (msgReactSeq[messageId] ?? 0) + 1;
        msgReactSeq[messageId] = seq;

        // Optimistic update
        set((state) => {
          const prevBucket = state.messages[conversationId];
          if (!prevBucket) return state;
          return {
            messages: {
              ...state.messages,
              [conversationId]: {
                ...prevBucket,
                items: prevBucket.items.map((m) =>
                  m._id === messageId
                    ? {
                        ...m,
                        reactions: applyOptimisticMsgReaction(
                          m.reactions ?? [],
                          userId,
                          nextReaction,
                        ),
                      }
                    : m,
                ),
              },
            },
          };
        });

        try {
          const res = await chatService.reactMessage(messageId, nextReaction);
          if (msgReactSeq[messageId] !== seq) return;
          delete msgReactBaseline[messageId];
          get().updateMessageReactions(res);
        } catch {
          if (msgReactSeq[messageId] !== seq) return;
          const base = msgReactBaseline[messageId];
          delete msgReactBaseline[messageId];
          if (base) {
            get().updateMessageReactions({
              conversationId,
              messageId,
              reactions: base,
            });
          }
          toast.error("Không thể cập nhật cảm xúc. Vui lòng thử lại.");
        }
      },
      updateMessageReactions: ({ conversationId, messageId, reactions }) => {
        // Defer socket updates while a newer local optimistic click is in flight
        if (msgReactBaseline[messageId]) return;
        const normalized = normalizeReactions(reactions);
        set((state) => {
          const prevBucket = state.messages[conversationId];
          if (!prevBucket) return state;
          return {
            messages: {
              ...state.messages,
              [conversationId]: {
                ...prevBucket,
                items: prevBucket.items.map((m) =>
                  m._id === messageId ? { ...m, reactions: normalized } : m,
                ),
              },
            },
          };
        });
      },
      applyMessageEdited: ({ conversationId, messageId, content, editedAt }) => {
        set((state) => {
          const prevBucket = state.messages[conversationId];
          const nextMessages = prevBucket
            ? {
                ...state.messages,
                [conversationId]: {
                  ...prevBucket,
                  items: prevBucket.items.map((m) =>
                    m._id === messageId ? { ...m, content, editedAt } : m,
                  ),
                },
              }
            : state.messages;
          return {
            messages: nextMessages,
            conversations: state.conversations.map((c) => {
              if (c._id !== conversationId) return c;
              const patch: Partial<Conversation> = {};
              if (c.lastMessage?._id === messageId) {
                patch.lastMessage = { ...c.lastMessage, content };
              }
              if (c.pinnedMessage?.messageId === messageId) {
                patch.pinnedMessage = {
                  ...c.pinnedMessage,
                  content: content.slice(0, 200),
                };
              }
              return Object.keys(patch).length > 0 ? { ...c, ...patch } : c;
            }),
          };
        });
      },
      applyMessageRecalled: ({ conversationId, messageId, recalledAt }) => {
        set((state) => {
          const prevBucket = state.messages[conversationId];
          const nextMessages = prevBucket
            ? {
                ...state.messages,
                [conversationId]: {
                  ...prevBucket,
                  items: prevBucket.items.map((m) => {
                    if (m._id === messageId) {
                      return {
                        ...m,
                        content: "",
                        mediaUrls: [],
                        media: [],
                        reactions: [],
                        replyTo: null,
                        recalledAt,
                      };
                    }
                    if (m.replyTo?.messageId === messageId) {
                      return {
                        ...m,
                        replyTo: {
                          ...m.replyTo,
                          content: "Tin nhắn đã được thu hồi",
                        },
                      };
                    }
                    return m;
                  }),
                },
              }
            : state.messages;
          return {
            messages: nextMessages,
            replyingTo:
              state.replyingTo?._id === messageId ? null : state.replyingTo,
            conversations: state.conversations.map((c) => {
              if (c._id !== conversationId) return c;
              const patch: Partial<Conversation> = {};
              if (c.lastMessage?._id === messageId) {
                patch.lastMessage = {
                  ...c.lastMessage,
                  content: "Tin nhắn đã được thu hồi",
                };
              }
              if (c.pinnedMessage?.messageId === messageId) {
                patch.pinnedMessage = null;
              }
              return Object.keys(patch).length > 0 ? { ...c, ...patch } : c;
            }),
          };
        });
      },
      applyMessagePinned: ({ conversationId, pinnedMessage }) => {
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c._id === conversationId ? { ...c, pinnedMessage } : c,
          ),
        }));
      },
      applyMessageDeletedForMe: ({
        conversationId,
        messageId,
        nextLastMessage,
      }) => {
        set((state) => {
          const prevBucket = state.messages[conversationId];
          const nextItems = prevBucket
            ? prevBucket.items.filter((m) => m._id !== messageId)
            : [];
          const nextMessages = prevBucket
            ? {
                ...state.messages,
                [conversationId]: { ...prevBucket, items: nextItems },
              }
            : state.messages;

          return {
            messages: nextMessages,
            replyingTo:
              state.replyingTo?._id === messageId ? null : state.replyingTo,
            conversations: state.conversations.map((c) => {
              if (c._id !== conversationId || c.lastMessage?._id !== messageId) {
                return c;
              }
              if (nextLastMessage !== undefined) {
                return { ...c, lastMessage: nextLastMessage };
              }
              const fallback = nextItems[nextItems.length - 1];
              return {
                ...c,
                lastMessage: fallback
                  ? {
                      _id: fallback._id,
                      content: fallback.recalledAt
                        ? "Tin nhắn đã được thu hồi"
                        : fallback.content,
                      messageType: fallback.messageType,
                      createdAt: fallback.createdAt,
                      senderId: { _id: fallback.senderId },
                    }
                  : null,
              };
            }),
          };
        });
      },
      editMessage: async (conversationId, messageId, content) => {
        const trimmed = content.trim();
        if (!trimmed || messageId.startsWith("temp-")) return;
        const target = get().messages[conversationId]?.items.find(
          (m) => m._id === messageId,
        );
        if (!target || target.recalledAt || trimmed === target.content) return;

        const prevContent = target.content;
        const prevEditedAt = target.editedAt ?? null;
        get().applyMessageEdited({
          conversationId,
          messageId,
          content: trimmed,
          editedAt: new Date().toISOString(),
        });

        try {
          const res = await chatService.editMessage(messageId, trimmed);
          get().applyMessageEdited(res);
        } catch {
          get().applyMessageEdited({
            conversationId,
            messageId,
            content: prevContent ?? "",
            editedAt: prevEditedAt,
          });
          toast.error("Không thể chỉnh sửa tin nhắn. Vui lòng thử lại.");
        }
      },
      recallMessage: async (conversationId, messageId, scope) => {
        if (messageId.startsWith("temp-")) return;
        const prevBucket = get().messages[conversationId];
        const prevConversations = get().conversations;
        const target = prevBucket?.items.find((m) => m._id === messageId);
        if (!target) return;

        if (scope === "me") {
          get().applyMessageDeletedForMe({ conversationId, messageId });
        } else {
          get().applyMessageRecalled({
            conversationId,
            messageId,
            recalledAt: new Date().toISOString(),
          });
        }

        try {
          const res = await chatService.recallMessage(messageId, scope);
          if (scope === "me") {
            get().applyMessageDeletedForMe({
              conversationId,
              messageId,
              nextLastMessage: res.nextLastMessage,
            });
          } else if (res.recalledAt) {
            get().applyMessageRecalled({
              conversationId,
              messageId,
              recalledAt: res.recalledAt,
            });
          }
        } catch {
          set((state) => ({
            messages: prevBucket
              ? { ...state.messages, [conversationId]: prevBucket }
              : state.messages,
            conversations: prevConversations,
          }));
          toast.error("Không thể thu hồi tin nhắn. Vui lòng thử lại.");
        }
      },
      togglePinMessage: async (conversationId, messageId, pinned) => {
        if (messageId.startsWith("temp-")) return;
        const convo = get().conversations.find((c) => c._id === conversationId);
        if (!convo) return;

        const prevPinned: PinnedMessage | null = convo.pinnedMessage ?? null;
        const currentlyPinned = prevPinned?.messageId === messageId;
        const nextPinned =
          typeof pinned === "boolean" ? pinned : !currentlyPinned;
        const msg = get().messages[conversationId]?.items.find(
          (m) => m._id === messageId,
        );
        const currentUser = useAuthStore.getState().user;

        let optimistic: PinnedMessage | null = prevPinned;
        if (nextPinned && msg) {
          const senderName = msg.isOwn
            ? (currentUser?.fullName ?? "Bạn")
            : (convo.participants.find((p) => p._id === msg.senderId)
                ?.fullName ?? "Thành viên");
          const preview =
            msg.content ||
            (msg.messageType === "video"
              ? "[Video]"
              : msg.messageType === "image"
                ? "[Hình ảnh]"
                : "");
          optimistic = {
            messageId: msg._id,
            senderId: msg.senderId,
            senderName,
            content: preview.slice(0, 200),
            messageType: msg.messageType ?? "text",
            pinnedBy: currentUser?._id ?? "",
            pinnedAt: new Date().toISOString(),
          };
        } else if (!nextPinned && currentlyPinned) {
          optimistic = null;
        }

        get().applyMessagePinned({ conversationId, pinnedMessage: optimistic });

        try {
          const res = await chatService.togglePinMessage(messageId, nextPinned);
          get().applyMessagePinned(res);
          toast.success(
            res.pinnedMessage ? "Đã ghim tin nhắn" : "Đã bỏ ghim tin nhắn",
          );
        } catch {
          get().applyMessagePinned({
            conversationId,
            pinnedMessage: prevPinned,
          });
          toast.error("Không thể thay đổi trạng thái ghim tin nhắn.");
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
        const isPageVisible =
          typeof document === "undefined" ||
          document.visibilityState === "visible";
        const isViewingChat =
          typeof window !== "undefined" &&
          isPageVisible &&
          (window.location.pathname.startsWith("/chat") ||
            (get().dockOpen && !get().dockMinimized));
        if (convoId === activeConversationId && !normalized.isOwn && isViewingChat) {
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
        set((state) => {
          const { [conversationId]: _removedBucket, ...restMessages } =
            state.messages;
          void _removedBucket;
          return {
            conversations: state.conversations.filter(
              (c) => c._id !== conversationId,
            ),
            messages: restMessages,
            activeConversationId:
              state.activeConversationId === conversationId
                ? null
                : state.activeConversationId,
          };
        });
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
