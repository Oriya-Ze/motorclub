import { useQuery } from "@tanstack/react-query";
import { Bell, Mail } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useMessagesPanel } from "@/components/MessagesPanel";
import { conversationsQuery, unreadCountQuery } from "@/lib/liveQueries";

export default function MobileHeaderActions() {
  const { t } = useTranslation();
  const { openMessages } = useMessagesPanel();

  const { data: unread } = useQuery(unreadCountQuery);
  const { data: conversations = [] } = useQuery(conversationsQuery);

  const messagesUnread = conversations.reduce((sum, c) => sum + (c.unread_count || 0), 0);

  return (
    <div className="flex items-center gap-0.5 md:hidden">
      <button
        type="button"
        onClick={() => openMessages()}
        className="relative p-2.5 rounded-xl hover:bg-muted/50 text-foreground"
        aria-label={t("messages")}
      >
        <Mail className="w-5 h-5" aria-hidden />
        {messagesUnread > 0 && (
          <span className="absolute top-1.5 end-1.5 min-w-[1rem] h-4 px-0.5 bg-primary text-white text-xs rounded-full flex items-center justify-center">
            {messagesUnread > 9 ? "9+" : messagesUnread}
          </span>
        )}
      </button>
      <Link to="/notifications" aria-label={t("notifications.title")} className="relative p-2.5 rounded-xl hover:bg-muted/50">
        <Bell className="w-5 h-5" aria-hidden />
        {(unread?.count ?? 0) > 0 && (
          <span className="absolute top-1.5 end-1.5 min-w-[1rem] h-4 px-0.5 bg-primary text-white text-xs rounded-full flex items-center justify-center">
            {unread!.count > 9 ? "9+" : unread!.count}
          </span>
        )}
      </Link>
    </div>
  );
}
