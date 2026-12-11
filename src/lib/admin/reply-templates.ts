/*
  Quick-reply templates for the admin: ready-made messages for the moments
  that repeat on every order (request received, accepted, delivered, thank
  you + review ask, shop shipped…). Pick one, it fills the reply box with the
  client's name, order number and links already in place, tweak, send.

  Placeholders use {curly} names. Unknown or empty ones are left out cleanly
  so a template never sends a raw "{tracking}" to a client.
  Edit the wording here; everything else picks it up.
*/

import type { CommissionStatus } from "@/lib/supabase/types";

export type ReplyContext = {
  /** Client's first name, e.g. "Alex". */
  client?: string;
  /** Your name as signed on messages, e.g. "M.J Fird". */
  artist?: string;
  /** Order number, e.g. "#42" or "MJFS-1007". */
  ref?: string;
  service?: string;
  /** Current work stage, e.g. "Lineart". */
  stage?: string;
  /** Next work stage, e.g. "Colour". */
  next_stage?: string;
  /** Client's order page (where they pay, see files, leave a review). */
  order_link?: string;
  payment_link?: string;
  delivery_link?: string;
  tracking?: string;
  carrier?: string;
};

export type ReplyTemplate = {
  id: string;
  label: string;
  body: string;
};

export type TemplateGroup = "pending" | "awaiting_payment" | "in_progress" | "delivered" | "completed" | "shop_paid" | "shop_shipped" | "shop_delivered" | "shop_unpaid";

const COMMISSION_TEMPLATES: Record<Exclude<TemplateGroup, `shop_${string}`>, ReplyTemplate[]> = {
  pending: [
    {
      id: "received",
      label: "Request received",
      body: `Hi {client}! Thank you so much for your request {ref} for {service} 🙏

I've received your brief and references and I'm reviewing them now. I'll get back to you shortly with confirmation and the next steps.

Talk soon,
{artist}`,
    },
    {
      id: "need-details",
      label: "Need more details",
      body: `Hi {client}, thanks for the request {ref}!

Before I confirm, could you help me with a few details?
-
-

Once I have these I can lock in your slot right away.

{artist}`,
    },
  ],
  awaiting_payment: [
    {
      id: "accepted",
      label: "Accepted — please pay",
      body: `Hi {client}, great news — I've accepted your commission {ref} for {service}! ✨

You can complete the payment here: {payment_link}
Work starts as soon as the payment comes through, and I'll keep you updated at every stage.

Thank you for trusting me with this!
{artist}`,
    },
    {
      id: "payment-reminder",
      label: "Payment reminder",
      body: `Hi {client}, just a friendly reminder that your commission {ref} is reserved and waiting for payment.

You can pay here whenever you're ready: {payment_link}
If anything is unclear or you need a different payment option, just let me know — happy to help.

{artist}`,
    },
  ],
  in_progress: [
    {
      id: "payment-received",
      label: "Payment received — starting",
      body: `Hi {client}, payment received — thank you! 🙌

I'm starting on {ref} now, beginning with the {stage}. I'll share progress as each stage is ready.

{artist}`,
    },
    {
      id: "stage-update",
      label: "Stage update",
      body: `Hi {client}! Quick update on {ref}: the {stage} stage is ready for your check.

Let me know if everything looks good or if you'd like any adjustments before I move on to {next_stage}.

{artist}`,
    },
    {
      id: "check-in",
      label: "Waiting on feedback",
      body: `Hi {client}, just checking in on {ref} — I'm waiting for your feedback on the {stage} before moving forward.

No rush, but the sooner I hear from you, the sooner I can keep going on your piece 😊

{artist}`,
    },
  ],
  delivered: [
    {
      id: "delivered",
      label: "Delivered — thank you",
      body: `Hi {client}! Your commission {ref} is finished and delivered 🎉

You can download the final files here: {order_link}
{delivery_link}

Please take a look and let me know if anything needs a small tweak. If you're happy with it, I'll mark the order as completed.

Thank you so much for commissioning me — it was a joy working on this!
{artist}`,
    },
    {
      id: "delivered-followup",
      label: "Did you get the files?",
      body: `Hi {client}, just making sure you received the final files for {ref} and that everything looks right.

If you're happy with it, let me know and I'll close the order. If anything needs a fix, I'm here!

{artist}`,
    },
  ],
  completed: [
    {
      id: "review-ask",
      label: "Thank you + ask review",
      body: `Hi {client}, thank you again for commissioning {service}! 💛

If you enjoyed working together, would you mind leaving a short review? It really helps small artists like me get found:
{order_link}

And if you ever share the piece online, feel free to tag me — I'd love to see it out there.

{artist}`,
    },
    {
      id: "come-back",
      label: "Thanks — come back anytime",
      body: `Hi {client}, it was a pleasure working on {ref} with you. Thank you for your support!

My slots open every month — feel free to reach out anytime for your next piece.

{artist}`,
    },
  ],
};

const SHOP_TEMPLATES: Record<Extract<TemplateGroup, `shop_${string}`>, ReplyTemplate[]> = {
  shop_unpaid: [
    {
      id: "shop-unpaid",
      label: "Payment reminder",
      body: `Hi! Your order {ref} is still waiting for payment.

You can finish checkout from your purchases page: {order_link}
If something went wrong at checkout, just reply and I'll help.

{artist}`,
    },
  ],
  shop_paid: [
    {
      id: "shop-thanks",
      label: "Thank you for the order",
      body: `Hi! Thank you so much for your order {ref} 🙏

Your payment is confirmed. Digital files are ready in your purchases: {order_link}
Physical items will be packed carefully and shipped soon — you'll get the tracking number once it's on the way.

{artist}`,
    },
  ],
  shop_shipped: [
    {
      id: "shop-shipped",
      label: "Shipped + tracking",
      body: `Hi! Good news — your order {ref} is on its way 📦

Carrier: {carrier}
Tracking: {tracking}

Thank you for supporting my work!
{artist}`,
    },
  ],
  shop_delivered: [
    {
      id: "shop-review",
      label: "Thank you + ask review",
      body: `Hi! I hope your order {ref} arrived safely and you love it 💛

If you have a moment, I'd really appreciate a photo or a short review — and feel free to tag me if you share it online.

Thank you for supporting an independent artist!
{artist}`,
    },
  ],
};

/** Every commission template, current status first, so nothing is out of reach. */
export function commissionTemplatesFor(status: CommissionStatus): { group: string; templates: ReplyTemplate[] }[] {
  const order: (keyof typeof COMMISSION_TEMPLATES)[] = ["pending", "awaiting_payment", "in_progress", "delivered", "completed"];
  const current = order.includes(status as keyof typeof COMMISSION_TEMPLATES) ? (status as keyof typeof COMMISSION_TEMPLATES) : null;
  const sorted = current ? [current, ...order.filter((s) => s !== current)] : order;
  return sorted.map((s) => ({ group: GROUP_LABEL[s], templates: COMMISSION_TEMPLATES[s] }));
}

export function shopTemplatesFor(order: { status: string; fulfillment_status: string | null }): ReplyTemplate[] {
  if (order.status === "awaiting_payment") return SHOP_TEMPLATES.shop_unpaid;
  if (order.status !== "paid") return [];
  if (order.fulfillment_status === "shipped") return [...SHOP_TEMPLATES.shop_shipped, ...SHOP_TEMPLATES.shop_delivered];
  if (order.fulfillment_status === "delivered") return [...SHOP_TEMPLATES.shop_delivered, ...SHOP_TEMPLATES.shop_paid];
  return [...SHOP_TEMPLATES.shop_paid, ...SHOP_TEMPLATES.shop_shipped];
}

const GROUP_LABEL: Record<keyof typeof COMMISSION_TEMPLATES, string> = {
  pending: "New request",
  awaiting_payment: "Waiting payment",
  in_progress: "In progress",
  delivered: "Delivered",
  completed: "Completed",
};

/**
 * Fills {placeholders}. A line whose placeholders are all empty is dropped,
 * a placeholder that's empty inside a longer line is removed with the
 * spacing around it, and runs of blank lines collapse to one.
 */
export function fillTemplate(body: string, ctx: ReplyContext): string {
  const value = (key: string) => {
    const v = (ctx as Record<string, string | undefined>)[key];
    return typeof v === "string" ? v.trim() : "";
  };
  const lines = body.split("\n").flatMap((line) => {
    const keys = [...line.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]);
    if (keys.length === 0) return [line];
    if (keys.every((k) => !value(k))) {
      // A line that is only placeholders (or "Label: {x}") carries nothing without them.
      const rest = line.replace(/\{[a-z_]+\}/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      if (!rest || /:\s*\{[a-z_]+\}\s*$/.test(line)) return [];
    }
    return [
      line
        .replace(/\{([a-z_]+)\}/g, (_, k: string) => value(k) || "\u0000")
        .replace(/ ?\u0000/g, "")
        .replace(/ +([,.!?])/g, "$1")
        .trimEnd(),
    ];
  });
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function firstName(name: string | null | undefined) {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

type RequestForReplies = {
  id: string;
  ref: number;
  status: CommissionStatus;
  service_title: string;
  contact_name: string;
  payment_url: string | null;
  delivery_url?: string | null;
  work_stages?: string[];
  stage_index?: number;
};

/** Templates for one commission, filled and grouped, current phase first. */
export function commissionReplyGroups(req: RequestForReplies, artist: string, siteUrl: string) {
  const stages = req.work_stages ?? [];
  const i = Math.min(Math.max(req.stage_index ?? 0, 0), Math.max(stages.length - 1, 0));
  const orderLink = `${siteUrl}/account/requests/${req.id}`;
  const ctx: ReplyContext = {
    client: firstName(req.contact_name),
    artist,
    ref: `#${req.ref}`,
    service: req.service_title,
    stage: stages[i] ?? "sketch",
    next_stage: stages[i + 1] ?? "the final delivery",
    order_link: orderLink,
    // The client pays from their order page; fall back to it when no direct link is set.
    payment_link: req.payment_url || orderLink,
    delivery_link: req.delivery_url ? `Download link: ${req.delivery_url}` : "",
  };
  return commissionTemplatesFor(req.status).map((g) => ({
    group: g.group,
    templates: g.templates.map((t) => ({ id: t.id, label: t.label, text: fillTemplate(t.body, ctx) })),
  }));
}

/** Templates for one shop order, filled; one group. */
export function shopReplyGroups(
  order: { ref: number; status: string; fulfillment_status: string | null; tracking_carrier: string; tracking_number: string; tracking_url: string },
  artist: string,
  siteUrl: string,
) {
  const ctx: ReplyContext = {
    artist,
    ref: `MJFS-${order.ref}`,
    order_link: `${siteUrl}/account/purchases`,
    carrier: order.tracking_carrier,
    tracking: [order.tracking_number, order.tracking_url].filter(Boolean).join(" — "),
  };
  const templates = shopTemplatesFor(order).map((t) => ({ id: t.id, label: t.label, text: fillTemplate(t.body, ctx) }));
  return [{ group: "Shop", templates }];
}
