# Campaign connections

Open **Campaign report → Connections** in the workspace that should own the data. Connect Shopify for sales, refunds and available costs. Connect Meta Ads for campaign spend and clicks. Choose an ad account when Meta returns several. Organization owners and admins can manage connections. Members can view their status and report. Personal workspaces have their own connections.

## Configure the server

1. Use the repository's Node version and install its locked dependencies. For fresh local development, `pnpm run setup` provisions PostgreSQL, generates two independent connection secrets in the private root `.env.local`, and applies migrations. For an existing or hosted database, run the following against the intended environment before starting this release.

   ```sh
   pnpm --filter @repo/database migrate:deploy
   pnpm --filter @repo/database generate
   ```

2. Set `NEXT_PUBLIC_SITE_URL` to the origin people use to open the app. Register exact callback URLs for that origin. The local defaults use `http://localhost:3000`. For remote development, inbound webhooks, or a provider requiring HTTPS, use a public HTTPS tunnel and open the report through that same origin.
3. For a hosted deployment generate **two separate values** with `openssl rand -base64 32`. Set one as `CONNECTIONS_ENCRYPTION_KEY` and the other as `CRON_SECRET`. Keep the encryption key backed up in your secret manager and consistent across app instances and workers. Replacing it without re-encrypting stored grants requires reconnecting accounts. Set only the provider credentials you intend to use. [Environment template](../.env.example)
4. Schedule an authenticated **GET** to `/api/connections/cron` every ten minutes. Vercel projects rooted at `apps/web` pick up the checked-in schedule and send the configured `CRON_SECRET` on production deployments. Use a hosting plan that supports this frequency or an external scheduler. For another scheduler, send the header `Authorization: Bearer <CRON_SECRET>`. A successful response contains the number of due connections selected. [Vercel cron configuration](../apps/web/vercel.json) · [Securing cron jobs](https://vercel.com/docs/cron-jobs/manage-cron-jobs)

## Shopify

Create a standalone Shopify app, enable `read_orders` and `read_products`, configure protected order data access, and register `/api/connections/shopify/callback`. Supply `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`, `SHOPIFY_REDIRECT_URI`, and the configured quarterly Admin API version. Subscribe both `orders/create` and `refunds/create` to your public HTTPS `/api/connections/shopify/webhook`. Request `read_all_orders` and enable `SHOPIFY_READ_ALL_ORDERS=true` for the full 90-day backfill. Standard Shopify access covers 60 days. See the step-by-step instructions for scopes, subscription configuration, costs, and a verification order. [Shopify setup](SHOPIFY-SETUP.md)

## Meta Ads

1. Create an app in **Meta for Developers** under the business that owns the integration. Enable the Marketing API and Facebook Login use cases. Enter your app domain, contact email, privacy policy and data-deletion details in the app dashboard. Assign a developer or tester who can read a test ad account. [Marketing API authorization and app roles](https://developers.facebook.com/docs/marketing-api/get-started/authorization/)
2. In the login settings, enable web OAuth login and register `http://localhost:3000/api/connections/meta/callback` for local development where permitted. Register the production callback separately, for example `https://reports.example.com/api/connections/meta/callback`. Copy the exact URI into `META_REDIRECT_URI`. Set `META_APP_ID`, `META_APP_SECRET` and `META_GRAPH_VERSION` from the server environment template. Restart the app after changing configuration. [Facebook Login setup](https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow)
3. In development mode, connect as the assigned tester. Grant **ads_read**, select the permitted ad account, and compare its reported campaign spend with Ads Manager for the same account dates and currency. The server exchanges the initial grant for a long-lived user token. When the token expires or access is revoked, choose **Reconnect**. [Ads Insights](https://developers.facebook.com/docs/marketing-api/insights/) · [Long-lived access tokens](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived)
4. Before onboarding external advertisers, request **Advanced Access to ads_read** through Meta App Review. Complete the business verification requested in the dashboard. Provide review instructions, a test account and a recording showing login, the account picker, the data in the report and disconnect. Switch the app to live mode once approved. [Marketing API permissions and review](https://developers.facebook.com/docs/marketing-api/get-started/authorization/)

## How the report uses connected data

- The first sync requests 90 calendar days through today in checkpointed windows. Subsequent syncs run about every three hours. They revisit the preceding three days to pick up revised spend and delayed Shopify attribution. Verified Shopify webhooks and **Sync now** also queue a sync. Each completed window replaces or updates its source records and daily totals in a single database transaction. An interrupted window restarts at the previous checkpoint. Size the worker runtime to finish a seven-day window for your largest account. The worker retries temporary errors and flags expired or revoked grants for reconnection.
- Tag landing URLs with a stable campaign ID where possible, for example `utm_source=facebook&utm_campaign={{campaign.name}}&utm_id={{campaign.id}}`. The report uses that ID first and falls back to a unique campaign name on the same channel. Orders without usable attribution appear under **Unattributed**. Shopify dates use UTC payment days and Meta retains the ad account's reporting dates. Each currency is reported separately.
- Amounts use integer minor units. Missing spend and costs remain unknown. Meta click counts are retained per campaign/day. An individual order's click trail requires event-level evidence, which the existing JSON importer accepts. **Import options** includes CSV, JSON, and the sample. A saved import and a connected report can coexist in the same workspace.
- **Disconnect** removes that connection's local grant and synced facts. For provider-side revocation, remove the integration in the provider's app settings.

## Add a provider

Create a file such as `packages/api/modules/connections/providers/googleAds.ts` and export a `ProviderAdapter` named `googleAds`. Use a stable provider ID such as `google-ads` and choose `kind: "ads"` or `kind: "orders"`. The registry generator runs on web startup, type checking and build. To update the generated registry immediately, run `node scripts/generate-connection-registry.mjs`. The report automatically lists registered providers. [Adapter interface](../packages/api/modules/connections/types.ts) · [Meta example](../packages/api/modules/connections/providers/meta.ts)

Implement authorization, callback verification and account discovery, token refresh, and paginated reads. Yield validated source facts with a stable source key, date, currency, channel, campaign name and campaign ID when available. For orders, reuse the immutable order ID on corrections and refunds. For ads, return complete daily campaign totals for the requested dates, including any pages after the first. Keep missing costs and spend as `null` and return known zero values explicitly. Use the shared HTTP and money helpers. Emit `ConnectorError("needs_reconnect", ...)` for revoked or expired grants.

An adapter accepting signed events can implement `receiveWebhook`. Its `/api/connections/<provider>/webhook` endpoint is routed automatically. Verify the signature over the raw body and validate the event before identifying the external account. Returning its ID queues a credentialed sync. For a push-only source, authenticate and persist the delivery idempotently in the adapter before acknowledging it.

## Verify the installation

Connect a Shopify store and a Meta account in the same workspace. Check one tagged sale, an untagged sale, a merchandise refund, and a campaign's spend. Run **Sync now** twice and confirm the totals stay the same. In a second workspace, check that those accounts are absent. Open **Import options** and reload a saved file or the sample. In development, you can exercise the scheduled route manually with `curl -H "Authorization: Bearer $CRON_SECRET" "$NEXT_PUBLIC_SITE_URL/api/connections/cron"` from a shell with those variables exported.

Run the mocked connector suite and existing report regressions from the repo root.

```sh
pnpm --filter @repo/web test:connections
pnpm --filter @repo/web test:campaign-report
pnpm --filter @repo/web type-check
pnpm lint
```

For the database tests, export `CONNECTIONS_TEST_DATABASE_URL` pointing to a disposable PostgreSQL database with the migrations applied, then run `pnpm --dir tooling/scripts exec tsx --test ../../packages/api/modules/connections/*.integration.mjs`. The cases create isolated workspaces and exercise backfill, retries, reconnects and corrections.
