import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calendar, MapPin, Plus, Trash2, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { dateLocale } from "@/i18n";
import { toast } from "sonner";
import CreateEventModal from "@/components/CreateEventModal";
import GeneratedCover from "@/components/GeneratedCover";
import LoadError from "@/components/LoadError";
import OverflowMenu from "@/components/OverflowMenu";
import PageHeading from "@/components/PageHeading";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { ListPageSkeleton } from "@/components/Skeleton";
import { useAuth } from "@/contexts/AuthContext";
import { useRequireAccount } from "@/components/GuestPrompt";
import { api } from "@/lib/api";
import { eventHasEnded } from "@/lib/formatLabels";

function formatEventWhen(start: string, end: string | null | undefined, language: string, nextDayLabel: string) {
  const locale = dateLocale(language);
  const startDate = new Date(start);
  const datePart = startDate.toLocaleDateString(locale, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const startTime = startDate.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (!end) return `${datePart}, ${startTime}`;
  const endDate = new Date(end);
  const endTime = endDate.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const overnight =
    endDate.toDateString() !== startDate.toDateString() ? ` ${nextDayLabel}` : "";
  return `${datePart}, ${startTime}–${endTime}${overnight}`;
}

export default function EventsPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const requireAccount = useRequireAccount();
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const isBusiness = user?.account_type === "business";
  const [searchParams, setSearchParams] = useSearchParams();

  // The "+" menu opens the event form here: /events?create=1.
  useEffect(() => {
    if (searchParams.get("create") !== "1") return;
    if (isBusiness) setShowCreate(true);
    const next = new URLSearchParams(searchParams);
    next.delete("create");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, isBusiness]);

  const { data: events = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["events"],
    queryFn: () => api.getEvents(),
  });

  const { upcoming, past } = useMemo(() => {
    const upcomingEvents: typeof events = [];
    const pastEvents: typeof events = [];
    for (const event of events) {
      if (eventHasEnded(event.event_date, event.event_end_date)) pastEvents.push(event);
      else upcomingEvents.push(event);
    }
    pastEvents.sort(
      (a, b) => new Date(b.event_end_date || b.event_date).getTime() - new Date(a.event_end_date || a.event_date).getTime(),
    );
    return { upcoming: upcomingEvents, past: pastEvents };
  }, [events]);

  const joinEvent = useMutation({
    mutationFn: (id: string) => api.joinEvent(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["events"] });
      toast.success(t("joinEvent"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const leaveEvent = useMutation({
    mutationFn: (id: string) => api.leaveEvent(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["events"] });
      toast.success(t("leftEvent"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteEvent = useMutation({
    mutationFn: (id: string) => api.deleteEvent(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["events"] });
      toast.success(t("eventDeleted"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (isLoading) return <ListPageSkeleton rows={4} />;

  const renderEvent = (event: (typeof events)[number], ended: boolean) => {
    const isCreator = user?.id === event.creator_id;
    const when = new Date(event.event_date);
    return (
      <Card key={event.id} className={cn("overflow-hidden rounded-2xl", ended && "opacity-75")}>
        {/* Events have no photo; the featured one gets a cover drawn from its name. */}
        <GeneratedCover seed={event.id} icon={Calendar} className="h-24" />
        <CardContent className="pt-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs px-2 py-1 rounded-lg bg-foreground/[0.07] font-semibold">
              {t(`eventTypes.${event.event_type as "meetup"}`)}
            </span>
            <div className="flex items-center gap-2">
              {isCreator && (
                <OverflowMenu
                  className="-my-2"
                  items={[{
                    label: t("deleteEvent"),
                    icon: Trash2,
                    destructive: true,
                    disabled: deleteEvent.isPending,
                    onSelect: () => {
                      if (window.confirm(t("confirmDeleteEvent"))) deleteEvent.mutate(event.id);
                    },
                  }]}
                />
              )}
              <span className="text-xs text-muted-foreground flex items-center gap-1">
                <Users className="w-3 h-3" />
                {t("participantsCount", { count: event.participants_count })}
                {event.max_participants && ` / ${event.max_participants}`}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="flex h-[52px] w-12 shrink-0 flex-col items-center justify-center rounded-xl border border-primary/50 bg-primary/15 leading-tight" aria-hidden>
              <b className="text-lg font-black">{when.toLocaleDateString(dateLocale(i18n.language), { day: "numeric" })}</b>
              <span className="text-xs font-semibold text-primary">{when.toLocaleDateString(dateLocale(i18n.language), { month: "short" })}</span>
            </span>
            <h3 className="font-bold text-lg leading-snug">{event.title}</h3>
          </div>
          {event.description && (
            <p className="user-text text-sm text-muted-foreground">{event.description}</p>
          )}
          <div className="flex flex-col gap-1 text-sm text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Calendar className="w-4 h-4" />
              {formatEventWhen(event.event_date, event.event_end_date, i18n.language, t("eventForm.nextDayShort"))}
            </span>
            {event.location && (
              <span className="flex items-center gap-1.5">
                <MapPin className="w-4 h-4" /> {event.location}
              </span>
            )}
          </div>
          {ended ? (
            <p className="text-sm text-muted-foreground">{t("eventEnded")}</p>
          ) : event.is_joined ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => leaveEvent.mutate(event.id)}
              disabled={leaveEvent.isPending}
            >
              {t("leaveEvent")}
            </Button>
          ) : (
            <Button className="w-full" onClick={() => requireAccount("joinEvent") && joinEvent.mutate(event.id)} disabled={joinEvent.isPending}>
              {t("joinEvent")}
            </Button>
          )}
        </CardContent>
      </Card>
    );
  };

  /** The design's list row: date tile, title, one line of details, and the join button at the end. */
  const renderRow = (event: (typeof events)[number], ended: boolean) => {
    const isCreator = user?.id === event.creator_id;
    const when = new Date(event.event_date);
    const locale = dateLocale(i18n.language);
    return (
      <li key={event.id} className={cn("glass-card flex min-w-0 items-center gap-3 rounded-2xl px-3 py-3", ended && "opacity-70")}>
        <span className="flex h-[52px] w-12 shrink-0 flex-col items-center justify-center rounded-xl border border-primary/50 bg-primary/15 leading-tight" aria-hidden>
          <b className="text-lg font-black">{when.toLocaleDateString(locale, { day: "numeric" })}</b>
          <span className="text-xs font-semibold text-primary">{when.toLocaleDateString(locale, { month: "short" })}</span>
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-extrabold">{event.title}</h3>
          <p className="truncate text-xs text-muted-foreground">
            {formatEventWhen(event.event_date, event.event_end_date, i18n.language, t("eventForm.nextDayShort"))}
            {event.location ? ` · ${event.location}` : ""}
            {" · "}
            {t("participantsCount", { count: event.participants_count })}
          </p>
        </div>
        {isCreator && (
          <OverflowMenu
            className="shrink-0"
            items={[{
              label: t("deleteEvent"),
              icon: Trash2,
              destructive: true,
              disabled: deleteEvent.isPending,
              onSelect: () => {
                if (window.confirm(t("confirmDeleteEvent"))) deleteEvent.mutate(event.id);
              },
            }]}
          />
        )}
        {!ended &&
          (event.is_joined ? (
            <Button size="sm" variant="outline" className="shrink-0" onClick={() => leaveEvent.mutate(event.id)} disabled={leaveEvent.isPending}>
              {t("leaveEvent")}
            </Button>
          ) : (
            <Button size="sm" className="shrink-0" onClick={() => requireAccount("joinEvent") && joinEvent.mutate(event.id)} disabled={joinEvent.isPending}>
              {t("joinEvent")}
            </Button>
          ))}
      </li>
    );
  };

  const [featured, ...laterEvents] = upcoming;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeading subtitle={t("eventsSubtitle")}>{t("events")}</PageHeading>
        {isBusiness && (
          <Button size="sm" className="gap-1.5 shrink-0" onClick={() => setShowCreate(true)}>
            <Plus className="w-4 h-4" />
            {t("eventForm.createButton")}
          </Button>
        )}
      </div>

      {isError && events.length === 0 ? (
        <LoadError onRetry={() => void refetch()} />
      ) : events.length === 0 ? (
        <div className="text-center py-12 space-y-4">
          <p className="text-muted-foreground">{t("noEvents")}</p>
          {isBusiness && (
            <Button variant="outline" size="sm" onClick={() => setShowCreate(true)}>
              {t("eventForm.createButton")}
            </Button>
          )}
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-base font-black">{t("upcomingEvents")}</h2>
            {upcoming.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noUpcomingEvents")}</p>
            ) : (
              <>
                {featured && renderEvent(featured, false)}
                {laterEvents.length > 0 && <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">{laterEvents.map((event) => renderRow(event, false))}</ul>}
              </>
            )}
          </section>
          {past.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-base font-black">{t("pastEvents")}</h2>
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">{past.map((event) => renderRow(event, true))}</ul>
            </section>
          )}
        </>
      )}

      <CreateEventModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={() => queryClient.invalidateQueries({ queryKey: ["events"] })}
      />
    </div>
  );
}
