import PageHeader from "@/components/admin/PageHeader";
import ShopProductForm from "@/components/admin/shop/ShopProductForm";
import { createShopProduct } from "@/lib/admin/shop-actions";

export default function NewShopProductPage() {
  return (
    <div>
      <PageHeader title="New product" description="Save it first, then upload the files buyers will download." backHref="/admin/shop" backLabel="Shop" />
      <ShopProductForm action={createShopProduct} />
    </div>
  );
}
