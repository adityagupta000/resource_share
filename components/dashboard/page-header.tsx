import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";

interface DashboardPageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  titleClassName?: string;
  descriptionClassName?: string;
}

export function DashboardPageHeader({
  title,
  description,
  actions,
  titleClassName = "text-2xl font-bold md:text-3xl",
  descriptionClassName = "mt-1 text-muted-foreground",
}: DashboardPageHeaderProps) {
  return (
    <header className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-3">
      <div className="min-w-0">
        <h1 className={titleClassName}>{title}</h1>
        {description && <p className={descriptionClassName}>{description}</p>}
      </div>
      <div className="flex items-center gap-2">
        <ThemeToggle />
        {actions && <div className="hidden sm:block">{actions}</div>}
      </div>
      {actions && <div className="col-span-2 flex justify-end sm:hidden">{actions}</div>}
    </header>
  );
}
