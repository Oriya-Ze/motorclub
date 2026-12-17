import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  FileText,
  Lock,
  Pencil,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { dateLocale } from "@/i18n";
import {
  api,
  type PassportDueKind,
  type VehicleDocument,
  type VehicleDocumentKind,
  type VehiclePassport as Passport,
} from "@/lib/api";
import { cn } from "@/lib/utils";

const DOCUMENT_KINDS: VehicleDocumentKind[] = ["license", "insurance", "receipt", "other"];
const DOCUMENT_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

type DueItem = Passport["due"][number];

/** A plain date ("2027-03-01") shown in the reader's language, without a time-zone shift. */
function useDateFormat() {
  const { i18n } = useTranslation();
  return (iso: string | null | undefined) =>
    iso
      ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString(dateLocale(i18n.language), {
          day: "numeric",
          month: "numeric",
          year: "numeric",
        })
      : "";
}

function formatPlate(plate: string) {
  if (plate.length === 8) return `${plate.slice(0, 3)}-${plate.slice(3, 5)}-${plate.slice(5)}`;
  if (plate.length === 7) return `${plate.slice(0, 2)}-${plate.slice(2, 5)}-${plate.slice(5)}`;
  return plate;
}

/**
 * The vehicle passport, for the owner only: "what's next" (open recalls, the annual test, insurance),
 * the stored plate, the dates the owner keeps, and private documents.
 */
export default function VehiclePassport({ vehicleId, focus }: { vehicleId: string; focus?: string | null }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"overview" | "documents">("overview");
  const ref = useRef<HTMLDivElement>(null);
  const { data: passport, isLoading, isError } = useQuery({
    queryKey: ["vehicle-passport", vehicleId],
    queryFn: () => api.getVehiclePassport(vehicleId),
  });

  // A reminder notification opens the vehicle with ?reminder=…: bring the passport into view.
  useEffect(() => {
    if (focus && passport) ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focus, passport]);

  return (
    <Card ref={ref} className="scroll-mt-20 rounded-[22px]" aria-labelledby={`passport-${vehicleId}`}>
      <CardContent className="space-y-4 pt-5 pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id={`passport-${vehicleId}`} className="text-lg font-display">{t("passport.title")}</h2>
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <Lock className="h-3 w-3" aria-hidden />
              {t("passport.onlyYou")}
            </p>
          </div>
          <div role="tablist" aria-label={t("passport.title")} className="flex gap-1 rounded-xl bg-muted/50 p-1">
            {(["overview", "documents"] as const).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={cn(
                  "min-h-8 rounded-lg px-3 text-sm",
                  tab === key ? "bg-primary text-primary-foreground font-medium" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(key === "overview" ? "passport.tabs.overview" : "passport.tabs.documents")}
              </button>
            ))}
          </div>
        </div>

        {tab === "documents" ? (
          <VehicleDocuments vehicleId={vehicleId} />
        ) : isLoading ? (
          <p className="text-sm text-muted-foreground">{t("loading")}</p>
        ) : isError || !passport ? (
          <p className="text-sm text-destructive">{t("passport.loadFailed")}</p>
        ) : (
          <Overview vehicleId={vehicleId} passport={passport} />
        )}
      </CardContent>
    </Card>
  );
}

function Overview({ vehicleId, passport }: { vehicleId: string; passport: Passport }) {
  const { t } = useTranslation();
  const formatDate = useDateFormat();
  const queryClient = useQueryClient();
  const [editingDates, setEditingDates] = useState(false);
  const setPassport = (next: Passport) => queryClient.setQueryData(["vehicle-passport", vehicleId], next);

  const removePlate = useMutation({
    mutationFn: () => api.removeVehiclePlate(vehicleId),
    onSuccess: (next) => {
      setPassport(next);
      toast.success(t("passport.plateRemoved"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openRecalls = passport.recalls.filter((recall) => !recall.resolved_at);
  const fixedRecalls = passport.recalls.filter((recall) => recall.resolved_at);

  return (
    <div className="space-y-4">
      {!passport.has_plate && <PlateCard vehicleId={vehicleId} onSaved={setPassport} />}

      <section aria-labelledby={`due-${vehicleId}`} className="space-y-2">
        <h3 id={`due-${vehicleId}`} className="text-sm font-semibold">{t("passport.whatsNext")}</h3>
        {passport.due.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("passport.nothingYet")}</p>
        ) : (
          <ul className="space-y-2">
            {passport.due.map((item) => (
              <DueRow key={item.kind} item={item}>
                {item.kind === "recall" && (
                  <ul className="mt-2 space-y-1.5">
                    {openRecalls.map((recall) => (
                      <li key={recall.recall_id} className="text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">{recall.category ?? recall.recall_type}</span>
                        {recall.description && <> · <span className="user-text">{recall.description}</span></>}
                      </li>
                    ))}
                  </ul>
                )}
              </DueRow>
            ))}
          </ul>
        )}
        {fixedRecalls.length > 0 && (
          <ul className="space-y-1">
            {fixedRecalls.map((recall) => (
              <li key={recall.recall_id} className="flex items-start gap-1.5 text-xs text-muted-foreground">
                <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden />
                {t("passport.recallFixed", { name: recall.category ?? recall.recall_type ?? "", date: formatDate(recall.resolved_at) })}
              </li>
            ))}
          </ul>
        )}
      </section>

      {editingDates ? (
        <DatesForm vehicleId={vehicleId} passport={passport} onDone={(next) => { if (next) setPassport(next); setEditingDates(false); }} />
      ) : (
        <Button size="sm" variant="outline" onClick={() => setEditingDates(true)}>
          <Pencil className="me-1.5 h-4 w-4" aria-hidden />
          {t("passport.editDates")}
        </Button>
      )}

      {passport.has_plate && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <span>
            {t("passport.plateLabel")}{" "}
            <bdi className="font-medium text-foreground" dir="ltr">{passport.plate ? formatPlate(passport.plate) : "•••"}</bdi>
            {passport.registry_checked_at && <> · {t("passport.checkedOn", { date: formatDate(passport.registry_checked_at) })}</>}
          </span>
          <button
            type="button"
            className="min-h-8 rounded-md px-2 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            disabled={removePlate.isPending}
            onClick={() => window.confirm(t("passport.removePlateConfirm")) && removePlate.mutate()}
          >
            {t("passport.removePlate")}
          </button>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        {passport.reminder_emails ? t("passport.remindersOn") : t("passport.remindersAppOnly")}{" "}
        <Link to="/settings?tab=preferences" className="underline hover:text-foreground">{t("passport.reminderSettings")}</Link>
      </p>
    </div>
  );
}

function DueRow({ item, children }: { item: DueItem; children?: ReactNode }) {
  const { t } = useTranslation();
  const formatDate = useDateFormat();
  const titles: Record<PassportDueKind, string> = {
    recall: t("passport.due.recall"),
    test: t("passport.due.test"),
    insurance_mandatory: t("passport.due.insuranceMandatory"),
    insurance_comprehensive: t("passport.due.insuranceComprehensive"),
  };
  const days = item.days_left ?? 0;
  const status =
    item.kind === "recall"
      ? t("passport.status.recall")
      : days < 0
        ? t("passport.status.expired")
        : days === 0
          ? t("passport.status.today")
          : item.state === "soon"
            ? t("passport.status.inDays", { count: days })
            : t("passport.status.ok");
  const Icon = item.kind === "recall" ? AlertTriangle : item.kind === "test" ? CalendarClock : ShieldCheck;
  const detail =
    item.kind === "recall"
      ? t("passport.recallHint")
      : t(item.kind === "test" ? "passport.testUntil" : "passport.renewsOn", { date: formatDate(item.due_on) });

  // All in order: a quiet green line. Something coming up (amber) or due now (red): a tinted box with the days left.
  if (item.state !== "now" && item.state !== "soon") {
    return (
      <li className="flex items-start gap-3 px-1 py-1.5">
        <span className="mt-0.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm">{titles[item.kind]}</p>
          <p className="text-xs text-muted-foreground">{detail}</p>
          {children}
        </div>
        <span className="shrink-0 text-xs text-muted-foreground">{status}</span>
      </li>
    );
  }

  const urgent = item.state === "now";
  const showDays = item.kind !== "recall" && days > 0;
  return (
    <li
      className={cn(
        "rounded-2xl border px-3 py-2.5",
        urgent ? "border-red-500/45 bg-red-500/10" : "border-amber-500/45 bg-amber-500/12",
      )}
    >
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl leading-none",
            urgent ? "bg-red-500 text-white" : "bg-amber-400 text-[#1A1206]",
          )}
          aria-hidden
        >
          {showDays ? (
            <>
              <span className="text-lg font-black">{days}</span>
              <span className="text-[9px] font-extrabold">{t("passport.daysShort")}</span>
            </>
          ) : (
            <Icon className="h-5 w-5" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">{titles[item.kind]}</p>
          <p className="text-xs text-muted-foreground">{detail}</p>
        </div>
        <span className={cn("shrink-0 text-xs font-bold", urgent ? "text-red-600 dark:text-red-400" : "text-amber-700 dark:text-amber-300")}>
          {status}
        </span>
      </div>
      {children}
    </li>
  );
}

function PlateCard({ vehicleId, onSaved }: { vehicleId: string; onSaved: (next: Passport) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const [plate, setPlate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api.setVehiclePlate(vehicleId, plate.replace(/\D/g, "")),
    onMutate: () => setError(null),
    onSuccess: (next) => {
      onSaved(next);
      toast.success(t("passport.plateSaved"));
    },
    onError: (err: Error) => setError(err.message),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const digits = plate.replace(/\D/g, "");
    if (digits.length < 5 || digits.length > 8) {
      setError(t("garage.editor.plateInvalid"));
      return;
    }
    save.mutate();
  };
  return (
    <form onSubmit={submit} className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3">
      <p className="text-sm font-medium">{t("passport.addPlateTitle")}</p>
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">{t("passport.savePlateHint")}</p>
      <div className="flex gap-2">
        <label htmlFor={`${id}-plate`} className="sr-only">{t("garage.editor.plate")}</label>
        <Input
          id={`${id}-plate`}
          value={plate}
          onChange={(event) => setPlate(event.target.value.replace(/[^\d\- ]/g, "").slice(0, 12))}
          placeholder={t("garage.editor.platePlaceholder")}
          inputMode="numeric"
          dir="ltr"
          className="h-10 flex-1"
          aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
          aria-invalid={Boolean(error)}
        />
        <Button type="submit" size="sm" className="h-10" disabled={save.isPending || !plate.trim()}>
          {save.isPending ? t("passport.saving") : t("passport.savePlateButton")}
        </Button>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
          {error}
        </p>
      )}
    </form>
  );
}

function DatesForm({
  vehicleId,
  passport,
  onDone,
}: {
  vehicleId: string;
  passport: Passport;
  onDone: (next?: Passport) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const licenseFromRegistry = passport.license_source === "registry";
  const [license, setLicense] = useState(passport.license_valid_until ?? "");
  const [mandatory, setMandatory] = useState(passport.insurance_mandatory_until ?? "");
  const [comprehensive, setComprehensive] = useState(passport.insurance_comprehensive_until ?? "");
  const save = useMutation({
    mutationFn: () =>
      api.updateVehicleDates(vehicleId, {
        ...(licenseFromRegistry ? {} : { license_valid_until: license || null }),
        insurance_mandatory_until: mandatory || null,
        insurance_comprehensive_until: comprehensive || null,
      }),
    onSuccess: (next) => {
      toast.success(t("passport.datesSaved"));
      onDone(next);
    },
    onError: (err: Error) => toast.error(err.message),
  });
  const field = (key: string, label: string, value: string, set: (v: string) => void, hint?: string) => (
    <div className="space-y-1">
      <label htmlFor={`${id}-${key}`} className="text-xs font-medium text-muted-foreground">{label}</label>
      <Input id={`${id}-${key}`} type="date" value={value} onChange={(e) => set(e.target.value)} className="h-10" aria-describedby={hint ? `${id}-${key}-hint` : undefined} />
      {hint && <p id={`${id}-${key}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
      className="space-y-3 rounded-xl bg-muted/40 p-3"
    >
      {licenseFromRegistry ? (
        <p className="text-xs text-muted-foreground">{t("passport.licenseFromRegistry")}</p>
      ) : (
        field("license", t("passport.licenseLabel"), license, setLicense, t("passport.licenseManualHint"))
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {field("mandatory", t("passport.due.insuranceMandatory"), mandatory, setMandatory)}
        {field("comprehensive", t("passport.due.insuranceComprehensive"), comprehensive, setComprehensive)}
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={save.isPending}>{save.isPending ? t("passport.saving") : t("passport.saveDates")}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => onDone()}>{t("cancel")}</Button>
      </div>
    </form>
  );
}

function VehicleDocuments({ vehicleId }: { vehicleId: string }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<VehicleDocumentKind>("license");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data: documents = [], isLoading } = useQuery({
    queryKey: ["vehicle-documents", vehicleId],
    queryFn: () => api.getVehicleDocuments(vehicleId),
  });

  const upload = useMutation({
    mutationFn: () => api.uploadVehicleDocument(vehicleId, file!, kind, title),
    onMutate: () => setError(null),
    onSuccess: (doc) => {
      queryClient.setQueryData<VehicleDocument[]>(["vehicle-documents", vehicleId], (prev) => [doc, ...(prev ?? [])]);
      setFile(null);
      setTitle("");
      if (fileRef.current) fileRef.current.value = "";
      toast.success(t("passport.documentSaved"));
    },
    onError: (err: Error) => setError(err.message),
  });

  const remove = useMutation({
    mutationFn: (documentId: string) => api.deleteVehicleDocument(vehicleId, documentId),
    onSuccess: (_result, documentId) => {
      queryClient.setQueryData<VehicleDocument[]>(["vehicle-documents", vehicleId], (prev) =>
        (prev ?? []).filter((doc) => doc.id !== documentId),
      );
      toast.success(t("passport.documentDeleted"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const open = async (doc: VehicleDocument) => {
    // Open the tab now, while the tap still counts as the user's action, so the browser does not block it.
    const tab = window.open("", "_blank");
    try {
      const url = await api.vehicleDocumentUrl(vehicleId, doc.id);
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (err) {
      tab?.close();
      toast.error(err instanceof Error ? err.message : t("passport.errors.documentMissing"));
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!file) {
      setError(t("passport.chooseFile"));
      return;
    }
    if (!DOCUMENT_ACCEPT.split(",").includes(file.type)) {
      setError(t("passport.errors.documentType"));
      return;
    }
    if (file.size > MAX_DOCUMENT_BYTES) {
      setError(t("passport.errors.documentSize"));
      return;
    }
    upload.mutate();
  };

  const sizeLabel = (bytes: number) =>
    bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">{t("passport.documentsHint")}</p>
      {isLoading ? (
        <p className="text-sm text-muted-foreground">{t("loading")}</p>
      ) : documents.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("passport.noDocuments")}</p>
      ) : (
        <ul className="space-y-2">
          {documents.map((doc) => (
            <li key={doc.id} className="flex items-center gap-3 rounded-xl bg-muted/40 px-3 py-2">
              <FileText className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="user-text truncate text-sm font-medium">{doc.title || t(`passport.documentKinds.${doc.kind}`)}</p>
                <p className="text-xs text-muted-foreground">
                  {t(`passport.documentKinds.${doc.kind}`)} · {sizeLabel(doc.size_bytes)} ·{" "}
                  {new Date(doc.created_at).toLocaleDateString(dateLocale(i18n.language))}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => open(doc)} aria-label={t("passport.openDocument", { name: doc.title || t(`passport.documentKinds.${doc.kind}`) })}>
                <ExternalLink className="h-4 w-4 sm:me-1.5" aria-hidden />
                <span className="hidden sm:inline">{t("passport.open")}</span>
              </Button>
              <button
                type="button"
                className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={t("passport.deleteDocument", { name: doc.title || t(`passport.documentKinds.${doc.kind}`) })}
                disabled={remove.isPending}
                onClick={() => window.confirm(t("passport.deleteDocumentConfirm")) && remove.mutate(doc.id)}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={submit} className="space-y-3 rounded-xl border border-border p-3">
        <p className="text-sm font-medium">{t("passport.addDocument")}</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor={`${id}-kind`} className="text-xs font-medium text-muted-foreground">{t("passport.documentKind")}</label>
            <Select id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value as VehicleDocumentKind)} className="h-10">
              {DOCUMENT_KINDS.map((value) => (
                <option key={value} value={value}>{t(`passport.documentKinds.${value}`)}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-title`} className="text-xs font-medium text-muted-foreground">{t("passport.documentTitle")}</label>
            <Input id={`${id}-title`} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className="h-10" />
          </div>
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-file`} className="text-xs font-medium text-muted-foreground">{t("passport.documentFile")}</label>
          <input
            id={`${id}-file`}
            ref={fileRef}
            type="file"
            accept={DOCUMENT_ACCEPT}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full text-sm text-muted-foreground file:me-3 file:rounded-lg file:border-0 file:bg-muted file:px-3 file:py-2 file:text-sm file:text-foreground"
            aria-describedby={`${id}-file-hint${error ? ` ${id}-error` : ""}`}
          />
          <p id={`${id}-file-hint`} className="text-xs text-muted-foreground">{t("passport.documentFileHint")}</p>
        </div>
        {error && (
          <p id={`${id}-error`} role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
            {error}
          </p>
        )}
        <Button type="submit" size="sm" disabled={upload.isPending}>
          <Upload className="me-1.5 h-4 w-4" aria-hidden />
          {upload.isPending ? t("passport.uploading") : t("passport.upload")}
        </Button>
      </form>
    </div>
  );
}
