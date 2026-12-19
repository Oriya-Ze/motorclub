import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import ProductCard from "@/components/ProductCard";
import type { Product } from "@/lib/api";

/** The member's saved products, under "saved" in a profile and in a business page. */
export default function SavedProducts({ products, onOpen }: { products: Product[]; onOpen: (product: Product) => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  if (products.length === 0) return null;
  return (
    <section aria-labelledby="saved-products-title" className="space-y-2">
      <h2 id="saved-products-title" className="text-base font-black">{t("profilePage.savedProducts")}</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {products.map((product) => (
          <li key={product.id}>
            <button
              type="button"
              // A vehicle listing is the vehicle's card, so it opens the card, as in the shop.
              onClick={() => (product.vehicle_id ? navigate(`/vehicles/${product.vehicle_id}`) : onOpen(product))}
              className="h-full w-full rounded-2xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ProductCard product={product} className="h-full" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
