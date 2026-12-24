# Admin MCP (Claude connector)

A private MCP server that lets Claude and Fird HQ read and manage mjfird.com.
Code: `src/app/api/mcp/[key]/route.ts` and `src/lib/mcp/`.

## Tools

| Tool | What it does | Changes data? |
|---|---|---|
| `get_overview` | Open orders by status, new inquiries, money received this month and last month (Asia/Jakarta months) | no |
| `list_commission_orders` | Commission requests (open ones by default, or one status) | no |
| `get_commission_order` | One order by ref (e.g. 1042): brief, answers, pricing, message thread | no |
| `set_commission_stage` | Move an order in progress to a work stage | yes (no email; in-account notification when moving forward) |
| `accept_commission_order` | Accept with the final price, optional PayPal link and note | yes, **emails the client** |
| `decline_commission_order` | Decline with an optional note | yes, **emails the client** |
| `deliver_commission_order` | Mark delivered; refuses without files or a delivery link | yes, **emails the client**, may add to the gallery |
| `complete_commission_order` | Mark completed, free the slot | yes, **emails the client** |
| `list_inquiries` | Contact-form inquiries | no |
| `set_inquiry_status` | Mark an inquiry new / read / archived | yes (admin inbox only) |
| `list_services` | Services with availability, slots, package prices | no |
| `set_service_availability` | Open / waitlist / close a service, optionally change slots | yes (public) |
| `list_shop_products` | Shop products with price, status, stock, file count | no |
| `update_shop_product` | Change price, draft/published, stock | yes (public) |
| `list_shop_orders` | Shop orders with items and shipping status | no |

The four tools that email a client need `confirm: true` and are marked as
destructive, so Claude asks first. Fird HQ (the artifact) shows its own confirm
popup before calling them. They share their code with the buttons in /admin
(`src/lib/commissions/order-moves.ts`), so rules and emails are the same.

Not included on purpose: marking paid, cancelling, refunds, uploading files and
messages. The database only allows paid and cancel from a signed-in admin, and a
message written with the service key would show as if the client wrote it. They
stay in /admin.

## Turn it on

1. Make a random key of 40+ characters (letters and numbers only), e.g. from a password manager.
2. Vercel → mjfird-web → Settings → Environment Variables: add `MCP_ADMIN_KEY` = that key
   (Production). `SUPABASE_SERVICE_ROLE_KEY` must already be set there.
3. Redeploy.
4. Claude → Settings → Connectors → Add custom connector:
   - Name: `mjfird.com admin`
   - URL: `https://mjfird.com/api/mcp/<MCP_ADMIN_KEY>`

The route answers 404 to any wrong key and stays off while `MCP_ADMIN_KEY` is
missing or shorter than 32 characters.

## Security

- The full URL works like a password. Don't paste it in chats, screenshots or docs.
- To revoke: change `MCP_ADMIN_KEY` on Vercel and redeploy, then update the connector URL.
- Scripts can send `Authorization: Bearer <key>` instead of putting the key in the URL.
- Possible upgrade later: OAuth sign-in through the existing Supabase admin account,
  so no secret URL is needed.
