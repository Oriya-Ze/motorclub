import type { TFunction } from "i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Ban, Flag, MessageSquare, Send, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import Avatar from "@/components/Avatar";
import BlockDialog from "@/components/BlockDialog";
import EmojiPicker, { insertEmoji } from "@/components/EmojiPicker";
import {
  MessageText,
  ProductAttachment,
  SharedPostPreview,
  SharedProductPreview,
  firstPostUrl,
  firstProductUrl,
  messageWithoutShareChrome,
  productUrl,
} from "@/components/MessageBody";
import OverflowMenu from "@/components/OverflowMenu";
import ReportDialog from "@/components/ReportDialog";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useAuth } from "@/contexts/AuthContext";
import { api, type ConversationSummary, type User } from "@/lib/api";
import { getUserProfilePath } from "@/lib/businessProfile";
import { conversationsQuery } from "@/lib/liveQueries";
import { cn, displayName, formatHandle } from "@/lib/utils";
import { dateLocale } from "@/i18n";

function dayKeyFromDate(date: Date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function dayKey(iso: string) {
  return dayKeyFromDate(new Date(iso));
}

function formatDayLabel(iso: string, language: string, t: TFunction) {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(iso) === dayKeyFromDate(today)) return t("messageToday");
  if (dayKey(iso) === dayKeyFromDate(yesterday)) return t("messageYesterday");
  return date.toLocaleDateString(dateLocale(language), {
    day: "numeric",
    month: "long",
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}
function formatTime(iso: string, locale: string) {
  return new Date(iso).toLocaleTimeString(dateLocale(locale), {
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface OpenMessagesOptions {
  /** Text placed in the message box for the member to edit and send. Never sent by itself. */
  draft?: string;
  /** A product the message is about. It is shown as a card and sent as a link to it. */
  productId?: string;
}

interface MessagesPanelContextValue {
  /**
   * Open the panel, on a conversation when one is given. Pass the conversation returned by startConversation so a new
   * conversation opens at once, before the conversation list is fetched again.
   */
  openMessages: (conversation?: string | ConversationSummary, options?: OpenMessagesOptions) => void;
  closeMessages: () => void;
}

type Draft = { conversationId: string; text: string; productId?: string };

const MessagesPanelContext = createContext<MessagesPanelContextValue | null>(null);

export function useMessagesPanel() {
  const ctx = useContext(MessagesPanelContext);
  if (!ctx) throw new Error("useMessagesPanel must be used within MessagesPanelProvider");
  return ctx;
}

export function useMessagesPanelOptional() {
  return useContext(MessagesPanelContext);
}

export function MessagesPanelProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [started, setStarted] = useState<ConversationSummary | undefined>();
  const [draft, setDraft] = useState<Draft | undefined>();

  const openMessages = useCallback(
    (conversation?: string | ConversationSummary, options?: OpenMessagesOptions) => {
      const id = typeof conversation === "string" ? conversation : conversation?.id;
      if (conversation && typeof conversation !== "string") {
        // A conversation started a moment ago is not in the cached list yet: add it, and keep it at hand in case a
        // list request that started before it existed answers afterwards.
        setStarted(conversation);
        queryClient.setQueryData<ConversationSummary[]>(conversationsQuery.queryKey, (list) =>
          list?.some((c) => c.id === conversation.id) ? list : [conversation, ...(list ?? [])],
        );
      }
      setDraft(
        id && (options?.draft || options?.productId)
          ? { conversationId: id, text: options.draft ?? "", productId: options.productId }
          : undefined,
      );
      setConversationId(id);
      setOpen(true);
    },
    [queryClient],
  );

  const closeMessages = useCallback(() => {
    setOpen(false);
    setDraft(undefined);
  }, []);

  return (
    <MessagesPanelContext.Provider value={{ openMessages, closeMessages }}>
      {children}
      {open && (
        <MessagesPanel
          conversationId={conversationId}
          started={started}
          draft={draft}
          onDraftUsed={() => setDraft(undefined)}
          onClose={closeMessages}
          onConversationChange={setConversationId}
          onConversationStarted={(conversation) => openMessages(conversation)}
        />
      )}
    </MessagesPanelContext.Provider>
  );
}

interface MessagesPanelProps {
  conversationId?: string;
  started?: ConversationSummary;
  draft?: Draft;
  onDraftUsed: () => void;
  onClose: () => void;
  onConversationChange: (id: string | undefined) => void;
  onConversationStarted: (conversation: ConversationSummary) => void;
}

function MessagesPanel({
  conversationId,
  started,
  draft,
  onDraftUsed,
  onClose,
  onConversationChange,
  onConversationStarted,
}: MessagesPanelProps) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const closeRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [message, setMessage] = useState("");
  const [attachedProduct, setAttachedProduct] = useState<string | undefined>();
  const messageInputRef = useRef<HTMLInputElement>(null);
  const [recipientQuery, setRecipientQuery] = useState("");
  const [reporting, setReporting] = useState(false);
  const [reportingMessage, setReportingMessage] = useState<string | null>(null);
  const [blocking, setBlocking] = useState(false);

  useEffect(() => {
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      openerRef.current?.focus();
    };
  }, [onClose]);

  const { data: conversations = [], isLoading } = useQuery({ ...conversationsQuery, refetchInterval: 10000 });

  const activeConversation =
    conversations.find((c) => c.id === conversationId) ?? (started?.id === conversationId ? started : undefined);

  // Each conversation starts with an empty box, or with the draft meant for it. Text typed to one person never
  // carries over to another.
  useEffect(() => {
    if (draft && draft.conversationId === conversationId) {
      setMessage(draft.text);
      setAttachedProduct(draft.productId);
      onDraftUsed();
      requestAnimationFrame(() => messageInputRef.current?.focus());
    } else {
      setMessage("");
      setAttachedProduct(undefined);
    }
    // Only when the open conversation changes: the draft is used once.
  }, [conversationId]);

  const { data: messages = [], isLoading: messagesLoading } = useQuery({
    queryKey: ["messages", conversationId],
    queryFn: () => api.getConversationMessages(conversationId!),
    enabled: Boolean(conversationId),
    refetchInterval: conversationId ? 5000 : false,
  });

  const sendMessage = useMutation({
    mutationFn: (content: string) => api.sendDirectMessage(conversationId!, content),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["messages", conversationId] });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      setMessage("");
      setAttachedProduct(undefined);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const recipientSearch = recipientQuery.trim();
  const { data: recipientResults = [], isFetching: recipientsLoading } = useQuery({
    queryKey: ["user-search", recipientSearch],
    queryFn: () => api.searchUsers(recipientSearch),
    enabled: recipientSearch.length >= 1,
  });

  const showChat = Boolean(conversationId && activeConversation);

  return (
    <>
      <div className="fixed inset-0 z-[90] bg-black/40 backdrop-blur-[2px]" onClick={onClose} aria-hidden />

      <aside
        className={cn(
          "fixed inset-y-0 start-0 z-[100] w-full max-w-sm min-w-0 overflow-x-hidden messages-panel-enter",
          "bg-card border-e border-border/60 shadow-2xl flex flex-col"
        )}
        role="dialog"
        aria-modal="true"
        aria-label={t("messages")}
      >
        <div className="flex items-center justify-between gap-2 p-4 border-b border-border/50 shrink-0">
          {showChat ? (
            <button
              type="button"
              onClick={() => onConversationChange(undefined)}
              className="p-2 -m-2 rounded-lg hover:bg-muted/50 text-muted-foreground"
              aria-label={t("back")}
            >
              <ArrowRight className="w-5 h-5" />
            </button>
          ) : (
            <h2 className="font-display text-xl tracking-wide">{t("messages")}</h2>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-muted/50 text-muted-foreground"
            aria-label={t("close")}
            ref={closeRef}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {showChat ? (
          <>
            <div className="p-4 border-b border-border/50 flex items-center gap-3 shrink-0">
              <Link
                to={getUserProfilePath(activeConversation!.other_user)}
                onClick={onClose}
                className="flex flex-1 items-center gap-3 hover:opacity-80 min-w-0"
              >
                <Avatar user={activeConversation!.other_user} size="sm" />
                <div className="min-w-0">
                  <p className="font-semibold truncate">{activeConversation!.other_user.full_name}</p>
                  <p className="text-xs text-muted-foreground truncate">{formatHandle(activeConversation!.other_user)}</p>
                </div>
              </Link>
              <OverflowMenu
                className="-me-2 shrink-0"
                items={[
                  { label: t("reports.title"), icon: Flag, onSelect: () => setReporting(true) },
                  { label: t("blocks.action"), icon: Ban, onSelect: () => setBlocking(true), destructive: true },
                ]}
              />
            </div>

            <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 space-y-3 min-h-0 min-w-0">
              {messagesLoading ? (
                <p className="text-sm text-muted-foreground text-center py-8">{t("messagesLoading")}</p>
              ) : messages.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">{t("noMessages")}</p>
              ) : (
                messages.map((msg, index) => {
                  const isMine = msg.sender_id === user?.id;
                  const showDay = index === 0 || dayKey(msg.created_at) !== dayKey(messages[index - 1].created_at);
                  const raw = msg.content ?? "";
                  const previewHref = firstPostUrl(raw);
                  const productHref = firstProductUrl(raw);
                  const text = previewHref || productHref ? messageWithoutShareChrome(raw) : raw;
                  return (
                    <div key={msg.id} className="min-w-0">
                      {showDay && (
                        <p className="text-center text-xs text-muted-foreground py-2">{formatDayLabel(msg.created_at, i18n.language, t)}</p>
                      )}
                      <div className={cn("flex min-w-0", isMine ? "justify-end" : "justify-start")}>
                        <div className="flex w-[min(100%,20rem)] max-w-full min-w-0 flex-col gap-1.5">
                          {text ? (
                            <div
                              className={cn(
                                "rounded-2xl px-4 py-2 text-sm overflow-hidden",
                                isMine ? "bg-primary text-primary-foreground" : "bg-muted"
                              )}
                            >
                              <MessageText content={text} mine={isMine} />
                            </div>
                          ) : null}
                          {previewHref ? <SharedPostPreview href={previewHref} onOpen={onClose} /> : null}
                          {productHref ? (
                            <div className={cn("flex", isMine ? "justify-end" : "justify-start")}>
                              <SharedProductPreview href={productHref} onOpen={onClose} />
                            </div>
                          ) : null}
                          <div className={cn("mt-1 flex items-center gap-1 px-1 text-xs text-muted-foreground", isMine && "justify-end")}>
                            <span>{formatTime(msg.created_at, i18n.language)}</span>
                            {!isMine && (
                              <button
                                type="button"
                                className="-my-2 px-2 py-2 font-medium hover:text-foreground focus-visible:outline-none focus-visible:underline"
                                aria-label={t("reports.message")}
                                onClick={() => setReportingMessage(msg.id)}
                              >
                                {t("reports.title")}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {attachedProduct ? (
              <div className="px-4 pt-3 border-t border-border/50 shrink-0">
                <ProductAttachment productId={attachedProduct} onRemove={() => setAttachedProduct(undefined)} />
              </div>
            ) : null}
            <form
              className={cn("p-4 flex gap-2 shrink-0", !attachedProduct && "border-t border-border/50")}
              onSubmit={(e) => {
                e.preventDefault();
                const text = message.trim();
                if ((!text && !attachedProduct) || sendMessage.isPending) return;
                // The product goes as a link on its own line; it is shown to both sides as a card.
                const link = attachedProduct ? productUrl(attachedProduct) : "";
                sendMessage.mutate([text, link].filter(Boolean).join("\n"));
              }}
            >
              <Input
                ref={messageInputRef}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={t("typeMessage")}
                className="h-10"
              />
              <EmojiPicker onPick={(emoji) => insertEmoji(messageInputRef.current, message, emoji, setMessage)} />
              <Button type="submit" size="icon" disabled={(!message.trim() && !attachedProduct) || sendMessage.isPending} aria-label={t("sendMessage")}>
                <Send className="w-4 h-4" />
              </Button>
            </form>
          </>
        ) : (
          <>
            <div className="p-3 border-b border-border/40 shrink-0">
              <Input
                value={recipientQuery}
                onChange={(e) => setRecipientQuery(e.target.value)}
                placeholder={t("searchUsers")}
                className="h-10"
                aria-label={t("searchUsers")}
              />
            </div>

            <div className="flex-1 overflow-y-auto overflow-x-hidden min-h-0 min-w-0">
              {isLoading ? (
                <p className="text-sm text-muted-foreground text-center py-8">{t("messagesLoading")}</p>
              ) : (
                <InboxResults
                  query={recipientSearch}
                  conversations={conversations}
                  users={recipientResults.filter((person) => person.id !== user?.id)}
                  usersLoading={recipientsLoading}
                  onOpenConversation={onConversationChange}
                  onStart={async (userId) => {
                    if (userId === user?.id) return;
                    try {
                      const conv = await api.startConversation(userId);
                      onConversationStarted(conv);
                      queryClient.invalidateQueries({ queryKey: ["conversations"] });
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : t("error"));
                    }
                  }}
                />
              )}
            </div>
          </>
        )}
      </aside>
      {reporting && activeConversation && (
        <ReportDialog targetType="profile" targetId={activeConversation.other_user.id} onClose={() => setReporting(false)} />
      )}
      {reportingMessage && <ReportDialog targetType="message" targetId={reportingMessage} onClose={() => setReportingMessage(null)} />}
      {blocking && activeConversation && (
        <BlockDialog
          member={activeConversation.other_user}
          onClose={() => setBlocking(false)}
          onBlocked={() => onConversationChange(undefined)}
        />
      )}
    </>
  );
}

function InboxResults({
  query,
  conversations,
  users,
  usersLoading,
  onOpenConversation,
  onStart,
}: {
  query: string;
  conversations: ConversationSummary[];
  users: User[];
  usersLoading: boolean;
  onOpenConversation: (id: string) => void;
  onStart: (userId: string) => void;
}) {
  const { t } = useTranslation();
  const needle = query.toLowerCase();
  const matchedConversations = needle
    ? conversations.filter((conv) =>
        `${conv.other_user.full_name} ${conv.other_user.username ?? ""}`.toLowerCase().includes(needle),
      )
    : conversations;
  const conversationUserIds = new Set(matchedConversations.map((conv) => conv.other_user.id));
  const newUsers = needle ? users.filter((person) => !conversationUserIds.has(person.id)) : [];

  if (!needle && matchedConversations.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-16 px-4 text-muted-foreground">
        <MessageSquare className="w-10 h-10 opacity-40" />
        <p className="text-sm text-center">{t("noConversations")}</p>
        <p className="text-xs text-center">{t("searchUsersHint")}</p>
      </div>
    );
  }

  return (
    <div>
      <p className="px-4 pt-3 pb-1 text-xs font-medium text-muted-foreground">{t("messageSearchConversations")}</p>
      {matchedConversations.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">{t("noConversations")}</p>
      ) : (
        matchedConversations.map((conv) => (
          <button
            key={conv.id}
            type="button"
            onClick={() => onOpenConversation(conv.id)}
            className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/50 transition-colors border-b border-border/30 text-start"
          >
            <Avatar user={conv.other_user} size="md" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium truncate">{conv.other_user.full_name}</p>
                {conv.unread_count > 0 && (
                  <span className="text-xs bg-primary text-white rounded-full px-1.5 py-0.5 min-w-[1.25rem] text-center shrink-0">
                    {conv.unread_count}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground truncate break-all">{conv.last_message || formatHandle(conv.other_user)}</p>
            </div>
          </button>
        ))
      )}
      {needle ? (
        <>
          <p className="px-4 pt-3 pb-1 text-xs font-medium text-muted-foreground">{t("messageSearchUsers")}</p>
          {usersLoading ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">{t("messagesLoading")}</p>
          ) : newUsers.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">{t("noSearchResults")}</p>
          ) : (
            newUsers.map((person) => (
              <button
                key={person.id}
                type="button"
                onClick={() => onStart(person.id)}
                className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/50 transition-colors border-b border-border/30 text-start"
              >
                <Avatar user={person} size="md" />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{displayName(person)}</p>
                  <p className="text-xs text-muted-foreground truncate">{formatHandle(person)}</p>
                </div>
              </button>
            ))
          )}
        </>
      ) : null}
    </div>
  );
}