import { lazy, Suspense, useId, useState } from "react";
import type { EmojiClickData } from "emoji-picker-react";
import { Smile } from "lucide-react";
import { Button } from "../ui/button";

const Picker = lazy(() => import("emoji-picker-react"));

interface EmojiPickerProps {
  onChange: (emoji: string) => void;
}

const EmojiPicker = ({ onChange }: EmojiPickerProps) => {
  const popoverId = useId();
  const [mounted, setMounted] = useState(false);

  return (
    <div className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        popoverTarget={popoverId}
        className="size-9 rounded-full hover:bg-primary/10 transition-smooth"
        aria-label="Chọn emoji"
      >
        <Smile className="size-5" />
      </Button>

      <div
        id={popoverId}
        popover="auto"
        onToggle={(e) => {
          if (e.newState === "open" && !mounted) setMounted(true);
        }}
        className="m-0 ml-auto mt-auto mb-20 mr-6 bg-transparent p-0 border-0 overflow-visible"
      >
        {mounted && (
          <Suspense fallback={null}>
            <Picker
              onEmojiClick={(data: EmojiClickData) => onChange(data.emoji)}
              lazyLoadEmojis
            />
          </Suspense>
        )}
      </div>
    </div>
  );
};

export default EmojiPicker;
