import { SITE_URL } from "@/lib/appShell";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, ChevronLeft, Flag, Mail, Pencil, Share2, Trash2, X } from "lucide-react";
import OverflowMenu from "@/components/OverflowMenu";
import { useId, useState } from "react";
import ReportDialog from "@/components/ReportDialog";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useMessagesPanelOptional } from "@/components/MessagesPanel";
import { toast } from "sonner";
import Avatar from "@/components/Avatar";
import BusinessListingBadge from "@/components/BusinessListingBadge";
import EditProductModal from "@/components/EditProductModal";
import { formatIls, productPriceLabel } from "@/components/ProductCard";
import MediaLightbox from "@/components/MediaLightbox";
import VehiclePlaceholder from "@/components/VehiclePlaceholder";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/contexts/AuthContext";
import { useDialog } from "@/hooks/useDialog";
import { useRequireAccount } from "@/components/GuestPrompt";
import { api, Product } from "@/lib/api";
import { getUserProfilePath } from "@/lib/businessProfile";
import { usePageTitle } from "@/lib/pageTitle";
import { withReturnTo } from "@/lib/returnTo";
import StoredImage from "@/components/StoredImage";
import { mediaUrl } from "@/lib/media";
import { pickStoredImageUrl } from "@/lib/postMedia";
import { cn, formatHandle } from "@/lib/utils";
import { categoryFields } from "@/lib/productFields";
import type { TFunction } from "i18next";

/** Labelled details for the product page, using the same per-category fields as the editor. */
function productDetails(product: Product, t: TFunction): [string, string][] {
  const fields = categoryFields(product.category).fields;
  const rows: [string, string][] = [];
  if (product.condition) rows.push([t("productEditor.conditionLabel"), t(`productEditor.condition.${product.condition}`)]);
  if (product.category === "vehicles") {
    if (product.fit_make) rows.push([t("productEditor.vehicleMake"), product.fit_make]);
    if (product.fit_model) rows.push([t("productEditor.vehicleModel"), product.fit_model]);
    if (product.fit_year_from) rows.push([t("productEditor.vehicleYear"), String(product.fit_year_from)]);
  } else {
    const from = fields.includes("yearFrom") ? product.fit_year_from : null;
    const to = fields.includes("yearTo") ? product.fit_year_to : null;
    const years = from && to ? t("productEditor.detail.yearsRange", { from, to }) : from ? t("productEditor.detail.yearsFrom", { from }) : to ? t("productEditor.detail.yearsTo", { to }) : "";
    const fits = [fields.includes("fitMake") && product.fit_make, fields.includes("fitModel") && product.fit_model, years].filter(Boolean).join(" ");
    if (fits) rows.push([t("productEditor.detail.fits"), fits]);
    if (fields.includes("brand") && product.brand) rows.push([t("productEditor.detail.brand"), product.brand]);
    if (fields.includes("sku") && product.sku) rows.push([t("productEditor.detail.sku"), product.sku]);
  }
  if (product.pickup_area) rows.push([t("productEditor.pickup"), product.pickup_area]);
  if (fields.includes("ships") && product.ships) rows.push([t("productEditor.detail.shipping"), t("productEditor.detail.shipsYes")]);
  return rows;
}

interface ProductDetailModalProps {
  product: Product;
  onClose: () => void;
  onChanged?: () => void;
}

export default function ProductDetailModal({ product, onClose, onChanged }: ProductDetailModalProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const requireAccount = useRequireAccount();
  const messagesPanel = useMessagesPanelOptional();
  const titleId = useId();
  const [photoOpen, setPhotoOpen] = useState(false);
  const [photoIdx, setPhotoIdx] = useState(0);
  const [editing, setEditing] = useState(false);
  const details = productDetails(product, t);
  const dialogRef = useDialog(true, onClose);
  usePageTitle(product.name);
  const [reporting, setReporting] = useState(false);
  const photos = product.image_urls ?? [];
  const isOwner = user?.id === product.business_id;
  const queryClient = useQueryClient();

  // Saved products: one list per member, also shown under "saved" in the profile.
  const { data: savedProducts = [] } = useQuery({
    queryKey: ["saved-products"],
    queryFn: () => api.getSavedProducts(),
    enabled: Boolean(user) && !isOwner,
    staleTime: 60_000,
  });
  const isSaved = savedProducts.some((item) => item.id === product.id);
  const toggleSave = useMutation({
    mutationFn: () => (isSaved ? api.unsaveProduct(product.id) : api.saveProduct(product.id)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["saved-products"] });
      toast.success(isSaved ? t("productPage.unsaved") : t("productPage.saved"));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const share = async () => {
    const url = `${SITE_URL}/shop?product=${product.id}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: product.name, url });
        return;
      } catch {
        /* cancelled */
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t("productPage.linkCopied"));
    } catch {
      toast.error(t("error"));
    }
  };

  const contactSeller = useMutation({
    mutationFn: () => api.startConversation(product.business_id),
    onSuccess: (conv) => {
      onClose();
      // A message ready to edit, with the product attached as a card. It is sent only when the member sends it.
      messagesPanel?.openMessages(conv, { draft: t("productInquiry", { name: product.name }), productId: product.id });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteProduct = useMutation({
    mutationFn: () => api.deleteProduct(product.id),
    onSuccess: () => {
      toast.success(t("businessSettings.productDeleted"));
      onChanged?.();
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <>
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full sm:max-w-lg max-h-[90vh] overflow-y-auto bg-card border border-border rounded-t-3xl sm:rounded-2xl shadow-glow outline-none"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-1 border-b border-border/50 bg-card/95 py-1.5 pe-1.5 ps-4 backdrop-blur">
          <h2 id={titleId} className="min-w-0 flex-1 truncate pe-2 text-lg font-bold">{product.name}</h2>
          <div className="flex shrink-0 items-center">
            {!isOwner && (
              <button
                type="button"
                onClick={() => requireAccount("save") && toggleSave.mutate()}
                disabled={toggleSave.isPending}
                aria-pressed={isSaved}
                aria-label={t("postActions.save")}
                className={cn("flex h-11 w-11 items-center justify-center rounded-xl hover:bg-foreground/[0.07]", isSaved ? "text-primary" : "text-muted-foreground hover:text-foreground")}
              >
                <Bookmark className={cn("h-5 w-5", isSaved && "fill-current")} aria-hidden />
              </button>
            )}
            <button
              type="button"
              onClick={() => void share()}
              aria-label={t("productPage.share")}
              className="flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"
            >
              <Share2 className="h-5 w-5" aria-hidden />
            </button>
            <OverflowMenu
              items={
                isOwner
                  ? [
                      { label: t("businessSettings.editProduct"), icon: Pencil, onSelect: () => setEditing(true) },
                      {
                        label: t("marketplaceDelete"),
                        icon: Trash2,
                        destructive: true,
                        disabled: deleteProduct.isPending,
                        onSelect: () => {
                          if (window.confirm(t("businessSettings.confirmDelete"))) deleteProduct.mutate();
                        },
                      },
                    ]
                  : [{ label: t("reports.title"), icon: Flag, onSelect: () => requireAccount("report") && setReporting(true) }]
              }
            />
            <button type="button" onClick={onClose} className="flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground" aria-label={t("close")}>
              <X className="w-5 h-5" aria-hidden />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-4">
          {photos[0] ? (
            <button type="button" className="relative block w-full" onClick={() => { setPhotoIdx(0); setPhotoOpen(true); }} aria-label={t("viewFullMedia")}>
              <StoredImage fit={product.vehicle_id ? "smart" : "cover"} sourceKey={photos[0]} preferredKey={pickStoredImageUrl(photos[0], null, "detail")} alt={product.name} className="aspect-square max-h-[60vh] w-full rounded-xl bg-white" />
            </button>
          ) : (
            <div className="relative">
              <VehiclePlaceholder className="h-56 rounded-xl" />
            </div>
          )}

          <p className="text-3xl font-black">{productPriceLabel(product, formatIls(product.price), t)}</p>

          {details.length > 0 && (
            <dl className="grid grid-cols-2 gap-2 text-sm">
              {details.map(([label, value]) => (
                <div key={label} className="rounded-xl bg-muted/30 px-3 py-2">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="font-medium"><bdi>{value}</bdi></dd>
                </div>
              ))}
            </dl>
          )}
          {product.description && (
            <p className="user-text text-sm text-muted-foreground whitespace-pre-wrap">{product.description}</p>
          )}

          {product.seller && (
            // The seller, linking to their business page (or profile): who sells this, and where to see more.
            <Link
              to={withReturnTo(getUserProfilePath(product.seller), `/shop?product=${product.id}`)}
              className="flex items-center gap-3 rounded-2xl border border-foreground/[0.1] bg-foreground/[0.04] p-3 transition-colors hover:bg-foreground/[0.08]"
              onClick={onClose}
            >
              <Avatar user={product.seller} size="md" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-bold">
                  <span className="truncate">{product.seller.full_name}</span>
                  {product.seller.account_type === "business" && <BusinessListingBadge />}
                </p>
                <p className="text-xs text-muted-foreground">
                  {product.seller.account_type === "business" ? t("productPage.toBusiness") : formatHandle(product.seller)}
                </p>
              </div>
              <ChevronLeft className="h-5 w-5 shrink-0 text-muted-foreground ltr:rotate-180" aria-hidden />
            </Link>
          )}

          {/* The main action stays on screen while the details scroll, so it is never below the fold on a phone. */}
          <div className="sticky bottom-0 -mx-4 -mb-4 space-y-2 border-t border-border/50 bg-card/95 p-4 backdrop-blur">
          {isOwner ? (
            <Button variant="outline" className="w-full gap-2" onClick={() => setEditing(true)}>
              <Pencil className="w-4 h-4" aria-hidden />
              {t("businessSettings.editProduct")}
            </Button>
          ) : (
            <>
            <Button
              className="w-full gap-2"
              onClick={() => requireAccount("contactSeller") && contactSeller.mutate()}
              disabled={contactSeller.isPending}
            >
              <Mail className="w-4 h-4" />
              {t("contactSeller")}
            </Button>
            </>
          )}
          </div>
      {reporting && <ReportDialog targetType="product" targetId={product.id} onClose={() => setReporting(false)} />}
        </div>
      </div>
    </div>
    {editing && (
      <EditProductModal
        product={product}
        open
        onClose={() => setEditing(false)}
        onUpdated={() => {
          setEditing(false);
          onChanged?.();
          onClose();
        }}
      />
    )}
    <MediaLightbox
      open={photoOpen}
      items={photos.map((url) => ({ kind: "image" as const, src: mediaUrl(pickStoredImageUrl(url, null, "detail")), alt: product.name }))}
      index={photoIdx}
      onClose={() => setPhotoOpen(false)}
      onIndexChange={setPhotoIdx}
    />
    </>
  );
}
