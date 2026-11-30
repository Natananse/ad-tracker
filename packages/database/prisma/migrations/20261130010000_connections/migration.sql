-- CreateTable
CREATE TABLE "connections" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT,
    "organization_id" TEXT,
    "provider" TEXT NOT NULL,
    "external_account_id" TEXT NOT NULL,
    "account_name" TEXT NOT NULL,
    "encrypted_access_token" TEXT NOT NULL,
    "encrypted_refresh_token" TEXT,
    "expires_at" TIMESTAMP(3),
    "scopes" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'active',
    "last_synced_at" TIMESTAMP(3),
    "last_error" TEXT,
    "next_sync_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requested_at" TIMESTAMP(3),
    "synced_through" TIMESTAMP(3),
    "backfill_until" TIMESTAMP(3),
    "sync_lease" TEXT,
    "lease_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connection_authorization" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "shop" TEXT,
    "encrypted_grant" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connection_authorization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connection_fact" (
    "connection_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "channel" VARCHAR(200) NOT NULL,
    "campaign" VARCHAR(200) NOT NULL,
    "campaign_id" TEXT,
    "sales" BIGINT NOT NULL,
    "refunds" BIGINT NOT NULL,
    "spend" BIGINT,
    "costs" BIGINT,
    "orders" INTEGER NOT NULL,
    "clicks" BIGINT NOT NULL,

    CONSTRAINT "connection_fact_pkey" PRIMARY KEY ("connection_id","key")
);

-- CreateTable
CREATE TABLE "connection_day" (
    "connection_id" TEXT NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "channel" VARCHAR(200) NOT NULL,
    "campaign" VARCHAR(200) NOT NULL,
    "campaign_key" TEXT NOT NULL,
    "campaign_id" TEXT,
    "sales" BIGINT NOT NULL,
    "refunds" BIGINT NOT NULL,
    "spend" BIGINT,
    "costs" BIGINT,
    "orders" INTEGER NOT NULL,
    "clicks" BIGINT NOT NULL,

    CONSTRAINT "connection_day_pkey" PRIMARY KEY ("connection_id","date","channel","campaign_key","currency")
);

-- CreateTable
CREATE TABLE "connection_sync_page" (
    "id" SERIAL NOT NULL,
    "connection_id" TEXT NOT NULL,
    "lease" TEXT NOT NULL,
    "rows" JSONB NOT NULL,

    CONSTRAINT "connection_sync_page_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "connections_next_sync_at_idx" ON "connections"("next_sync_at");

-- CreateIndex
CREATE INDEX "connections_provider_external_account_id_idx" ON "connections"("provider", "external_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "connections_workspace_id_provider_external_account_id_key" ON "connections"("workspace_id", "provider", "external_account_id");

-- CreateIndex
CREATE INDEX "connection_authorization_user_id_created_at_idx" ON "connection_authorization"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "connection_authorization_expires_at_idx" ON "connection_authorization"("expires_at");

-- CreateIndex
CREATE INDEX "connection_fact_connection_id_date_idx" ON "connection_fact"("connection_id", "date");

-- CreateIndex
CREATE INDEX "connection_sync_page_connection_id_lease_idx" ON "connection_sync_page"("connection_id", "lease");

-- AddForeignKey
ALTER TABLE "connections" ADD CONSTRAINT "connections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connections" ADD CONSTRAINT "connections_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connection_fact" ADD CONSTRAINT "connection_fact_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connection_day" ADD CONSTRAINT "connection_day_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connection_sync_page" ADD CONSTRAINT "connection_sync_page_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "connections" ADD CONSTRAINT "connections_owner" CHECK (
  ("organization_id" IS NULL AND "user_id" IS NOT NULL AND "workspace_id" = 'user:' || "user_id") OR
  ("user_id" IS NULL AND "organization_id" IS NOT NULL AND "workspace_id" = 'org:' || "organization_id")
);
ALTER TABLE "connections" ADD CONSTRAINT "connections_status" CHECK (
  "status" IN ('active','syncing','needs_reconnect','error')
);
