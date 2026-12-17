import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, KeyRound } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import ConfirmPasswordField from "@/components/ConfirmPasswordField";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { api } from "@/lib/api";

type Step = "closed" | "current" | "new";

/**
 * Settings › security. A single "change password" button; it opens the current password, and only once the server
 * confirms it do the new password and its confirmation appear.
 */
export default function ChangePasswordSection() {
  const { t } = useTranslation();
  const id = useId();
  const [step, setStep] = useState<Step>("closed");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const currentRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLInputElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (step === "current") currentRef.current?.focus();
    if (step === "new") nextRef.current?.focus();
  }, [step]);

  const close = () => {
    setStep("closed");
    setCurrent("");
    setNext("");
    setConfirm("");
    setError(null);
    requestAnimationFrame(() => openRef.current?.focus());
  };

  const verify = useMutation({
    mutationFn: () => api.verifyPassword(current),
    onMutate: () => setError(null),
    onSuccess: () => setStep("new"),
    onError: (err: Error) => setError(err.message),
  });

  const save = useMutation({
    mutationFn: () => api.changePassword(current, next),
    onMutate: () => setError(null),
    onSuccess: () => {
      toast.success(t("passwordChanged"));
      close();
    },
    onError: (err: Error) => setError(err.message),
  });

  const submitCurrent = (event: FormEvent) => {
    event.preventDefault();
    if (current) verify.mutate();
  };

  const submitNew = (event: FormEvent) => {
    event.preventDefault();
    if (next !== confirm) {
      setError(t("authValidation.passwordMismatch"));
      return;
    }
    save.mutate();
  };

  if (step === "closed") {
    return (
      <Button ref={openRef} type="button" variant="outline" onClick={() => setStep("current")}>
        <KeyRound className="h-4 w-4" aria-hidden />
        {t("passwordChange.open")}
      </Button>
    );
  }

  const errorLine = error ? (
    <p id={`${id}-error`} role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {error}
    </p>
  ) : null;

  return (
    <div className="space-y-3 rounded-2xl border border-foreground/[0.1] bg-foreground/[0.03] p-4">
      <h4 className="flex items-center gap-2 text-sm font-extrabold">
        <KeyRound className="h-4 w-4 text-primary" aria-hidden />
        {t("passwordChange.open")}
      </h4>

      {step === "current" ? (
        <form onSubmit={submitCurrent} className="space-y-3">
          <div className="space-y-1.5">
            <label htmlFor={`${id}-current`} className="text-sm font-medium">{t("currentPassword")}</label>
            <p id={`${id}-current-hint`} className="text-xs text-muted-foreground">{t("passwordChange.currentHint")}</p>
            <Input
              ref={currentRef}
              id={`${id}-current`}
              type="password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              dir="ltr"
              autoComplete="current-password"
              required
              aria-invalid={Boolean(error)}
              aria-describedby={`${id}-current-hint${error ? ` ${id}-error` : ""}`}
            />
          </div>
          {errorLine}
          <div className="flex gap-2">
            <Button type="submit" disabled={!current || verify.isPending}>
              {verify.isPending ? t("passwordChange.checking") : t("passwordChange.continue")}
            </Button>
            <Button type="button" variant="ghost" onClick={close}>{t("cancel")}</Button>
          </div>
        </form>
      ) : (
        <form onSubmit={submitNew} className="space-y-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400" role="status">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {t("passwordChange.verified")}
          </p>
          <div className="space-y-2">
            <label htmlFor={`${id}-new`} className="text-sm font-medium">{t("newPassword")}</label>
            <Input
              ref={nextRef}
              id={`${id}-new`}
              type="password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              dir="ltr"
              autoComplete="new-password"
              minLength={8}
              required
              aria-describedby={error ? `${id}-error` : undefined}
            />
          </div>
          <ConfirmPasswordField password={next} value={confirm} onChange={setConfirm} />
          {errorLine}
          <div className="flex gap-2">
            <Button type="submit" disabled={!next || !confirm || next !== confirm || save.isPending}>
              {save.isPending ? t("passwordChange.saving") : t("passwordChange.save")}
            </Button>
            <Button type="button" variant="ghost" onClick={close}>{t("cancel")}</Button>
          </div>
        </form>
      )}
    </div>
  );
}
