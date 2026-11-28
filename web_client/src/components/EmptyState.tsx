import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The illustrations in public/illustrations. */
export type Illustration = "empty-servers" | "empty-banks" | "empty-questions" | "trophy" | "login-hero";

/**
 * Shows an illustration from public/illustrations, and hides itself if the image is missing.
 *
 * @param props - Which illustration, plus classes.
 * @returns The image, or nothing if it fails to load.
 */
export function IllustrationImage({ name, className }: { name: Illustration; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return null;
  }

  return (
    <img
      src={`/illustrations/${name}.webp`}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={cn("pointer-events-none select-none", className)}
      onError={() => setFailed(true)}
    />
  );
}

interface EmptyStateProps {
  illustration: Illustration;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/**
 * A friendly placeholder for a page or panel with nothing in it yet, pointing at the next step.
 *
 * @param props - The illustration, title, explanation and call to action.
 * @returns The empty state.
 */
export function EmptyState({ illustration, title, children, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "dot-floor flex flex-col items-center rounded-[2rem] border border-dashed bg-surface-low px-6 py-12 text-center",
        className,
      )}
    >
      <IllustrationImage name={illustration} className="mb-4 size-44 drop-shadow-xl" />
      <h2 className="text-2xl font-bold">{title}</h2>
      {children && <div className="mt-2 max-w-md text-muted-foreground">{children}</div>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
