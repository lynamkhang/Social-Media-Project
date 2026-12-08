import { useEffect, useRef, useState } from "react";
import Picker, { type EmojiClickData } from "emoji-picker-react";
import { Smile } from "lucide-react";
import { Button } from "../ui/button";

interface EmojiPickerProps {
  onChange: (emoji: string) => void;
}

const EmojiPicker = ({ onChange }: EmojiPickerProps) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => setOpen((prev) => !prev)}
        className="size-9 rounded-full hover:bg-primary/10 transition-smooth"
        aria-label="Chọn emoji"
      >
        <Smile className="size-5" />
      </Button>

      {open && (
        <div className="absolute bottom-full right-0 mb-2 z-50">
          <Picker
            onEmojiClick={(data: EmojiClickData) => onChange(data.emoji)}
            lazyLoadEmojis
          />
        </div>
      )}
    </div>
  );
};

export default EmojiPicker;
