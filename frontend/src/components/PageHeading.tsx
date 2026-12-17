import { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageHeadingProps {
  children: ReactNode;
  subtitle?: string;
  className?: string;
}

export default function PageHeading({ children, subtitle, className }: PageHeadingProps) {
  return (
    <header className={cn("mb-0 space-y-1 md:mb-4", className)}>
      {/* On phones the page name is in the floating header; the heading stays for screen readers. */}
      <h1 className="sr-only text-3xl font-display leading-tight text-foreground md:not-sr-only">{children}</h1>
      {subtitle && <p className="hidden text-sm text-muted-foreground md:block">{subtitle}</p>}
    </header>
  );
}
