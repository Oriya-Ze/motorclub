import { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageHeadingProps {
  children: ReactNode;
  subtitle?: string;
  className?: string;
}

export default function PageHeading({ children, subtitle, className }: PageHeadingProps) {
  return (
    <header className={cn("space-y-1 mb-4", className)}>
      <h1 className="text-[26px] sm:text-3xl font-display leading-tight text-foreground">{children}</h1>
      {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
    </header>
  );
}
