import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, HelpCircle, Lightbulb, MessageSquare, ShoppingCart, Star, Wrench } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import PageHeading from "@/components/PageHeading";
import { ListPageSkeleton } from "@/components/Skeleton";
import { api } from "@/lib/api";
import { forumDescription, forumName } from "@/lib/forum";

const iconMap: Record<string, React.ElementType> = {
  HelpCircle, MessageSquare, ShoppingCart, Lightbulb, Star, Wrench,
};

export default function ForumsPage() {
  const { t, i18n } = useTranslation();
  const { data: forums = [], isLoading } = useQuery({
    queryKey: ["forums"],
    queryFn: () => api.getForums(),
  });

  if (isLoading) return <ListPageSkeleton rows={4} />;

  return (
    <div className="space-y-4">
      <PageHeading subtitle={t("forumsSubtitle")}>{t("forums")}</PageHeading>
      <ul className="grid gap-2 sm:grid-cols-2">
        {forums.map((forum) => {
          const Icon = iconMap[forum.icon || "MessageSquare"] || MessageSquare;
          const description = forumDescription(forum, i18n.language);
          return (
            <li key={forum.id}>
              <Link
                to={`/forums/${forum.id}`}
                className="glass-card flex min-h-[72px] items-center gap-3 rounded-[18px] px-3.5 py-3 transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-extrabold">{forumName(forum, i18n.language)}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {forum.topics_count} {t("topics")}
                    {description ? ` · ${description}` : ""}
                  </span>
                </span>
                <ChevronLeft className="h-4 w-4 shrink-0 text-muted-foreground ltr:rotate-180" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
