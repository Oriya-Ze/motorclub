import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, MessageSquare, Plus, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import Avatar from "@/components/Avatar";
import EmptyState from "@/components/EmptyState";
import LoadError from "@/components/LoadError";
import NotFound from "@/components/NotFound";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { ListPageSkeleton } from "@/components/Skeleton";
import { Input } from "@/components/ui/Input";
import { useDialog } from "@/hooks/useDialog";
import { api } from "@/lib/api";
import { useRequireAccount } from "@/components/GuestPrompt";
import { forumDescription, forumName } from "@/lib/forum";
import { isNotFound } from "@/lib/pagedQueries";
import { usePageTitle } from "@/lib/pageTitle";
import { dateLocale } from "@/i18n";

export default function ForumTopicsPage() {
  const { t, i18n } = useTranslation();
  const { forumId } = useParams();
  const navigate = useNavigate();
  const requireAccount = useRequireAccount();
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");

  const dialogRef = useDialog(showCreate, () => setShowCreate(false));

  const { data: forums = [], isSuccess: forumsLoaded } = useQuery({
    queryKey: ["forums"],
    queryFn: () => api.getForums(),
  });

  const forum = forums.find((f) => f.id === forumId);

  usePageTitle(forum && forumName(forum, i18n.language));

  const { data: topics = [], isLoading, error, refetch } = useQuery({
    queryKey: ["forum-topics", forumId],
    queryFn: () => api.getForumTopics(forumId!),
    enabled: Boolean(forumId),
  });

  const createTopic = useMutation({
    mutationFn: () => api.createTopic(forumId!, title.trim(), content.trim()),
    onSuccess: (topic) => {
      queryClient.invalidateQueries({ queryKey: ["forum-topics", forumId] });
      queryClient.invalidateQueries({ queryKey: ["forums"] });
      toast.success(t("topicCreated"));
      setShowCreate(false);
      setTitle("");
      setContent("");
      navigate(`/forums/topic/${topic.id}`);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (isLoading) {
    return <ListPageSkeleton rows={4} />;
  }

  // The topics of an unknown forum come back empty, so the list of forums is what says it does not exist.
  if (isNotFound(error) || (forumsLoaded && !forum)) {
    return (
      <NotFound message={t("forumNotFound")}>
        <Link to="/forums" className="text-sm font-semibold text-primary hover:underline">{t("forums")}</Link>
      </NotFound>
    );
  }
  if (error && topics.length === 0) return <LoadError page onRetry={() => void refetch()} />;

  return (
    <div className="space-y-4 pb-20 md:pb-6">
      {/* On phones the button gets its own row, so the forum's name is never cut off. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-0.5">
          <Link to="/forums" className="inline-flex min-h-8 items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors">
            <ArrowRight className="w-4 h-4 ltr:rotate-180" aria-hidden />
            {t("forums")}
          </Link>
          <h1 className="text-2xl font-black leading-tight">
            {forum ? forumName(forum, i18n.language) : t("topics")}
          </h1>
        </div>
        {/* An empty forum offers «open a topic» once, in the middle of the page. */}
        {topics.length > 0 && (
          <Button size="sm" className="h-11 w-full gap-1.5 shrink-0 sm:h-9 sm:w-auto" onClick={() => requireAccount("topic") && setShowCreate(true)}>
            <Plus className="w-4 h-4" />
            {t("createTopic")}
          </Button>
        )}
      </div>

      {forum && forumDescription(forum, i18n.language) && (
        <p className="text-muted-foreground">{forumDescription(forum, i18n.language)}</p>
      )}

      {topics.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title={t("noTopics")}
          action={<Button onClick={() => requireAccount("topic") && setShowCreate(true)}>{t("createTopic")}</Button>}
        />
      ) : (
        <div className="space-y-3">
          {topics.map((topic) => (
            <Link key={topic.id} to={`/forums/topic/${topic.id}`}>
              <Card className="hover:shadow-glow transition-shadow">
                <CardContent className="pt-6">
                  <div className="flex items-start gap-3">
                    <Avatar user={topic.author} size="md" />
                    <div className="flex-1 min-w-0">
                      <h3 className="font-semibold">{topic.title}</h3>
                      <p className="user-text text-sm text-muted-foreground mt-1 line-clamp-2">{topic.content}</p>
                      <div className="flex items-center gap-4 mt-2 text-xs text-muted-foreground">
                        <span>{topic.author.full_name}</span>
                        <span className="flex items-center gap-1">
                          <MessageSquare className="w-3 h-3" />
                          {topic.replies_count} {t("replies")}
                        </span>
                        <span>
                          {new Date(topic.created_at).toLocaleDateString(
                            dateLocale(i18n.language)
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      {showCreate && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowCreate(false)} />
          <div
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-topic-title"
            className="relative w-full sm:max-w-md bg-card border border-border rounded-t-3xl sm:rounded-2xl p-6 space-y-4 outline-none"
          >
            <div className="flex items-center justify-between">
              <h2 id="create-topic-title" className="text-lg font-bold">{t("createTopic")}</h2>
              <button type="button" onClick={() => setShowCreate(false)} aria-label={t("close")} className="-me-2 flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground">
                <X className="w-5 h-5" aria-hidden />
              </button>
            </div>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("topicTitle")}
              aria-label={t("topicTitle")}
              className="h-11"
            />
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={t("topicContent")}
              aria-label={t("topicContent")}
              rows={4}
              className="w-full bg-muted/30 border border-border rounded-xl px-4 py-3 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
            <Button
              className="w-full"
              disabled={title.trim().length < 3 || !content.trim() || createTopic.isPending}
              onClick={() => createTopic.mutate()}
            >
              {t("publish")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
