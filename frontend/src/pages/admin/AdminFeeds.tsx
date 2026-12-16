import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2, Pause, Play, RefreshCw, Unlink } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { api, type ProductFeedStatus, type ProductFeedSummary } from "@/lib/api";
import { AdminCard, AdminEmpty, AdminLoading, AdminSection, formatDateTime } from "@/pages/admin/shared";

/** Why the last run stopped. Every one of these stops the run without hiding anything. */
const RUN_ERRORS: Record<string, string> = {
  source_unavailable: "האתר של החנות לא ענה או החזיר תשובה לא תקינה. שום מוצר לא הוסתר, ונסנכרן שוב בריצה הבאה.",
  source_empty: "האתר החזיר רשימת מוצרים ריקה. כדי לא להסתיר את כל החנות בטעות, הסנכרון נעצר ולא שינה כלום.",
  source_truncated: "האתר החזיר 500 מוצרים או יותר, כנראה רשימה חלקית. הסנכרון נעצר ולא הסתיר כלום.",
  source_mass_missing: "יותר מחצי מהמוצרים שיובאו נעלמו מהאתר בבת אחת. הסנכרון נעצר ולא הסתיר כלום. כדאי לבדוק את האתר של החנות.",
  business_inactive: "החשבון העסקי לא פעיל, או שהוא כבר לא חשבון עסקי. הסנכרון לא רץ.",
  source_unknown: "החנות לא מוכרת למערכת.",
  internal: "תקלה אצלנו. הסנכרון נעצר, ונסנכרן שוב בריצה הבאה.",
};

/** Why an item was not created. It is tried again every few hours. */
const ITEM_FAILURES: Record<string, string> = {
  no_image: "אין תמונה במוצר",
  no_valid_image: "התמונות לא נטענו או שאינן תמונות תקינות",
  no_name: "אין שם למוצר",
  no_price: "אין מחיר",
  variants_unavailable: "האתר לא החזיר את האפשרויות של המוצר",
  details_unavailable: "האתר לא החזיר את פרטי המוצר",
};

function runError(code: string): string {
  return RUN_ERRORS[code] ?? "הסנכרון נעצר בגלל תקלה. שום מוצר לא הוסתר.";
}

function summaryText(summary: ProductFeedSummary): string {
  const parts = [
    `נוצרו ${summary.created}`,
    `עודכנו ${summary.updated}`,
    `הוסתרו ${summary.hidden}`,
    `חזרו לחנות ${summary.restored}`,
    `נכשלו ${summary.failed}`,
    `ממתינים ${summary.waiting}`,
  ];
  const text = parts.join(" · ");
  return summary.stopped_early ? `${text}. הריצה הגיעה למגבלת הזמן, והשאר ימשיכו בריצה הבאה.` : text;
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-muted/40 px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function FeedCard({ feed, onChanged }: { feed: ProductFeedStatus; onChanged: () => void }) {
  const confirmId = useId();
  const [confirm, setConfirm] = useState("");
  const expected = feed.business?.username ?? feed.source;

  const toggle = useMutation({
    mutationFn: () => api.setProductFeedEnabled(feed.id, !feed.enabled),
    onSuccess: (res) => {
      toast.success(res.enabled ? "הסנכרון פעיל: ירוץ כל שעה" : "הסנכרון מושהה");
      onChanged();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const sync = useMutation({
    mutationFn: () => api.syncProductFeed(feed.id),
    onSuccess: ({ summary }) => {
      if (summary.error) toast.error(runError(summary.error), { duration: 10_000 });
      else toast.success(summaryText(summary), { duration: 8_000 });
      onChanged();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const disconnect = useMutation({
    mutationFn: () => api.disconnectProductFeed(feed.id, confirm),
    onSuccess: (res) => {
      toast.success(`החנות נותקה. נמחקו ${res.products} מוצרים שיובאו, עם התמונות שלהם.`);
      setConfirm("");
      onChanged();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const confirmed = confirm.trim().replace(/^@/, "").toLowerCase() === expected.toLowerCase();

  return (
    <AdminCard className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">{feed.source_label}</h2>
          <p className="text-sm text-muted-foreground">
            מחובר ל־{feed.business ? (
              <a href={`/services/${feed.business.id}`} target="_blank" rel="noopener" className="text-primary hover:underline">
                {feed.business.full_name} (<bdi dir="ltr">@{feed.business.username}</bdi>)
              </a>
            ) : "חשבון שנמחק"}
          </p>
          <p className="text-sm" role="status">
            מצב: <strong>{feed.running ? "רץ עכשיו" : feed.enabled ? "פעיל, כל שעה" : "מושהה"}</strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={feed.enabled ? "outline" : "default"} disabled={toggle.isPending} onClick={() => toggle.mutate()}>
            {feed.enabled ? <Pause className="me-1 h-4 w-4" aria-hidden /> : <Play className="me-1 h-4 w-4" aria-hidden />}
            {feed.enabled ? "השהיה" : "הפעלה"}
          </Button>
          <Button size="sm" variant="outline" disabled={sync.isPending || feed.running} onClick={() => sync.mutate()}>
            <RefreshCw className={`me-1 h-4 w-4 ${sync.isPending ? "animate-spin" : ""}`} aria-hidden />
            {sync.isPending ? "מסנכרן…" : "סנכרון עכשיו"}
          </Button>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="בחנות" value={feed.published} />
        <Stat label="בבדיקה" value={feed.in_review} />
        <Stat label="מוסתרים" value={feed.hidden} />
        <Stat label="ממתינים לייבוא" value={feed.waiting} />
      </dl>
      {feed.hidden > 0 && (
        <p className="text-xs text-muted-foreground">
          מתוך המוסתרים, {feed.out_of_stock} אזלו במלאי באתר של החנות ויחזרו לבד כשיחזרו למלאי. השאר הוסתרו על ידי הצוות.
        </p>
      )}

      <div className="space-y-1 text-sm">
        <p>סנכרון אחרון: {feed.last_run_at ? formatDateTime(feed.last_run_at) : "עוד לא רץ"}</p>
        {feed.last_success_at && feed.last_success_at !== feed.last_run_at && (
          <p className="text-muted-foreground">סנכרון מוצלח אחרון: {formatDateTime(feed.last_success_at)}</p>
        )}
        {feed.last_error && (
          <p className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-destructive" role="alert">
            <strong>הריצה האחרונה נעצרה: </strong>
            {runError(feed.last_error)}
          </p>
        )}
      </div>

      {feed.failed.length > 0 && (
        <details className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
          <summary className="cursor-pointer font-medium">{feed.failed.length} מוצרים לא יובאו (ננסה שוב כל כמה שעות)</summary>
          <ul className="mt-2 space-y-1">
            {feed.failed.map((item) => (
              <li key={item.id}>
                מוצר <bdi dir="ltr">#{item.id}</bdi>: {ITEM_FAILURES[item.reason ?? ""] ?? "סיבה לא ידועה"}
              </li>
            ))}
          </ul>
        </details>
      )}

      <form
        className="space-y-2 rounded-xl border border-destructive/40 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (confirmed && !disconnect.isPending) disconnect.mutate();
        }}
      >
        <h3 className="text-sm font-semibold text-destructive">ניתוק החנות</h3>
        <p className="text-xs text-muted-foreground">
          מוחק את המוצרים שיובאו מהאתר ואת התמונות שלהם. מוצרים שהעסק פרסם בעצמו נשארים. אי אפשר לבטל.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <label htmlFor={confirmId} className="text-xs font-medium">
              הקלידו את שם המשתמש <bdi dir="ltr">{expected}</bdi> לאישור
            </label>
            <input
              id={confirmId}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="off"
              dir="ltr"
              className="h-9 w-56 rounded-lg border border-input bg-background px-3 text-sm"
            />
          </div>
          <Button type="submit" size="sm" variant="destructive" disabled={!confirmed || disconnect.isPending}>
            <Unlink className="me-1 h-4 w-4" aria-hidden />
            ניתוק ומחיקת המוצרים
          </Button>
        </div>
      </form>
    </AdminCard>
  );
}

/**
 * Synced shops (system admins only): a business's products copied every hour from its own website. Connecting
 * leaves the sync off until it is turned on here.
 */
export default function AdminFeeds() {
  const queryClient = useQueryClient();
  const sourceId = useId();
  const usernameId = useId();
  const [source, setSource] = useState("");
  const [username, setUsername] = useState("");
  const status = useQuery({ queryKey: ["admin-feeds"], queryFn: () => api.getProductFeeds(), refetchInterval: 60_000 });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin-feeds"] });

  const sources = status.data?.sources ?? [];
  const chosen = source || sources[0]?.key || "";

  const connect = useMutation({
    mutationFn: () => api.connectProductFeed(chosen, username.trim()),
    onSuccess: () => {
      toast.success("החנות חוברה. הסנכרון כבוי עד שמפעילים אותו.");
      setUsername("");
      setSource("");
      refresh();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <AdminSection
      title="חנויות מסונכרנות"
      description="מוצרים שמועתקים כל שעה מהאתר של עסק אל החנות שלו ב־MotorClub. תמונות חדשות עוברות את הסריקה הרגילה לפני פרסום, ומוצר שאזל באתר מוסתר וחוזר לבד."
    >
      {status.isLoading ? (
        <AdminLoading />
      ) : !status.data ? (
        <AdminEmpty>לא ניתן לטעון את החנויות המסונכרנות.</AdminEmpty>
      ) : (
        <div className="space-y-4">
          {status.data.feeds.length === 0 && <AdminEmpty>עדיין אין חנות מחוברת.</AdminEmpty>}
          {status.data.feeds.map((feed) => (
            <FeedCard key={feed.id} feed={feed} onChanged={refresh} />
          ))}

          {sources.length > 0 && (
            <AdminCard>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (username.trim() && chosen && !connect.isPending) connect.mutate();
                }}
              >
                <h2 className="text-base font-semibold">חיבור חנות</h2>
                <p className="text-xs text-muted-foreground">
                  המוצרים יופיעו בחנות של חשבון עסקי פעיל. אחרי החיבור הסנכרון כבוי, וצריך להפעיל אותו.
                </p>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="space-y-1">
                    <label htmlFor={sourceId} className="text-xs font-medium">אתר</label>
                    <select
                      id={sourceId}
                      value={chosen}
                      onChange={(e) => setSource(e.target.value)}
                      className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                    >
                      {sources.map((option) => (
                        <option key={option.key} value={option.key}>{option.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor={usernameId} className="text-xs font-medium">שם המשתמש של החשבון העסקי</label>
                    <input
                      id={usernameId}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="off"
                      dir="ltr"
                      placeholder="username"
                      className="h-9 w-56 rounded-lg border border-input bg-background px-3 text-sm"
                    />
                  </div>
                  <Button type="submit" size="sm" disabled={!username.trim() || connect.isPending}>
                    <Link2 className="me-1 h-4 w-4" aria-hidden />
                    חיבור
                  </Button>
                </div>
              </form>
            </AdminCard>
          )}
        </div>
      )}
    </AdminSection>
  );
}
