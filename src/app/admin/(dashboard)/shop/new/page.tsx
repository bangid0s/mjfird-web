import PageHeader from "@/components/admin/PageHeader";
import NewShopProductForm from "@/components/admin/shop/NewShopProductForm";
import { createClient } from "@/lib/supabase/server";

export default async function NewShopProductPage() {
  // Without 0058 the form would fail on save; say why up front instead.
  const supabase = await createClient();
  const { error } = await supabase.from("shop_products").select("id", { head: true, count: "exact" });

  return (
    <div>
      <PageHeader title="New product" description="Fill in the details, pick the files buyers will download, then create it." backHref="/admin/shop" backLabel="Shop" />
      {error ? (
        <p className="border border-accent/40 bg-bg-raised px-4 py-3 text-body-sm text-ink">
          The shop tables aren&apos;t in the database yet, so products can&apos;t be saved. Apply{" "}
          <code>supabase/migrations/0058_shop_digital.sql</code> in the Supabase SQL editor, then reload this page.
        </p>
      ) : (
        <NewShopProductForm />
      )}
    </div>
  );
}
