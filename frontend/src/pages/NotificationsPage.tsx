import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AtSign, Bell, CalendarClock, Car, Check, CheckCheck, Eye, Heart, MessageCircle, ShoppingBag, UserPlus, Users, X } from "lucide-react";
import Avatar from "@/components/Avatar";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import LoadError from "@/components/LoadError";
import PageHeading from "@/components/PageHeading";
import { Button } from "@/components/ui/Button";
import { ListPageSkeleton } from "@/components/Skeleton";
import { api, Notification } from "@/lib/api";
import { cn, formatRelativeTime, displayName } from "@/lib/utils";
import { dateLocale } from "@/i18n";

/** Colour of the icon tile: red for likes, amber for vehicle reminders, green for approvals, neutral otherwise. */
function toneFor(type: string): string {
  if (type === "like") return "bg-primary/15 text-primary";
  if (type === "vehicle_reminder") return "bg-amber-400 text-[#1A1206]";
  if (type === "product_review" || type === "follow_accepted" || type === "business_approved") return "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400";
  return "bg-foreground/[0.08] text-foreground";
}

/** Notifications about a person show that person's photo (with a small type icon); system ones show an icon tile. */
const SOCIAL_TYPES = new Set([
  "like", "comment", "comment_reply", "mention", "follow", "follow_request", "follow_accepted", "follow_rejected",
  "vehicle_follow", "vehicle_post", "group_join_request", "message",
]);

const iconMap: Record<string, typeof Bell> = {
  like: Heart,
  comment: MessageCircle,
  comment_reply: MessageCircle,
  message: MessageCircle,
  mention: AtSign,
  follow: UserPlus,
  follow_request: UserPlus,
  follow_accepted: UserPlus,
  follow_rejected: UserPlus,
  group_join_request: Users,
  group_join_accepted: Users,
  group_join_rejected: Users,
  vehicle_follow: UserPlus,
  vehicle_spot: Eye,
  vehicle_post: MessageCircle,
  product_review: ShoppingBag,
  vehicle_removed: Car,
  vehicle_reminder: CalendarClock,
};

/** Today, yesterday, then one heading per earlier day, in the reader's language. */
function groupByDay(items: Notification[], language: string) {
  const rtf = new Intl.RelativeTimeFormat(dateLocale(language), { numeric: "auto" });
  const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const today = startOfDay(new Date());
  const groups: { label: string; items: Notification[] }[] = [];
  for (const item of items) {
    const created = new Date(item.created_at);
    const daysAgo = Math.round((today - startOfDay(created)) / 86_400_000);
    const label =
      daysAgo <= 1
        ? rtf.format(-daysAgo, "day")
        : created.toLocaleDateString(dateLocale(language), { weekday: "long", day: "numeric", month: "long" });
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

export default function NotificationsPage() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();

  const { data: notifications = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => api.getNotifications(),
    refetchInterval: 30000,
  });

  const { data: followRequests = [] } = useQuery({
    queryKey: ["follow-requests"],
    queryFn: () => api.getFollowRequests(),
    refetchInterval: 30000,
  });

  const pendingFollowerIds = new Set(followRequests.map((r) => r.user_id));
  const feed = notifications.filter(
    (n) => !(n.type === "follow_request" && n.actor_id && pendingFollowerIds.has(n.actor_id)),
  );

  const markAllRead = useMutation({
    mutationFn: () => api.markAllNotificationsRead(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const approveFollow = useMutation({
    mutationFn: (followerId: string) => api.approveFollowRequest(followerId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["follow-requests"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["followers-count"] });
      queryClient.invalidateQueries({ queryKey: ["follow-status"] });
      toast.success(t("profile.followApproved"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const rejectFollow = useMutation({
    mutationFn: (followerId: string) => api.rejectFollowRequest(followerId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["follow-requests"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      toast.success(t("profile.followDeclined"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const titleFor = (n: Notification) => {
    const name = n.body || "";
    if (n.type === "follow") return t("notifications.followNew", { name });
    if (n.type === "follow_request") return t("notifications.followRequest", { name });
    if (n.type === "follow_accepted") return t("notifications.followAccepted", { name });
    if (n.type === "follow_rejected") return t("notifications.followRejected", { name });
    if (n.type === "vehicle_follow") return t("notifications.vehicleFollow", { name });
    if (n.type === "vehicle_spot") return t("notifications.vehicleSpot", { name });
    if (n.type === "vehicle_post") return t("notifications.vehiclePost", { name });
    // For these the body is the comment itself, and the name comes from the actor.
    if (n.type === "vehicle_reminder") {
      // The link carries the reminder kind and due date (/vehicles/{id}?reminder=test&due=2027-03-01).
      const params = new URLSearchParams((n.link ?? "").split("?")[1] ?? "");
      const due = params.get("due");
      const date = due
        ? new Date(`${due}T12:00:00`).toLocaleDateString(dateLocale(i18n.language), { day: "numeric", month: "numeric", year: "numeric" })
        : "";
      const kind = params.get("reminder");
      const key =
        kind === "recall" ? "recall" : kind === "insurance_mandatory" ? "insuranceMandatory" : kind === "insurance_comprehensive" ? "insuranceComprehensive" : "test";
      return t(`notifications.vehicleReminder.${key}`, { name, date });
    }
    // Titles are worded here, in the reader's language, from the actor's name; the stored title is only a fallback.
    const actor = n.actor_name || (n.actor ? displayName(n.actor) : "");
    if (n.type === "mention" && actor) return t("notifications.mention", { name: actor });
    if (n.type === "comment_reply" && actor) return t("notifications.commentReply", { name: actor });
    if (n.type === "comment" && actor) return t("notifications.comment", { name: actor });
    if (n.type === "like" && actor) return t("notifications.like", { name: actor });
    if (n.type === "group_join_request" && actor) return t("notifications.groupJoinRequest", { name: actor, group: name });
    if (n.type === "group_join_accepted" && name) return t("notifications.groupJoinAccepted", { group: name });
    if (n.type === "group_join_rejected" && name) return t("notifications.groupJoinRejected", { group: name });
    return n.title;
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4 pb-20 md:pb-6">
      <div className="flex items-start justify-between gap-3">
        <PageHeading className="mb-0">{t("notifications.title")}</PageHeading>
        {notifications.some((n) => !n.is_read) && (
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => markAllRead.mutate()} disabled={markAllRead.isPending}>
            <CheckCheck className="h-4 w-4" aria-hidden />
            {t("notifications.markAllRead")}
          </Button>
        )}
      </div>

      {followRequests.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">{t("notifications.followRequests")}</h2>
          {followRequests.map((req) => (
            <div
              key={req.user_id}
              className="glass-card flex items-center gap-3 p-3 rounded-2xl border-primary/30"
            >
              <Link to={`/users/${req.user_id}`} className="flex-1 min-w-0">
                <p className="font-medium text-sm">{displayName(req.user)}</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t("notifications.followRequest", { name: displayName(req.user) })}
                </p>
              </Link>
              <div className="flex gap-1.5 shrink-0">
                <Button
                  size="sm"
                  disabled={approveFollow.isPending || rejectFollow.isPending}
                  onClick={() => approveFollow.mutate(req.user_id)}
                >
                  <Check className="w-4 h-4 me-1" />
                  {t("notifications.approve")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={approveFollow.isPending || rejectFollow.isPending}
                  onClick={() => rejectFollow.mutate(req.user_id)}
                >
                  <X className="w-4 h-4 me-1" />
                  {t("notifications.decline")}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {isLoading ? (
        <ListPageSkeleton rows={5} />
      ) : isError && notifications.length === 0 ? (
        <LoadError onRetry={() => void refetch()} />
      ) : feed.length === 0 && followRequests.length === 0 ? (
        <div className="text-center py-16 space-y-3">
          <Bell className="w-12 h-12 text-muted-foreground mx-auto opacity-40" />
          <p className="text-muted-foreground">{t("notifications.empty")}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {groupByDay(feed, i18n.language).map((group) => (
          <section key={group.label} aria-label={group.label} className="space-y-2">
          <h2 className="text-sm font-black">{group.label}</h2>
          {group.items.map((n: Notification) => {
            const Icon = iconMap[n.type] || Bell;
            const inner = (
              <>
                {n.actor && SOCIAL_TYPES.has(n.type) ? (
                  <div className="relative shrink-0">
                    <Avatar user={n.actor} size="md" />
                    <span className={cn("absolute -bottom-1 -end-1 flex h-5 w-5 items-center justify-center rounded-full ring-2 ring-card", n.type === "like" ? "bg-primary text-primary-foreground" : "bg-card text-foreground")}>
                      <Icon className="h-3 w-3" aria-hidden />
                    </span>
                  </div>
                ) : (
                  <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center shrink-0", toneFor(n.type))}>
                    <Icon className="w-5 h-5" aria-hidden />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className={cn("text-sm leading-snug", n.is_read ? "font-medium" : "font-bold")}>{titleFor(n)}</p>
                  {n.type !== "follow" && n.type !== "follow_request" && n.type !== "follow_accepted" && n.type !== "follow_rejected" && n.type !== "vehicle_follow" && n.type !== "vehicle_spot" && n.type !== "vehicle_post" && n.type !== "vehicle_reminder" && n.body && (
                    <p className="text-sm text-muted-foreground mt-0.5 truncate">{n.body}</p>
                  )}
                  <p className="text-xs text-muted-foreground mt-1">
                    <time dateTime={n.created_at} title={new Date(n.created_at).toLocaleString(dateLocale(i18n.language))}>
                      {formatRelativeTime(n.created_at, i18n.language)}
                    </time>
                  </p>
                </div>
                {!n.is_read && (
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary shadow-glow" aria-hidden />
                )}
              </>
            );
            const className = cn(
              "glass-card flex items-start gap-3 p-3 rounded-2xl transition-colors hover:border-primary/40",
              !n.is_read && "border-primary/30",
            );
            return n.link ? (
              <Link key={n.id} to={n.link} className={className}>
                {inner}
              </Link>
            ) : (
              <div key={n.id} className={className}>
                {inner}
              </div>
            );
          })}
          </section>
          ))}
        </div>
      )}
    </div>
  );
}
