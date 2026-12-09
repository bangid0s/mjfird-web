export type ShopProductStatus = "draft" | "published";

export type ShopProductRow = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  cover_url: string | null;
  format_note: string;
  price: string | number;
  currency: "USD";
  kind: "digital";
  status: ShopProductStatus;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type ShopProductFileRow = {
  id: string;
  product_id: string;
  storage_path: string;
  file_name: string;
  size_bytes: number;
  sort_order: number;
  created_at: string;
};

export type ShopOrderStatus = "awaiting_payment" | "paid" | "refunded" | "cancelled";

export type ShopOrderRow = {
  id: string;
  ref: number;
  client_id: string;
  contact_email: string;
  status: ShopOrderStatus;
  total: string | number;
  currency: "USD";
  created_at: string;
  paid_at: string | null;
};

export type ShopOrderItemRow = {
  id: string;
  order_id: string;
  product_id: string;
  title: string;
  unit_price: string | number;
};
