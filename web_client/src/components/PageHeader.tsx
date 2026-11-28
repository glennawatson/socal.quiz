import type { ReactNode } from "react";
import { Link } from "react-router";
import { ChevronRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** One step in a page's trail back to the servers list. */
export interface Crumb {
  label: string;
  to?: string | undefined;
}

interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  crumbs?: Crumb[];
  actions?: ReactNode;
  leading?: ReactNode;
  className?: string;
}

/**
 * The top of a page: a trail of links, a large title on a soft stage-light wash, and the page's main actions.
 *
 * @param props - The title, optional subtitle, trail, leading visual and actions.
 * @returns The header.
 */
export function PageHeader({ title, subtitle, crumbs, actions, leading, className }: PageHeaderProps) {
  return (
    <header className={cn("stage-glow border-b px-6 pb-6 pt-6 lg:px-10 lg:pt-8", className)}>
      {crumbs && crumbs.length > 0 && (
        <nav className="mb-4 flex flex-wrap items-center gap-1 text-sm text-muted-foreground" aria-label="Breadcrumb">
          {crumbs.map((crumb, index) => (
            <span key={`${crumb.label}-${index}`} className="flex items-center gap-1">
              {index > 0 && <ChevronRightIcon className="size-3.5 opacity-60" />}
              {crumb.to ? (
                <Link to={crumb.to} className="rounded-full px-1.5 py-0.5 transition hover:bg-accent hover:text-foreground">
                  {crumb.label}
                </Link>
              ) : (
                <span className="px-1.5 font-medium text-foreground">{crumb.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          {leading}
          <div className="min-w-0">
            <h1 className="truncate text-3xl font-bold lg:text-4xl">{title}</h1>
            {subtitle && <p className="mt-1 text-muted-foreground">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
