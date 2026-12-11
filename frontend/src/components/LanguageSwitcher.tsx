import { Globe } from "lucide-react";
import { useTranslation } from "react-i18next";
import { APP_LANGUAGES, applyAppLanguage, LANGUAGE_LABEL_KEYS, resolveAppLanguage, type AppLanguage } from "@/i18n";
import { cn } from "@/lib/utils";

/** Language picker for visitors without an account; members choose theirs in Settings. */
export default function LanguageSwitcher({ className }: { className?: string }) {
  const { t, i18n } = useTranslation();
  const current = resolveAppLanguage();

  const change = (language: AppLanguage) => {
    applyAppLanguage(language);
    void i18n.changeLanguage(language);
  };

  return (
    <label className={cn("relative inline-flex items-center", className)}>
      <span className="sr-only">{t("language")}</span>
      <Globe className="pointer-events-none absolute start-2 h-4 w-4 text-muted-foreground" aria-hidden />
      <select
        value={current}
        onChange={(event) => change(event.target.value as AppLanguage)}
        className="h-9 appearance-none rounded-xl border border-border bg-transparent ps-8 pe-2 text-sm text-foreground hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {APP_LANGUAGES.map((lang) => (
          <option key={lang} value={lang} lang={lang} className="bg-background">
            {t(LANGUAGE_LABEL_KEYS[lang])}
          </option>
        ))}
      </select>
    </label>
  );
}
