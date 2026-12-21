import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle, Flag, Send, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import Avatar from "@/components/Avatar";
import LoadError from "@/components/LoadError";
import NotFound from "@/components/NotFound";
import ReportDialog from "@/components/ReportDialog";
import { Button } from "@/components/ui/Button";
import OverflowMenu from "@/components/OverflowMenu";
import { Card, CardContent } from "@/components/ui/Card";
import { ListPageSkeleton } from "@/components/Skeleton";
import { Input } from "@/components/ui/Input";
import { useAuth } from "@/contexts/AuthContext";
import { useRequireAccount } from "@/components/GuestPrompt";
import { api, type ForumTopic } from "@/lib/api";
import { forumName } from "@/lib/forum";
import { isNotFound } from "@/lib/pagedQueries";
import { usePageTitle } from "@/lib/pageTitle";
import { cn } from "@/lib/utils";
import { dateLocale } from "@/i18n";

export default function ForumTopicPage() {
  const { t, i18n } = useTranslation();
  const { topicId } = useParams();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user } = useAuth();
  const requireAccount = useRequireAccount();
  const [reply, setReply] = useState("");
  const [reporting, setReporting] = useState<{ type: "topic" | "reply"; id: string } | null>(null);
  const report = (type: "topic" | "reply", id: string) => {
    if (requireAccount("report")) setReporting({ type, id });
  };

  const deleteTopic = useMutation({
    mutationFn: () => api.deleteForumTopic(topicId!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["forums"] });
      if (topic) {
        // Drop it from the cached list first, so the forum page never shows it while refetching.
        queryClient.setQueryData<ForumTopic[]>(["forum-topics", topic.forum_id], (prev) => prev?.filter((item) => item.id !== topic.id));
        queryClient.invalidateQueries({ queryKey: ["forum-topics", topic.forum_id] });
      }
      toast.success(t("topicDeleted"));
      navigate(topic ? `/forums/${topic.forum_id}` : "/forums", { replace: true });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteReply = useMutation({
    mutationFn: (replyId: string) => api.deleteForumReply(replyId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["topic-replies", topicId] });
      queryClient.invalidateQueries({ queryKey: ["forum-topic", topicId] });
      toast.success(t("replyDeleted"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const { data: topic, isLoading: topicLoading, error: topicError, refetch } = useQuery({
    queryKey: ["forum-topic", topicId],
    queryFn: () => api.getForumTopic(topicId!),
    enabled: Boolean(topicId),
  });

  const { data: forums = [] } = useQuery({
    queryKey: ["forums"],
    queryFn: () => api.getForums(),
    enabled: Boolean(topic),
  });

  const forum = forums.find((f) => f.id === topic?.forum_id);
  usePageTitle(topic?.title);

  const { data: replies = [], isLoading: repliesLoading, isError: repliesFailed, refetch: refetchReplies } = useQuery({
    queryKey: ["topic-replies", topicId],
    queryFn: () => api.getTopicReplies(topicId!),
    enabled: Boolean(topicId),
  });

  const createReply = useMutation({
    mutationFn: (content: string) => api.createTopicReply(topicId!, content),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["topic-replies", topicId] });
      queryClient.invalidateQueries({ queryKey: ["forum-topic", topicId] });
      setReply("");
      toast.success(t("replyPosted"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (topicLoading || repliesLoading) {
    return <ListPageSkeleton rows={3} />;
  }

  if (topicError || !topic) {
    if (topicError && !isNotFound(topicError)) return <LoadError page onRetry={() => void refetch()} />;
    return (
      <NotFound message={t("topicNotFound")}>
        <Link to="/forums" className="text-sm font-semibold text-primary hover:underline">{t("forums")}</Link>
      </NotFound>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-6">
      <div className="flex items-center gap-2 text-sm flex-wrap">
        <Link to="/community?tab=forums" className="text-muted-foreground hover:text-primary">{t("forums")}</Link>
        <ArrowRight className="w-4 h-4 text-muted-foreground rtl:rotate-180" />
        {forum && (
          <>
            <Link to={`/forums/${forum.id}`} className="text-muted-foreground hover:text-primary">
              {forumName(forum, i18n.language)}
            </Link>
            <ArrowRight className="w-4 h-4 text-muted-foreground rtl:rotate-180" />
          </>
        )}
        <span className="font-medium truncate">{topic.title}</span>
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="flex items-start gap-3 mb-4">
            <Avatar user={topic.author} size="md" />
            <div className="flex-1">
              <h1 className="text-xl font-black leading-tight">{topic.title}</h1>
              <p className="text-sm text-muted-foreground">
                {topic.author.full_name} ·{" "}
                {new Date(topic.created_at).toLocaleDateString(dateLocale(i18n.language))}
              </p>
            </div>
            {user?.id !== topic.user_id ? (
              <OverflowMenu
                className="-me-2 -mt-2"
                items={[{ label: t("reports.title"), icon: Flag, onSelect: () => report("topic", topic.id) }]}
              />
            ) : (
              <OverflowMenu
                className="-me-2 -mt-2"
                items={[
                  {
                    label: t("deleteTopic"),
                    icon: Trash2,
                    destructive: true,
                    disabled: deleteTopic.isPending,
                    onSelect: () => {
                      if (window.confirm(t("confirmDeleteTopic"))) deleteTopic.mutate();
                    },
                  },
                ]}
              />
            )}
          </div>
          <p className="user-text whitespace-pre-wrap">{topic.content}</p>
        </CardContent>
      </Card>

      <div>
        {repliesFailed && replies.length === 0 ? (
          <LoadError onRetry={() => void refetchReplies()} />
        ) : (
          <h2 className="font-semibold mb-4">{replies.length} {t("replies")}</h2>
        )}
        <div className="space-y-3">
          {replies.map((r) => (
            <Card key={r.id} className={cn(r.is_best_answer && "border-primary/50")}>
              <CardContent className="pt-6">
                <div className="flex items-start gap-3">
                  <Avatar user={r.author} size="sm" />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-medium text-sm">{r.author.full_name}</span>
                      {r.is_best_answer && (
                        <span className="inline-flex items-center gap-1 text-xs text-primary">
                          <CheckCircle className="w-3.5 h-3.5" />
                          {t("bestAnswer")}
                        </span>
                      )}
                    </div>
                    <p className="user-text whitespace-pre-wrap text-sm">{r.content}</p>
                  </div>
                  {user?.id !== r.user_id ? (
                    <OverflowMenu
                      className="-me-2 -mt-2"
                      items={[{ label: t("reports.title"), icon: Flag, onSelect: () => report("reply", r.id) }]}
                    />
                  ) : (
                    <button
                      type="button"
                      className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={t("deleteReply")}
                      disabled={deleteReply.isPending}
                      onClick={() => {
                        if (window.confirm(t("confirmDeleteReply"))) deleteReply.mutate(r.id);
                      }}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <Card>
        <CardContent className="pt-6">
          {!user ? (
            // A visitor sees the reply box; tapping it asks them to join instead of opening the keyboard.
            <button
              type="button"
              onClick={() => requireAccount("reply")}
              className="flex h-10 w-full items-center rounded-xl border border-input bg-background/50 px-4 text-start text-sm text-muted-foreground"
            >
              {t("writeReply")}
            </button>
          ) : (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (reply.trim()) createReply.mutate(reply.trim());
            }}
          >
            <Input
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder={t("writeReply")}
              aria-label={t("writeReply")}
              className="h-11"
            />
            <Button type="submit" size="icon" aria-label={t("send")} disabled={!reply.trim() || createReply.isPending}>
              <Send className="w-4 h-4" aria-hidden />
            </Button>
          </form>
          )}
        </CardContent>
      </Card>
      {reporting && <ReportDialog targetType={reporting.type} targetId={reporting.id} onClose={() => setReporting(null)} />}
    </div>
  );
}
