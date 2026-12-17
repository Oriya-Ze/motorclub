import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import Avatar from "@/components/Avatar";
import { api } from "@/lib/api";
import { mediaUrl } from "@/lib/media";
import { StoriesBarSkeleton } from "@/components/Skeleton";
import { cn, displayUsername } from "@/lib/utils";

export default function StoriesBar() {
  const { t } = useTranslation();
  const { data: stories = [], isLoading } = useQuery({
    queryKey: ["stories"],
    queryFn: () => api.getStories(),
    refetchInterval: 60000,
  });

  if (isLoading && stories.length === 0) {
    return <StoriesBarSkeleton />;
  }
  // No stories: no row. A lone "add" circle looked like a broken bar; adding a story lives in the "+" menu.
  if (stories.length === 0) return null;

  return (
    <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-hide">
      <Link
        to="/stories/create"
        className="flex flex-col items-center gap-1 shrink-0"
      >
        <div className="w-16 h-16 rounded-full border-2 border-dashed border-primary/50 flex items-center justify-center bg-muted/30">
          <Plus className="w-6 h-6 text-primary" />
        </div>
        <span className="text-xs text-muted-foreground max-w-16 truncate">{t("addStoryRing")}</span>
      </Link>

      {stories.map((story) => (
        <Link
          key={story.id}
          to={`/stories/${story.id}`}
          className="flex flex-col items-center gap-1 shrink-0"
        >
          <div className={cn("w-16 h-16 rounded-full p-0.5 gradient-primary")}>
            <div className="w-full h-full rounded-full overflow-hidden bg-card border-2 border-card">
              {story.media_type === "image" ? (
                <img src={mediaUrl(story.media_url)} alt="" className="w-full h-full object-cover" />
              ) : (
                <Avatar user={story.author} size="lg" className="w-full h-full !rounded-full" />
              )}
            </div>
          </div>
          <span className="text-xs max-w-16 truncate">{displayUsername(story.author)}</span>
        </Link>
      ))}
    </div>
  );
}
