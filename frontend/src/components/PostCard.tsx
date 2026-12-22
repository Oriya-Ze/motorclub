import type { TFunction } from "i18next";
import { memo, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Ban, Bookmark, Flag, Heart, MapPin, MessageCircle, MoreHorizontal, Share2, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import Avatar from "@/components/Avatar";
import BlockDialog from "@/components/BlockDialog";
import EmojiPicker, { insertEmoji } from "@/components/EmojiPicker";
import MentionInput from "@/components/MentionInput";
import PostMediaCarousel from "@/components/PostMediaCarousel";
import PostShareSheet from "@/components/PostShareSheet";
import VehicleBadge from "@/components/VehicleBadge";
import VerifiedBadge from "@/components/VerifiedBadge";
import ReportDialog from "@/components/ReportDialog";
import { api, Comment, Post } from "@/lib/api";

const HASHTAG_PATTERN = /#([\p{L}\p{N}_]+)/gu;

/** Post text with each #tag as a link, so the tags do not have to be repeated below the text. */
function PostText({ text, className }: { text: string; className?: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(HASHTAG_PATTERN)) {
    const start = match.index ?? 0;
    if (start > last) parts.push(text.slice(last, start));
    const tag = match[1].toLowerCase();
    parts.push(
      <Link key={`${start}-${tag}`} to={`/explore?tag=${encodeURIComponent(tag)}`} className="text-primary hover:underline">
        {match[0]}
      </Link>,
    );
    last = start + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <p className={className}>{parts}</p>;
}

const COMMENT_TOKEN_PATTERN = /#([\p{L}\p{N}_]+)|(?<![\w@])@([A-Za-z][A-Za-z0-9_.]{2,29})/gu;

/** Comment text with #tags and @mentions as links. Only names the server confirmed as mentions become links. */
function CommentText({ comment, returnTo }: { comment: Comment; returnTo: string }) {
  const mentioned = new Map((comment.mentions ?? []).map((person) => [person.username.toLowerCase(), person]));
  const text = comment.content;
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(COMMENT_TOKEN_PATTERN)) {
    const start = match.index ?? 0;
    let node: ReactNode = null;
    let length = match[0].length;
    if (match[1]) {
      const tag = match[1].toLowerCase();
      node = (
        <Link key={`${start}-t`} to={`/explore?tag=${encodeURIComponent(tag)}`} className="text-primary hover:underline">
          {match[0]}
        </Link>
      );
    } else {
      const name = match[2].replace(/[._]+$/, "");
      const person = mentioned.get(name.toLowerCase());
      if (person) {
        length = name.length + 1;
        node = (
          <Link key={`${start}-m`} to={withReturnTo(getUserProfilePath(person), returnTo)} className="font-medium text-primary hover:underline" dir="ltr">
            @{name}
          </Link>
        );
      }
    }
    if (!node) continue;
    if (start > last) parts.push(text.slice(last, start));
    parts.push(node);
    last = start + length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <p className="user-text whitespace-pre-wrap text-sm">{parts}</p>;
}

function tagsNotInText(tags: string[] | null | undefined, text: string | null | undefined): string[] {
  const inText = new Set([...(text ?? "").matchAll(HASHTAG_PATTERN)].map((match) => match[1].toLowerCase()));
  return (tags ?? []).filter((tag) => !inText.has(tag.toLowerCase()));
}

function ownerModerationText(post: Post, t: TFunction): string {
  if (post.moderation_status === "removed") return t("composer.moderation.removedBody");
  if (post.moderation_status === "needs_review") return t("composer.moderation.reviewBody");
  if (post.moderation_status === "error") return t("composer.moderation.errorBody");
  const blocks = (post.moderation_blocks || []).filter((block) => block.decision === "rejected");
  if (!blocks.length) return t("composer.moderation.blockedGeneric");
  return blocks.map((block) => {
    const index = (post.image_urls || []).findIndex((key) => key === block.storage_key);
    const code = block.reason_code;
    const known = code === "explicit_nudity" || code === "violence" || code === "graphic_violence" || code === "hate_symbols" || code === "animation" || code === "removed_by_moderator";
    return t("composer.moderation.blockedBody", {
      index: index >= 0 ? index + 1 : "?",
      reason: t(`composer.moderation.reason.${known ? code : "generic"}`),
    });
  }).join(" ");
}
import { getUserProfilePath } from "@/lib/businessProfile";
import { withReturnTo } from "@/lib/returnTo";
import { postHasMedia, postMediaFromPost } from "@/lib/postMedia";
import { cn, displayName, formatHandle, formatRelativeTime } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/contexts/AuthContext";
import { useRequireAccount } from "@/components/GuestPrompt";

interface PostCardProps {
  post: Post;
  onDeleted?: () => void;
  variant?: "feed" | "detail";
  /** On the post page: a comment to bring into view and mark (from a comment notification). */
  focusCommentId?: string | null;
}

function PostCard({ post, onDeleted, variant = "feed", focusCommentId }: PostCardProps) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const authorPath = withReturnTo(getUserProfilePath(post.author), `${location.pathname}${location.search}`);
  const queryClient = useQueryClient();
  const isDetail = variant === "detail";
  const isFeed = !isDetail;
  const unpublished = Boolean(post.moderation_status && post.moderation_status !== "published");
  const [showComments, setShowComments] = useState(isDetail);
  const [comment, setComment] = useState("");
  /** The top-level comment being answered. Replies go one level deep only. */
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const commentInputRef = useRef<HTMLInputElement>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [showShare, setShowShare] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportingComment, setReportingComment] = useState<string | null>(null);
  const [blocking, setBlocking] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const isAuthor = user?.id === post.user_id;
  const requireAccount = useRequireAccount();
  const postUrl = `/posts/${post.id}`;

  const stopClick = (e: MouseEvent) => e.stopPropagation();

  const clickTimer = useRef<number | null>(null);
  const [fullScreenSignal, setFullScreenSignal] = useState(0);
  const [heartBurst, setHeartBurst] = useState(0);
  const [liked, setLiked] = useState(Boolean(post.is_liked));

  useEffect(() => {
    setLiked(Boolean(post.is_liked));
  }, [post.is_liked]);

  const openFullScreen = () => setFullScreenSignal((value) => value + 1);

  const onPostClick = (e: MouseEvent) => {
    if (!isFeed) return;
    const target = e.target as HTMLElement;
    if (target.closest("a, button, input, textarea")) return;
    if (clickTimer.current) {
      window.clearTimeout(clickTimer.current);
      clickTimer.current = null;
      if (!requireAccount("like")) return;
      setLiked(true);
      setHeartBurst((value) => value + 1);
      if (!post.is_liked) likePost.mutate();
      return;
    }
    clickTimer.current = window.setTimeout(() => {
      clickTimer.current = null;
      if (hasMedia) openFullScreen();
      else navigate(postUrl);
    }, 280);
  };

  useEffect(() => () => {
    if (clickTimer.current) window.clearTimeout(clickTimer.current);
  }, []);

  // Once the comments are in, scroll to the one the notification was about and mark it for a few seconds.
  useEffect(() => {
    if (!focusCommentId || loadingComments || !comments.some((c) => c.id === focusCommentId)) return;
    const el = document.getElementById(`comment-${focusCommentId}`);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    setHighlighted(focusCommentId);
    const timer = window.setTimeout(() => setHighlighted(null), 4000);
    return () => window.clearTimeout(timer);
  }, [focusCommentId, loadingComments, comments]);

  useEffect(() => {
    if (!isDetail) return;
    setShowComments(true);
    setLoadingComments(true);
    api.getComments(post.id)
      .then(setComments)
      .finally(() => setLoadingComments(false));
  }, [isDetail, post.id]);

  useEffect(() => {
    if (!showMenu) return;
    const close = (e: globalThis.MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setShowMenu(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [showMenu]);

  const likePost = useMutation({
    mutationFn: () => api.toggleLike(post.id),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ["posts"] });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["posts"] });
      queryClient.invalidateQueries({ queryKey: ["post", post.id] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const savePost = useMutation({
    mutationFn: () => api.toggleSave(post.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["posts"] });
      queryClient.invalidateQueries({ queryKey: ["saved-posts"] });
      queryClient.invalidateQueries({ queryKey: ["post", post.id] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deletePost = useMutation({
    mutationFn: () => api.deletePost(post.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["posts"] });
      queryClient.removeQueries({ queryKey: ["post", post.id] });
      toast.success(t("postDeleted"));
      onDeleted?.();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const loadComments = async () => {
    if (showComments) {
      setShowComments(false);
      return;
    }
    setLoadingComments(true);
    try {
      const data = await api.getComments(post.id);
      setComments(data);
      setShowComments(true);
    } finally {
      setLoadingComments(false);
    }
  };

  const commentReturnTo = `${location.pathname}${location.search}`;

  const startReply = (target: Comment) => {
    if (!requireAccount("comment")) return;
    setReplyTo(target);
    // Answering someone else: start the text with their name, so they are tagged.
    if (target.user_id !== user?.id && target.author.username) {
      const handle = `@${target.author.username} `;
      setComment((current) => (current.trim() ? current : handle));
    }
    requestAnimationFrame(() => {
      const input = commentInputRef.current;
      input?.focus();
      input?.setSelectionRange(input.value.length, input.value.length);
    });
  };

  const renderComment = (c: Comment) => (
    <div
      key={c.id}
      id={`comment-${c.id}`}
      className={cn(
        "flex gap-2 rounded-xl transition-shadow duration-700",
        highlighted === c.id && "ring-2 ring-primary/70 ring-offset-2 ring-offset-background",
      )}
      aria-current={focusCommentId === c.id ? "true" : undefined}
    >
      <Link to={withReturnTo(getUserProfilePath(c.author), commentReturnTo)} className="shrink-0 self-start rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-hidden tabIndex={-1}>
        <Avatar user={c.author} size="xs" />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="bg-muted/50 rounded-xl px-3 py-2">
          <Link to={withReturnTo(getUserProfilePath(c.author), commentReturnTo)} className="text-xs font-medium hover:underline focus-visible:outline-none focus-visible:underline">
            {c.author.full_name}
          </Link>
          <CommentText comment={c} returnTo={commentReturnTo} />
        </div>
        {(!c.parent_id || c.user_id !== user?.id) && (
          <div className="mt-0.5 flex">
            {!c.parent_id && (
              <button
                type="button"
                className="px-3 py-1 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:underline"
                onClick={() => startReply(c)}
              >
                {t("comments.reply")}
              </button>
            )}
            {c.user_id !== user?.id && (
              <button
                type="button"
                className="px-3 py-1 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:underline"
                aria-label={t("reports.commentBy", { name: displayName(c.author) })}
                onClick={() => {
                  if (requireAccount("report")) setReportingComment(c.id);
                }}
              >
                {t("reports.title")}
              </button>
            )}
          </div>
        )}
      </div>
      {(c.user_id === user?.id || isAuthor) && (
        <button
          type="button"
          className="self-start mt-1 inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={t("deleteComment")}
          onClick={async () => {
            if (!window.confirm(t("confirmDeleteComment"))) return;
            try {
              await api.deleteComment(post.id, c.id);
              // Deleting a comment removes its replies too.
              setComments((prev) => prev.filter((item) => item.id !== c.id && item.parent_id !== c.id));
              if (replyTo?.id === c.id) setReplyTo(null);
              queryClient.invalidateQueries({ queryKey: ["posts"] });
              queryClient.invalidateQueries({ queryKey: ["post", post.id] });
              toast.success(t("commentDeleted"));
            } catch (err) {
              toast.error(err instanceof Error ? err.message : t("commentDeleteFailed"));
            }
          }}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
      )}
    </div>
  );

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!comment.trim()) return;
    try {
      await api.createComment(post.id, comment.trim(), replyTo?.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("commentFailed"));
      return;
    }
    setComment("");
    setReplyTo(null);
    const data = await api.getComments(post.id);
    setComments(data);
    queryClient.invalidateQueries({ queryKey: ["posts"] });
    queryClient.invalidateQueries({ queryKey: ["post", post.id] });
  };

  const mediaItems = postMediaFromPost(post);
  const hasMedia = postHasMedia(post);

  return (
    <>
      <article
        className={cn(
          "feed-post",
          isDetail ? "feed-post--detail" : "feed-post--feed feed-post--clickable",
        )}
        onClick={isFeed ? onPostClick : undefined}
        onKeyDown={
          isFeed
            ? (e) => {
                // Only the card itself: a key typed in its comment field or pressed on one of its buttons is theirs.
                if (e.target !== e.currentTarget) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  if (hasMedia) openFullScreen();
                  else navigate(postUrl);
                }
              }
            : undefined
        }
        role={isFeed ? "link" : undefined}
        tabIndex={isFeed ? 0 : undefined}
        aria-label={isFeed ? t("viewPost") : undefined}
      >
        <div className="flex items-center gap-3 px-4 py-3">
          <Link to={authorPath} onClick={stopClick}>
            <Avatar user={post.author} size="md" />
          </Link>
          <div className="flex-1 min-w-0">
            <Link
              to={authorPath}
              onClick={stopClick}
              className="font-semibold hover:text-primary transition-colors inline-flex items-center gap-1"
            >
              {displayName(post.author)}
              {post.author.is_verified && <VerifiedBadge />}
            </Link>
            <p className="text-xs text-muted-foreground">{formatHandle(post.author)}</p>
            <p className="text-xs text-muted-foreground">{formatRelativeTime(post.created_at, i18n.language)}</p>
            {post.location && (
              <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                <MapPin className="w-3 h-3 shrink-0" /> {post.location}
              </p>
            )}
            {post.vehicle_id && (
              <span onClick={stopClick} className="inline-block">
                <VehicleBadge
                  label={t("linkedVehicle")}
                  vehicleId={post.vehicle_id}
                  className="mt-1.5"
                />
              </span>
            )}
          </div>
          {/* Reporting and deleting live in one "⋯" menu, so the post header stays quiet. */}
          <div className="relative -me-2" ref={menuRef} onClick={stopClick}>
            <button
              type="button"
              onClick={() => setShowMenu((v) => !v)}
              className="flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/50"
              aria-label={t("postOptions")}
              aria-haspopup="menu"
              aria-expanded={showMenu}
            >
              <MoreHorizontal className="w-5 h-5" aria-hidden />
            </button>
            {showMenu && (
              <div role="menu" className="absolute end-0 top-full mt-1 z-20 min-w-[170px] glass-card !bg-card/95 rounded-xl py-1">
                {isAuthor ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-destructive hover:bg-muted/50"
                    onClick={() => {
                      setShowMenu(false);
                      if (window.confirm(t("confirmDeletePost"))) deletePost.mutate();
                    }}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden />
                    {t("deletePost")}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="w-full flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-muted/50"
                      onClick={() => {
                        setShowMenu(false);
                        if (requireAccount("report")) setReporting(true);
                      }}
                    >
                      <Flag className="w-4 h-4" aria-hidden />
                      {t("reports.title")}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="w-full flex items-center gap-2 px-4 py-2.5 text-start text-sm text-destructive hover:bg-muted/50"
                      onClick={() => {
                        setShowMenu(false);
                        if (requireAccount("block")) setBlocking(true);
                      }}
                    >
                      <Ban className="w-4 h-4 shrink-0" aria-hidden />
                      <span className="max-w-[14rem] truncate">{t("blocks.actionName", { name: displayName(post.author) })}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {unpublished && (
          <p className="mx-4 mb-3 rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm" role="status">
            {ownerModerationText(post, t)}
          </p>
        )}

        <div className={cn("relative", post.vehicle_id && hasMedia && !unpublished && "ring-2 ring-[#F5D033]/50 ring-inset")}>
          {!unpublished && hasMedia ? (
            <PostMediaCarousel items={mediaItems} mode={isDetail ? "detail" : "feed"} openSignal={fullScreenSignal} />
          ) : !unpublished && post.content ? (
            <div className="px-4 pb-2 min-h-[60px]">
              <PostText text={post.content} className="user-text whitespace-pre-wrap" />
            </div>
          ) : null}
          {heartBurst > 0 && (
            <div key={heartBurst} className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center" aria-hidden>
              <Heart className="like-burst h-24 w-24 fill-white text-white drop-shadow-[0_8px_24px_rgba(0,0,0,0.45)]" />
            </div>
          )}
        </div>

        {hasMedia && post.content && (
          <div className="px-4 pt-3" onClick={stopClick}>
            <PostText text={post.content} className="user-text whitespace-pre-wrap text-sm" />
          </div>
        )}

        {tagsNotInText(post.hashtags, post.content).length > 0 && (
          <div className="px-4 pt-2 flex flex-wrap gap-2" onClick={stopClick}>
            {tagsNotInText(post.hashtags, post.content).map((tag) => (
              <Link key={tag} to={`/explore?tag=${tag}`} className="text-sm text-primary hover:underline">
                #{tag}
              </Link>
            ))}
          </div>
        )}

        {/* Each action has a 44px target and a spoken name with its count; the icons stay small. */}
        <div className="flex items-center gap-1 px-2 py-1" onClick={stopClick}>
          <button
            type="button"
            onClick={() => requireAccount("like") && likePost.mutate()}
            aria-pressed={Boolean(liked || post.is_liked)}
            aria-label={t("postActions.like", { count: post.likes_count + (liked && !post.is_liked ? 1 : 0) })}
            className={cn("flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl px-2 text-sm transition-colors hover:bg-muted/40", (liked || post.is_liked) ? "text-primary" : "text-muted-foreground hover:text-foreground")}
          >
            <Heart className={cn("w-5 h-5", (liked || post.is_liked) && "fill-current")} aria-hidden />
            <span aria-hidden>{post.likes_count + (liked && !post.is_liked ? 1 : 0)}</span>
          </button>
          <button
            type="button"
            onClick={loadComments}
            aria-expanded={showComments}
            aria-label={t("postActions.comments", { count: post.comments_count })}
            className="flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl px-2 text-sm text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors"
          >
            <MessageCircle className="w-5 h-5" aria-hidden />
            <span aria-hidden>{post.comments_count}</span>
          </button>
          <button
            type="button"
            onClick={() => requireAccount("save") && savePost.mutate()}
            aria-pressed={Boolean(post.is_saved)}
            aria-label={t("postActions.save")}
            className={cn("ms-auto flex h-11 w-11 items-center justify-center rounded-xl transition-colors hover:bg-muted/40", post.is_saved ? "text-primary" : "text-muted-foreground hover:text-foreground")}
          >
            <Bookmark className={cn("w-5 h-5", post.is_saved && "fill-current")} aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => setShowShare(true)}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/40"
            aria-label={t("sharePost")}
          >
            <Share2 className="w-5 h-5" aria-hidden />
          </button>
        </div>

        {showComments && (
          <div className="px-4 pb-4 space-y-3 border-t border-border/40 pt-3" onClick={stopClick}>
            {loadingComments ? (
              <p className="text-sm text-muted-foreground">...</p>
            ) : comments.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noComments")}</p>
            ) : (
              comments
                .filter((c) => !c.parent_id)
                .map((c) => (
                  <div key={c.id} className="space-y-2">
                    {renderComment(c)}
                    {comments.some((r) => r.parent_id === c.id) && (
                      <div className="ms-8 space-y-2 border-s border-border/50 ps-2">
                        {comments.filter((r) => r.parent_id === c.id).map((r) => renderComment(r))}
                      </div>
                    )}
                  </div>
                ))
            )}
            {!user ? (
              // A visitor sees the comment box; tapping it asks them to join instead of opening the keyboard.
              <button
                type="button"
                onClick={() => requireAccount("comment")}
                className="flex h-11 w-full items-center rounded-xl border border-input bg-background/50 px-3 text-start text-sm text-muted-foreground"
              >
                {t("writeComment")}
              </button>
            ) : (
            <form onSubmit={submitComment} className="space-y-1.5">
              {replyTo && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span>{t("comments.replyingTo", { name: displayName(replyTo.author) })}</span>
                  <button
                    type="button"
                    className="inline-flex min-h-6 min-w-6 items-center justify-center rounded-md hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={t("comments.cancelReply")}
                    onClick={() => setReplyTo(null)}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </div>
              )}
              <div className="flex gap-2">
              <MentionInput ref={commentInputRef} value={comment} onChange={setComment} placeholder={replyTo ? t("comments.writeReply") : t("writeComment")} className="h-11 text-sm" />
              <EmojiPicker onPick={(emoji) => insertEmoji(commentInputRef.current, comment, emoji, setComment)} />
              <Button type="submit" size="sm" className="h-11" disabled={!comment.trim()}>{t("publish")}</Button>
              </div>
            </form>
            )}
          </div>
        )}
      </article>

      <PostShareSheet post={post} open={showShare} onClose={() => setShowShare(false)} />
      {reporting && <ReportDialog targetType="post" targetId={post.id} onClose={() => setReporting(false)} />}
      {reportingComment && <ReportDialog targetType="comment" targetId={reportingComment} onClose={() => setReportingComment(null)} />}
      {blocking && (
        // On the post's own page there is nothing left to show, so it closes like a deleted post.
        <BlockDialog member={post.author} onClose={() => setBlocking(false)} onBlocked={variant === "detail" ? onDeleted : undefined} />
      )}
    </>
  );
}

export default memo(PostCard);
