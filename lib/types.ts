export type OrderStatus =
  | "PENDING"
  | "CONFIRMED"
  | "PROCESSING"
  | "READY_TO_SHIP"
  | "SHIPPED"
  | "PARTIAL"
  | "DELIVERED"
  | "PENDING_RETURN"
  | "RETURNED"
  | "PENDING_CANCEL"
  | "CANCELLED"
  | "PREORDER"
  | "LOST";

export type OrderSource =
  | "WEBSITE"
  | "MANUAL"
  | "FACEBOOK"
  | "PHONE"
  | "WHATSAPP"
  | "OTHER"
  | "UNKNOWN"
  | "DIRECT"
  | "INSTAGRAM"
  | "TIKTOK"
  | "EXCHANGE"
  | "MESSENGER"
  | "TALKFUZE";
export type CustomerResponseStatus =
  | "NO_RESPONSE"
  | "ON_HOLD"
  | "ADVANCE_PAYMENT"
  | "GOOD_BUT_NO_RESPONSE"
  | "CALL_BACK"
  | "INTERESTED"
  | "NOT_INTERESTED"
  | "CONFIRMED";
// Manual triage of an overdue SHIPPED order — null means "New"/not yet
// triaged. Unrelated to CustomerResponseStatus (pre-shipment follow-up).
export type OverdueResponse =
  | "CUSTOMER_CONFIRM"
  | "NO_RESPONSE"
  | "CUSTOMER_REFUSED"
  | "COURIER_CLAIM";
export type PaymentStatus = "UNPAID" | "PARTIAL" | "PAID" | "REFUNDED";
export type ShipmentStatus =
  | "NOT_SHIPPED"
  | "PROCESSING"
  | "SHIPPED"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "FAILED"
  | "RETURNED";
export type PaymentMethod = "COD" | "BKASH" | "NAGAD" | "BANK_TRANSFER" | "CARD" | "CASH" | "PAYROLL" | "OTHER";

export interface ChannelHeroCoupon {
  enabled: boolean;
  label: string;
  code: string;
  discountPercent?: number;
}

export interface ChannelHeroSlide {
  image: string;
  title?: string;
  description?: string;
  coupon?: ChannelHeroCoupon;
}

export interface ChannelTrustBadge {
  text: string;
  icon: string;
  enabled: boolean;
}

export interface ChannelComboTier {
  title: string;
  description: string;
  enabled: boolean;
  // The real discount this tier applies — e.g. 6 for "+ ৬% ছাড়". Applied to
  // the combo's own group subtotal when the order is actually created (the
  // only thing that discounts a combo line — its own quantity-tier discount
  // never also applies once it's in a combo). Optional/0 keeps the card
  // purely informational, same as before this field existed.
  discountPercent?: number;
  // Waives Settings → Other Settings → Delivery charge for the whole order
  // once this combo group's own subtotal reaches this tier — same real
  // waiver as a spend-more reward's own freeDelivery.
  freeDelivery?: boolean;
  // Marks this as the VIP tier — reaching it shows the storefront's VIP
  // banner at checkout and, once the order is placed, a real coupon the
  // backend generates on the spot (see Settings → VIP কুপন) on the
  // confirmation page.
  vip?: boolean;
}

// Settings → VIP কুপন's own discount rate — the one admin-set number every
// auto-generated VIP coupon (see VipCoupon) uses. Codes themselves are never
// admin-typed; see ChannelComboTier.vip for what triggers generating one.
export interface ChannelVipCouponSettings {
  discountPercent?: number;
}

// One row in Settings → VIP কুপন's list — a coupon the backend generated
// when some order's own combo group reached a VIP-flagged pricing tier.
// `usedOrder` is set once (and only once) a later order actually redeems it.
export interface VipCoupon {
  id: string;
  code: string;
  discountPercent: number;
  createdAt: string;
  usedAt: string | null;
  grantedOrder: { orderNumber: string; shippingName: string };
  usedOrder: { orderNumber: string; shippingName: string } | null;
}

export interface ChannelComboBanner {
  newBadge: boolean;
  title: string;
  description: string;
  tiers: ChannelComboTier[];
  enabled: boolean;
}

export interface ChannelFlashSale {
  enabled: boolean;
  endsAt: string | null;
  // Order here IS display order.
  productIds: string[];
}

// One repeatable, admin-named homepage product row (e.g. "আচার", "চকলেট") —
// Settings → Product Sections. Same shape/preview-cap (6) as ChannelFlashSale
// but there can be any number of these, and no countdown.
export interface ChannelProductSection {
  title: string;
  // Order here IS display order.
  productIds: string[];
}

// The order-confirmation page's "একই পার্সেলে যোগ করুন" upsell strip —
// Settings → Checkout Management.
export interface ChannelCheckoutUpsell {
  enabled: boolean;
  // Minutes the countdown runs for, starting when the confirmation page
  // loads — not a shared absolute deadline like ChannelFlashSale.endsAt.
  durationMinutes?: number;
  discountPercent?: number;
  // Order here IS display order.
  productIds: string[];
}

export interface ChannelCartSuggestions {
  // Order here IS display order.
  productIds: string[];
}

export interface ChannelQuizSub {
  label: string;
  description?: string;
  productIds: string[];
  // One further nesting level ("sub-sub-category") — a sub-category can
  // have its own productIds AND its own subs at the same time. On a
  // sub-category's own subs, each entry is one of the fixed
  // QUIZ_SUBSUB_PERSONAS ("নিজের জন্য" / "বাবা-মায়ের জন্য" / "শিশুর জন্য"),
  // tagged onto a product via a checkbox next to it in the admin UI rather
  // than edited as its own section — an entry only exists while its
  // productIds is non-empty; the last product unchecked from a persona
  // drops that persona's entry entirely.
  subs?: ChannelQuizSub[];
}

export interface ChannelQuizProblem {
  label: string;
  description?: string;
  subs: ChannelQuizSub[];
}

export interface ChannelReview {
  customerName: string;
  location?: string;
  rating: number;
  text: string;
  // A real product's id on this channel — resolved to name/slug live by
  // the storefront, so this never points at a stale/dead product.
  productId?: string;
  enabled?: boolean;
}

export interface ChannelHealthTip {
  title: string;
  // Real, shared Category ids — each resolved to a name/color live by the
  // storefront, so this never points at a stale/dead category.
  categoryIds?: string[];
  // Old single-category records saved before multi-select — read as a
  // 1-element categoryIds on load, never written anymore.
  categoryId?: string;
  readMinutes?: number;
  // The detail page's intro paragraph and numbered point list — order here
  // IS display order.
  description?: string;
  points?: string[];
  // The detail page's "এই সমস্যায় কাজে লাগবে" row — specific products,
  // falls back to the category above when empty. Order here IS display
  // order.
  productIds?: string[];
  enabled?: boolean;
}

// One section of the storefront's /policy page ("ডেলিভারি ও রিটার্ন নীতি") —
// a title + bulleted lines. Order here IS display order. Empty/unset on the
// channel falls back to the page's original two hardcoded sections (see the
// backend's StorefrontService.getPolicy).
export interface ChannelPolicySection {
  title: string;
  points?: string[];
  enabled?: boolean;
}

// Fixed platform palette — keep in sync with the backend's
// SOCIAL_LINK_PLATFORMS (social-link.dto.ts).
export type ChannelSocialPlatform = "facebook" | "instagram" | "youtube" | "tiktok" | "whatsapp" | "website";

export interface ChannelSocialLink {
  platform: ChannelSocialPlatform;
  url: string;
}

// One card in the storefront's "আমাদের ব্র্যান্ড" (Our Brands) row — a logo
// that links out to that brand's own website. Admin-curated, same
// enabled-toggle convention as trust badges/health tips.
export interface ChannelBrand {
  name: string;
  logoUrl: string;
  link: string;
  enabled?: boolean;
}

// One milestone row in the cart drawer's stacked "আর ৳X নিলে …" nudges —
// e.g. { amount: 1300, description: "ফ্রি ডেলিভারি" } or
// { amount: 2000, description: "১০% ছাড়", discountPercent: 10 }.
// `description` is plain admin-written text. `discountPercent` is the one
// field that's real: the storefront's order creation applies it (the
// highest-amount qualifying tier wins) to the order it creates.
export interface ChannelSpendingReward {
  amount: number;
  description: string;
  discountPercent?: number;
  freeDelivery?: boolean;
}

// One tier in the product page's buy-box quantity tiles — e.g.
// { quantity: 2, discountPercent: 5 }, { quantity: 3, discountPercent: 10 }.
// `discountPercent` is real: applied per line item when the order is
// actually created. `description` optionally overrides the tile's
// auto-generated "X% বাড়তি ছাড়" badge text.
export interface ChannelQuantityDiscount {
  quantity: number;
  discountPercent: number;
  description?: string;
}

// One admin-defined, code-redeemable coupon (Settings → Other Settings →
// Coupons) — e.g. { code: "SAVE10", discountPercent: 10 }. Checked together
// with the hero banner's own coupon code at checkout.
export interface ChannelCoupon {
  code: string;
  discountPercent: number;
  description?: string;
}

export interface ChannelThemeConfig {
  heroCoupon?: ChannelHeroCoupon;
  heroSlides?: ChannelHeroSlide[];
  // Missing (saved before this toggle existed) means on — every channel
  // that already had a banner keeps showing it.
  heroBannerEnabled?: boolean;
  trustBadges?: ChannelTrustBadge[];
  categorySlugs?: string[];
  comboBanners?: ChannelComboBanner[];
  flashSale?: ChannelFlashSale;
  productSections?: ChannelProductSection[];
  checkoutUpsell?: ChannelCheckoutUpsell;
  cartSuggestions?: ChannelCartSuggestions;
  quizProblems?: ChannelQuizProblem[];
  healthTips?: ChannelHealthTip[];
  policySections?: ChannelPolicySection[];
  reviews?: ChannelReview[];
  customerCarePhone?: string;
  socialLinks?: ChannelSocialLink[];
  brands?: ChannelBrand[];
  minimumOrderAmount?: number;
  spendingRewards?: ChannelSpendingReward[];
  quantityDiscounts?: ChannelQuantityDiscount[];
  deliveryCharge?: number;
  coupons?: ChannelCoupon[];
  vipCoupon?: ChannelVipCouponSettings;
  googleAnalyticsId?: string;
  metaPixelId?: string;
  googleTagManagerId?: string;
  googleSiteVerification?: string;
}

export interface Channel {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  logoUrl: string | null;
  isActive: boolean;
  themeConfig: ChannelThemeConfig | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelWithStats extends Channel {
  productCount: number;
  orderCount: number;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  imageUrl: string | null;
  slogan: string | null;
  description: string | null;
  parentId: string | null;
  isPublished: boolean;
}

export interface Brand {
  id: string;
  name: string;
  logoUrl: string | null;
}

export interface ProductImage {
  id: string;
  url: string;
  sortOrder: number;
}

// The findOne() include is a raw Prisma relation, not run through
// InventoryService — no computed availableStock/isLowStock here, just the
// four stored columns. Compute availableStock client-side where needed.
export interface RawInventory {
  id: string;
  productId: string;
  currentStock: number;
  reservedStock: number;
  lowStockThreshold: number;
  manufacturingDate: string | null;
  expiryDate: string | null;
  expiryAlertDays: number | null;
  updatedAt: string;
}

export interface ProductVariant {
  id: string;
  sku: string;
  unitLabel: string | null;
  basePrice: string;
  compareAtPrice: string | null;
  stock: number;
  sortOrder: number;
  imageUrl: string | null;
  isDefault: boolean;
  isActive: boolean;
}

export interface ProductSpecification {
  key: string;
  value: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  slogan: string | null;
  shortDescription: string | null;
  description: string | null;
  slug: string | null;
  specifications: ProductSpecification[] | null;
  // "কার জন্য" tags (e.g. "পরিবারের জন্য") — multi-select, unlike Origin.
  // Not a fixed enum: the New/Edit Product form's checkbox list is just the
  // distinct set already used across every product (GET /admin/products/for-who-tags).
  forWho: string[];
  costPrice: string;
  basePrice: string;
  compareAtPrice: string | null;
  unit: string;
  importCountry: string | null;
  categoryId: string | null;
  brandId: string | null;
  hasVariants: boolean;
  // The attribute name behind this product's variants (e.g. "সাইজ") — set
  // from Pricing & Variants' "Step 1 — Options" generator when exactly one
  // attribute was used. Null means no variants, variants added without
  // that generator, or more than one attribute combined.
  variantOptionLabel: string | null;
  // The single image shown wherever a small product icon is needed (order
  // lines, inventory, product lists) — distinct from `images`, the
  // storefront's full gallery. Falls back to images[0] on the backend
  // wherever it's read, so this can be null even when images exist.
  thumbnailUrl: string | null;
  isActive: boolean;
  // true = created via "Save as Draft" and never actually published — kept
  // distinct from isActive:false (explicitly deactivated) so the Products
  // list can tell the two apart. Always paired with isActive:false.
  isDraft: boolean;
  // New/Edit Product page's SEO tab — all optional, nothing else depends on
  // them being set.
  metaTitle: string | null;
  metaDescription: string | null;
  focusKeywords: string[];
  category?: Category | null;
  brand?: Brand | null;
  inventory?: RawInventory | null;
  images?: ProductImage[];
  variants?: ProductVariant[];
  // Only published (isPublished: true) rows — see ProductsService.findAll.
  channels?: { channelId: string; channel: { name: string } }[];
}

export interface ProductChannelOverride {
  channelId: string;
  channelName: string;
  channelSlug: string;
  linked: boolean;
  isPublished: boolean;
  name: string | null;
  slug: string | null;
  price: string | null;
  compareAtPrice: string | null;
  isFeatured: boolean;
  sortOrder: number;
}

export interface InventorySummary {
  productId: string;
  // Set only when this row is one specific variant's own stock (Inventory
  // page's expandVariants view) — null for a plain product row, or when
  // expandVariants wasn't requested.
  variantId: string | null;
  sku: string;
  name: string;
  imageUrl: string | null;
  isActive: boolean;
  currentStock: number;
  reservedStock: number;
  availableStock: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  expiryDate: string | null;
  expiryAlertDays: number | null;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  type: string;
  quantity: number;
  balanceAfter: number;
  note: string | null;
  createdAt: string;
  createdBy?: { id: string; name: string } | null;
  product?: { id: string; sku: string; name: string; imageUrl: string | null };
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  address: string | null;
  city: string | null;
  // Bangladesh district — auto-detected from the address (see the
  // "Auto-detect Districts" action), or set manually. Thana/upazila not
  // tracked yet.
  district: string | null;
  notes: string | null;
  createdAt: string;
  orderCount: number;
  totalSpent: number;
  lastSource: OrderSource | null;
}

export interface CustomerDetail extends Customer {
  stats: { totalOrders: number; totalSpent: number; lastOrderAt: string | null; returnedCount: number };
  ordersByChannel: {
    channelId: string | null;
    channelName: string;
    orderCount: number;
    totalSpent: number;
  }[];
  orders: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    paymentStatus: PaymentStatus;
    total: number;
    createdAt: string;
    channelName: string;
    createdByName: string | null;
  }[];
}

interface OrderBase {
  id: string;
  orderNumber: string;
  channelId: string | null;
  source: OrderSource;
  // Only meaningful when source is TALKFUZE — which platform (FACEBOOK,
  // INSTAGRAM, OTHER) Talkfuze's own API says the order came in on.
  talkfuzePlatform: OrderSource | null;
  // An in-person cash sale created via New Order's "Cash Sell" toggle —
  // CS-### order number, created straight into DELIVERED/PAID.
  isCashSell: boolean;
  // An in-person sale rung up for a staff member via New Order's "Employee
  // Sell" toggle — ES-### order number, created straight into DELIVERED,
  // paid via PaymentMethod.PAYROLL.
  isEmployeeSell: boolean;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  shipmentStatus: ShipmentStatus;
  // Empty until someone sets it from Web Orders.
  customerResponse: CustomerResponseStatus | null;
  // Manual triage of an overdue SHIPPED order — null means "New". See the
  // Edit page's "Shipped Action" card and OverdueResponse's own comment.
  overdueResponse: OverdueResponse | null;
  subtotal: string;
  discount: string;
  // The slice of `discount` an admin typed in manually — never includes
  // whatever discount the storefront itself already applied at checkout.
  // Powers the "Employee Discount Order" tag; `discount`/`total` above are
  // the real combined figures the order is actually charged.
  manualDiscount: string;
  shippingFee: string;
  total: string;
  shippingName: string;
  shippingPhone: string;
  shippingAddress: string;
  notes: string | null;
  deliveryMethod: string | null;
  // Only meaningful when status is PREORDER — see the matching column
  // comment in schema.prisma.
  preorderReason: string | null;
  preorderNotifyAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
}

// GET /admin/orders — customer/channel are select-limited subsets, not the
// full shapes findOne() returns.
export interface OrderListItem extends OrderBase {
  // Sum of this order's non-refunded payments (e.g. an advance paid at
  // order-creation time) — what's actually still owed is `total` minus
  // this, not `total` alone.
  amountPaid: number;
  invoicePrinted: boolean;
  webApproved: boolean;
  // Notes added from Order actions, oldest first.
  adminNotes: { id: string; note: string; createdAt: string; user: { name: string } | null }[];
  // The latest change (status, response, note or approval) and who made it.
  lastUpdate: { at: string; by: string | null };
  // When the order most recently entered its current status (falls back to
  // createdAt if it has never changed status) — what a status tab's Date
  // column shows, since createdAt would otherwise always be the original
  // order time even inside e.g. the RTS tab.
  statusEnteredAt: string;
  // Same idea for the Web Orders page's response-based tabs (Good But No
  // Response, No Response, On Hold, Advance Payment) — when it most recently
  // entered its current customerResponse (falls back to statusEnteredAt).
  responseEnteredAt: string;
  customer: Pick<Customer, "id" | "name" | "phone"> & { successRate: number | null; orderCount: number };
  channel: Pick<Channel, "id" | "name" | "slug"> | null;
  createdBy: { id: string; name: string } | null;
  // Which staff user gets credit for working this web order — null until
  // someone's touched it, then last-action-wins (whoever most recently
  // changed its response or approved it).
  webHandledBy: { id: string; name: string } | null;
  shipment: Pick<OrderShipment, "id" | "provider" | "status" | "externalConsignmentId"> | null;
  // Whichever of status/customerResponse/approval most recently changed,
  // and what it changed FROM — powers the Web Orders list's "From: {stage}"
  // line (see lib/web-orders.ts's previousWebOrderStage). Null for an order
  // that's never transitioned out of its very first stage.
  previousStageChange:
    | { field: "status"; previousStatus: OrderStatus }
    | { field: "customerResponse"; previousCustomerResponse: CustomerResponseStatus | null }
    | { field: "webApproved" }
    | null;
}

// GET /admin/orders/:id — full nested shapes plus history/payments/shipment.
export interface OrderDetail extends OrderBase {
  // Set by the API: whether the order has been approved from Web Orders, and
  // whether it was first saved as an Incomplete checkout.
  webApproved?: boolean;
  createdFromLead?: boolean;
  // Leads only: whether a response has been set from Order actions.
  leadResponseSet?: boolean;
  // Leads only: whether the checkout has been cancelled from Order actions.
  leadCancelled?: boolean;
  customer: Customer;
  channel: Channel | null;
  statusHistory: OrderStatusHistoryEntry[];
  timeline: TimelineEntry[];
  payments: Payment[];
  shipment: OrderShipment | null;
  // Same field as OrderListItem's own — see its comment.
  webHandledBy: { id: string; name: string } | null;
  // Same as OrderListItem's own fields of these names — the backend's
  // findOne/findByOrderNumber compute them identically.
  statusEnteredAt: string;
  responseEnteredAt: string;
}

export interface OrderShipment {
  id: string;
  courierName: string | null;
  trackingNumber: string | null;
  status: ShipmentStatus;
  provider: IntegrationProvider | null;
  integrationId: string | null;
  externalConsignmentId: string | null;
  externalTrackingCode: string | null;
  codAmount: string | null;
  createdAt: string;
  updatedAt: string;
}

interface TimelineActor {
  id: string;
  name: string;
}

export type TimelineEntry =
  | {
      type: "status";
      id: string;
      fromStatus: OrderStatus | null;
      toStatus: OrderStatus;
      note: string | null;
      changedBy: TimelineActor | null;
      createdAt: string;
    }
  | {
      type: "customer_response";
      id: string;
      fromResponse: CustomerResponseStatus | null;
      toResponse: CustomerResponseStatus | null;
      note: string | null;
      changedBy: TimelineActor | null;
      createdAt: string;
    };

export interface OrderItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: string;
  discount: string;
  total: string;
  // True when this line was added on a later edit, after the order already
  // existed, rather than part of the original order — e.g. an agent adding
  // a product to tempt a non-responsive customer. Set by the backend.
  isSuggested: boolean;
  product?: { thumbnailUrl: string | null; images: { url: string }[] };
}

export interface OrderStatusHistoryEntry {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  note: string | null;
  createdAt: string;
}

export interface Payment {
  id: string;
  method: PaymentMethod;
  amount: string;
  status: PaymentStatus;
  transactionId: string | null;
  paidAt: string | null;
}

export interface DashboardData {
  today: { orderCount: number; salesTotal: number };
  ordersByStatus: Record<OrderStatus, number>;
  ordersByChannel: {
    channelId: string | null;
    channelName: string;
    orderCount: number;
    salesTotal: number;
  }[];
  ordersBySource: { source: OrderSource; orderCount: number; salesTotal: number }[];
  lowStock: { count: number; products: InventorySummary[] };
  recentOrders: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    paymentStatus: PaymentStatus;
    total: number;
    customerName: string | null;
    channelName: string;
    source: OrderSource;
    createdAt: string;
  }[];
  salesLast7Days: { date: string; orderCount: number; salesTotal: number }[];
}

// GET /admin/reports/channel-breakdown — one channel's Orders by Source /
// Product Details tab's Activity Log — one merged, paginated timeline of
// everything ProductsService.getActivity logged for this product (create/
// update/variant/publish events plus stock movements).
export interface ProductActivityEntry {
  id: string;
  actorName: string;
  actorRole: string | null;
  message: string;
  createdAt: string;
}

export interface ProductActivityPage {
  items: ProductActivityEntry[];
  total: number;
}

// Orders by Status / employee-discount breakdown over an arbitrary date
// range. Backs the Dashboard's per-store report card trio.
export interface ChannelBreakdown {
  bySource: { source: OrderSource; orderCount: number; salesTotal: number }[];
  byStatus: Record<OrderStatus, number>;
  employeeDiscount: {
    employeeId: string;
    employeeName: string;
    orderCount: number;
    discountTotal: number;
  }[];
}

export interface TopProduct {
  productId: string;
  sku: string | null;
  name: string;
  image: string | null;
  quantitySold: number;
  revenue: number;
  returnPct: number;
}

export interface Role {
  id: string;
  name: string;
  description: string | null;
  permissions: string[];
}

export type PurchaseStatus = "DRAFT" | "ORDERED" | "RECEIVED" | "CANCELLED";

export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  createdAt: string;
}

export interface SupplierDetail extends Supplier {
  purchases: {
    id: string;
    status: PurchaseStatus;
    totalCost: string;
    createdAt: string;
    receivedAt: string | null;
  }[];
}

export interface PurchaseListItem {
  id: string;
  status: PurchaseStatus;
  totalCost: string;
  createdAt: string;
  receivedAt: string | null;
  supplier: { id: string; name: string };
  _count: { items: number };
}

export interface PurchaseDetail {
  id: string;
  status: PurchaseStatus;
  totalCost: string;
  createdAt: string;
  receivedAt: string | null;
  supplier: { id: string; name: string };
  createdBy: { id: string; name: string } | null;
  items: {
    id: string;
    productId: string;
    quantity: number;
    unitCost: string;
    total: string;
    product: { id: string; sku: string; name: string };
  }[];
}

export interface StaffUser {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  createdAt: string;
  // Profile fields — optional, purely informational (no auth/permission
  // meaning), shown on the New/Edit User form.
  avatarUrl: string | null;
  phone: string | null;
  employeeCode: string | null;
  gender: string | null;
  joiningDate: string | null;
  shift: string | null;
  designation: string | null;
  about: string | null;
  role: { id: string; name: string };
  channelIds: string[];
  // Flat union of every scope's grants — "can this user do this ANYWHERE".
  // Empty for Super Admin (always every permission, not stored per-user).
  permissions: string[];
  // The two independent sets this union is built from: "All Stores" scope
  // grants, and a separate grant list per specific store (keyed by channel
  // id). A permission can be on for one scope and off for another.
  permissionsByScope: {
    allStores: string[];
    byChannel: Record<string, string[]>;
  };
}

export interface PermissionCatalogEntry {
  key: string;
  label: string;
}

export type IntegrationProvider = "STEADFAST";
export type IntegrationStatus = "CONNECTED" | "DISCONNECTED" | "ERROR" | "DISABLED";

export interface IntegrationCredentialField {
  key: string;
  label: string;
  secret: boolean;
  placeholder?: string;
}

export interface IntegrationProviderMeta {
  provider: IntegrationProvider;
  credentialFields: IntegrationCredentialField[];
}

export interface Integration {
  id: string;
  provider: IntegrationProvider;
  label: string;
  isEnabled: boolean;
  isDefault: boolean;
  status: IntegrationStatus;
  lastTestedAt: string | null;
  lastTestSuccess: boolean | null;
  lastTestMessage: string | null;
  // Secret fields are masked (e.g. "••••1234"); never the real value.
  credentials: Record<string, string>;
  // Where the provider should POST status updates. hasWebhookSecret is
  // whether one has been generated yet — the secret itself is only ever
  // returned once, right after generating/regenerating it.
  webhookUrl: string;
  hasWebhookSecret: boolean;
  createdAt: string;
  updatedAt: string;
}

// BD Courier's own per-number delivery-success lookup — a separate
// account-wide API key, not one of the shipment-provider Integrations
// above (it doesn't book/track shipments, just reports history).
export interface BdCourierCourierStat {
  key: string;
  name: string;
  logo: string | null;
  totalParcel: number;
  successParcel: number;
  cancelledParcel: number;
  successRatio: number;
}

export interface BdCourierFraudReport {
  id: string;
  name: string;
  details: string;
  createdAt: string;
  courierName: string | null;
  courierLogo: string | null;
}

export interface BdCourierCheckResult {
  phone: string;
  summary: BdCourierCourierStat;
  couriers: BdCourierCourierStat[];
  reports: BdCourierFraudReport[];
}

// "Our Record" — our own order history for a phone number, shown
// alongside (not derived from) the BD Courier lookup above.
export interface PhoneSummary {
  isNewCustomer: boolean;
  totalOrders: number;
  shippedOrders: number;
  lastName: string | null;
  lastAddress: string | null;
}

// Who currently has a Web Order (or incomplete checkout) open — see
// lib/order-locks.ts.
export interface OrderLockHolder {
  id: string;
  name: string;
}

// GET /admin/reports/order-report — the website-to-fulfillment funnel.
export interface OrderReportMetric {
  count: number;
  amount: number;
}

export interface OrderReport {
  range: { from: string; to: string };
  totalIncoming: OrderReportMetric;
  fromWebsite: OrderReportMetric;
  approvedFromWeb: OrderReportMetric;
  approvedOutsideWeb: OrderReportMetric;
  totalOrders: OrderReportMetric;
  delivered: OrderReportMetric;
  partial: OrderReportMetric;
  cancelled: OrderReportMetric;
  returned: OrderReportMetric;
}

// GET /admin/reports/cod-report — customer delivery charge vs. what
// Steadfast actually cost (flat fee + COD cut), for parcels shipped
// through the Steadfast integration.
export interface CodReport {
  range: { from: string; to: string };
  totalParcels: OrderReportMetric;
  steadfastCharge: OrderReportMetric;
  deliveryCharge: OrderReportMetric;
  codCharge: OrderReportMetric;
  delivered: OrderReportMetric;
  returned: OrderReportMetric;
}

export type CallRequestStatus = "PENDING" | "SOLVED";

// GET /admin/call-requests — a storefront's "ফ্রি কল-পরামর্শ নিন" (free
// call consultation) leads, reviewed centrally across every store rather
// than scoped to whichever one is currently active (see the Counseling nav
// entry's centralOnly flag).
export interface CallRequest {
  id: string;
  requestCode: string;
  name: string;
  phone: string;
  problem: string;
  status: CallRequestStatus;
  channel: { name: string } | null;
  createdAt: string;
  updatedAt: string;
}

// GET /admin/analytics/overview — every storefront's traffic in one place
// (or one, via ?channelId=), not an attempt at rebuilding Google Analytics:
// just enough to answer "how many views", "what are people searching for",
// and "where from" (referrer, plus utm_source when a link was tagged).
export interface AnalyticsOverview {
  range: { from: string; to: string };
  totalPageViews: number;
  uniqueVisitors: number;
  topPaths: { path: string; count: number }[];
  topSearches: { query: string; count: number }[];
  topReferrers: { referrer: string; count: number }[];
  topUtmSources: { source: string; count: number }[];
}

// GET /admin/products/:id/analytics — fills the Product Details tab's
// Performance card "Page views" slot.
export interface ProductAnalytics {
  range: { from: string; to: string };
  totalViews: number;
  uniqueVisitors: number;
  byDay: { day: string; count: number }[];
}
