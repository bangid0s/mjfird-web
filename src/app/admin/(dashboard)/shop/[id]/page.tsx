import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import PageHeader from "@/components/admin/PageHeader";
import { FieldSection } from "@/components/admin/Field";
import ShopProductForm from "@/components/admin/shop/ShopProductForm";
import ShopFilesManager from "@/components/admin/shop/ShopFilesManager";
import ConfirmButton from "@/components/admin/shop/ConfirmButton";
import { deleteShopProduct, updateShopProduct } from "@/lib/admin/shop-actions";
import type { ShopProductFileRow, ShopProductRow } from "@/lib/shop/types";

export default async function EditShopProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; upload_error?: string }>;
}) {
  const { id } = await params;
  const { created, upload_error: uploadError } = await searchParams;
  const supabase = await createClient();
  const [{ data: product }, { data: files }, { count: sold }] = await Promise.all([
    supabase.from("shop_products").select("*").eq("id", id).maybeSingle(),
    supabase.from("shop_product_files").select("id, file_name, size_bytes").eq("product_id", id).order("sort_order").order("created_at"),
    supabase
      .from("shop_order_items")
      .select("id, shop_orders!inner(status)", { count: "exact", head: true })
      .eq("product_id", id)
      .eq("shop_orders.status", "paid"),
  ]);
  if (!product) notFound();
  const row = product as ShopProductRow;

  return (
    <div className="flex flex-col gap-10">
      <PageHeader
        title={row.title}
        eyebrow={`${sold ?? 0} sold`}
        backHref="/admin/shop"
        backLabel="Shop"
        action={
          row.status === "published" ? (
            <Link href={`/shop/${row.slug}`} target="_blank" className="text-body-sm font-medium text-ink-muted hover:text-ink">
              View in shop ↗
            </Link>
          ) : undefined
        }
      />

      {created ? (
        <p role="status" className="border border-accent/40 bg-bg-raised px-4 py-3 text-body-sm text-ink">
          Product saved as {row.status === "published" ? "published" : "a draft"}.
          {row.kind === "physical" ? "" : (files ?? []).length ? " Its files are below." : " Now add the files buyers will download."}
        </p>
      ) : null}
      {uploadError ? (
        <p role="alert" className="border border-error/50 px-4 py-3 text-body-sm text-error">
          The product was saved, but a file didn&apos;t upload: {uploadError.slice(0, 300)} Add it again below.
        </p>
      ) : null}

      {row.kind !== "physical" ? (
        <FieldSection title="Files" description="What the buyer downloads. Stored privately: only buyers of this product can fetch them, from their account.">
          <ShopFilesManager productId={row.id} files={(files as Pick<ShopProductFileRow, "id" | "file_name" | "size_bytes">[]) ?? []} />
        </FieldSection>
      ) : null}

      <ShopProductForm product={row} action={updateShopProduct.bind(null, row.id)} />

      <section className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-8">
        <p className="text-body-sm text-ink-muted">
          {sold ? "This product has orders, so it can't be deleted. Set it to Draft to take it off sale." : "Deleting removes the product and its files."}
        </p>
        {!sold ? (
          <ConfirmButton label="Delete product" confirmLabel="Delete for good" pendingLabel="Deleting…" action={deleteShopProduct.bind(null, row.id)} />
        ) : null}
      </section>
    </div>
  );
}
