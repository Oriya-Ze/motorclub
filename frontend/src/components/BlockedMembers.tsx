import { useQuery } from "@tanstack/react-query";
import { Ban } from "lucide-react";
import { useTranslation } from "react-i18next";
import Avatar from "@/components/Avatar";
import LoadError from "@/components/LoadError";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { useUnblock } from "@/hooks/useUnblock";
import { api } from "@/lib/api";
import { displayName, formatHandle } from "@/lib/utils";

/** Settings › privacy: everyone the member blocked. The only list where a blocked member still appears. */
export default function BlockedMembers() {
  const { t } = useTranslation();
  const unblock = useUnblock();
  const { data: members = [], isPending, isError, refetch } = useQuery({
    queryKey: ["blocked-members"],
    queryFn: () => api.getBlockedUsers(),
  });

  return (
    <Card>
      <CardContent className="space-y-3 pb-5 pt-5">
        <div className="flex items-center gap-2">
          <Ban className="h-4 w-4 text-primary" aria-hidden />
          <h3 className="font-semibold">{t("blocks.listTitle")}</h3>
        </div>
        {isPending ? (
          <p className="text-sm text-muted-foreground" role="status">{t("loading")}</p>
        ) : isError ? (
          <LoadError onRetry={() => void refetch()} />
        ) : members.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("blocks.listEmpty")}</p>
        ) : (
          <ul className="divide-y divide-border/40">
            {members.map((member) => (
              <li key={member.id} className="flex items-center gap-3 py-2.5">
                <Avatar user={member} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{displayName(member)}</span>
                  <span className="block truncate text-xs text-muted-foreground">{formatHandle(member)}</span>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  disabled={unblock.isPending}
                  aria-label={t("blocks.undoName", { name: displayName(member) })}
                  onClick={() => unblock.mutate(member)}
                >
                  {t("blocks.undo")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
