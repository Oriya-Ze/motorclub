import { Building2, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import BusinessCategoryFields from "@/components/BusinessCategoryFields";
import { legalContent, legalLanguage } from "@/content/legal";
import type { BusinessEntity, BusinessType, BusinessUpgradeFormData } from "@/lib/businessTypes";
import { digitsOnly, isDialable, PHONE_MAX_DIGITS, REGISTRATION_DIGITS } from "@/lib/numericInput";

interface BusinessUpgradeModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: BusinessUpgradeFormData) => void;
  isSubmitting: boolean;
  defaultContactName?: string;
}

export default function BusinessUpgradeModal({
  open,
  onClose,
  onSubmit,
  isSubmitting,
  defaultContactName = "",
}: BusinessUpgradeModalProps) {
  const { t, i18n } = useTranslation();
  const [form, setForm] = useState({
    business_name: "",
    business_phone: "",
    business_address: "",
    business_description: "",
    contact_full_name: defaultContactName,
    contact_phone: "",
    business_registration_id: "",
    business_website: "",
    additional_notes: "",
  });
  const [types, setTypes] = useState<BusinessType[]>([]);
  const [entity, setEntity] = useState<BusinessEntity | "">("");
  const [errors, setErrors] = useState<{ types?: string; entity?: string; terms?: string; phone?: string; contactPhone?: string }>({});
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const businessTerms = legalContent[legalLanguage(i18n.language)].terms.sections.find((section) => section.id === "business-terms");
  const id = useId();
  const firstFieldRef = useRef<HTMLInputElement>(null);
  // The parent passes a new function on every render; reading it from a ref keeps the effect from re-running and moving focus.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    firstFieldRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      opener?.focus();
    };
  }, [open]);

  if (!open) return null;

  const set = (key: keyof typeof form, value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const missing = {
      types: types.length ? undefined : t("businessUpgradeForm.needCategory"),
      entity: entity ? undefined : t("businessUpgradeForm.needEntity"),
      terms: acceptedTerms ? undefined : t("businessUpgradeForm.needTerms"),
      phone: isDialable(form.business_phone) ? undefined : t("apiErrors.businessPhoneInvalid"),
      contactPhone: !form.contact_phone || isDialable(form.contact_phone) ? undefined : t("apiErrors.businessPhoneInvalid"),
    };
    setErrors(missing);
    if (Object.values(missing).some(Boolean) || !entity) return;
    onSubmit({
      business_name: form.business_name.trim(),
      business_type: types[0],
      business_types: types,
      business_entity: entity,
      business_phone: form.business_phone.trim(),
      business_address: form.business_address.trim() || undefined,
      business_description: form.business_description.trim(),
      contact_full_name: form.contact_full_name.trim(),
      contact_phone: form.contact_phone.trim() || undefined,
      business_registration_id: form.business_registration_id.trim() || undefined,
      business_website: form.business_website.trim() || undefined,
      additional_notes: form.additional_notes.trim() || undefined,
    });
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <button type="button" className="absolute inset-0 bg-black/60" onClick={onClose} aria-label={t("cancel")} tabIndex={-1} />
      <div role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} className="relative w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-card border border-border shadow-glow">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 border-b border-border/50 bg-card/95 backdrop-blur">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary" aria-hidden />
            <h2 id={`${id}-title`} className="font-display text-lg tracking-wide">{t("businessUpgradeForm.title")}</h2>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-muted" aria-label={t("close")}>
            <X className="w-4 h-4" aria-hidden />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          <p className="text-sm text-muted-foreground">{t("businessUpgradeForm.subtitle")}</p>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">{t("businessUpgradeForm.businessSection")}</h3>
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor={`${id}-business_name`}>{t("businessUpgradeForm.businessName")}</label>
              <Input ref={firstFieldRef} id={`${id}-business_name`} value={form.business_name} onChange={(e) => set("business_name", e.target.value)} required />
            </div>
            <BusinessCategoryFields
              types={types}
              onTypesChange={(next) => {
                setTypes(next);
                if (next.length) setErrors((prev) => ({ ...prev, types: undefined }));
              }}
              entity={entity}
              onEntityChange={(next) => {
                setEntity(next);
                setErrors((prev) => ({ ...prev, entity: undefined }));
              }}
              errors={errors}
            />
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor={`${id}-business_phone`}>{t("businessUpgradeForm.businessPhone")}</label>
              <Input id={`${id}-business_phone`} value={form.business_phone} onChange={(e) => set("business_phone", digitsOnly(e.target.value, PHONE_MAX_DIGITS))} required minLength={7} dir="ltr" inputMode="tel" autoComplete="tel" aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? `${id}-phone-error` : undefined} />
              {errors.phone && <p id={`${id}-phone-error`} role="alert" className="text-xs text-destructive">{errors.phone}</p>}
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor={`${id}-business_address`}>
                {t(entity === "self_employed" ? "businessUpgradeForm.businessAddressOptional" : "businessUpgradeForm.businessAddress")}
              </label>
              <Input id={`${id}-business_address`} value={form.business_address} onChange={(e) => set("business_address", e.target.value)} required={entity !== "self_employed"} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor={`${id}-business_description`}>{t("businessUpgradeForm.businessDescription")}</label>
              <textarea
                id={`${id}-business_description`}
                value={form.business_description}
                onChange={(e) => set("business_description", e.target.value)}
                required
                minLength={10}
                rows={3}
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm resize-none"
                placeholder={t("businessUpgradeForm.businessDescriptionPlaceholder")}
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor={`${id}-business_registration_id`}>{t("businessUpgradeForm.registrationId")}</label>
              <Input
                id={`${id}-business_registration_id`}
                value={form.business_registration_id}
                onChange={(e) => set("business_registration_id", digitsOnly(e.target.value, REGISTRATION_DIGITS))}
                placeholder={t("businessUpgradeForm.registrationIdPlaceholder")}
                dir="ltr"
                inputMode="numeric"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor={`${id}-business_website`}>{t("businessUpgradeForm.website")}</label>
              <Input
                id={`${id}-business_website`}
                value={form.business_website}
                onChange={(e) => set("business_website", e.target.value)}
                placeholder="https://"
                dir="ltr"
              />
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">{t("businessUpgradeForm.contactSection")}</h3>
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor={`${id}-contact_full_name`}>{t("businessUpgradeForm.contactName")}</label>
              <Input id={`${id}-contact_full_name`} value={form.contact_full_name} onChange={(e) => set("contact_full_name", e.target.value)} required />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor={`${id}-contact_phone`}>{t("businessUpgradeForm.contactPhone")}</label>
              <Input id={`${id}-contact_phone`} value={form.contact_phone} onChange={(e) => set("contact_phone", digitsOnly(e.target.value, PHONE_MAX_DIGITS))} dir="ltr" inputMode="tel" autoComplete="tel" aria-invalid={Boolean(errors.contactPhone)} aria-describedby={errors.contactPhone ? `${id}-contact-error` : undefined} />
              {errors.contactPhone && <p id={`${id}-contact-error`} role="alert" className="text-xs text-destructive">{errors.contactPhone}</p>}
            </div>
          </section>

          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor={`${id}-additional_notes`}>{t("businessUpgradeForm.additionalNotes")}</label>
            <textarea
              id={`${id}-additional_notes`}
              value={form.additional_notes}
              onChange={(e) => set("additional_notes", e.target.value)}
              rows={2}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm resize-none"
            />
          </div>

          <section className="space-y-3 rounded-xl border border-border/60 bg-muted/20 p-4" aria-labelledby={`${id}-terms-title`}>
            <h3 id={`${id}-terms-title`} className="text-sm font-semibold">{t("businessUpgradeForm.termsTitle")}</h3>
            <ul className="list-disc space-y-1.5 ps-5 text-xs leading-relaxed text-muted-foreground">
              {businessTerms?.paragraphs.map((paragraph) => <li key={paragraph}>{paragraph}</li>)}
            </ul>
            <a
              href="/terms-of-service#business-terms"
              target="_blank"
              rel="noopener"
              className="inline-flex min-h-9 items-center text-xs text-primary underline-offset-2 hover:underline"
            >
              {t("businessUpgradeForm.termsFull")}
            </a>
            <label className="flex min-h-10 cursor-pointer items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => {
                  setAcceptedTerms(e.target.checked);
                  if (e.target.checked) setErrors((prev) => ({ ...prev, terms: undefined }));
                }}
                aria-invalid={Boolean(errors.terms)}
                aria-describedby={errors.terms ? `${id}-terms-error` : undefined}
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
              />
              <span>{t("businessUpgradeForm.termsAccept")}</span>
            </label>
            {errors.terms && (
              <p id={`${id}-terms-error`} role="alert" className="text-xs text-destructive">{errors.terms}</p>
            )}
          </section>

          <p className="text-xs text-muted-foreground">{t("businessUpgradeForm.reviewNote")}</p>

          <div className="flex gap-2 pt-1">
            <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" className="flex-1" disabled={isSubmitting}>
              {isSubmitting ? t("businessUpgradeForm.submitting") : t("businessUpgradeForm.submit")}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
