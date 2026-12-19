import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { sectionTitleKey, setSectionTitle } from "@/lib/pageTitle";

/** Keeps the browser tab's title in step with the page, so tabs and history entries can be told apart. */
export default function RouteTitle() {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const key = sectionTitleKey(pathname);

  useEffect(() => {
    setSectionTitle(key ? t(key) : undefined);
  }, [key, t, i18n.language]);

  return null;
}
