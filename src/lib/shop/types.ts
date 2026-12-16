export type ShopProductStatus = "draft" | "published";

export type ShopProductKind = "digital" | "physical";

export type ShopProductRow = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  /** Product details tab. One spec per line; "Label: value" lines become a table. */
  details: string;
  /** Note tab: what to know before buying. */
  note: string;
  cover_url: string | null;
  /** Extra images shown after the cover on the product page. */
  gallery: { url: string; alt: string }[];
  format_note: string;
  price: string | number;
  currency: "USD";
  kind: ShopProductKind;
  status: ShopProductStatus;
  /** Shipping weight in grams, packaging included. 0 for digital. */
  weight_grams: number;
  /** null: not tracked / unlimited. */
  stock: number | null;
  customs_description: string;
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
  subtotal: string | number | null;
  shipping_amount: string | number;
  shipping_method_id: string | null;
  shipping_label: string;
  shipping_country: string | null;
  shipping_address: ShippingAddress | null;
  fulfillment_status: FulfillmentStatus | null;
  tracking_carrier: string;
  tracking_number: string;
  tracking_url: string;
  shipped_at: string | null;
};

export type FulfillmentStatus = "unfulfilled" | "shipped" | "delivered";

export type ShippingAddress = {
  name: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postal_code: string;
  /** ISO 3166-1 alpha-2, upper case. */
  country: string;
};

export type ShippingCarrier = "jnt" | "paxel" | "pos" | "other";

export const CARRIER_LABEL: Record<ShippingCarrier, string> = {
  jnt: "J&T Express",
  paxel: "Paxel",
  pos: "Pos Indonesia",
  other: "Other",
};

export type ShippingZoneRow = {
  id: string;
  name: string;
  countries: string[];
  is_default: boolean;
  sort_order: number;
};

export type ShippingMethodRow = {
  id: string;
  zone_id: string;
  carrier: ShippingCarrier;
  name: string;
  estimate: string;
  first_grams: number;
  first_price: string | number;
  step_grams: number;
  step_price: string | number;
  max_grams: number | null;
  tracked: boolean;
  active: boolean;
  sort_order: number;
};

/** One shipping choice for a cart, priced by the database. */
export type ShippingQuote = {
  method_id: string;
  carrier: ShippingCarrier;
  name: string;
  estimate: string;
  tracked: boolean;
  price: string;
  weight_grams: number;
};

export type ShopOrderItemRow = {
  id: string;
  order_id: string;
  product_id: string;
  title: string;
  unit_price: string | number;
  quantity: number;
  kind: ShopProductKind;
};
