import { useMemo, useState } from "react";
import axios from "axios";
import { Check, Search, UserMinus, UserPlus, Users, X } from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import type { Conversation } from "@/types/chat";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { ConfirmDialog } from "../ui/confirm-dialog";
import UserAvatar from "../profile/UserAvatar";

interface CreateGroupModalProps {
  open: boolean;
  onClose: () => void;
  targetGroup?: Conversation;
}

const CreateGroupModal = ({
  open,
  onClose,
  targetGroup,
}: CreateGroupModalProps) => {
  const currentUser = useAuthStore((s) => s.user);
  const friends = useFriendStore((s) => s.friends);
  const createConversation = useChatStore((s) => s.createConversation);
  const addGroupMembers = useChatStore((s) => s.addGroupMembers);
  const removeGroupMember = useChatStore((s) => s.removeGroupMember);

  const isAddMode = Boolean(targetGroup);
  const copy = isAddMode
    ? {
        title: "Quản lý thành viên",
        desc: "Xem danh sách thành viên hiện tại hoặc gửi lời mời bạn bè tham gia nhóm.",
        submit: "Gửi lời mời",
        loading: "Đang gửi...",
        error: "Không thể gửi lời mời vào nhóm. Vui lòng thử lại!",
      }
    : {
        title: "Tạo nhóm trò chuyện",
        desc: "Đặt tên nhóm và chọn bạn bè để gửi lời mời tham gia nhóm.",
        submit: "Tạo nhóm & mời",
        loading: "Đang tạo...",
        error: "Không thể tạo nhóm. Vui lòng thử lại!",
      };

  const isCreator =
    Boolean(targetGroup) &&
    Boolean(currentUser) &&
    targetGroup?.group?.createdBy === currentUser?._id;

  const [name, setName] = useState("");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [pendingRemove, setPendingRemove] = useState<{
    id: string;
    name: string;
    isSelf: boolean;
  } | null>(null);

  const existingMemberIds = useMemo(
    () => new Set(targetGroup?.participants.map((p) => p._id) ?? []),
    [targetGroup],
  );

  const keyword = search.trim().toLowerCase();
  const filteredFriends = useMemo(
    () =>
      friends.filter(
        (f) =>
          !existingMemberIds.has(f._id) &&
          (!keyword ||
            f.fullName.toLowerCase().includes(keyword) ||
            (f.username?.toLowerCase() ?? "").includes(keyword)),
      ),
    [friends, existingMemberIds, keyword],
  );

  const toggleMember = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const resetAndClose = () => {
    setName("");
    setSearch("");
    setSelectedIds([]);
    setPendingRemove(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if ((!isAddMode && !trimmedName) || selectedIds.length === 0 || submitting) {
      return;
    }

    setSubmitting(true);
    try {
      if (targetGroup) {
        await addGroupMembers(targetGroup._id, selectedIds);
        toast.success(`Đã gửi lời mời vào nhóm tới ${selectedIds.length} bạn bè`);
      } else {
        await createConversation("group", trimmedName, selectedIds);
        toast.success(
          `Đã tạo nhóm "${trimmedName}" và gửi lời mời tới ${selectedIds.length} bạn bè`,
        );
      }
      resetAndClose();
    } catch (err) {
      const serverMsg = axios.isAxiosError(err)
        ? err.response?.data?.message
        : undefined;
      toast.error(typeof serverMsg === "string" ? serverMsg : copy.error);
    } finally {
      setSubmitting(false);
    }
  };

  const confirmRemoveMember = async () => {
    if (!targetGroup || !pendingRemove || removingId) return;
    setRemovingId(pendingRemove.id);
    try {
      await removeGroupMember(targetGroup._id, pendingRemove.id);
      toast.success(
        pendingRemove.isSelf
          ? "Đã rời khỏi nhóm"
          : `Đã xóa ${pendingRemove.name} khỏi nhóm`,
      );
      if (pendingRemove.isSelf) {
        resetAndClose();
      } else {
        setPendingRemove(null);
      }
    } catch {
      toast.error("Không thể xóa thành viên. Vui lòng thử lại!");
    } finally {
      setRemovingId(null);
    }
  };

  const selectedFriends = friends.filter((f) => selectedIds.includes(f._id));

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) resetAndClose();
        }}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden gap-0">
          <DialogHeader className="border-b border-border px-5 py-4">
            <DialogTitle className="flex items-center gap-2">
              {isAddMode ? (
                <UserPlus className="size-5 text-primary" aria-hidden="true" />
              ) : (
                <Users className="size-5 text-primary" aria-hidden="true" />
              )}
              <span>{copy.title}</span>
            </DialogTitle>
            <DialogDescription>{copy.desc}</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4 p-5">
            {isAddMode && targetGroup ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Thành viên hiện tại ({targetGroup.participants.length})
                </p>
                <div className="max-h-40 space-y-1 overflow-y-auto pr-1 beautiful-scrollbar">
                  {targetGroup.participants.map((p) => {
                    const isSelf = p._id === currentUser?._id;
                    const isGroupOwner = p._id === targetGroup.group?.createdBy;
                    const canRemove = isSelf || isCreator;
                    return (
                      <div
                        key={p._id}
                        className="flex items-center justify-between rounded-xl bg-muted/60 px-3 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <UserAvatar
                            type="chat"
                            name={p.fullName ?? "UITSocial"}
                            avatarUrl={p.avatarUrl ?? undefined}
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground">
                              {p.fullName}
                              {isSelf ? " (Bạn)" : ""}
                            </p>
                            {isGroupOwner ? (
                              <p className="text-[11px] font-medium text-primary">
                                Trưởng nhóm
                              </p>
                            ) : null}
                          </div>
                        </div>
                        {canRemove ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            disabled={removingId === p._id}
                            onClick={() =>
                              setPendingRemove({
                                id: p._id,
                                name: p.fullName || "thành viên",
                                isSelf,
                              })
                            }
                            className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          >
                            <UserMinus className="size-3.5" aria-hidden="true" />
                            <span>{isSelf ? "Rời nhóm" : "Xóa"}</span>
                          </Button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <div className="border-t border-border pt-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Mời bạn bè vào nhóm
                  </p>
                </div>
              </div>
            ) : null}

            {!isAddMode ? (
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Đặt tên nhóm..."
                aria-label="Tên nhóm trò chuyện"
                autoFocus
              />
            ) : null}

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm kiếm bạn bè..."
                aria-label="Tìm kiếm bạn bè để thêm"
                className="rounded-full bg-muted/50 pl-9"
              />
            </div>

            {selectedFriends.length > 0 ? (
              <div className="flex max-h-20 flex-wrap gap-1.5 overflow-y-auto beautiful-scrollbar">
                {selectedFriends.map((f) => (
                  <span
                    key={f._id}
                    className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground"
                  >
                    {f.fullName}
                    <button
                      type="button"
                      onClick={() => toggleMember(f._id)}
                      aria-label={`Bỏ chọn ${f.fullName}`}
                      className="cursor-pointer rounded-full p-0.5 hover:bg-primary/15"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            <div className="max-h-52 space-y-1 overflow-y-auto pr-1 beautiful-scrollbar">
              {filteredFriends.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {keyword
                    ? "Không tìm thấy bạn bè phù hợp"
                    : "Chưa có bạn bè nào để thêm vào nhóm"}
                </p>
              ) : (
                filteredFriends.map((friend) => {
                  const checked = selectedIds.includes(friend._id);
                  return (
                    <button
                      key={friend._id}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => toggleMember(friend._id)}
                      className={cn(
                        "flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left transition-smooth",
                        checked ? "bg-secondary" : "hover:bg-muted",
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <UserAvatar
                          type="chat"
                          name={friend.fullName}
                          avatarUrl={friend.avatarUrl}
                        />
                        <span className="truncate text-sm font-medium text-foreground">
                          {friend.fullName}
                        </span>
                      </div>
                      <span
                        className={cn(
                          "flex size-5 shrink-0 items-center justify-center rounded-full border transition-smooth",
                          checked
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-input",
                        )}
                      >
                        {checked ? (
                          <Check className="size-3.5" aria-hidden="true" />
                        ) : null}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <DialogFooter className="border-t border-border pt-3">
              <Button type="button" variant="ghost" onClick={resetAndClose}>
                Huỷ
              </Button>
              <Button
                type="submit"
                loading={submitting}
                disabled={
                  (!isAddMode && !name.trim()) ||
                  selectedIds.length === 0 ||
                  submitting
                }
              >
                {submitting
                  ? copy.loading
                  : `${copy.submit}${selectedIds.length ? ` (${selectedIds.length})` : ""}`}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(pendingRemove)}
        onOpenChange={(openState) => {
          if (!openState) setPendingRemove(null);
        }}
        title={
          pendingRemove?.isSelf
            ? "Rời khỏi nhóm trò chuyện?"
            : `Xóa ${pendingRemove?.name ?? "thành viên"} khỏi nhóm?`
        }
        description={
          pendingRemove?.isSelf
            ? "Bạn sẽ không còn nhận được tin nhắn mới từ nhóm này."
            : "Thành viên này sẽ bị xóa khỏi nhóm trò chuyện hiện tại."
        }
        confirmLabel={pendingRemove?.isSelf ? "Rời nhóm" : "Xóa thành viên"}
        loading={Boolean(removingId)}
        onConfirm={confirmRemoveMember}
      />
    </>
  );
};

export default CreateGroupModal;
