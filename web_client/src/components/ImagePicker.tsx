import { useId, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { toast } from "sonner";
import { ImagePlusIcon, LinkIcon, UploadIcon, XIcon } from "lucide-react";
import { readImageFile } from "@/lib/quiz";
import { cn } from "@/lib/utils";

interface ImagePickerProps {
  /** What the image is for, such as "Question picture". */
  label: string;
  /** The image to show: a new pick, or the stored image's preview link. */
  src: string | undefined;
  /** Called with a link or a `data:` URL when the user picks an image. */
  onPick: (url: string) => void;
  /** Called when the user removes the image. */
  onClear: () => void;
  /** A small square for answer tiles instead of a wide drop zone. */
  compact?: boolean;
  className?: string;
}

/**
 * Lets the user add an image by dropping a file, pasting, browsing, or typing a link, and shows what they picked.
 *
 * @param props - The label, current image, and change handlers.
 * @returns The image picker.
 */
export function ImagePicker({ label, src, onPick, onClear, compact = false, className }: ImagePickerProps) {
  const inputId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [linkMode, setLinkMode] = useState(false);
  const [link, setLink] = useState("");

  const pickFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    try {
      onPick(await readImageFile(file));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not use that image.");
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setDragging(false);
    void pickFile(event.dataTransfer.files[0]);
  };

  const onPaste = (event: ClipboardEvent<HTMLDivElement>): void => {
    const file = [...event.clipboardData.files].find((f) => f.type.startsWith("image/"));
    if (file) {
      event.preventDefault();
      void pickFile(file);
    }
  };

  const submitLink = (): void => {
    const url = link.trim();
    if (!/^https?:\/\//i.test(url)) {
      toast.error("Links must start with http:// or https://");
      return;
    }
    onPick(url);
    setLink("");
    setLinkMode(false);
  };

  const hiddenInput = (
    <input
      ref={fileInput}
      id={inputId}
      type="file"
      accept="image/*"
      className="sr-only"
      onChange={(e) => {
        void pickFile(e.target.files?.[0]);
        e.target.value = "";
      }}
    />
  );

  if (compact) {
    return (
      <div className={cn("relative shrink-0", className)}>
        {hiddenInput}
        {src ? (
          <div className="group relative size-12 overflow-hidden rounded-xl border">
            <img src={src} alt={label} className="size-full object-cover" />
            <button
              type="button"
              onClick={onClear}
              className="absolute inset-0 grid place-items-center bg-black/50 text-white opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100"
              aria-label={`Remove ${label.toLowerCase()}`}
            >
              <XIcon className="size-4" />
            </button>
          </div>
        ) : (
          <div
            role="button"
            tabIndex={0}
            onClick={() => fileInput.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") fileInput.current?.click();
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            onPaste={onPaste}
            className={cn(
              "grid size-12 cursor-pointer place-items-center rounded-xl border border-dashed text-muted-foreground transition hover:border-primary hover:text-primary",
              dragging && "border-primary bg-primary/10 text-primary",
            )}
            aria-label={`Add ${label.toLowerCase()}`}
            title={`${label}: click, drop or paste an image`}
          >
            <ImagePlusIcon className="size-4" />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={cn("grid gap-2", className)}>
      {hiddenInput}
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{label}</span>
        {src && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
          >
            <XIcon className="size-3.5" />
            Remove
          </button>
        )}
      </div>

      {src ? (
        <div className="relative overflow-hidden rounded-2xl border bg-surface-low">
          <img src={src} alt={label} className="max-h-56 w-full object-contain" />
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="absolute bottom-2 right-2 inline-flex items-center gap-1.5 rounded-full bg-background/90 px-3 py-1.5 text-xs font-medium shadow backdrop-blur transition hover:bg-background"
          >
            <UploadIcon className="size-3.5" />
            Replace
          </button>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={() => fileInput.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") fileInput.current?.click();
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          onPaste={onPaste}
          className={cn(
            "dot-floor flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition hover:border-primary/60 hover:bg-primary/5",
            dragging && "border-primary bg-primary/10",
          )}
        >
          <div className="grid size-10 place-items-center rounded-full bg-secondary text-secondary-foreground">
            <ImagePlusIcon className="size-5" />
          </div>
          <div className="text-sm">
            <span className="font-medium text-primary">Choose a picture</span>, drop one here, or paste it
          </div>
          <div className="text-xs text-muted-foreground">PNG, JPG, GIF or WebP up to 8 MB</div>
        </div>
      )}

      {!src &&
        (linkMode ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              submitLink();
            }}
          >
            <input
              autoFocus
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://example.com/picture.png"
              className="h-9 min-w-0 flex-1 rounded-full border bg-background px-4 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            />
            <button type="submit" className="rounded-full bg-secondary px-4 text-sm font-medium text-secondary-foreground">
              Use link
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setLinkMode(true)}
            className="inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-1 text-xs text-muted-foreground transition hover:bg-accent hover:text-foreground"
          >
            <LinkIcon className="size-3.5" />
            Use a link instead
          </button>
        ))}
    </div>
  );
}
