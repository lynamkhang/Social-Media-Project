import { useState } from "react";
import { ImagePlus, PenSquare } from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { Card } from "../ui/card";
import { Button } from "../ui/button";
import UserAvatar from "../profile/UserAvatar";
import { CreatePostModal } from "./CreatePostModal";

export function CreatePostBox() {
  const user = useAuthStore((s) => s.user);
  const [open, setOpen] = useState(false);

  return (
    <>
      <Card className="p-5">
        <div className="flex items-center gap-3.5">
          <UserAvatar
            type="sidebar"
            name={user?.fullName ?? ""}
            avatarUrl={user?.avatarUrl}
          />
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex h-12 flex-1 cursor-pointer items-center rounded-full border border-border bg-muted/60 px-5 text-left text-[15px] text-muted-foreground transition-smooth hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring outline-none"
          >
            {user?.fullName
              ? `${user.fullName} ơi, bạn đang nghĩ gì?`
              : "Bạn đang nghĩ gì hôm nay?"}
          </button>
        </div>

        <div className="mt-3.5 flex items-center justify-end gap-2.5 border-t border-border pt-3.5">
          <Button
            type="button"
            variant="ghost"
            size="default"
            onClick={() => setOpen(true)}
            className="text-muted-foreground hover:text-foreground"
          >
            <ImagePlus className="size-[18px] text-accent-teal" aria-hidden="true" />
            <span>Ảnh / Video</span>
          </Button>
          <Button
            type="button"
            size="default"
            onClick={() => setOpen(true)}
          >
            <PenSquare className="size-4" aria-hidden="true" />
            <span>Đăng bài</span>
          </Button>
        </div>
      </Card>

      <CreatePostModal open={open} onOpenChange={setOpen} />
    </>
  );
}
