import { lazy, Suspense, useState } from "react";
import { Theme, type EmojiClickData } from "emoji-picker-react";
import { Smile } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { useTheme } from "@/hooks/use-theme";
import { Button } from "../ui/button";

const Picker = lazy(() => import("emoji-picker-react"));

interface EmojiPickerProps {
  onChange: (emoji: string) => void;
}

const EmojiPicker = ({ onChange }: EmojiPickerProps) => {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const { resolvedTheme } = useTheme();

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next && !mounted) setMounted(true);
      }}
    >
      <PopoverPrimitive.Trigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="rounded-full text-muted-foreground hover:text-foreground"
          aria-label="Chọn emoji"
        >
          <Smile className="size-5" aria-hidden="true" />
        </Button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="top"
          align="end"
          sideOffset={10}
          collisionPadding={12}
          className="z-50 overflow-hidden rounded-2xl border border-border bg-popover p-0 shadow-[var(--shadow-popover)] outline-none"
        >
          {mounted ? (
            <Suspense
              fallback={
                <div className="flex h-[350px] w-[320px] items-center justify-center text-xs text-muted-foreground">
                  Đang tải emoji...
                </div>
              }
            >
              <Picker
                theme={resolvedTheme === "dark" ? Theme.DARK : Theme.LIGHT}
                onEmojiClick={(data: EmojiClickData) => onChange(data.emoji)}
                lazyLoadEmojis
                width={320}
                height={380}
              />
            </Suspense>
          ) : null}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
};

export default EmojiPicker;
