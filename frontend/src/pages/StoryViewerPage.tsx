import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, ChevronLeft, ChevronRight, Flag, Trash2, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import BlockDialog from "@/components/BlockDialog";
import OverflowMenu from "@/components/OverflowMenu";
import ReportDialog from "@/components/ReportDialog";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { mediaUrl } from "@/lib/media";
import { cn, displayName, formatHandle } from "@/lib/utils";
import LogoLoader from "@/components/LogoLoader";
import ProcessedVideo from "@/components/ProcessedVideo";

export default function StoryViewerPage() {
  const { t } = useTranslation();
  const { storyId } = useParams<{ storyId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [reporting, setReporting] = useState(false);
  const [blocking, setBlocking] = useState(false);

  const { data: stories = [], isLoading } = useQuery({
    queryKey: ["stories"],
    queryFn: () => api.getStories(),
  });

  const index = stories.findIndex((s) => s.id === storyId);
  const story = index >= 0 ? stories[index] : null;
  const prev = index > 0 ? stories[index - 1] : null;
  const next = index >= 0 && index < stories.length - 1 ? stories[index + 1] : null;

  // The same member's stories follow one another, so the viewer can tell how many there are and which one is open.
  const ofMember = story ? stories.filter((s) => s.user_id === story.user_id) : [];
  const position = story ? ofMember.indexOf(story) : -1;

  const deleteStory = useMutation({
    mutationFn: (id: string) => api.deleteStory(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stories"] });
      toast.success(t("storyDeleted"));
      navigate("/", { replace: true });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (!isLoading && !story) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center gap-4 text-white">
        <p>{t("storyNotFound")}</p>
        <Link to="/" className="text-primary hover:underline">
          {t("backToFeed")}
        </Link>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[200] bg-black flex flex-col">
      {ofMember.length > 1 && (
        <div className="flex shrink-0 gap-1 px-4 pt-3" role="img" aria-label={t("storyPosition", { n: position + 1, total: ofMember.length })}>
          {ofMember.map((s, i) => (
            <span key={s.id} className={cn("h-1 flex-1 rounded-full", i <= position ? "bg-white" : "bg-white/30")} />
          ))}
        </div>
      )}
      <div className="flex items-center justify-between px-4 py-3 text-white shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {story && (
            <>
              <span className="font-semibold truncate">{displayName(story.author)}</span>
              <span className="text-white/60 text-sm truncate">{formatHandle(story.author)}</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-1">
          {story && story.user_id !== user?.id && (
            <OverflowMenu
              className="text-foreground"
              buttonClassName="rounded-full text-white hover:bg-white/10 hover:text-white"
              items={[
                { label: t("reports.title"), icon: Flag, onSelect: () => setReporting(true) },
                { label: t("blocks.actionName", { name: displayName(story.author) }), icon: Ban, onSelect: () => setBlocking(true), destructive: true },
              ]}
            />
          )}
          {story && story.user_id === user?.id && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm(t("confirmDeleteStory"))) deleteStory.mutate(story.id);
              }}
              disabled={deleteStory.isPending}
              className="p-2 rounded-full hover:bg-white/10"
              aria-label={t("deleteStory")}
            >
              <Trash2 className="w-5 h-5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="p-2 rounded-full hover:bg-white/10"
            aria-label={t("close")}
          >
            <X className="w-6 h-6" />
          </button>
        </div>
      </div>

      <div className="relative flex-1 flex items-center justify-center min-h-0">
        {isLoading || !story ? (
          <LogoLoader />
        ) : story.media_type === "video" ? (
          <ProcessedVideo
            key={story.id}
            sourceKey={story.video_media?.source_key ?? story.media_url}
            video={story.video_media}
            autoPlay
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <img
            src={mediaUrl(story.media_url)}
            alt=""
            className="max-h-full max-w-full object-contain"
          />
        )}

        {prev && (
          <Link
            to={`/stories/${prev.id}`}
            className="absolute start-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/40 text-white hover:bg-black/60"
            aria-label={t("previousStory")}
          >
            <ChevronLeft className="w-8 h-8 rtl:rotate-180" />
          </Link>
        )}
        {next && (
          <Link
            to={`/stories/${next.id}`}
            className="absolute end-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/40 text-white hover:bg-black/60"
            aria-label={t("nextStory")}
          >
            <ChevronRight className="w-8 h-8 rtl:rotate-180" />
          </Link>
        )}
      </div>

      {story?.caption && (
        <p className="px-4 py-3 text-white text-sm text-center shrink-0">{story.caption}</p>
      )}
      {blocking && story && (
        <BlockDialog member={story.author} onClose={() => setBlocking(false)} onBlocked={() => navigate("/", { replace: true })} />
      )}
      {reporting && story && <ReportDialog targetType="story" targetId={story.id} onClose={() => setReporting(false)} />}
    </div>
  );
}
