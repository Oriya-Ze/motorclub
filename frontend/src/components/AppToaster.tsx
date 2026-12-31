import { useTranslation } from "react-i18next";
import { Toaster } from "sonner";

/** Notices follow the language's direction. A fixed "rtl" placed them off the right edge of a phone in English. */
export default function AppToaster() {
  const { i18n } = useTranslation();
  return <Toaster position="top-center" richColors dir={i18n.dir(i18n.language)} />;
}
