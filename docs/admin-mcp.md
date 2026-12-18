# Admin MCP (Claude connector)

A private MCP server that lets Claude read and lightly manage mjfird.com.
Code: `src/app/api/mcp/[key]/route.ts` and `src/lib/mcp/`.

## Tools

| Tool | What it does | Changes data? |
|---|---|---|
| `get_overview` | Open orders by status, new inquiries, money received this month and last month (Asia/Jakarta months) | no |
| `list_commission_orders` | Commission requests (open ones by default, or one status) | no |
| `get_commission_order` | One order by ref (e.g. 1042): brief, answers, pricing, message thread | no |
| `list_inquiries` | Contact-form inquiries | no |
| `set_inquiry_status` | Mark an inquiry new / read / archived | yes (admin inbox only) |
| `list_services` | Services with availability, slots, package prices | no |
| `set_service_availability` | Open / waitlist / close a service, optionally change slots | yes (public) |
| `list_shop_products` | Shop products with price, status, stock, file count | no |
| `update_shop_product` | Change price, draft/published, stock | yes (public) |
| `list_shop_orders` | Shop orders with items and shipping status | no |

Not included on purpose: accepting, pricing, delivering or messaging commission
orders, and refunds. Those send client emails and are guarded around PayPal;
they stay in /admin.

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

## Email tools (info@, hello@, bboy@)

| Tool | What it does | Changes data? |
|---|---|---|
| `email_overview` | Unread / total in each inbox | no |
| `list_emails` | Newest emails in a folder (inbox, sent, drafts, junk, trash); unread-only and last-N-days filters | no |
| `search_emails` | By sender, subject or words | no |
| `read_email` | Full text + attachment names; does not mark as read | no |
| `mark_email` | Read / unread / flagged | flags only |
| `save_reply_draft` | Reply saved in that mailbox's Drafts, threaded, original quoted | draft only |
| `save_new_draft` | New email saved in Drafts | draft only |

There is no send tool and no SMTP code. You send drafts yourself from webmail or a mail app.

Vercel environment variables (Production, type Sensitive). Add them yourself; never paste passwords into a chat:

- `MAIL_PASSWORD_INFO`, `MAIL_PASSWORD_HELLO`, `MAIL_PASSWORD_BBOY`: each mailbox's password
- `MAIL_IMAP_HOST`: optional, default `mail.mjfird.com`. Set it to the incoming/IMAP server from DomaiNesia's email client settings if the default fails.
- `MAIL_IMAP_PORT`: optional, default `993` (SSL)

Redeploy after adding them. A mailbox without a password just shows "not set up".
