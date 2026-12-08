import { useEffect, useMemo, useState } from "react";
import { Check, Search, UserMinus, UserPlus, Users, X } from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import type { Conversation } from "@/types/chat";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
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
  const isAddMode = !!targetGroup;
  const copy = isAddMode
    ? {
        title: "Quản lý thành viên",
        submit: "Thêm",
        loading: "Đang thêm...",
        error: "Không thể thêm thành viên. Vui lòng thử lại!",
      }
    : {
        title: "Tạo nhóm trò chuyện",
        submit: "Tạo nhóm",
        loading: "Đang tạo...",
        error: "Không thể tạo nhóm. Vui lòng thử lại!",
      };
  const isCreator =
    !!targetGroup &&
    !!currentUser &&
    targetGroup.group?.createdBy === currentUser._id;

  const [name, setName] = useState("");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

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

  if (!open) return null;

  const toggleMember = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const resetAndClose = () => {
    setName("");
    setSearch("");
    setSelectedIds([]);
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
        toast.success(`Đã thêm ${selectedIds.length} thành viên vào nhóm`);
      } else {
        await createConversation("group", trimmedName, selectedIds);
        toast.success(`Đã tạo nhóm "${trimmedName}"`);
      }
      resetAndClose();
    } catch {
      toast.error(copy.error);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveMember = async (memberId: string, fullName?: string) => {
    if (!targetGroup || removingId) return;
    const isSelf = memberId === currentUser?._id;
    setRemovingId(memberId);
    try {
      await removeGroupMember(targetGroup._id, memberId);
      toast.success(
        isSelf
          ? "Đã rời khỏi nhóm"
          : `Đã xóa ${fullName || "thành viên"} khỏi nhóm`,
      );
      if (isSelf) resetAndClose();
    } catch {
      toast.error("Không thể xóa thành viên. Vui lòng thử lại!");
    } finally {
      setRemovingId(null);
    }
  };

  const selectedFriends = friends.filter((f) => selectedIds.includes(f._id));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={resetAndClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white shadow-xl border border-border overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-5 py-4">
          <div className="flex items-center gap-2">
            {isAddMode ? (
              <UserPlus className="size-5 text-blue-600" />
            ) : (
              <Users className="size-5 text-blue-600" />
            )}
            <h2 className="text-lg font-semibold text-slate-800">
              {copy.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Đóng"
            className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
          >
            <X className="size-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {isAddMode && targetGroup && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Thành viên hiện tại ({targetGroup.participants.length})
              </p>
              <div className="max-h-40 overflow-y-auto space-y-1 beautiful-scrollbar pr-1">
                {targetGroup.participants.map((p) => {
                  const isSelf = p._id === currentUser?._id;
                  const isGroupOwner = p._id === targetGroup.group?.createdBy;
                  const canRemove = isSelf || isCreator;
                  return (
                    <div
                      key={p._id}
                      className="flex items-center justify-between rounded-xl px-3 py-1.5 bg-slate-50"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <UserAvatar
                          type="chat"
                          name={p.fullName ?? "SVUIT"}
                          avatarUrl={p.avatarUrl ?? undefined}
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-800">
                            {p.fullName}
                            {isSelf && " (Bạn)"}
                          </p>
                          {isGroupOwner && (
                            <p className="text-[11px] text-blue-600">
                              Trưởng nhóm
                            </p>
                          )}
                        </div>
                      </div>
                      {canRemove && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={removingId === p._id}
                          onClick={() => handleRemoveMember(p._id, p.fullName)}
                          className="h-7 px-2 text-xs text-red-600 hover:bg-red-50 hover:text-red-700 shrink-0"
                        >
                          <UserMinus className="mr-1 size-3.5" />
                          {isSelf ? "Rời nhóm" : "Xóa"}
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="border-t pt-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Thêm bạn bè
                </p>
              </div>
            </div>
          )}

          {!isAddMode && (
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Đặt tên nhóm..."
              autoFocus
              className="h-10"
            />
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm kiếm bạn bè..."
              className="pl-9 h-10 rounded-full bg-slate-50"
            />
          </div>

          {selectedFriends.length > 0 && (
            <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto beautiful-scrollbar">
              {selectedFriends.map((f) => (
                <span
                  key={f._id}
                  className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700"
                >
                  {f.fullName}
                  <button
                    type="button"
                    onClick={() => toggleMember(f._id)}
                    aria-label={`Bỏ ${f.fullName}`}
                    className="hover:text-blue-900 cursor-pointer"
                  >
                    <X className="size-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="max-h-56 overflow-y-auto space-y-1 beautiful-scrollbar pr-1">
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
                    onClick={() => toggleMember(friend._id)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition-colors cursor-pointer ${
                      checked ? "bg-blue-50" : "hover:bg-slate-100"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar
                        type="chat"
                        name={friend.fullName}
                        avatarUrl={friend.avatarUrl}
                      />
                      <span className="truncate text-sm font-medium text-slate-800">
                        {friend.fullName}
                      </span>
                    </div>
                    <span
                      className={`flex size-5 shrink-0 items-center justify-center rounded-full border ${
                        checked
                          ? "border-blue-600 bg-blue-600 text-white"
                          : "border-slate-300"
                      }`}
                    >
                      {checked && <Check className="size-3.5" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t">
            <Button type="button" variant="ghost" onClick={resetAndClose}>
              Huỷ
            </Button>
            <Button
              type="submit"
              disabled={
                (!isAddMode && !name.trim()) ||
                selectedIds.length === 0 ||
                submitting
              }
              className="bg-blue-600 text-white hover:bg-blue-700"
            >
              {submitting
                ? copy.loading
                : `${copy.submit}${selectedIds.length ? ` (${selectedIds.length})` : ""}`}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreateGroupModal;
