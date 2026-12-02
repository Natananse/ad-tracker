# Kerdaro campaign connections

Open **Campaign report → Connections** in the workspace that should own the data. Connecting Shopify alone shows sales, refunds and available costs. Connect Meta Ads, LinkedIn Ads, Google Ads, or TikTok Ads for daily campaign spend and platform-reported clicks. If a provider returns several ad accounts, choose the one that owns the campaigns. Organization owners and admins can manage connections. Members can view their status and report. Personal workspaces have their own connections.

## Configure the server

1. Use the repository's Node version and install its locked dependencies. For fresh local development, `pnpm run setup` provisions PostgreSQL, generates two independent connection secrets in the private root `.env.local`, and applies migrations. For an existing or hosted database, run the following against the intended environment before starting this release.

   ```sh
   pnpm --filter @repo/database migrate:deploy
   pnpm --filter @repo/database generate
   ```

2. Set `NEXT_PUBLIC_SITE_URL` to the origin people use to open the app. Register exact callback URLs for that origin. The local app defaults to `http://localhost:3000`. For remote development, inbound webhooks, or a provider requiring HTTPS, use a public HTTPS tunnel and open the report through that same origin.
3. For a hosted deployment generate **two separate values** with `openssl rand -base64 32`. Set one as `CONNECTIONS_ENCRYPTION_KEY` and the other as `CRON_SECRET`. Keep the encryption key backed up in your secret manager and consistent across app instances and workers. Replacing it without re-encrypting stored grants requires reconnecting accounts. Set only the provider credentials you intend to use. [Environment template](../.env.example)
4. Schedule an authenticated **GET** to `/api/connections/cron` every ten minutes. Vercel projects rooted at `apps/web` pick up the checked-in schedule and send the configured `CRON_SECRET` on production deployments. Use a hosting plan that supports this frequency or an external scheduler. For another scheduler, send the header `Authorization: Bearer <CRON_SECRET>`. A successful response contains the number of due connections selected. [Vercel cron configuration](../apps/web/vercel.json) · [Securing cron jobs](https://vercel.com/docs/cron-jobs/manage-cron-jobs)

## Shopify

Create a standalone Shopify app, enable `read_orders` and `read_products`, configure protected order data access, and register `/api/connections/shopify/callback`. Supply `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`, `SHOPIFY_REDIRECT_URI`, and the configured quarterly Admin API version. Subscribe both `orders/create` and `refunds/create` to your public HTTPS `/api/connections/shopify/webhook`. Request `read_all_orders` and enable `SHOPIFY_READ_ALL_ORDERS=true` for the full 90-day backfill. Standard Shopify access covers 60 days. See the step-by-step instructions for scopes, subscription configuration, costs, and a verification order. [Shopify setup](SHOPIFY-SETUP.md)

## Meta Ads

1. Create an app in **Meta for Developers** under the business that owns the integration. Enable the Marketing API and Facebook Login use cases. Enter your app domain, contact email, privacy policy and data-deletion details in the app dashboard. Assign a developer or tester who can read a test ad account. [Marketing API authorization and app roles](https://developers.facebook.com/docs/marketing-api/get-started/authorization/)
2. In the login settings, enable web OAuth login and register `http://localhost:3000/api/connections/meta/callback` for local development where permitted. Register the production callback separately, for example `https://reports.example.com/api/connections/meta/callback`. Copy the exact URI into `META_REDIRECT_URI`. Set `META_APP_ID`, `META_APP_SECRET` and `META_GRAPH_VERSION` from the server environment template. Restart the app after changing configuration. [Facebook Login setup](https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow)
3. In development mode, connect as the assigned tester. Grant **ads_read**, select the permitted ad account, and compare its reported campaign spend with Ads Manager for the same account dates and currency. The server exchanges the initial grant for a long-lived user token. When the token expires or access is revoked, choose **Reconnect**. [Ads Insights](https://developers.facebook.com/docs/marketing-api/insights/) · [Long-lived access tokens](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived)
4. Before onboarding external advertisers, request **Advanced Access to ads_read** through Meta App Review. Complete the business verification requested in the dashboard. Provide review instructions, a test account and a recording showing login, the account picker, the data in the report and disconnect. Switch the app to live mode once approved. [Marketing API permissions and review](https://developers.facebook.com/docs/marketing-api/get-started/authorization/)

## LinkedIn Ads

1. Open your app's **Products** tab in the LinkedIn Developer Portal and apply for the Advertising API. An approved Development tier supports reads on ad accounts the consenting member can access. On the **Auth** tab, register the full HTTPS callback ending in `/api/connections/linkedin/callback`. [Advertising API access](https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access?view=li-lms-2026-11) · [Web OAuth setup](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow)
2. Set `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, and `LINKEDIN_REDIRECT_URI`. The connector sends the monthly API version `202611` by default, configurable with `LINKEDIN_API_VERSION`. Connect as a member with ad account access, grant `r_ads` and `r_ads_reporting`, then choose the account. Compare spend in its local currency and chargeable clicks with Campaign Manager. The connector refreshes the grant when LinkedIn issues a refresh token. Choose **Reconnect** when a new member authorization is required. [Reporting metrics](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting-schema?view=li-lms-2026-11) · [Programmatic refresh tokens](https://learn.microsoft.com/en-us/linkedin/shared/authentication/programmatic-refresh-tokens)

## Google Ads

1. Enable Google Ads API in the Google Cloud project that owns your web OAuth client. In Google Auth Platform, configure the consent screen and register the exact callback, for example `https://reports.example.com/api/connections/google-ads/callback`. Set `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, and `GOOGLE_ADS_REDIRECT_URI`. The connector defaults to API `v26`. Set `GOOGLE_ADS_API_VERSION` to override it. [Web OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server) · [Google Ads releases](https://developers.google.com/google-ads/api/docs/release-notes)
2. Start with a test customer and an authorized test user. For production accounts, request Explorer, Basic, or Standard access on the project's Google Ads API Overview page and complete the applicable OAuth app verification. Google moved API access from developer tokens to Cloud projects on September 9, 2026. [Access levels](https://developers.google.com/google-ads/api/docs/api-policy/access-levels) · [Developer-token migration](https://developers.google.com/google-ads/api/docs/api-policy/developer-token) · [OAuth app verification](https://developers.google.com/google-ads/api/docs/productionize/secure-credentials)
3. Choose **Connect Google Ads** and grant offline access to the `adwords` scope. Select the reporting customer by name and ID. The connector checks reporting access on direct accounts and on clients of authorized managers. Sync uses the renewable grant to read daily campaign clicks and spend in the customer's currency. [Google Ads OAuth](https://developers.google.com/google-ads/api/docs/oauth/internals) · [Google Ads metrics](https://developers.google.com/google-ads/api/fields/v26/metrics)

## TikTok Ads

The connector reports campaigns from TikTok Ads Manager and the Marketing API. In-app Promote uses a separate reporting product. [TikTok reporting](https://business-api.tiktok.com/portal/docs/run-a-synchronous-report/v2.0)

1. Register as a TikTok API for Business developer, create a Marketing API app, and request **Reporting → Consolidated Report** access. Register your exact HTTPS callback ending in `/api/connections/tiktok-ads/callback`. Set `TIKTOK_APP_ID`, `TIKTOK_APP_SECRET`, and `TIKTOK_REDIRECT_URI`. The connector uses Marketing API `v2.0`. [Developer registration](https://business-api.tiktok.com/portal/docs/register-as-a-developer/v2.0) · [API and permission reference](https://business-api.tiktok.com/portal/docs/api-reference/v2.0)
2. After approval, connect as an advertiser, grant access to the accounts to report on, and select the advertiser ID shown in Ads Manager. The connector reads daily campaign spend and **Clicks (destination)** in the advertiser's reporting time zone. Choose **Reconnect** if the advertiser revokes the long-term grant. [Advertiser authorization](https://business-api.tiktok.com/portal/docs/obtain-an-advertiser-access-token/v2.0) · [Reporting API](https://business-api.tiktok.com/portal/docs/run-a-synchronous-report/v2.0) · [TikTok metric definitions](https://ads.tiktok.com/resources/help/article/basic-data?lang=en)

**Setup and approval status.** Connections shows **Developer setup required** when a required server setting is missing. Owners and admins can see the setting names. Set the applicable `GOOGLE_ADS_APPROVAL_STATUS`, `LINKEDIN_ADS_APPROVAL_STATUS`, or `TIKTOK_ADS_APPROVAL_STATUS` to `pending` while you want to block new authorizations during review. Clear it and restart the app once the required access is available. The provider still decides which accounts the user can authorize.

## Tag paid ads and unpaid posts

For paid ads, put the platform campaign ID in `utm_id` and a recognizable name in `utm_campaign`. Set the source and medium explicitly. A Google Ads landing URL for campaign `123456789` might end in `?utm_source=google&utm_medium=cpc&utm_campaign=winter-launch&utm_id=123456789`. For LinkedIn or TikTok, use `utm_source=linkedin` or `utm_source=tiktok` with `utm_medium=paid_social`. For Meta campaigns, a URL parameter template is `utm_source=facebook&utm_medium=paid_social&utm_campaign={{campaign.name}}&utm_id={{campaign.id}}`.

For an unpaid post, open **Campaign report → Connections → Create tracking link**. Enter the product or landing-page URL, choose LinkedIn, Facebook, Instagram, TikTok, Telegram, WhatsApp, or **Other**, then enter a campaign name. Choose **Generate link** and **Copy link**. For example, a LinkedIn post for “December launch” gets `utm_source=linkedin&utm_medium=organic_social&utm_campaign=december-launch`. The builder preserves other query parameters and the URL fragment. You can create and copy a link while ad approval is pending. Generating it records no click or sale. A Shopify order with that tag appears under **LinkedIn (organic social)**. An organic post's click count requires a separate source of click events.

## How the report uses connected data

The signed-in **Dashboard** shows the source, currency and reporting dates alongside your campaign metrics. In an empty workspace, owners and admins can select **Connect accounts** or **Import a report** to get started. Choose **View example dashboard** to explore sample campaigns, then **Exit example** to return to your workspace. Viewing the example saves no data. Owners and admins can use **Create tracking link** directly on the dashboard.

Once you have data, choose a date range and currency, then select **Apply** to update the totals and campaign comparisons. Choose a metric on the chart to inspect its daily values. In **Campaign rankings**, a dash in the rank column means the campaign has no measured amount for the selected metric. Recorded zeroes receive a rank.

The dashboard uses connected accounts when present and otherwise reads the saved import. **Campaign report** lets you switch between both sources when both are available. Each account shows **Never synced** until its first successful sync, then shows the sync time in UTC. If all accounts have synced and returned no campaign activity, the dashboard says so.

- The first sync requests 90 calendar days through today in checkpointed windows. Subsequent syncs run about every three hours. They revisit the preceding three days to pick up revised spend and delayed Shopify attribution. Verified Shopify webhooks and **Sync now** also queue a sync. Each completed window replaces or updates its source records and daily totals in a single database transaction. An interrupted window restarts at the previous checkpoint. Size the worker runtime to finish a seven-day window for your largest account. The worker retries temporary errors and flags expired or revoked grants for reconnection.
- For each Shopify order, the connector checks the last visit for a usable tag, then the first visit. Paid attribution uses the platform campaign ID on the same channel. When the tag has no ID, a unique campaign name on that channel can match. An untagged order or an ambiguous match against synced campaigns appears under **Unattributed**. Organic campaign tags retain their source and campaign name. Shopify uses the UTC payment day. Ad data retains the day reported by its provider. Each currency is reported separately.
- Amounts use integer minor units. Missing spend and costs remain unknown. In **Campaign report**, the campaign table shows the platform ID where available. **Reported ad clicks** shows all ad clicks for Meta, ad clicks for Google, chargeable clicks for LinkedIn, and destination clicks for TikTok. **Export filtered CSV** includes `platform_campaign_id`, `reported_ad_clicks`, and `click_metric_label` when the selected rows include ad data. A blank count means unavailable. A measured zero exports as `0`. To inspect the click behind a particular order, import a JSON file with event-level evidence. **Import options** includes CSV, JSON, and the sample. A saved import and a connected report can coexist in the same workspace.
- **Disconnect** removes that connection's local grant and synced facts. For provider-side revocation, remove the integration in the provider's app settings.

## Add a provider

Create a file under `packages/api/modules/connections/providers/` and export a `ProviderAdapter` with the same name as the file stem. Use a stable provider ID and choose `kind: "ads"` or `kind: "orders"`. The registry generator runs on web startup, type checking and build. To update the generated registry immediately, run `node scripts/generate-connection-registry.mjs`. The report automatically lists registered providers. [Adapter interface](../packages/api/modules/connections/types.ts) · [Meta example](../packages/api/modules/connections/providers/meta.ts)

Implement authorization, callback verification and account discovery, token refresh, and paginated reads. Yield validated source facts with a stable source key, date, currency, channel, campaign name and campaign ID when available. For orders, reuse the immutable order ID on corrections and refunds. For ads, return complete daily campaign totals for the requested dates, including any pages after the first. Keep missing costs and spend as `null` and return known zero values explicitly. Use the shared HTTP and money helpers. Emit `ConnectorError("needs_reconnect", ...)` for revoked or expired grants.

An adapter accepting signed events can implement `receiveWebhook`. Its `/api/connections/<provider>/webhook` endpoint is routed automatically. Verify the signature over the raw body and validate the event before identifying the external account. Returning its ID queues a credentialed sync. For a push-only source, authenticate and persist the delivery idempotently in the adapter before acknowledging it.

## Verify the installation

Connect a Shopify store and an authorized ad account in the same workspace. Compare the campaign ID, spend, and provider-defined clicks for one day and currency with the ad platform. Check one paid-tagged sale, a sale from a generated organic link, an untagged sale, and a merchandise refund. Run **Sync now** twice and confirm the totals stay the same.

In a second, empty workspace, check that those accounts are absent. Open **View example dashboard**, then **Exit example** and confirm that the connection and import actions reappear. Under **Campaign report → Import options**, import a CSV and select **Save report**. Reload the dashboard and compare its all-time net revenue and spend with the saved report in the same currency.

In development, you can exercise the scheduled route manually with `curl -H "Authorization: Bearer $CRON_SECRET" "$NEXT_PUBLIC_SITE_URL/api/connections/cron"` from a shell with those variables exported.

Run the mocked connector suite and existing report regressions from the repo root.

```sh
pnpm --filter @repo/web test:connections
pnpm --filter @repo/web test:campaign-report
pnpm --filter @repo/web type-check
pnpm lint
```

For the database tests, export `CONNECTIONS_TEST_DATABASE_URL` pointing to a disposable PostgreSQL database with the migrations applied. These tests use isolated workspaces to exercise backfill, retries, reconnects, corrections, and saved CSV and JSON reports.

```sh
pnpm --dir tooling/scripts exec tsx --test '../../packages/api/modules/connections/*.integration.mjs' ../../packages/database/prisma/queries/campaign-reports.integration.mjs
```
