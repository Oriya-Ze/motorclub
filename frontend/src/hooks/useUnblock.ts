import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { api, type User } from "@/lib/api";
import { refreshAfterBlock } from "@/lib/blockCache";
import { displayName } from "@/lib/utils";

/** Undo a block. Everything the two could not see comes back; a follow does not, so each one follows again. */
export function useUnblock() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (member: Pick<User, "id" | "full_name" | "username">) => api.unblockUser(member.id),
    onSuccess: (_result, member) => {
      toast.success(t("blocks.undone", { name: displayName(member) }));
      refreshAfterBlock(queryClient, member.id, false);
    },
    onError: (err: Error) => toast.error(err.message),
  });
}
