import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/Input";

/** Asks for a new password a second time. Says in words when the two differ, once the second one is typed. */
export default function ConfirmPasswordField({
  password,
  value,
  onChange,
  show = false,
  label,
}: {
  password: string;
  value: string;
  onChange: (value: string) => void;
  show?: boolean;
  label?: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const mismatch = value.length > 0 && value !== password;
  return (
    <div className="space-y-2">
      <label className="text-sm font-medium" htmlFor={`${id}-confirm`}>{label ?? t("authValidation.confirmPassword")}</label>
      <Input
        id={`${id}-confirm`}
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        dir="ltr"
        autoComplete="new-password"
        aria-invalid={mismatch}
        aria-describedby={mismatch ? `${id}-mismatch` : undefined}
      />
      {mismatch ? (
        <p id={`${id}-mismatch`} role="alert" className="text-xs text-destructive">{t("authValidation.passwordMismatch")}</p>
      ) : null}
    </div>
  );
}
