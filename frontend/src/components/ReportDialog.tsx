import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { useDialog } from "@/hooks/useDialog";
import { dateLocale } from "@/i18n";
import { api, type User } from "@/lib/api";
import { refreshAfterBlock } from "@/lib/blockCache";
import { displayName } from "@/lib/utils";

const REASONS = ["spam", "harassment", "sexual_or_violence", "impersonation", "fraud", "irrelevant"] as const;
/** A vehicle card is reported for its content only; the server accepts just these two. */
const VEHICLE_REASONS = ["wrong_info", "irrelevant"] as const;

export type ReportTarget =
  | "post"
  | "profile"
  | "product"
  | "story"
  | "vehicle"
  | "comment"
  | "message"
  | "group_message"
  | "topic"
  | "reply"
  | "review";

export default function ReportDialog({
  targetType,
  targetId,
  onClose,
  block,
}: {
  targetType: ReportTarget;
  targetId: string;
  onClose: () => void;
  /** «Report and block»: the same report, then the author is blocked, which takes them out of every list at once. */
  block?: { member: Pick<User, "id" | "full_name" | "username">; onBlocked?: () => void };
}) {
  const { t, i18n } = useTranslation();
  const dialogRef = useDialog(true, onClose);
  const reasons: readonly string[] = targetType === "vehicle" ? VEHICLE_REASONS : REASONS;
  const [reason, setReason] = useState<string>(reasons[0]);
  const [details, setDetails] = useState("");
  const [pending, setPending] = useState(false);
  const [hidePost, setHidePost] = useState(true);
  const queryClient = useQueryClient();
  const isPost = targetType === "post";
  // A member who already reported this sees that, instead of the form again.
  const mine = useQuery({
    queryKey: ["my-report", targetType, targetId],
    queryFn: () => api.getMyReport(targetType, targetId),
    staleTime: 0,
  });
  const already = mine.data?.reported ? mine.data : null;
  const stillOpen = already && (already.status === "new" || already.status === "reviewing");
  const blockName = block ? displayName(block.member) : "";
  const blockAuthor = async () => {
    if (!block) return;
    await api.blockUser(block.member.id);
    onClose();
    block.onBlocked?.();
    refreshAfterBlock(queryClient, block.member.id, true);
  };
  const blockOnly = async () => {
    setPending(true);
    try {
      await blockAuthor();
      toast.success(t("blocks.done", { name: blockName }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("error"));
      setPending(false);
    }
  };
  // A hidden post leaves the lists on screen now; the refetch that follows confirms it from the server.
  const dropPost = () => {
    queryClient.setQueriesData<{ pages: { id: string }[][]; pageParams: unknown[] }>({ queryKey: ["posts"] }, (data) =>
      data && Array.isArray(data.pages)
        ? { ...data, pages: data.pages.map((page) => (Array.isArray(page) ? page.filter((post) => post.id !== targetId) : page)) }
        : data,
    );
  };
  const refreshLists = () => {
    if (isPost) dropPost();
    for (const key of [["posts"], ["explore-posts"], ["explore-search"], ["my-report", targetType, targetId]]) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
  };

  const hideOnly = async () => {
    setPending(true);
    try {
      // The open report is found again on the server (duplicate), and the post is hidden for this member.
      await api.createReport({ target_type: targetType, target_id: targetId, reason: "irrelevant", hide_post: true });
      refreshLists();
      toast.success(t("reports.hiddenNow"));
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("reports.failed"));
    } finally {
      setPending(false);
    }
  };

  const submit = async () => {
    setPending(true);
    try {
      const result = await api.createReport({
        target_type: targetType,
        target_id: targetId,
        reason,
        details: details.trim() || undefined,
        hide_post: isPost && (hidePost || Boolean(block)),
      });
      if (block) {
        await blockAuthor();
        toast.success(t("reports.sentBlocked", { name: blockName }));
        return;
      }
      if (isPost && hidePost) {
        // The lists that leave hidden posts out are fetched again, so the post goes away right now.
        refreshLists();
        toast.success(t("reports.sentHidden"));
      } else {
        void queryClient.invalidateQueries({ queryKey: ["my-report", targetType, targetId] });
        toast.success(result.duplicate ? t("reports.duplicate") : t("reports.sent"));
      }
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("reports.failed"));
    } finally {
      setPending(false);
    }
  };

  return (
    <div ref={dialogRef} tabIndex={-1} className="fixed inset-0 z-[250] flex items-end justify-center p-4 outline-none sm:items-center" role="dialog" aria-modal="true" aria-labelledby="report-title">
      <button type="button" className="absolute inset-0 bg-black/60" aria-label={t("composer.close")} onClick={onClose} />
      <div className="relative w-full max-w-md space-y-3 rounded-2xl border border-border bg-card p-4">
        <h2 id="report-title" className="text-lg font-semibold">{block ? t("reports.titleBlock", { name: blockName }) : t("reports.title")}</h2>
        {mine.isLoading ? (
          <p className="text-sm text-muted-foreground" role="status">{t("loading")}</p>
        ) : already ? (
          <>
            <p className="whitespace-pre-line text-sm" role="status">
              {stillOpen
                ? t("reports.already", { what: t(`reports.alreadyWhat.${targetType}`) })
                : t("reports.alreadyHandled", {
                    date: already.created_at ? new Date(already.created_at).toLocaleDateString(dateLocale(i18n.language)) : "",
                  })}
            </p>
            {isPost && already.hidden && <p className="text-sm text-muted-foreground">{t("reports.hiddenAlready")}</p>}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>{t("reports.close")}</Button>
              {block && (
                <Button type="button" variant="destructive" className="!shadow-none" disabled={pending} onClick={() => void blockOnly()}>
                  {t("blocks.actionName", { name: blockName })}
                </Button>
              )}
              {!block && isPost && stillOpen && !already.hidden && (
                <Button type="button" className="!shadow-none" disabled={pending} onClick={() => void hideOnly()}>
                  {t("reports.hideNow")}
                </Button>
              )}
            </div>
          </>
        ) : (
        <>
        <label className="block text-sm" htmlFor="report-reason">{t("reports.reason")}</label>
        <select id="report-reason" value={reason} onChange={(event) => setReason(event.target.value)} className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm">
          {reasons.map((item) => (
            <option key={item} value={item}>{t(`reports.reasons.${item}`)}</option>
          ))}
        </select>
        <label className="block text-sm" htmlFor="report-details">{t("reports.details")}</label>
        <textarea id="report-details" value={details} onChange={(event) => setDetails(event.target.value)} rows={3} className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" />
        {(targetType === "message" || targetType === "group_message") && (
          <p className="text-xs text-muted-foreground">{t("reports.messageHint")}</p>
        )}
        {block && (
          <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
            <p>{t("blocks.body")}</p>
            <p>{t("blocks.quiet", { tab: t("settingsTabs.preferences") })}</p>
          </div>
        )}
        {isPost && !block && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={hidePost}
              onChange={(event) => setHidePost(event.target.checked)}
              className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]"
              aria-describedby="report-hide-hint"
            />
            <span>
              {t("reports.hidePost")}
              <span id="report-hide-hint" className="block text-xs text-muted-foreground">{t("reports.hidePostHint")}</span>
            </span>
          </label>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t("crop.cancel")}</Button>
          <Button type="button" variant={block ? "destructive" : "default"} className="!shadow-none" disabled={pending} onClick={() => void submit()}>
            {pending ? t("reports.sending") : block ? t("reports.submitBlock") : t("reports.submit")}
          </Button>
        </div>
        </>
        )}
      </div>
    </div>
  );
}
