/**
 * Prisma Zod Generator - Single File (inlined)
 * Auto-generated. Do not edit.
 */

import * as z from 'zod';
// File: TransactionIsolationLevel.schema.ts

export const TransactionIsolationLevelSchema = z.enum(['ReadUncommitted', 'ReadCommitted', 'RepeatableRead', 'Serializable'])

export type TransactionIsolationLevel = z.infer<typeof TransactionIsolationLevelSchema>;

// File: UserScalarFieldEnum.schema.ts

export const UserScalarFieldEnumSchema = z.enum(['id', 'name', 'email', 'emailVerified', 'image', 'createdAt', 'updatedAt', 'username', 'displayUsername', 'role', 'banned', 'banReason', 'banExpires', 'onboardingComplete', 'paymentsCustomerId', 'locale', 'twoFactorEnabled'])

export type UserScalarFieldEnum = z.infer<typeof UserScalarFieldEnumSchema>;

// File: SessionScalarFieldEnum.schema.ts

export const SessionScalarFieldEnumSchema = z.enum(['id', 'expiresAt', 'ipAddress', 'userAgent', 'userId', 'impersonatedBy', 'activeOrganizationId', 'token', 'createdAt', 'updatedAt'])

export type SessionScalarFieldEnum = z.infer<typeof SessionScalarFieldEnumSchema>;

// File: AccountScalarFieldEnum.schema.ts

export const AccountScalarFieldEnumSchema = z.enum(['id', 'accountId', 'providerId', 'userId', 'accessToken', 'refreshToken', 'idToken', 'expiresAt', 'password', 'accessTokenExpiresAt', 'refreshTokenExpiresAt', 'scope', 'createdAt', 'updatedAt'])

export type AccountScalarFieldEnum = z.infer<typeof AccountScalarFieldEnumSchema>;

// File: VerificationScalarFieldEnum.schema.ts

export const VerificationScalarFieldEnumSchema = z.enum(['id', 'identifier', 'value', 'expiresAt', 'createdAt', 'updatedAt'])

export type VerificationScalarFieldEnum = z.infer<typeof VerificationScalarFieldEnumSchema>;

// File: PasskeyScalarFieldEnum.schema.ts

export const PasskeyScalarFieldEnumSchema = z.enum(['id', 'name', 'publicKey', 'userId', 'credentialID', 'counter', 'deviceType', 'backedUp', 'transports', 'aaguid', 'createdAt'])

export type PasskeyScalarFieldEnum = z.infer<typeof PasskeyScalarFieldEnumSchema>;

// File: TwoFactorScalarFieldEnum.schema.ts

export const TwoFactorScalarFieldEnumSchema = z.enum(['id', 'secret', 'backupCodes', 'userId', 'verified', 'failedVerificationCount', 'lockedUntil'])

export type TwoFactorScalarFieldEnum = z.infer<typeof TwoFactorScalarFieldEnumSchema>;

// File: OrganizationScalarFieldEnum.schema.ts

export const OrganizationScalarFieldEnumSchema = z.enum(['id', 'name', 'slug', 'logo', 'createdAt', 'metadata', 'paymentsCustomerId'])

export type OrganizationScalarFieldEnum = z.infer<typeof OrganizationScalarFieldEnumSchema>;

// File: MemberScalarFieldEnum.schema.ts

export const MemberScalarFieldEnumSchema = z.enum(['id', 'organizationId', 'userId', 'role', 'createdAt'])

export type MemberScalarFieldEnum = z.infer<typeof MemberScalarFieldEnumSchema>;

// File: InvitationScalarFieldEnum.schema.ts

export const InvitationScalarFieldEnumSchema = z.enum(['id', 'organizationId', 'email', 'role', 'status', 'createdAt', 'expiresAt', 'inviterId'])

export type InvitationScalarFieldEnum = z.infer<typeof InvitationScalarFieldEnumSchema>;

// File: PurchaseScalarFieldEnum.schema.ts

export const PurchaseScalarFieldEnumSchema = z.enum(['id', 'organizationId', 'userId', 'type', 'customerId', 'subscriptionId', 'productId', 'status', 'createdAt', 'updatedAt'])

export type PurchaseScalarFieldEnum = z.infer<typeof PurchaseScalarFieldEnumSchema>;

// File: AiChatScalarFieldEnum.schema.ts

export const AiChatScalarFieldEnumSchema = z.enum(['id', 'organizationId', 'userId', 'title', 'messages', 'createdAt', 'updatedAt'])

export type AiChatScalarFieldEnum = z.infer<typeof AiChatScalarFieldEnumSchema>;

// File: CampaignReportScalarFieldEnum.schema.ts

export const CampaignReportScalarFieldEnumSchema = z.enum(['id', 'userId', 'organizationId', 'revision', 'attributionSource'])

export type CampaignReportScalarFieldEnum = z.infer<typeof CampaignReportScalarFieldEnumSchema>;

// File: WorkspaceCostSettingsScalarFieldEnum.schema.ts

export const WorkspaceCostSettingsScalarFieldEnumSchema = z.enum(['id', 'userId', 'organizationId', 'currency', 'productCostBps', 'paymentFeeBps', 'fixedPaymentFeeMinor', 'fulfillmentCostMinor'])

export type WorkspaceCostSettingsScalarFieldEnum = z.infer<typeof WorkspaceCostSettingsScalarFieldEnumSchema>;

// File: CampaignDailyFactScalarFieldEnum.schema.ts

export const CampaignDailyFactScalarFieldEnumSchema = z.enum(['reportId', 'date', 'channel', 'campaign', 'currency', 'sales', 'refunds', 'spend', 'costs', 'orders'])

export type CampaignDailyFactScalarFieldEnum = z.infer<typeof CampaignDailyFactScalarFieldEnumSchema>;

// File: BlogPostScalarFieldEnum.schema.ts

export const BlogPostScalarFieldEnumSchema = z.enum(['id', 'title', 'slug', 'excerpt', 'content', 'image', 'authorId', 'published', 'locale', 'tags', 'createdAt', 'updatedAt'])

export type BlogPostScalarFieldEnum = z.infer<typeof BlogPostScalarFieldEnumSchema>;

// File: ProductUpdateScalarFieldEnum.schema.ts

export const ProductUpdateScalarFieldEnumSchema = z.enum(['id', 'title', 'content', 'type', 'authorId', 'published', 'createdAt', 'updatedAt'])

export type ProductUpdateScalarFieldEnum = z.infer<typeof ProductUpdateScalarFieldEnumSchema>;

// File: ConnectionScalarFieldEnum.schema.ts

export const ConnectionScalarFieldEnumSchema = z.enum(['id', 'workspaceId', 'userId', 'organizationId', 'provider', 'externalAccountId', 'accountName', 'encryptedAccessToken', 'encryptedRefreshToken', 'expiresAt', 'scopes', 'status', 'lastSyncedAt', 'lastError', 'nextSyncAt', 'requestedAt', 'syncedThrough', 'backfillUntil', 'syncLease', 'leaseUntil', 'createdAt', 'updatedAt'])

export type ConnectionScalarFieldEnum = z.infer<typeof ConnectionScalarFieldEnumSchema>;

// File: ConnectionAuthorizationScalarFieldEnum.schema.ts

export const ConnectionAuthorizationScalarFieldEnumSchema = z.enum(['id', 'userId', 'workspaceId', 'provider', 'shop', 'encryptedGrant', 'expiresAt', 'consumedAt', 'createdAt'])

export type ConnectionAuthorizationScalarFieldEnum = z.infer<typeof ConnectionAuthorizationScalarFieldEnumSchema>;

// File: ConnectionFactScalarFieldEnum.schema.ts

export const ConnectionFactScalarFieldEnumSchema = z.enum(['connectionId', 'key', 'date', 'currency', 'channel', 'campaign', 'campaignId', 'sales', 'refunds', 'spend', 'costs', 'orders', 'clicks'])

export type ConnectionFactScalarFieldEnum = z.infer<typeof ConnectionFactScalarFieldEnumSchema>;

// File: ConnectionDayScalarFieldEnum.schema.ts

export const ConnectionDayScalarFieldEnumSchema = z.enum(['connectionId', 'date', 'currency', 'channel', 'campaign', 'campaignKey', 'campaignId', 'sales', 'refunds', 'spend', 'costs', 'orders', 'clicks'])

export type ConnectionDayScalarFieldEnum = z.infer<typeof ConnectionDayScalarFieldEnumSchema>;

// File: ConnectionSyncPageScalarFieldEnum.schema.ts

export const ConnectionSyncPageScalarFieldEnumSchema = z.enum(['id', 'connectionId', 'lease', 'rows'])

export type ConnectionSyncPageScalarFieldEnum = z.infer<typeof ConnectionSyncPageScalarFieldEnumSchema>;

// File: SortOrder.schema.ts

export const SortOrderSchema = z.enum(['asc', 'desc'])

export type SortOrder = z.infer<typeof SortOrderSchema>;

// File: JsonNullValueInput.schema.ts

export const JsonNullValueInputSchema = z.enum(['JsonNull'])

export type JsonNullValueInput = z.infer<typeof JsonNullValueInputSchema>;

// File: NullableJsonNullValueInput.schema.ts

export const NullableJsonNullValueInputSchema = z.enum(['DbNull', 'JsonNull'])

export type NullableJsonNullValueInput = z.infer<typeof NullableJsonNullValueInputSchema>;

// File: QueryMode.schema.ts

export const QueryModeSchema = z.enum(['default', 'insensitive'])

export type QueryMode = z.infer<typeof QueryModeSchema>;

// File: NullsOrder.schema.ts

export const NullsOrderSchema = z.enum(['first', 'last'])

export type NullsOrder = z.infer<typeof NullsOrderSchema>;

// File: JsonNullValueFilter.schema.ts

export const JsonNullValueFilterSchema = z.enum(['DbNull', 'JsonNull', 'AnyNull'])

export type JsonNullValueFilter = z.infer<typeof JsonNullValueFilterSchema>;

// File: PurchaseType.schema.ts

export const PurchaseTypeSchema = z.enum(['SUBSCRIPTION', 'ONE_TIME'])

export type PurchaseType = z.infer<typeof PurchaseTypeSchema>;

// File: User.schema.ts

export const UserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  image: z.string().nullish(),
  createdAt: z.date(),
  updatedAt: z.date(),
  username: z.string().nullish(),
  displayUsername: z.string().nullish(),
  role: z.string().nullish(),
  banned: z.boolean().nullish(),
  banReason: z.string().nullish(),
  banExpires: z.date().nullish(),
  onboardingComplete: z.boolean(),
  paymentsCustomerId: z.string().nullish(),
  locale: z.string().nullish(),
  twoFactorEnabled: z.boolean().nullish(),
});

export type UserType = z.infer<typeof UserSchema>;


// File: Session.schema.ts

export const SessionSchema = z.object({
  id: z.string(),
  expiresAt: z.date(),
  ipAddress: z.string().nullish(),
  userAgent: z.string().nullish(),
  userId: z.string(),
  impersonatedBy: z.string().nullish(),
  activeOrganizationId: z.string().nullish(),
  token: z.string(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type SessionType = z.infer<typeof SessionSchema>;


// File: Account.schema.ts

export const AccountSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  providerId: z.string(),
  userId: z.string(),
  accessToken: z.string().nullish(),
  refreshToken: z.string().nullish(),
  idToken: z.string().nullish(),
  expiresAt: z.date().nullish(),
  password: z.string().nullish(),
  accessTokenExpiresAt: z.date().nullish(),
  refreshTokenExpiresAt: z.date().nullish(),
  scope: z.string().nullish(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type AccountType = z.infer<typeof AccountSchema>;


// File: Verification.schema.ts

export const VerificationSchema = z.object({
  id: z.string(),
  identifier: z.string(),
  value: z.string(),
  expiresAt: z.date(),
  createdAt: z.date().nullish(),
  updatedAt: z.date().nullish(),
});

export type VerificationType = z.infer<typeof VerificationSchema>;


// File: Passkey.schema.ts

export const PasskeySchema = z.object({
  id: z.string(),
  name: z.string().nullish(),
  publicKey: z.string(),
  userId: z.string(),
  credentialID: z.string(),
  counter: z.number().int(),
  deviceType: z.string(),
  backedUp: z.boolean(),
  transports: z.string().nullish(),
  aaguid: z.string().nullish(),
  createdAt: z.date().nullish(),
});

export type PasskeyType = z.infer<typeof PasskeySchema>;


// File: TwoFactor.schema.ts

export const TwoFactorSchema = z.object({
  id: z.string(),
  secret: z.string(),
  backupCodes: z.string(),
  userId: z.string(),
  verified: z.boolean().default(true).nullish(),
  failedVerificationCount: z.number().int().nullish(),
  lockedUntil: z.date().nullish(),
});

export type TwoFactorType = z.infer<typeof TwoFactorSchema>;


// File: Organization.schema.ts

export const OrganizationSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string().nullish(),
  logo: z.string().nullish(),
  createdAt: z.date(),
  metadata: z.string().nullish(),
  paymentsCustomerId: z.string().nullish(),
});

export type OrganizationType = z.infer<typeof OrganizationSchema>;


// File: Member.schema.ts

export const MemberSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  userId: z.string(),
  role: z.string(),
  createdAt: z.date(),
});

export type MemberType = z.infer<typeof MemberSchema>;


// File: Invitation.schema.ts

export const InvitationSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  email: z.string(),
  role: z.string().nullish(),
  status: z.string(),
  createdAt: z.date(),
  expiresAt: z.date(),
  inviterId: z.string(),
});

export type InvitationType = z.infer<typeof InvitationSchema>;


// File: Purchase.schema.ts

export const PurchaseSchema = z.object({
  id: z.string(),
  organizationId: z.string().nullish(),
  userId: z.string().nullish(),
  type: PurchaseTypeSchema,
  customerId: z.string(),
  subscriptionId: z.string().nullish(),
  productId: z.string(),
  status: z.string().nullish(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type PurchaseModel = z.infer<typeof PurchaseSchema>;

// File: AiChat.schema.ts

export const AiChatSchema = z.object({
  id: z.string(),
  organizationId: z.string().nullish(),
  userId: z.string().nullish(),
  title: z.string().nullish(),
  messages: z.unknown().refine((val) => { const getDepth = (obj: unknown, depth: number = 0): number => { if (depth > 10) return depth; if (obj === null || typeof obj !== 'object') return depth; const values = Object.values(obj as Record<string, unknown>); if (values.length === 0) return depth; return Math.max(...values.map(v => getDepth(v, depth + 1))); }; return getDepth(val) <= 10; }, "JSON nesting depth exceeds maximum of 10").default("[]"),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type AiChatType = z.infer<typeof AiChatSchema>;


// File: CampaignReport.schema.ts

export const CampaignReportSchema = z.object({
  id: z.string(),
  userId: z.string().nullish(),
  organizationId: z.string().nullish(),
  revision: z.string(),
  attributionSource: z.unknown().refine((val) => { const getDepth = (obj: unknown, depth: number = 0): number => { if (depth > 10) return depth; if (obj === null || typeof obj !== 'object') return depth; const values = Object.values(obj as Record<string, unknown>); if (values.length === 0) return depth; return Math.max(...values.map(v => getDepth(v, depth + 1))); }; return getDepth(val) <= 10; }, "JSON nesting depth exceeds maximum of 10").nullish(),
});

export type CampaignReportType = z.infer<typeof CampaignReportSchema>;


// File: WorkspaceCostSettings.schema.ts

export const WorkspaceCostSettingsSchema = z.object({
  id: z.string(),
  userId: z.string().nullish(),
  organizationId: z.string().nullish(),
  currency: z.string(),
  productCostBps: z.number().int(),
  paymentFeeBps: z.number().int(),
  fixedPaymentFeeMinor: z.bigint(),
  fulfillmentCostMinor: z.bigint(),
});

export type WorkspaceCostSettingsType = z.infer<typeof WorkspaceCostSettingsSchema>;


// File: CampaignDailyFact.schema.ts

export const CampaignDailyFactSchema = z.object({
  reportId: z.string(),
  date: z.string(),
  channel: z.string(),
  campaign: z.string(),
  currency: z.string(),
  sales: z.bigint(),
  refunds: z.bigint(),
  spend: z.bigint().nullish(),
  costs: z.bigint().nullish(),
  orders: z.number().int().nullish(),
});

export type CampaignDailyFactType = z.infer<typeof CampaignDailyFactSchema>;


// File: BlogPost.schema.ts

export const BlogPostSchema = z.object({
  id: z.string(),
  title: z.string(),
  slug: z.string(),
  excerpt: z.string().nullish(),
  content: z.unknown().refine((val) => { const getDepth = (obj: unknown, depth: number = 0): number => { if (depth > 10) return depth; if (obj === null || typeof obj !== 'object') return depth; const values = Object.values(obj as Record<string, unknown>); if (values.length === 0) return depth; return Math.max(...values.map(v => getDepth(v, depth + 1))); }; return getDepth(val) <= 10; }, "JSON nesting depth exceeds maximum of 10"),
  image: z.string().nullish(),
  authorId: z.string(),
  published: z.boolean(),
  locale: z.string().default("en"),
  tags: z.array(z.string()),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type BlogPostType = z.infer<typeof BlogPostSchema>;


// File: ProductUpdate.schema.ts

export const ProductUpdateSchema = z.object({
  id: z.string(),
  title: z.string(),
  content: z.unknown().refine((val) => { const getDepth = (obj: unknown, depth: number = 0): number => { if (depth > 10) return depth; if (obj === null || typeof obj !== 'object') return depth; const values = Object.values(obj as Record<string, unknown>); if (values.length === 0) return depth; return Math.max(...values.map(v => getDepth(v, depth + 1))); }; return getDepth(val) <= 10; }, "JSON nesting depth exceeds maximum of 10"),
  type: z.string().default("product"),
  authorId: z.string(),
  published: z.boolean(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type ProductUpdateType = z.infer<typeof ProductUpdateSchema>;


// File: Connection.schema.ts

export const ConnectionSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  userId: z.string().nullish(),
  organizationId: z.string().nullish(),
  provider: z.string(),
  externalAccountId: z.string(),
  accountName: z.string(),
  encryptedAccessToken: z.string(),
  encryptedRefreshToken: z.string().nullish(),
  expiresAt: z.date().nullish(),
  scopes: z.array(z.string()),
  status: z.string().default("active"),
  lastSyncedAt: z.date().nullish(),
  lastError: z.string().nullish(),
  nextSyncAt: z.date(),
  requestedAt: z.date().nullish(),
  syncedThrough: z.date().nullish(),
  backfillUntil: z.date().nullish(),
  syncLease: z.string().nullish(),
  leaseUntil: z.date().nullish(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type ConnectionType = z.infer<typeof ConnectionSchema>;


// File: ConnectionAuthorization.schema.ts

export const ConnectionAuthorizationSchema = z.object({
  id: z.string(),
  userId: z.string(),
  workspaceId: z.string(),
  provider: z.string(),
  shop: z.string().nullish(),
  encryptedGrant: z.string().nullish(),
  expiresAt: z.date(),
  consumedAt: z.date().nullish(),
  createdAt: z.date(),
});

export type ConnectionAuthorizationType = z.infer<typeof ConnectionAuthorizationSchema>;


// File: ConnectionFact.schema.ts

export const ConnectionFactSchema = z.object({
  connectionId: z.string(),
  key: z.string(),
  date: z.string(),
  currency: z.string(),
  channel: z.string(),
  campaign: z.string(),
  campaignId: z.string().nullish(),
  sales: z.bigint(),
  refunds: z.bigint(),
  spend: z.bigint().nullish(),
  costs: z.bigint().nullish(),
  orders: z.number().int(),
  clicks: z.bigint(),
});

export type ConnectionFactType = z.infer<typeof ConnectionFactSchema>;


// File: ConnectionDay.schema.ts

export const ConnectionDaySchema = z.object({
  connectionId: z.string(),
  date: z.string(),
  currency: z.string(),
  channel: z.string(),
  campaign: z.string(),
  campaignKey: z.string(),
  campaignId: z.string().nullish(),
  sales: z.bigint(),
  refunds: z.bigint(),
  spend: z.bigint().nullish(),
  costs: z.bigint().nullish(),
  orders: z.number().int(),
  clicks: z.bigint(),
});

export type ConnectionDayType = z.infer<typeof ConnectionDaySchema>;


// File: ConnectionSyncPage.schema.ts

export const ConnectionSyncPageSchema = z.object({
  id: z.number().int(),
  connectionId: z.string(),
  lease: z.string(),
  rows: z.unknown().refine((val) => { const getDepth = (obj: unknown, depth: number = 0): number => { if (depth > 10) return depth; if (obj === null || typeof obj !== 'object') return depth; const values = Object.values(obj as Record<string, unknown>); if (values.length === 0) return depth; return Math.max(...values.map(v => getDepth(v, depth + 1))); }; return getDepth(val) <= 10; }, "JSON nesting depth exceeds maximum of 10"),
});

export type ConnectionSyncPageType = z.infer<typeof ConnectionSyncPageSchema>;

