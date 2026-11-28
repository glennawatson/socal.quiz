import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  BanksIllustration,
  QuestionsIllustration,
  ServersIllustration,
  StageIllustration,
  TrophyIllustration,
} from "@/components/Illustrations";

/** The hand-drawn illustrations, by name. */
const Illustrations = {
  "empty-servers": ServersIllustration,
  "empty-banks": BanksIllustration,
  "empty-questions": QuestionsIllustration,
  trophy: TrophyIllustration,
  "login-hero": StageIllustration,
} as const;

/** The illustration names. */
export type Illustration = keyof typeof Illustrations;

/**
 * Shows one of the hand-drawn illustrations.
 *
 * @param props - Which illustration, plus classes.
 * @returns The illustration.
 */
export function IllustrationImage({ name, className }: { name: Illustration; className?: string }) {
  const Drawing = Illustrations[name];
  return <Drawing className={cn("pointer-events-none select-none", className)} />;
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
