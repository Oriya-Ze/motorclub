import { CloudOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

/**
 * Shown when something could not be loaded, so a failure never looks like an empty list or a missing page.
 * `page` is for a failure that takes the whole page: it carries the heading the page would have had.
 */
export default function LoadError({ onRetry, page = false, className }: { onRetry: () => void; page?: boolean; className?: string }) {
  const { t } = useTranslation();
  const Title = page ? "h1" : "p";
  return (
    <div role="alert" className={cn("space-y-4 px-4 text-center", page ? "py-16" : "py-10", className)}>
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-border/50 bg-asphalt">
        <CloudOff className="h-8 w-8 text-muted-foreground" strokeWidth={1.5} aria-hidden />
      </div>
      <div className="space-y-1.5">
        <Title className="text-xl font-black">{t(page ? "loadError.title" : "loadError.inline")}</Title>
        <p className="mx-auto max-w-sm text-sm text-muted-foreground">{t("loadError.body")}</p>
      </div>
      <Button variant="outline" onClick={onRetry}>{t("loadError.retry")}</Button>
    </div>
  );
}
