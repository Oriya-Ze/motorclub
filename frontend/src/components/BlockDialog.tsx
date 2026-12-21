import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { useDialog } from "@/hooks/useDialog";
import { api, type User } from "@/lib/api";
import { refreshAfterBlock } from "@/lib/blockCache";
import { displayName } from "@/lib/utils";

/** Says what a block does before it happens. The other member is never told. */
export default function BlockDialog({
  member,
  onClose,
  onBlocked,
}: {
  member: Pick<User, "id" | "full_name" | "username">;
  onClose: () => void;
  onBlocked?: () => void;
}) {
  const { t } = useTranslation();
  const dialogRef = useDialog(true, onClose);
  const titleId = useId();
  const bodyId = useId();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const name = displayName(member);

  const block = async () => {
    setPending(true);
    try {
      await api.blockUser(member.id);
      toast.success(t("blocks.done", { name }));
      onClose();
      onBlocked?.();
      // The member goes out of every list: feed, comments, stories, shop, messages, notifications.
      refreshAfterBlock(queryClient, member.id, true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("error"));
      setPending(false);
    }
  };

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-[250] flex items-end justify-center p-4 text-foreground outline-none sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
    >
      <button type="button" className="absolute inset-0 bg-black/60" aria-label={t("close")} onClick={onClose} />
      <div className="relative w-full max-w-md space-y-3 rounded-2xl border border-border bg-card p-4">
        <h2 id={titleId} className="text-lg font-semibold">{t("blocks.title", { name })}</h2>
        <div id={bodyId} className="space-y-2 text-sm text-muted-foreground">
          <p>{t("blocks.body")}</p>
          <p>{t("blocks.quiet", { tab: t("settingsTabs.preferences") })}</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t("crop.cancel")}</Button>
          <Button type="button" className="!shadow-none" disabled={pending} onClick={() => void block()}>
            {pending ? t("blocks.working") : t("blocks.action")}
          </Button>
        </div>
      </div>
    </div>
  );
}
