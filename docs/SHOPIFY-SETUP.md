# Connect a Shopify store

## Create the Shopify app

1. Create an app in Shopify’s Dev Dashboard and choose the distribution method for your pilot. Open **Versions → Create a version**, set the app URL to your AdsTracking campaign report, and configure the app as standalone (`embedded = false`). Keep separate credentials and URLs for development and production. [Create a Shopify app version](https://shopify.dev/docs/apps/build/dev-dashboard/create-apps-using-dev-dashboard) · [Standalone app authentication](https://shopify.dev/docs/apps/build/authentication-authorization/authenticate-standalone-apps)
2. Set the Admin API scopes to `read_orders,read_products`. This connector sends those scopes on the authorization URL. Use `use_legacy_install_flow = true` in the app’s `[access_scopes]` settings to let that URL control the permission request. In **Settings → Access requests → Protected customer data**, select access to the customer data associated with orders. The connector reads opaque order IDs, product costs, and marketing attribution. It requires no customer name, address, phone, or email fields. Choose the scopes for a development store and request review before distributing a public app. A staff member connecting a store may also need the **View product costs** permission. [Protected customer data](https://shopify.dev/docs/apps/launch/protected-customer-data) · [Inventory item permissions](https://shopify.dev/docs/api/admin-graphql/latest/objects/InventoryItem)
3. For a full **90-day** initial sync, request **all orders** access in the Dev Dashboard. After Shopify grants access, add `read_all_orders` to the app scopes and set `SHOPIFY_READ_ALL_ORDERS=true`. Reauthorize the store with the expanded scopes. Shopify normally exposes only the last **60 days**; a 90-day backfill can only import the history available to that installation. [Order permissions](https://shopify.dev/docs/api/usage/access-scopes#orders-permissions)
4. Register the exact callback for each environment. The local application callback is `http://localhost:3000/api/connections/shopify/callback`. A hosted callback might be `https://reports.example.com/api/connections/shopify/callback`. For public-HTTPS development, forward a tunnel to localhost:3000. Open AdsTracking through the tunnel when using its callback so the browser sends the same session and OAuth cookies.
5. Set `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`, `SHOPIFY_REDIRECT_URI`, and `SHOPIFY_API_VERSION=2026-10` in the server environment. Also configure the shared connection encryption and scheduling settings in [Connections](CONNECTIONS.md). The adapter requests an expiring offline token and rotates it with Shopify’s refresh token. [Expiring offline tokens](https://shopify.dev/docs/apps/build/authentication-authorization/migrate-to-expiring-offline-access-tokens)

## Release the app settings and webhook subscriptions

Merge these settings into your Shopify app’s existing `shopify.app.toml`. Replace the example URLs with your app’s URLs. Use a public HTTPS tunnel for local webhook deliveries. Publish the configuration with `shopify app deploy`. When configuring your app version through the Dev Dashboard, choose **Release**. Shopify requires a released version before installation. [App configuration](https://shopify.dev/docs/apps/build/cli-for-apps/app-configuration) · [Release an app version](https://shopify.dev/docs/apps/launch/deployment/deploy-app-versions) · [Webhook subscriptions](https://shopify.dev/docs/apps/build/webhooks/subscribe)

```toml
application_url = "https://reports.example.com/app/reports/campaigns"
embedded = false

[access_scopes]
scopes = "read_orders,read_products"
use_legacy_install_flow = true

[auth]
redirect_urls = ["https://reports.example.com/api/connections/shopify/callback"]

[webhooks]
api_version = "2026-10"

[[webhooks.subscriptions]]
topics = ["orders/create", "refunds/create"]
include_fields = ["id"]
uri = "https://reports.example.com/api/connections/shopify/webhook"
```

## Check a store

Sign in to AdsTracking, open the campaign report, choose **Shopify**, enter the permanent `your-store.myshopify.com` domain, and approve access. Compare a paid order with its report after syncing. Issue an itemized merchandise refund and check that the amount is restated against the original payment date after the next sync. Shopify marks test-mode payments as test orders, which the profitability report excludes. Use a store with eligible paid sales to verify amounts.

- **Revenue and refunds.** Sales use the shop-currency merchandise subtotal after discounts. For tax-inclusive orders, the adapter subtracts merchandise taxes. Itemized refund lines offset sales on the original UTC payment day. Shipping-only refunds and unallocated goodwill adjustments do not identify refunded merchandise and are excluded. The payment date uses the latest successful sale or capture, with Shopify’s processing date as a fallback for orders without a dated capture. Refunded paid orders retain their original product cost.
- **Campaign matching.** Add `utm_source`, `utm_campaign`, and a stable `utm_id` to ad landing URLs. For Meta a typical set is `utm_source=facebook&utm_campaign={{campaign.name}}&utm_id={{campaign.id}}`. The adapter inspects the last tagged visit, then the first if needed. Untagged sales appear under **Unattributed**. Shopify can take up to 48 hours to prepare visit details, so attribution can change on a later sync. [Conversion summary availability](https://help.shopify.com/en/manual/fulfillment/managing-orders/analytics/conversion-summary) · [Customer journey fields](https://shopify.dev/docs/api/admin-graphql/latest/objects/CustomerJourneySummary)
- **Costs.** Shopify’s inventory unit cost covers product cost only. To supply a complete variable-cost total, configure an optional order **Money** metafield named `adstracking.other_variable_costs` and populate it with the combined fulfillment, payment, and other variable costs in the shop currency. Enter an explicit zero when no extras apply. The connector combines it with current catalog unit costs times original quantities. Historical inventory costs can differ from current catalog costs. If any required cost is unavailable, the report can use the workspace’s existing cost estimates.
- **Reconnect.** A revoked grant, missing required scopes, or expired refresh token requires an owner or administrator to reconnect. A Shopify expiring offline grant is scoped to the app and store. Reauthorizing that store rotates its credentials and can require another workspace using the same app and store to reconnect. [Shopify token lifecycle](https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens)

A public app distributed through the Shopify App Store also needs Shopify’s mandatory compliance topics and the applicable privacy review before launch. These two reporting subscriptions cover the merchant pilot workflow. [Shopify privacy-law compliance](https://shopify.dev/docs/apps/build/privacy-law-compliance)
