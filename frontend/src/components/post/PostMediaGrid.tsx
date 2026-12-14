import { memo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PostMediaItem } from "@/types/post";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog";
import { Button } from "../ui/button";

interface PostMediaGridProps {
  media: PostMediaItem[];
}

const toPreviewUrl = (url: string) =>
  url.includes("res.cloudinary.com/")
    ? url.replace(/\/image\/upload\/(?=v\d+\/)/, "/image/upload/f_auto,q_auto,w_960/")
    : url;

function PostMediaGridBase({ media }: PostMediaGridProps) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  if (media.length === 0) return null;

  const visibleMedia = media.slice(0, 4);
  const remainingCount = media.length - 4;

  const isSingle = visibleMedia.length === 1;

  const renderTile = (item: PostMediaItem, index: number, extraClass?: string) => {
    const isLastOverflow = index === 3 && remainingCount > 0;

    if (item.type === "video") {
      return (
        <div
          key={item.publicId || item.url}
          className={cn(
            "relative overflow-hidden bg-slate-950",
            extraClass,
          )}
        >
          <video
            src={item.url}
            controls
            preload="metadata"
            className={
              isSingle
                ? "max-h-[600px] w-full h-auto object-contain"
                : "h-full w-full object-cover"
            }
          />
        </div>
      );
    }

    return (
      <button
        key={item.publicId || item.url}
        type="button"
        onClick={() => setLightboxIndex(index)}
        aria-label={`Xem ảnh ${index + 1} trên ${media.length}`}
        className={cn(
          "group relative block cursor-pointer overflow-hidden bg-muted/40 outline-none focus-visible:ring-2 focus-visible:ring-ring",
          extraClass,
        )}
      >
        <img
          src={toPreviewUrl(item.url)}
          alt={`Ảnh đính kèm ${index + 1}`}
          loading="lazy"
          decoding="async"
          className={
            isSingle
              ? "max-h-[640px] w-full h-auto object-contain"
              : "h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          }
        />
        {isLastOverflow ? (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/60 text-2xl font-bold text-white">
            +{remainingCount}
          </div>
        ) : null}
      </button>
    );
  };

  const activeItem = lightboxIndex !== null ? media[lightboxIndex] : null;

  return (
    <>
      <div
        className={cn(
          "mt-3 -mx-5 sm:-mx-6 overflow-hidden",
          visibleMedia.length === 1 && "grid grid-cols-1",
          visibleMedia.length === 2 && "grid grid-cols-2 gap-0.5",
          visibleMedia.length === 3 && "grid grid-cols-2 gap-0.5",
          visibleMedia.length >= 4 && "grid grid-cols-2 gap-0.5",
        )}
      >
        {isSingle
          ? renderTile(visibleMedia[0], 0, "w-full")
          : visibleMedia.length === 2
            ? visibleMedia.map((m, i) => renderTile(m, i, "aspect-[4/4]"))
            : visibleMedia.length === 3
              ? visibleMedia.map((m, i) =>
                  renderTile(
                    m,
                    i,
                    i === 0 ? "row-span-2 aspect-auto h-full min-h-[260px]" : "aspect-[4/3]",
                  ),
                )
              : visibleMedia.map((m, i) => renderTile(m, i, "aspect-[4/3]"))}
      </div>

      {activeItem !== null ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setLightboxIndex(null);
          }}
        >
          <DialogContent className="max-w-4xl border-border/40 bg-slate-950/95 p-2 sm:p-4 text-white">
            <DialogTitle className="sr-only">Xem chi tiết phương tiện</DialogTitle>
            <div className="relative flex items-center justify-center">
              {activeItem.type === "video" ? (
                <video
                  src={activeItem.url}
                  controls
                  autoPlay
                  className="max-h-[80dvh] w-auto rounded-lg"
                />
              ) : (
                <img
                  src={activeItem.url}
                  alt="Ảnh phóng to"
                  className="max-h-[80dvh] w-auto rounded-lg object-contain"
                />
              )}

              {media.length > 1 && lightboxIndex !== null ? (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    aria-label="Ảnh trước"
                    onClick={() =>
                      setLightboxIndex((lightboxIndex - 1 + media.length) % media.length)
                    }
                    className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-black/80"
                  >
                    <ChevronLeft className="size-5" />
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    aria-label="Ảnh tiếp theo"
                    onClick={() =>
                      setLightboxIndex((lightboxIndex + 1) % media.length)
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-black/80"
                  >
                    <ChevronRight className="size-5" />
                  </Button>
                  <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/65 px-3 py-1 text-xs font-medium text-white">
                    {lightboxIndex + 1} / {media.length}
                  </span>
                </>
              ) : null}
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}

export const PostMediaGrid = memo(PostMediaGridBase);
