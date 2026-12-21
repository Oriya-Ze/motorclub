import { SITE_URL } from "@/lib/appShell";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Avatar from "@/components/Avatar";
import { X } from "lucide-react";
import StoredImage from "@/components/StoredImage";
import { formatIls, productPriceLabel } from "@/components/ProductCard";
import { api } from "@/lib/api";
import { mediaUrl } from "@/lib/media";
import { derivedImageVariantKey, pickStoredImageUrl } from "@/lib/postMedia";

const URL_RE = /https?:\/\/[^\s]+/gi;
const SHARE_LINE = /^(ראה\/י את הפוסט של .+|check out .+post.*)$/i;

function trimUrl(raw: string) {
  return raw.replace(/[),.;!?]+$/g, "");
}

export function messageParts(content: string): Array<{ type: "text" | "link"; value: string }> {
  const parts: Array<{ type: "text" | "link"; value: string }> = [];
  let last = 0;
  for (const match of content.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    const raw = match[0];
    const href = trimUrl(raw);
    if (start > last) parts.push({ type: "text", value: content.slice(last, start) });
    parts.push({ type: "link", value: href });
    last = start + raw.length;
    if (raw.length !== href.length) parts.push({ type: "text", value: raw.slice(href.length) });
  }
  if (last < content.length) parts.push({ type: "text", value: content.slice(last) });
  return parts.length ? parts : [{ type: "text", value: content }];
}

export function postIdFromUrl(href: string): string | null {
  try {
    const url = new URL(href);
    const match = url.pathname.match(/^\/posts\/([0-9a-f-]{36})$/i);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

/** A link to one product in the shop: /marketplace?product=<id> (or the same under /explore). */
export function productIdFromUrl(href: string): string | null {
  try {
    const url = new URL(href);
    if (!/^\/(marketplace|explore)\/?$/.test(url.pathname)) return null;
    const id = url.searchParams.get("product");
    return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function productUrl(productId: string): string {
  return `${SITE_URL}/marketplace?product=${productId}`;
}

export function firstProductUrl(content: string): string | null {
  for (const part of messageParts(content)) {
    if (part.type === "link" && productIdFromUrl(part.value)) return part.value;
  }
  return null;
}

export function firstPostUrl(content: string): string | null {
  for (const part of messageParts(content)) {
    if (part.type === "link" && postIdFromUrl(part.value)) return part.value;
  }
  return null;
}

export function messageWithoutShareChrome(content: string): string {
  const postUrl = /https?:\/\/[^\s]+/gi;
  return content
    .split("\n")
    .map((line) => line.replace(postUrl, (raw) => (postIdFromUrl(trimUrl(raw)) || productIdFromUrl(trimUrl(raw)) ? "" : raw)).trim())
    .filter((line) => line && !SHARE_LINE.test(line))
    .join("\n")
    .trim();
}

export function MessageText({ content, mine }: { content: string; mine?: boolean }) {
  const linkClass = mine ? "underline break-all" : "text-primary underline break-all";
  return (
    <p className="user-text whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
      {messageParts(content).map((part, index) =>
        part.type === "link" ? (
          <a key={index} href={part.value} className={linkClass}>
            <bdi>{part.value}</bdi>
          </a>
        ) : (
          <span key={index}>{part.value}</span>
        ),
      )}
    </p>
  );
}

export function SharedPostPreview({ href, onOpen }: { href: string; onOpen?: () => void }) {
  const { t } = useTranslation();
  const postId = postIdFromUrl(href);
  const { data, isError, isLoading } = useQuery({
    queryKey: ["post", postId],
    queryFn: () => api.getPost(postId!),
    enabled: Boolean(postId),
    retry: false,
  });

  if (!postId) return null;
  if (isLoading) {
    return <div className="h-24 w-full rounded-2xl bg-muted/70 animate-pulse" aria-hidden />;
  }
  if (isError || !data) {
    return (
      <div className="w-full rounded-2xl border border-border/70 bg-card px-3 py-3 text-sm text-foreground">
        {t("messagePostUnavailable")}
      </div>
    );
  }

  const imageKey = data.image_urls?.[0]
    ? pickStoredImageUrl(data.image_urls[0], data.image_media, "detail")
    : "";
  const video = data.video_media?.find((item) => item.source_key === data.video_urls?.[0]);
  const thumb = imageKey || video?.poster_key || video?.thumb_key || "";

  return (
    <Link
      to={`/posts/${data.id}`}
      onClick={onOpen}
      className="block w-full overflow-hidden rounded-2xl border border-border/70 border-s-2 border-s-primary bg-card text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-center gap-2 px-3 pt-3">
        <Avatar user={data.author} size="xs" />
        <span className="min-w-0 text-sm font-medium truncate">{data.author.full_name}</span>
      </span>
      {data.content ? (
        <span className="user-text block px-3 pt-1.5 text-sm text-foreground/85 leading-snug line-clamp-2">{data.content}</span>
      ) : null}
      {thumb ? (
        <img src={mediaUrl(thumb)} alt="" className="mt-2 w-full max-h-64 object-contain bg-muted" />
      ) : (
        <span className="block h-2" />
      )}
    </Link>
  );
}

function useMessageProduct(productId: string | null) {
  return useQuery({
    queryKey: ["message-product", productId],
    queryFn: () => api.getProduct(productId!),
    enabled: Boolean(productId),
    retry: false,
    staleTime: 60_000,
  });
}

/** A product linked in a message, shown as its photo, name and price. The whole card opens the product. */
export function SharedProductPreview({ href, onOpen }: { href: string; onOpen?: () => void }) {
  const { t } = useTranslation();
  const productId = productIdFromUrl(href);
  const { data, isError, isLoading } = useMessageProduct(productId);

  if (!productId) return null;
  if (isLoading) {
    return <div className="aspect-square w-48 max-w-full rounded-2xl bg-muted/70 animate-pulse" aria-hidden />;
  }
  if (isError || !data) {
    return (
      <div className="w-full rounded-2xl border border-border/70 bg-card px-3 py-3 text-sm text-foreground">
        {t("messageProductUnavailable")}
      </div>
    );
  }

  const image = data.image_urls?.[0];
  return (
    <Link
      to={`/marketplace?product=${data.id}`}
      onClick={onOpen}
      className="block w-48 max-w-full overflow-hidden rounded-2xl border border-border/70 bg-card text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="relative block aspect-square bg-muted/40">
        {image ? (
          <StoredImage
            fit={data.vehicle_id ? "smart" : "cover"}
            sourceKey={image}
            preferredKey={pickStoredImageUrl(image, null, "detail")}
            alt={data.name}
            className="absolute inset-0 h-full w-full"
            loading="lazy"
          />
        ) : null}
      </span>
      <span className="block px-3 pt-2 text-sm font-medium leading-snug line-clamp-2">{data.name}</span>
      <span className="block px-3 pb-2.5 pt-0.5 text-sm font-semibold text-primary">
        {productPriceLabel(data, formatIls(data.price), t)}
      </span>
    </Link>
  );
}

/** The product a message about to be sent will link to, with a way to leave it out. */
export function ProductAttachment({ productId, onRemove }: { productId: string; onRemove: () => void }) {
  const { t } = useTranslation();
  const { data } = useMessageProduct(productId);
  const image = data?.image_urls?.[0];
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-muted/40 p-2">
      <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-muted">
        {image ? (
          <StoredImage
            fit="cover"
            sourceKey={image}
            preferredKey={derivedImageVariantKey(image, "thumb")}
            alt=""
            className="absolute inset-0 h-full w-full"
          />
        ) : null}
      </span>
      <span className="min-w-0 flex-1 text-sm">
        <span className="block truncate font-medium">{data?.name ?? "…"}</span>
        {data ? <span className="block text-xs text-primary">{productPriceLabel(data, formatIls(data.price), t)}</span> : null}
      </span>
      <button
        type="button"
        onClick={onRemove}
        className="p-2 rounded-lg text-muted-foreground hover:bg-muted/60"
        aria-label={t("messageRemoveProduct")}
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
