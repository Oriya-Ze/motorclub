import { Ban } from "lucide-react";
import { useTranslation } from "react-i18next";
import Avatar from "@/components/Avatar";
import { Button } from "@/components/ui/Button";
import { useUnblock } from "@/hooks/useUnblock";
import type { User } from "@/lib/api";
import { displayName, formatHandle } from "@/lib/utils";

/** The profile of someone the viewer blocked: who it is, and the way to undo it. Nothing they published. */
export default function BlockedProfile({ member }: { member: User }) {
  const { t } = useTranslation();
  const unblock = useUnblock();
  return (
    <div className="mx-auto max-w-md space-y-4 px-4 py-14 text-center">
      <div className="flex justify-center opacity-60"><Avatar user={member} size="xl" /></div>
      <div className="space-y-1">
        <h1 className="flex items-center justify-center gap-2 text-xl font-display">
          <Ban className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          {t("blocks.blockedTitle", { name: displayName(member) })}
        </h1>
        <p className="text-sm text-muted-foreground">{formatHandle(member)}</p>
      </div>
      <p className="text-sm text-muted-foreground">{t("blocks.blockedBody")}</p>
      <Button variant="outline" disabled={unblock.isPending} onClick={() => unblock.mutate(member)}>
        {t("blocks.undo")}
      </Button>
    </div>
  );
}
