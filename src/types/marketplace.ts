// Complete type definitions for NEXUS MARKETPLACE PRO
// Integrated into NEXUS CHAT PRO without duplicating user or chat systems.

export type MarketplaceCurrency = 'BDT' | 'USD';

export type MarketplaceSellerStatus =
  | 'pending'
  | 'info_requested'
  | 'approved'
  | 'rejected'
  | 'suspended'
  | 'banned'
  | 'deactivated'
  | 'vip_grace';

export type MarketplaceAccountRole =
  | 'BUYER'
  | 'SELLER_PENDING'
  | 'VERIFIED_SELLER'
  | 'SELLER_REJECTED'
  | 'SELLER_SUSPENDED'
  | 'ADMIN';

export type MarketplaceSellerApplicationStatus =
  | 'DRAFT'
  | 'PENDING'
  | 'INFO_REQUESTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'SUSPENDED'
  | 'REACTIVATED';

export type MarketplaceProductStatus =
  | 'draft'
  | 'pending_approval'
  | 'active'
  | 'rejected'
  | 'suspended'
  | 'out_of_stock'
  | 'removed';

export type MarketplaceOrderStatus =
  | 'pending_payment'
  | 'payment_verification'
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'packaging'
  | 'ready_to_ship'
  | 'pickup_scheduled'
  | 'picked_up'
  | 'in_transit'
  | 'arrived_sorting_center'
  | 'departed_sorting_center'
  | 'arrived_destination_hub'
  | 'arrived_at_local_hub'
  | 'shipped'
  | 'out_for_delivery'
  | 'delivered'
  | 'payment_collected'
  | 'settlement_completed'
  | 'customer_unavailable'
  | 'address_issue'
  | 'rescheduled'
  | 'cancelled'
  | 'return_to_seller'
  | 'return_requested'
  | 'return_approved'
  | 'return_in_transit'
  | 'returned'
  | 'returned_to_seller'
  | 'refund_pending'
  | 'refunded'
  | 'disputed'
  | 'failed_delivery';

export type MarketplacePaymentMethod =
  | 'bkash'
  | 'nagad'
  | 'rocket'
  | 'sslcommerz'
  | 'debit_credit_card'
  | 'debit_card'
  | 'credit_card'
  | 'internet_banking'
  | 'bank_transfer'
  | 'cod'
  | 'visa'
  | 'mastercard'
  | 'amex'
  | 'paypal'
  | 'nexus_wallet';

export type MarketplacePaymentStatus =
  | 'unpaid'
  | 'pending'
  | 'processing'
  | 'awaiting_verification'
  | 'awaiting_cod_collection'
  | 'paid'
  | 'collected'
  | 'failed'
  | 'refund_pending'
  | 'refunded'
  | 'partially_refunded'
  | 'cancelled';

export type MarketplaceDeliveryMethod =
  | 'seller_delivery'
  | 'nexus_delivery'
  | 'nexus_courier'
  | 'sellers_own_courier'
  | 'courier_partner'
  | 'seller_self';

export type MarketplaceDeliveryAttemptReasonCategory =
  | 'customer_not_answering'
  | 'customer_unavailable'
  | 'address_not_found'
  | 'customer_requested_reschedule'
  | 'delivery_area_issue'
  | 'other';

export interface MarketplaceDeliveryAttemptRecord {
  id: string;
  attemptNumber: number;
  reasonCategory: MarketplaceDeliveryAttemptReasonCategory;
  reasonLabel: string;
  notes?: string;
  agentName?: string;
  courierName?: string;
  statusAfterAttempt: MarketplaceOrderStatus;
  attemptedAtMs: number;
  recordedAtMs?: number;
  locationName?: string;
  recordedByUid: string;
  recordedByRole: 'delivery' | 'seller' | 'admin' | 'courier_webhook';
}

export interface MarketplaceCustomerRescheduleRequest {
  id: string;
  preferredDateText: string;
  note: string;
  updatedInstructions?: string;
  requestedAtMs: number;
  requestedByUid: string;
}

export type MarketplaceDeliveryPartnerStatus =
  | 'pending'
  | 'approved'
  | 'suspended'
  | 'rejected';

export type MarketplaceCampaignType =
  | 'flash_sale'
  | 'daily_deals'
  | 'mega_sale'
  | 'eid'
  | 'ramadan'
  | '11_11'
  | '12_12'
  | 'black_friday'
  | 'custom';

export type MarketplaceDisputeStatus =
  | 'open'
  | 'seller_responded'
  | 'under_admin_review'
  | 'approved_refund'
  | 'approved_replacement'
  | 'rejected'
  | 'closed';

export interface MarketplaceAddress {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  alternativePhone?: string;
  email?: string;
  division: string;
  district?: string;
  upazilaThana?: string;
  city: string;
  area: string;
  streetAddress: string;
  postalCode?: string;
  deliveryInstructions?: string;
  whatsappNumber?: string;
  messengerLink?: string;
  socialLinks?: Array<{ label: string; url: string }>;
  country: string;
  isDefault: boolean;
}

export interface MarketplaceVariantOption {
  id: string;
  type: 'color' | 'size' | 'model' | 'storage' | 'custom';
  label: string;
  value: string;
  priceDeltaBdt?: number;
  stockQty?: number;
  skuSuffix?: string;
  swatchHex?: string;
}

export interface MarketplacePriceHistoryEntry {
  originalPriceBdt: number;
  sellingPriceBdt: number;
  discountPercent: number;
  changedByUid: string;
  reason?: string;
  changedAtMs: number;
}

export type MarketplaceCommissionType = 'percent' | 'fixed_bdt';

export type MarketplaceCommissionStatus =
  | 'pending'
  | 'processing'
  | 'delivered'
  | 'settlement_pending'
  | 'completed'
  | 'refunded'
  | 'cancelled';

export type MarketplaceRefundCommissionRule = 'reverse_full' | 'retain_commission' | 'proportional';

export type MarketplaceSettlementScheduleMode = 'instant' | 'hold_hours' | 'manual';

export type MarketplaceWithdrawalMethod = 'bkash' | 'nagad' | 'rocket' | 'bank_transfer';

export type MarketplaceCommissionSource = 'product' | 'campaign' | 'seller' | 'category' | 'global' | 'disabled';

export interface MarketplaceCategory {
  id: string;
  name: string;
  slug: string;
  iconName: string;
  imageUrl?: string;
  description?: string;
  subcategories: string[];
  aiKeywords?: string[];
  productCount?: number;
  commissionType?: MarketplaceCommissionType | null;
  commissionPercent?: number | null;
  commissionFixedBdt?: number | null;
  sortOrder: number;
  active: boolean;
}

export interface MarketplaceBanner {
  id: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  discountBadge?: string;
  placement?: 'hero' | 'secondary';
  targetType: 'campaign' | 'category' | 'store' | 'product' | 'search';
  targetValue: string;
  imageUrl?: string;
  accentGradient: string;
  sortOrder: number;
  active: boolean;
  startsAtMs?: number;
  endsAtMs?: number;
}

export type MarketplaceAdPlacement = 'home_top' | 'home_mid' | 'inline_feed' | 'home_bottom';
export type MarketplaceAdTargetType =
  | 'deals'
  | 'vouchers'
  | 'mall'
  | 'category'
  | 'store'
  | 'product'
  | 'external_url';
export type MarketplaceAdTheme = 'emerald_gold' | 'sunset' | 'midnight' | 'crimson';

export interface MarketplaceAd {
  id: string;
  title: string;
  subtitle: string;
  badgeLabel?: string;
  ctaLabel: string;
  imageUrl?: string;
  placement: MarketplaceAdPlacement;
  targetType: MarketplaceAdTargetType;
  targetValue: string;
  accentTheme: MarketplaceAdTheme;
  priority: number;
  active: boolean;
  startsAtMs?: number;
  endsAtMs?: number;
  impressionsCount: number;
  clicksCount: number;
  createdByUid?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MarketplaceCampaign {
  id: string;
  title: string;
  slug: string;
  type: MarketplaceCampaignType;
  description: string;
  bannerUrl?: string;
  accentColor: string;
  discountBoostPercent: number;
  commissionOverridePercent?: number | null;
  productIds: string[];
  maxQuantityPerOrder: number;
  startsAtMs: number;
  endsAtMs: number;
  active: boolean;
  createdAtMs: number;
}

export interface MarketplaceSeller {
  sellerId: string;
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  storeName: string;
  storeSlug: string;
  logoUrl: string;
  coverUrl: string;
  description: string;
  categories: string[];
  phone?: string;
  city?: string;
  verifiedBadge: boolean;
  isOfficialStore: boolean;
  isFeatured: boolean;
  status: MarketplaceSellerStatus;
  statusReason?: string;
  vipVerifiedAtApply: boolean;
  vipActiveCached: boolean;
  vipGraceUntilMs?: number | null;
  customCommissionType?: MarketplaceCommissionType | null;
  customCommissionPercent?: number | null;
  customCommissionFixedBdt?: number | null;
  ratingAvg: number;
  ratingCount: number;
  totalSalesCount: number;
  totalProductsCount: number;
  followersCount: number;
  responseRatePercent: number;
  walletBalanceBdt: number;
  pendingBalanceBdt: number;
  totalEarnedBdt: number;
  totalWithdrawnBdt: number;
  appliedAtMs: number;
  approvedAtMs?: number | null;
  updatedAtMs: number;
  // Pro Max Seller Enhancements
  officialBrandCategory?: string;
  officialTagline?: string;
  liveShoppingApproved?: boolean;
  payoutBkashNumber?: string;
  payoutNagadNumber?: string;
  payoutBankDetails?: string;
  returnPolicySummary?: string;
  deliveryZonesText?: string;
  notificationPrefs?: { newOrders: boolean; messages: boolean; reviews: boolean; lowStock: boolean };
  contactInfo?: MarketplaceSellerContactInfo;
  publicContact?: MarketplaceSellerPublicContact;
}

export type MarketplaceContactMethodId =
  | 'email'
  | 'whatsapp'
  | 'messenger'
  | 'phone'
  | 'nexus_chat'
  | 'facebook_page'
  | 'facebook_profile'
  | 'instagram'
  | 'telegram'
  | 'youtube'
  | 'website';

export interface MarketplaceSocialLinkItem {
  id: string;
  label: string;
  url: string;
}

export interface MarketplaceSellerContactChangeEntry {
  changedAtMs: number;
  actorUid: string;
  summary: string;
}

export interface MarketplaceSellerContactInfo {
  sellerName: string;
  storeName?: string;
  businessEmail: string;
  businessEmailVerified?: boolean;
  whatsappNumber: string;
  whatsappVerified?: boolean;
  messengerLink: string;
  messengerVerified?: boolean;
  businessPhone: string;
  phoneVerified?: boolean;
  storeAddress?: string;
  facebookPageUrl?: string;
  facebookProfileUrl?: string;
  instagramUrl?: string;
  telegramUrl?: string;
  youtubeUrl?: string;
  websiteUrl?: string;
  additionalSocialLinks?: MarketplaceSocialLinkItem[];
  showEmail: boolean;
  showWhatsapp: boolean;
  showMessenger: boolean;
  showPhone: boolean;
  showAddress: boolean;
  showFacebookPage?: boolean;
  showFacebookProfile?: boolean;
  showInstagram?: boolean;
  showTelegram?: boolean;
  showYoutube?: boolean;
  showWebsite?: boolean;
  verificationStatus?: 'unverified' | 'pending' | 'verified' | 'rejected';
  adminVerified?: boolean;
  adminRejectedReason?: string;
  hidePublicContact?: boolean;
  updatedAtMs: number;
  changeHistory?: MarketplaceSellerContactChangeEntry[];
}

export interface MarketplaceSellerPublicContact {
  email?: string;
  emailVerified?: boolean;
  whatsappNumber?: string;
  whatsappVerified?: boolean;
  messengerLink?: string;
  messengerVerified?: boolean;
  phone?: string;
  phoneVerified?: boolean;
  storeAddress?: string;
  facebookPageUrl?: string;
  facebookProfileUrl?: string;
  instagramUrl?: string;
  telegramUrl?: string;
  youtubeUrl?: string;
  websiteUrl?: string;
  additionalSocialLinks?: MarketplaceSocialLinkItem[];
  nexusChatEnabled?: boolean;
  verificationStatus?: 'unverified' | 'pending' | 'verified' | 'rejected';
}

export interface MarketplaceVerificationDoc {
  id: string;
  label: string;
  fileName: string;
  mimeType: string;
  dataOrUrl: string;
  uploadedAtMs: number;
}

export interface MarketplaceApplicationAuditEntry {
  action: string;
  statusAfter: MarketplaceSellerApplicationStatus;
  note: string;
  actorUid: string;
  actorEmail: string;
  actorRole: 'applicant' | 'admin' | 'system';
  atMs: number;
}

export interface MarketplaceSellerApplication {
  applicationId: string;
  applicantUid: string;
  ownerName: string;
  registeredEmail: string;
  emailVerifiedAtApply: boolean;
  phone: string;
  storeName: string;
  storeCategory: string;
  storeDescription: string;
  storeAddress: string;
  city?: string;
  logoUrl?: string;
  coverUrl?: string;
  verificationDocs: MarketplaceVerificationDoc[];
  vipVerifiedAtApply: boolean;
  status: MarketplaceSellerApplicationStatus;
  adminNote?: string;
  rejectionReason?: string;
  infoRequestMessage?: string;
  sellerId?: string | null;
  submittedAtMs: number;
  reviewedAtMs?: number | null;
  reviewedByUid?: string | null;
  reviewedByEmail?: string | null;
  auditHistory: MarketplaceApplicationAuditEntry[];
  updatedAtMs: number;
}

export interface MarketplaceProduct {
  id: string;
  sellerId: string;
  sellerOwnerUid: string;
  sellerStoreName: string;
  sellerVerified: boolean;
  sellerIsOfficial: boolean;
  name: string;
  shortDescription: string;
  fullDescription: string;
  images: string[];
  videoUrl?: string;
  originalPriceBdt: number;
  sellingPriceBdt: number;
  discountPercent: number;
  hasValidDiscount: boolean;
  categoryId: string;
  subcategory?: string;
  subcategoryId?: string;
  aiCategorized?: boolean;
  aiCategoryConfidence?: number;
  aiCategoryReason?: string;
  needsCategoryReview?: boolean;
  brand: string;
  sku: string;
  stockQty: number;
  soldCount: number;
  specifications: Record<string, string>;
  variants: MarketplaceVariantOption[];
  warrantyInfo?: string;
  deliveryInfo?: string;
  estimatedDeliveryDays: string;
  deliveryFeeBdt: number;
  freeDeliveryEligible: boolean;
  codEligible: boolean;
  returnPolicyDays: number;
  returnPolicyText?: string;
  tags: string[];
  isFeatured?: boolean;
  isTrending?: boolean;
  isBestSeller?: boolean;
  isFlashSale?: boolean;
  isDailyDeal?: boolean;
  isMegaSale?: boolean;
  isNewArrival?: boolean;
  ratingAvg: number;
  reviewCount: number;
  status: MarketplaceProductStatus;
  adminNote?: string;
  suspiciousPriceFlag?: boolean;
  suspiciousPriceReason?: string;
  priceHistory: MarketplacePriceHistoryEntry[];
  buyMoreTiers?: Array<{ minQty: number; discountPercent: number }>;
  isGiftEligible?: boolean;
  contactOverride?: MarketplaceSellerPublicContact | null;
  customCommissionType?: MarketplaceCommissionType | null;
  customCommissionPercent?: number | null;
  customCommissionFixedBdt?: number | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MarketplaceCartItem {
  id: string;
  productId: string;
  sellerId: string;
  quantity: number;
  selectedVariants: Record<string, string>;
  unitPriceBdt: number;
  addedAtMs: number;
  productSnapshot?: {
    name: string;
    image: string;
    originalPriceBdt: number;
    sellingPriceBdt: number;
    discountPercent: number;
    stockQty: number;
    sellerStoreName: string;
    codEligible: boolean;
    deliveryFeeBdt: number;
    freeDeliveryEligible: boolean;
    estimatedDeliveryDays: string;
  };
}

export interface MarketplaceOrderItem {
  productId: string;
  name: string;
  categoryId?: string;
  image: string;
  sku: string;
  quantity: number;
  selectedVariants: Record<string, string>;
  unitOriginalPriceBdt: number;
  unitPriceBdt: number;
  discountPercent: number;
  lineSubtotalBdt: number;
  commissionPercent: number;
  commissionAmountBdt: number;
  sellerNetBdt: number;
  warrantyInfo?: string;
  returnPolicyDays: number;
}

export type MarketplaceTrackingSource = 'gps' | 'courier_api' | 'manual_scan' | 'system';

export interface MarketplaceTrackingEvent {
  status: MarketplaceOrderStatus;
  note: string;
  actorRole: 'buyer' | 'seller' | 'delivery' | 'admin' | 'system';
  actorUid: string;
  location?: string;
  locationName?: string;
  lat?: number;
  lng?: number;
  accuracyMeters?: number;
  source?: MarketplaceTrackingSource;
  courierName?: string;
  timestampMs: number;
}

export interface MarketplaceOrderStatusHistoryEntry {
  fromStatus?: MarketplaceOrderStatus;
  toStatus: MarketplaceOrderStatus;
  note: string;
  actorRole: 'buyer' | 'seller' | 'delivery' | 'admin' | 'system';
  actorUid: string;
  atMs: number;
}

export interface MarketplaceFulfillmentGroup {
  groupId: string;
  orderId: string;
  sellerId: string;
  sellerOwnerUid: string;
  sellerStoreName: string;
  items: MarketplaceOrderItem[];
  subtotalBdt: number;
  deliveryFeeBdt: number;
  sellerCouponDiscountBdt: number;
  platformCouponShareBdt: number;
  commissionTotalBdt: number;
  sellerNetEarningsBdt: number;
  status: MarketplaceOrderStatus;
  deliveryMethod: MarketplaceDeliveryMethod;
  deliveryFeePayer?: 'buyer' | 'seller' | 'free';
  selfDeliveryPerson?: {
    name: string;
    phone: string;
    photoUrl?: string;
  } | null;
  assignedDeliveryPartnerId?: string | null;
  assignedDeliveryPartnerName?: string | null;
  assignedDeliveryPartnerPhone?: string | null;
  assignedDeliveryPartnerPhoto?: string | null;
  assignedDeliveryAgentWhatsapp?: string | null;
  deliveryAccepted?: boolean | null;
  deliveryRejectedReason?: string | null;
  deliveryConfirmation?: MarketplaceDeliveryConfirmation | null;
  deliveryAssignmentId?: string | null;
  deliveryAssignmentNotes?: string | null;
  assignedByUid?: string | null;
  assignedByEmail?: string | null;
  assignedAtMs?: number | null;
  trackingNumber?: string;
  courierName?: string;
  courierCode?: string;
  courierLogoUrl?: string;
  courierSupportPhone?: string;
  courierSupportUrl?: string;
  courierProvider?: 'pathao' | 'steadfast' | 'redx' | 'ecourier' | 'manual' | string;
  courierConsignmentId?: string | null;
  courierMode?: 'api_live' | 'manual_scan_only';
  trackingUrl?: string;
  shippingLabelCode?: string;
  packingSlipCode?: string;
  estimatedDeliveryMs?: number | null;
  pickupLocationName?: string;
  pickupLat?: number;
  pickupLng?: number;
  latestLocationName?: string;
  latestLat?: number;
  latestLng?: number;
  latestAccuracyMeters?: number;
  latestLocationAtMs?: number | null;
  latestLocationSource?: MarketplaceTrackingSource;
  liveLocationSharingActive?: boolean;
  deliveryAttempts?: MarketplaceDeliveryAttemptRecord[];
  deliveryAttemptCount?: number;
  customerRescheduleRequests?: MarketplaceCustomerRescheduleRequest[];
  deliveredAtMs?: number | null;
  cancelledAtMs?: number | null;
  cancelReason?: string;
  sellerRejectedReason?: string;
  returnToSellerReason?: string;
  returnToSellerNotes?: string;
  returnToSellerProofPhotos?: string[];
  returnToSellerInitiatedAtMs?: number | null;
  returnToSellerConfirmedAtMs?: number | null;
  returnToSellerConfirmedByUid?: string | null;
  invoiceId?: string;
  codCollected: boolean;
  codCollectedAtMs?: number | null;
  codSettled: boolean;
  courierSettlementStatus?: 'unsettled' | 'pending' | 'settled' | 'disputed';
  courierRemittanceRef?: string;
  courierSettledAtMs?: number | null;
  courierRemittedBdt?: number;
  otpVerified?: boolean;
  otpVerifiedAtMs?: number | null;
  otpOverrideReason?: string | null;
  earningsCredited: boolean;
  earningsCreditedAtMs?: number | null;
  statusHistory?: MarketplaceOrderStatusHistoryEntry[];
  trackingEvents: MarketplaceTrackingEvent[];
  buyerAvatar?: string;
  buyerPhone?: string;
  buyerEmail?: string;
  buyerWhatsapp?: string;
  buyerMessenger?: string;
  buyerSocialLinks?: Array<{ label: string; url: string }>;
  updatedAtMs: number;
}

export interface MarketplaceDeliveryConfirmation {
  orderId: string;
  groupId: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveredByPartnerId: string;
  deliveredByName: string;
  deliveredAtMs: number;
  paymentCollectionStatus: 'prepaid' | 'cod_collected' | 'cod_pending';
  codAmountBdt: number;
  deliveryNotes?: string;
  customerConfirmed: boolean;
  proofType: 'photo' | 'otp' | 'photo_and_otp';
  proofPhotoUrl?: string | null;
  otpVerified?: boolean;
  otpCodeMasked?: string | null;
}

export interface MarketplaceOrder {
  orderId: string;
  orderCode?: string; // Sequential unique NX-YYYYMMDD-000001
  verificationToken?: string; // Opaque non-PII QR verification token
  buyerUid: string;
  buyerName: string;
  buyerEmail: string;
  buyerAvatar?: string;
  buyerPhone?: string;
  buyerWhatsapp?: string;
  buyerMessenger?: string;
  buyerSocialLinks?: Array<{ label: string; url: string }>;
  idempotencyKey: string;
  shippingAddress: MarketplaceAddress;
  currencyDisplay: MarketplaceCurrency;
  exchangeRateUsdToBdt: number;
  itemsSubtotalBdt: number;
  deliveryFeeTotalBdt: number;
  marketplaceFeeBdt?: number;
  deliveryMethod?: MarketplaceDeliveryMethod;
  buyerConfirmed?: boolean;
  codRiskScore?: number;
  codRiskLevel?: 'low' | 'medium' | 'high';
  codRiskReasons?: string[];
  couponCode?: string | null;
  couponDiscountBdt: number;
  platformDiscountBdt: number;
  rewardPointsUsed: number;
  rewardDiscountBdt: number;
  coinsUsed?: number;
  coinDiscountBdt?: number;
  bundleDiscountBdt?: number;
  giftWrapFeeBdt?: number;
  isGift?: boolean;
  giftDetails?: {
    recipientName: string;
    recipientPhoneMasked: string;
    giftMessage: string;
    giftWrapping: boolean;
    notifyRecipient: boolean;
  } | null;
  affiliateRefCode?: string | null;
  grandTotalBdt: number;
  commissionTotalBdt: number;
  platformRevenueBdt: number;
  paymentMethod: MarketplacePaymentMethod;
  paymentStatus: MarketplacePaymentStatus;
  paymentId: string;
  paymentReference?: string;
  codCollectedAmountBdt: number;
  status: MarketplaceOrderStatus;
  fulfillmentGroups: MarketplaceFulfillmentGroup[];
  cancelReason?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MarketplacePayment {
  paymentId: string;
  orderId: string;
  buyerUid: string;
  buyerName: string;
  method: MarketplacePaymentMethod;
  providerLabel: string;
  amountBdt: number;
  amountUsd: number;
  exchangeRateUsdToBdt: number;
  status: MarketplacePaymentStatus;
  externalTxId?: string;
  senderAccount?: string;
  proofNote?: string;
  bankTxId?: string;
  refundedAmountBdt: number;
  verificationMode: 'atomic_internal' | 'manual_admin_review' | 'cod_delivery_confirm' | 'external_gateway';
  verifiedByUid?: string;
  verifiedAtMs?: number | null;
  failureReason?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MarketplaceReview {
  id: string;
  productId: string;
  sellerId: string;
  orderId: string;
  buyerUid: string;
  buyerName: string;
  buyerAvatar?: string;
  rating: number;
  qualityRating?: number;
  packagingRating?: number;
  deliveryRating?: number;
  title: string;
  comment: string;
  photos: string[];
  videos?: string[];
  verifiedPurchase: boolean;
  helpfulCount: number;
  helpfulUids: string[];
  reportedCount: number;
  reportedByUids?: string[];
  reportedReasons?: string[];
  flaggedFake: boolean;
  sellerReply?: string;
  sellerRepliedAtMs?: number | null;
  edited?: boolean;
  updatedAtMs?: number;
  status: 'published' | 'hidden' | 'removed';
  createdAtMs: number;
}

export type MarketplaceReviewSortFilter =
  | 'relevant'
  | 'newest'
  | 'highest'
  | 'lowest'
  | 'with_photos'
  | 'with_videos';

export interface MarketplaceReviewBreakdown {
  total: number;
  average: number;
  counts: { 5: number; 4: number; 3: number; 2: number; 1: number };
  subRatings: {
    qualityAvg: number;
    packagingAvg: number;
    deliveryAvg: number;
    count: number;
  };
}

export type MarketplaceCancellationReasonCategory =
  | 'buyer_change_of_mind'
  | 'buyer_found_better_price'
  | 'buyer_wrong_order'
  | 'buyer_delivery_delay_concern'
  | 'buyer_address_change'
  | 'buyer_payment_issue'
  | 'seller_mistake'
  | 'out_of_stock'
  | 'courier_issue'
  | 'damaged_in_transit'
  | 'system_error'
  | 'other';

export interface MarketplaceCancellationRecord {
  id: string;
  orderId: string;
  groupId?: string;
  buyerUid: string;
  buyerName: string;
  reason: string;
  reasonCategory: MarketplaceCancellationReasonCategory;
  countsAgainstBuyer: boolean;
  exemptReason?: string;
  actorRole: 'buyer' | 'seller' | 'admin' | 'system';
  createdAtMs: number;
}

export interface MarketplaceCancellationAppeal {
  id: string;
  buyerUid: string;
  buyerName: string;
  reason: string;
  details: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAtMs: number;
  reviewedAtMs?: number | null;
  reviewedByUid?: string | null;
  adminNote?: string;
}

export interface MarketplaceBuyerRestrictionRecord {
  uid: string;
  displayName: string;
  email: string;
  avatarUrl?: string;
  totalOrders: number;
  completedOrders: number;
  totalCancelledOrders: number;
  eligibleCancellationCount: number;
  exemptCancellationCount: number;
  status: 'active' | 'restricted' | 'blocked';
  restrictionReason?: string;
  restrictedAtMs?: number | null;
  restrictedUntilMs?: number | null;
  autoRestricted: boolean;
  lastCancellationAtMs?: number | null;
  appeals: MarketplaceCancellationAppeal[];
  cancellationLogs: MarketplaceCancellationRecord[];
  adminNote?: string;
  updatedAtMs: number;
}

export interface MarketplaceProtectionConfig {
  autoRestrictEnabled: boolean;
  cancellationThreshold: number;
  defaultRestrictionDays: number;
  updatedAtMs: number;
  updatedByUid?: string;
}

export interface MarketplaceCoupon {
  id: string;
  code: string;
  title: string;
  subtitle?: string;
  badgeText?: string;
  scope: 'platform' | 'category' | 'seller' | 'free_delivery';
  categoryIds?: string[];
  sellerId?: string | null;
  discountType: 'percent' | 'fixed_bdt';
  discountValue: number;
  maxDiscountBdt?: number | null;
  minOrderAmountBdt: number;
  usageLimitTotal: number;
  usageLimitPerUser: number;
  usedCount: number;
  usedByMap?: Record<string, number>;
  claimedByMap?: Record<string, number>;
  collectible?: boolean;
  accentTheme?: 'orange' | 'emerald' | 'dark' | 'purple';
  startsAtMs: number;
  endsAtMs: number;
  active: boolean;
  createdByUid: string;
  createdAtMs: number;
}

export interface MarketplaceDispute {
  id: string;
  orderId: string;
  groupId: string;
  productId: string;
  productName: string;
  buyerUid: string;
  buyerName: string;
  sellerId: string;
  sellerStoreName: string;
  type: 'return' | 'refund' | 'damaged' | 'wrong_item' | 'missing_item' | 'cod_issue';
  reason: string;
  evidenceImages: string[];
  requestedAmountBdt: number;
  status: MarketplaceDisputeStatus;
  sellerResponse?: string;
  sellerEvidenceImages?: string[];
  sellerRespondedAtMs?: number | null;
  adminResolutionNote?: string;
  refundAmountBdt?: number;
  resolvedByUid?: string;
  resolvedAtMs?: number | null;
  auditHistory: Array<{
    action: string;
    actorUid: string;
    actorRole: 'buyer' | 'seller' | 'admin';
    note: string;
    atMs: number;
  }>;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MarketplaceDeliveryPartner {
  partnerId: string;
  uid: string;
  name: string;
  phone: string;
  email: string;
  profilePhotoUrl?: string;
  nidNumber?: string;
  nidDocUrl?: string;
  presentAddress?: string;
  permanentAddress?: string;
  district?: string;
  upazila?: string;
  deliveryZone?: string;
  emergencyContact?: string;
  vehicleType: 'bike' | 'bicycle' | 'van' | 'car' | 'courier_hub';
  vehicleRegNumber?: string;
  payoutMethod?: 'bkash' | 'nagad' | 'rocket' | 'bank_transfer';
  payoutAccount?: string;
  serviceAreas: string[];
  feePerParcelBdt: number;
  status: MarketplaceDeliveryPartnerStatus;
  completedDeliveries: number;
  failedDeliveries: number;
  codCollectedPendingBdt: number;
  codSettledTotalBdt: number;
  appliedAtMs: number;
  approvedAtMs?: number | null;
  updatedAtMs: number;
}

export interface MarketplaceLedgerEntry {
  id: string;
  sellerId?: string | null;
  orderId?: string | null;
  groupId?: string | null;
  paymentId?: string | null;
  type:
    | 'sale_credit'
    | 'commission_fee'
    | 'commission_settlement'
    | 'commission_reversal'
    | 'refund_debit'
    | 'payout_debit'
    | 'cod_collection'
    | 'cod_settlement'
    | 'reward_issued';
  amountBdt: number;
  netEffectBdt: number;
  description: string;
  actorUid: string;
  createdAtMs: number;
}

export interface MarketplaceAuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: 'admin' | 'seller' | 'buyer' | 'delivery' | 'system';
  action: string;
  targetType:
    | 'config'
    | 'seller'
    | 'product'
    | 'order'
    | 'payment'
    | 'dispute'
    | 'review'
    | 'coupon'
    | 'campaign'
    | 'delivery_partner'
    | 'seller_application'
    | 'invoice'
    | 'return'
    | 'refund'
    | 'settlement'
    | 'shipment';
  targetId: string;
  details: string;
  createdAtMs: number;
}

export interface MarketplaceInvoiceLineItem {
  productId: string;
  name: string;
  sku: string;
  image?: string;
  quantity: number;
  selectedVariants: Record<string, string>;
  unitOriginalPriceBdt: number;
  unitPriceBdt: number;
  discountPercent: number;
  lineSubtotalBdt: number;
  sellerId: string;
  sellerStoreName: string;
  groupId: string;
}

export interface MarketplaceInvoiceParcelInfo {
  groupId: string;
  sellerId: string;
  sellerStoreName: string;
  sellerContactPublic?: string;
  courierName?: string;
  trackingNumber?: string;
  shippingLabelCode?: string;
  status: MarketplaceOrderStatus;
  deliveryFeeBdt: number;
  subtotalBdt: number;
  codCollectBdt: number;
}

export interface MarketplaceInvoice {
  invoiceId: string;
  invoiceNumber: string; // e.g. INV-2026-000123
  orderCode?: string; // e.g. NX-20261231-000001
  verificationToken?: string; // Opaque non-PII token encoded in QR
  orderId: string;
  buyerUid: string;
  buyerName: string;
  buyerEmail: string;
  shippingAddress: MarketplaceAddress;
  deliveryInstructions?: string;
  paymentMethod: MarketplacePaymentMethod;
  paymentStatus: MarketplacePaymentStatus;
  paymentReference?: string;
  currencyDisplay: MarketplaceCurrency;
  exchangeRateUsdToBdt: number;
  items: MarketplaceInvoiceLineItem[];
  parcels?: MarketplaceInvoiceParcelInfo[];
  branding?: {
    title: string;
    subtitle: string;
    supportContact: string;
    footerNote: string;
    layout: 'official_a4' | 'compact_thermal';
  };
  itemsSubtotalBdt: number;
  totalDiscountBdt: number;
  couponCode?: string | null;
  couponDiscountBdt: number;
  rewardDiscountBdt: number;
  deliveryFeeTotalBdt: number;
  taxRatePercent: number;
  taxAmountBdt: number;
  grandTotalBdt: number;
  issuedAtMs: number;
  immutable: true;
}

export type MarketplaceReturnStatus =
  | 'return_requested'
  | 'under_review'
  | 'return_approved'
  | 'return_rejected'
  | 'pickup_scheduled'
  | 'pickup_assigned'
  | 'picked_up_from_buyer'
  | 'return_in_transit'
  | 'arrived_at_return_hub'
  | 'out_for_return_delivery'
  | 'returned'
  | 'returned_to_seller'
  | 'inspection_in_progress'
  | 'approved_for_refund'
  | 'refund_pending'
  | 'refund_processing'
  | 'refunded'
  | 'return_closed'
  | 'pickup_failed'
  | 'return_delivery_failed'
  | 'lost_parcel'
  | 'damaged_during_return'
  | 'dispute_opened';

export interface MarketplaceReturnItem {
  productId: string;
  name: string;
  sku?: string;
  image?: string;
  orderedQuantity: number;
  returnQuantity: number;
  unitPriceBdt: number;
  lineRefundBdt: number;
  selectedVariants?: Record<string, string>;
}

export interface MarketplaceReturnInspectionReport {
  inspectedByUid: string;
  inspectedAtMs: number;
  parcelCondition: 'intact' | 'opened' | 'damaged' | 'missing_items';
  productCondition: 'unused_original' | 'used_resellable' | 'defective_verified' | 'damaged_by_buyer' | 'wrong_item_returned';
  missingAccessories: boolean;
  missingAccessoriesNote?: string;
  inspectionPhotos: string[];
  notes: string;
  decision: 'approve_refund' | 'partial_refund' | 'reject_escalate';
  approvedRefundAmountBdt?: number;
}

export interface MarketplaceReturnRequest {
  returnId: string;
  orderId: string;
  groupId: string;
  sellerId: string;
  sellerStoreName: string;
  buyerUid: string;
  buyerName: string;
  reason: string;
  description: string;
  evidenceImages: string[];
  evidenceVideoUrl?: string;
  items?: MarketplaceReturnItem[];
  isPartial?: boolean;
  requestedAmountBdt: number;
  approvedRefundAmountBdt?: number;
  refundBreakdown?: {
    itemsSubtotalBdt: number;
    couponDiscountDeductedBdt: number;
    taxRefundBdt: number;
    deliveryFeeRefundBdt: number;
    returnPickupFeeDeductedBdt: number;
    commissionAdjustedBdt: number;
    totalRefundBdt: number;
    isPartial: boolean;
  } | null;
  includeDeliveryFeeRefund?: boolean;
  preferredRefundMethod?: MarketplacePaymentMethod | 'bkash' | 'nagad' | 'rocket' | 'bank_transfer';
  preferredRefundAccount?: string;
  idempotencyKey?: string;
  deadlineAtMs?: number;
  status: MarketplaceReturnStatus;
  sellerNote?: string;
  rejectionReason?: string;
  adminNote?: string;
  disputeOpenedByUid?: string | null;
  disputeReason?: string;
  refundId?: string | null;
  reverseDeliveryMethod?: 'courier_partner' | 'seller_self';
  returnCourierProvider?: 'pathao' | 'steadfast' | 'redx' | 'manual';
  returnCourierName?: string;
  returnCourierMode?: 'api_live' | 'manual_scan_only';
  returnTrackingNumber?: string;
  returnConsignmentId?: string | null;
  assignedReturnPartnerId?: string | null;
  returnPickupRiderName?: string;
  returnPickupRiderPhone?: string;
  pickupScheduledAtMs?: number | null;
  pickupFailedReason?: string;
  pickupRescheduleCount?: number;
  handoverOtpVerified?: boolean;
  handoverOtpVerifiedAtMs?: number | null;
  receiptOtpVerified?: boolean;
  receiptOtpVerifiedAtMs?: number | null;
  inspectionReport?: MarketplaceReturnInspectionReport | null;
  history: Array<{
    action: string;
    statusAfter: MarketplaceReturnStatus;
    note: string;
    actorUid: string;
    actorRole: 'buyer' | 'seller' | 'admin' | 'delivery' | 'system';
    atMs: number;
  }>;
  createdAtMs: number;
  updatedAtMs: number;
}

export type MarketplaceRefundStatus = 'pending' | 'approved' | 'processing' | 'completed' | 'refunded' | 'failed' | 'rejected';

export interface MarketplaceRefundRecord {
  refundId: string;
  orderId: string;
  groupId: string;
  paymentId: string;
  returnId?: string | null;
  buyerUid: string;
  buyerName: string;
  sellerId: string;
  paymentMethod: MarketplacePaymentMethod;
  amountBdt: number;
  itemsRefundBdt?: number;
  deliveryFeeRefundBdt?: number;
  taxRefundBdt?: number;
  returnPickupFeeDeductedBdt?: number;
  couponDiscountDeductedBdt?: number;
  commissionAdjustedBdt?: number;
  refundDestinationMethod?: string;
  refundDestinationAccount?: string;
  codCollectedVerified?: boolean;
  payoutMode?: 'gateway_api' | 'manual_reference';
  status: MarketplaceRefundStatus;
  reason: string;
  source: 'cancellation' | 'return' | 'dispute' | 'admin_manual' | 'exceptional_admin';
  refundReference?: string;
  failureReason?: string;
  processedByUid?: string | null;
  processedAtMs?: number | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MarketplaceCategoryReturnPolicy {
  categoryId: string;
  returnable: boolean;
  windowDays: number;
  requiresVideoEvidence?: boolean;
  pickupFeeBdt?: number;
}

export interface MarketplaceSellerPenalty {
  penaltyId: string;
  sellerId: string;
  sellerStoreName: string;
  returnId?: string | null;
  amountBdt: number;
  reason: string;
  policyClause: string;
  status: 'applied' | 'waived';
  createdByUid: string;
  createdAtMs: number;
}

export interface MarketplaceSellerSettlement {
  settlementId: string;
  sellerId: string;
  sellerStoreName: string;
  amountBdt: number;
  method: 'bank_transfer' | 'bkash' | 'nagad' | 'rocket' | 'manual';
  referenceNote: string;
  status: 'paid' | 'pending' | 'failed';
  createdByUid: string;
  createdAtMs: number;
}

export interface MarketplaceCourierProviderStatus {
  id: 'pathao' | 'steadfast' | 'redx' | 'ecourier' | 'manual' | string;
  label: string;
  code?: string;
  logoUrl?: string;
  isCustom?: boolean;
  configured: boolean;
  hasStoredCredentials?: boolean;
  enabled?: boolean;
  environment?: 'sandbox' | 'production';
  apiBaseUrl?: string;
  supportPhone?: string;
  supportUrl?: string;
  webhookConfigured?: boolean;
  mode: 'api_live' | 'manual_scan_only';
  baseDeliveryFeeBdt?: number;
  codChargePercent?: number;
  remittanceCycleDays?: number;
  requiredEnvVars: string[];
  note: string;
}

export interface MarketplaceCourierRemittance {
  id: string;
  courierProvider: 'pathao' | 'steadfast' | 'redx' | 'ecourier' | 'manual' | string;
  groupIds: string[];
  totalCodCollectedBdt: number;
  courierFeeDeductedBdt: number;
  codFeeDeductedBdt: number;
  netRemittedBdt: number;
  referenceNumber: string;
  status: 'pending' | 'reconciled' | 'discrepancy';
  note?: string;
  reconciledByUid: string;
  createdAtMs: number;
}

export interface MarketplaceProfileVisibility {
  showBuyerBadge: boolean;
  showSellerBadge: boolean;
  showStoreOnPublicProfile: boolean;
  showProductsOnPublicProfile: boolean;
  showPublicReviews: boolean;
  showStoreFollowers: boolean;
  showShoppingCollections: boolean;
}

export interface MarketplaceShoppingCollection {
  id: string;
  title: string;
  description?: string;
  productIds: string[];
  isPublic: boolean;
  createdAtMs: number;
}

export interface MarketplacePublicIdentity {
  uid: string;
  isBuyer: boolean;
  isVerifiedSeller: boolean;
  sellerStatus: MarketplaceSellerStatus | 'none';
  sellerId: string | null;
  storeName: string | null;
  storeLogoUrl: string | null;
  storeRatingAvg: number;
  storeFollowersCount: number;
  storeProductsCount: number;
  isOfficialStore: boolean;
  showBuyerBadge: boolean;
  showSellerBadge: boolean;
  showStoreOnPublicProfile: boolean;
  showProductsOnPublicProfile: boolean;
  showPublicReviews: boolean;
  showStoreFollowers: boolean;
  showShoppingCollections: boolean;
  buyerReviewsCount: number;
  publicCollectionsCount: number;
  roles?: MarketplaceAccountRole[];
  updatedAtMs: number;
}

export interface MarketplacePublicBuyerProfile {
  uid: string;
  isBuyer: boolean;
  isVerifiedSeller: boolean;
  sellerId: string | null;
  storeName: string | null;
  publicBio: string;
  shoppingInterests: string[];
  followersCount: number;
  isFollowing: boolean;
  ratingAvg: number;
  reviewsCount: number;
  publicReviews: MarketplaceReview[];
  publicCollections: Array<MarketplaceShoppingCollection & { products: MarketplaceProduct[] }>;
  visibility: MarketplaceProfileVisibility;
}

export interface MarketplaceBuyerProfile {
  uid: string;
  displayName?: string;
  email?: string;
  authProvider?: 'google' | 'facebook' | 'email' | 'phone';
  marketplaceRegistered?: boolean;
  registeredAtMs?: number;
  registeredEpoch?: number;
  phone?: string;
  mobileUpdatedAtMs?: number;
  phoneVerifiedOtp?: false;
  sellerRegistrationNotifiedEpoch?: number;
  publicAvatar?: string;
  publicBio?: string;
  shoppingInterests?: string[];
  followerUids?: string[];
  collections?: MarketplaceShoppingCollection[];
  visibility?: MarketplaceProfileVisibility;
  addresses: MarketplaceAddress[];
  wishlistProductIds: string[];
  followedSellerIds: string[];
  recentlyViewedProductIds: string[];
  rewardPoints: number;
  coinsBalance?: number;
  claimedVoucherCodes?: string[];
  coinStreakDays?: number;
  lastCoinCheckinDayKey?: string;
  preferences?: {
    language: 'en' | 'bn';
    notifyOrders: boolean;
    notifyPromos: boolean;
    notifyLive: boolean;
    notifyMessages: boolean;
    twoStepAlerts: boolean;
  };
  totalSpentBdt: number;
  ordersCount: number;
  updatedAtMs: number;
}

export interface MarketplaceGatewayStatus {
  id: MarketplacePaymentMethod;
  label: string;
  region: 'BD' | 'GLOBAL';
  mode: 'internal_live' | 'manual_trx_review' | 'cod' | 'api_ready_missing_creds' | 'api_live';
  configured: boolean;
  enabledByAdmin: boolean;
  requiredEnvVars: string[];
  note: string;
}

export interface MarketplaceConfig {
  enabled: boolean;
  sellerRegistrationEnabled?: boolean;
  sellerRegistrationOpenedEpoch?: number;
  sellerRegistrationOpenedAtMs?: number | null;
  notifyOnSellerRegistrationClosed?: boolean;
  nexusCourierEnabled?: boolean;
  sellersOwnCourierEnabled?: boolean;
  showDeliveryAgentContactToBuyer?: boolean;
  maintenanceMessage: string;
  defaultCurrency: MarketplaceCurrency;
  exchangeRateUsdToBdt: number;
  commissionEnabled?: boolean;
  globalCommissionType?: MarketplaceCommissionType;
  globalCommissionPercent: number;
  globalCommissionFixedBdt?: number;
  settlementScheduleMode?: MarketplaceSettlementScheduleMode;
  settlementHoldHours?: number;
  minSellerWithdrawalBdt?: number;
  enabledSellerPayoutMethods?: MarketplaceWithdrawalMethod[];
  refundCommissionRule?: MarketplaceRefundCommissionRule;
  vipExpiryGraceDays: number;
  restrictExpiredVipNewProducts: boolean;
  restrictExpiredVipPayouts: boolean;
  allowXpAsRealDiscount: boolean;
  xpPerBdtDiscount: number;
  rewardPointsPer100Bdt: number;
  // Pro Max Controls
  coinsEnabled?: boolean;
  allowCoinCheckout?: boolean;
  coinValueBdt?: number;
  coinsPer100Bdt?: number;
  maxCoinCheckoutPercent?: number;
  dailyCheckinBaseCoins?: number;
  affiliateEnabled?: boolean;
  affiliateCommissionPercent?: number;
  affiliateMinWithdrawBdt?: number;
  giftCenterEnabled?: boolean;
  giftWrapFeeBdt?: number;
  liveShoppingEnabled?: boolean;
  aiShoppingEnabled?: boolean;
  codEnabled: boolean;
  codMinOrderBdt: number;
  codMaxOrderBdt: number;
  codAllowedAreas: string[];
  codMaxActiveOrdersPerBuyer?: number;
  codRiskAlertThreshold?: number;
  marketplaceFeePercent?: number;
  marketplaceFeeFixedBdt?: number;
  defaultDeliveryFeeBdt: number;
  freeDeliveryMinOrderBdt: number;
  enabledPaymentMethods: MarketplacePaymentMethod[];
  bkashMerchantNumber: string;
  nagadMerchantNumber: string;
  rocketMerchantNumber?: string;
  bankMerchantDetails?: string;
  manualPaymentInstructions: string;
  requireProductApproval: boolean;
  requireVipForSeller?: boolean;
  requireVerifiedEmailForSeller?: boolean;
  allowRejectedSellerResubmit?: boolean;
  cancellationWindowHours?: number;
  returnWindowDays?: number;
  returnsEnabled?: boolean;
  allowSellerSelfPickup?: boolean;
  refundDeliveryFeeRule?: 'never' | 'full_return_only' | 'seller_fault_only' | 'always';
  refundTaxEnabled?: boolean;
  deductReturnPickupFee?: boolean;
  returnPickupFeeBdt?: number;
  categoryReturnPolicies?: Record<string, MarketplaceCategoryReturnPolicy>;
  productReturnOverrides?: Record<string, { returnable: boolean; windowDays?: number }>;
  taxRatePercent?: number;
  defaultCourierName?: string;
  hideDeliveryContactAfterCompletion?: boolean;
  priceDropInvestigationThresholdPercent: number;
  categories: MarketplaceCategory[];
  banners: MarketplaceBanner[];
  ads?: MarketplaceAd[];
  homepageSectionOrder: string[];
  enabledHomeSections?: Record<string, boolean>;
  allowedSellerContactMethods?: MarketplaceContactMethodId[];
  hideUnverifiedSellerContacts?: boolean;
  entryIntroEnabled?: boolean;
  deliveryStoryEnabled?: boolean;
  invoiceBrandingTitle?: string;
  invoiceBrandingSubtitle?: string;
  invoiceSupportContact?: string;
  invoiceFooterNote?: string;
  invoiceLayout?: 'official_a4' | 'compact_thermal';
  updatedAtMs: number;
}

export interface MarketplaceCoinTransaction {
  id: string;
  uid: string;
  userName?: string;
  type: 'daily_checkin' | 'purchase_reward' | 'review_reward' | 'checkout_spend' | 'admin_adjust' | 'refund_clawback';
  amount: number; // positive credit, negative debit
  balanceAfter: number;
  description: string;
  refId?: string;
  idempotencyKey?: string;
  actorUid?: string;
  createdAtMs: number;
}

export interface MarketplaceAffiliateAccount {
  uid: string;
  displayName: string;
  email: string;
  referralCode: string;
  status: 'active' | 'suspended';
  totalClicks: number;
  totalConversions: number;
  pendingEarningsBdt: number;
  availableEarningsBdt: number;
  withdrawnEarningsBdt: number;
  payoutMethod?: 'bkash' | 'nagad' | 'rocket' | 'bank_transfer';
  payoutAccount?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MarketplaceAffiliateConversion {
  id: string;
  affiliateUid: string;
  referralCode: string;
  orderId: string;
  buyerUid: string;
  orderAmountBdt: number;
  commissionPercent: number;
  commissionBdt: number;
  status: 'pending' | 'approved' | 'revoked';
  revokeReason?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MarketplaceAffiliateWithdrawal {
  id: string;
  affiliateUid: string;
  displayName: string;
  amountBdt: number;
  method: 'bkash' | 'nagad' | 'rocket' | 'bank_transfer';
  accountDetails: string;
  status: 'pending' | 'paid' | 'rejected';
  adminNote?: string;
  processedByUid?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MarketplaceSellerWithdrawalRequest {
  id: string;
  sellerId: string;
  sellerOwnerUid: string;
  sellerStoreName: string;
  amountBdt: number;
  method: MarketplaceWithdrawalMethod;
  accountDetails: string;
  status: 'pending' | 'paid' | 'rejected';
  idempotencyKey?: string;
  transactionReference?: string;
  paidAtMs?: number | null;
  adminNote?: string;
  processedByUid?: string;
  processedByEmail?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MarketplaceCommissionRecord {
  id: string;
  orderId: string;
  groupId: string;
  sellerId: string;
  sellerOwnerUid: string;
  sellerStoreName: string;
  buyerUid: string;
  buyerName: string;
  paymentMethod: MarketplacePaymentMethod;
  paymentStatus: MarketplacePaymentStatus;
  orderStatus: MarketplaceOrderStatus;
  status: MarketplaceCommissionStatus;
  commissionSource: MarketplaceCommissionSource;
  commissionType: MarketplaceCommissionType;
  commissionRateValue: number;
  eligibleSubtotalBdt: number;
  deliveryFeeExcludedBdt: number;
  giftWrapExcludedBdt: number;
  commissionAmountBdt: number;
  netSellerEarningsBdt: number;
  reversedCommissionBdt: number;
  reversedNetEarningsBdt: number;
  categoryIds: string[];
  categoryNames: string[];
  itemNames: string[];
  itemCount: number;
  codCollected: boolean;
  codSettled: boolean;
  releaseAtMs?: number | null;
  deliveredAtMs?: number | null;
  settledAtMs?: number | null;
  reversedAtMs?: number | null;
  settledByUid?: string | null;
  settlementNote?: string;
  idempotencyKey: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MarketplaceCommissionSellerReportRow {
  sellerId: string;
  sellerStoreName: string;
  ordersCount: number;
  grossSalesBdt: number;
  commissionBdt: number;
  netSellerEarningsBdt: number;
  pendingCommissionBdt: number;
  settledCommissionBdt: number;
  refundedCommissionBdt: number;
  effectiveRuleLabel: string;
}

export interface MarketplaceCommissionCategoryReportRow {
  categoryId: string;
  categoryName: string;
  ordersCount: number;
  grossSalesBdt: number;
  commissionBdt: number;
  pendingCommissionBdt: number;
  settledCommissionBdt: number;
  refundedCommissionBdt: number;
  effectiveRuleLabel: string;
}

export interface MarketplaceAdminCommissionOverview {
  ok: boolean;
  summary: {
    totalMarketplaceRevenueBdt: number;
    totalAdminCommissionBdt: number;
    todayCommissionBdt: number;
    monthlyCommissionBdt: number;
    pendingCommissionBdt: number;
    settledCommissionBdt: number;
    refundedCommissionBdt: number;
    pendingSellerSettlementsBdt: number;
    totalRecordsCount: number;
  };
  sellerReports: MarketplaceCommissionSellerReportRow[];
  categoryReports: MarketplaceCommissionCategoryReportRow[];
  records: MarketplaceCommissionRecord[];
  pendingSettlements: MarketplaceCommissionRecord[];
  withdrawals: MarketplaceSellerWithdrawalRequest[];
}

export interface MarketplaceSellerWalletMetrics {
  totalSalesBdt: number;
  totalCodCollectedBdt: number;
  pendingSettlementBdt: number;
  availableBalanceBdt: number;
  totalCommissionDeductedBdt: number;
  deliveryChargesBdt: number;
  refundsDeductedBdt: number;
  totalPaidBdt: number;
  adminCommissionDeductedBdt: number;
  netEarningsBdt: number;
  pendingBalanceBdt: number;
  inProgressBalanceBdt: number;
  paidWithdrawalsBdt: number;
  pendingWithdrawalsBdt: number;
  reversedCommissionBdt: number;
}

export interface MarketplaceSellerEarningsResponse {
  ok: boolean;
  seller: MarketplaceSeller;
  summary: MarketplaceSellerWalletMetrics;
  records: MarketplaceCommissionRecord[];
  withdrawals: MarketplaceSellerWithdrawalRequest[];
  ledger: MarketplaceLedgerEntry[];
  payoutConfig: {
    minWithdrawalBdt: number;
    enabledMethods: MarketplaceWithdrawalMethod[];
    scheduleMode: MarketplaceSettlementScheduleMode;
    holdHours: number;
    commissionEnabled: boolean;
    effectiveCommissionLabel: string;
  };
}

export interface MarketplaceLiveSession {
  sessionId: string;
  sellerId: string;
  sellerOwnerUid: string;
  sellerStoreName: string;
  sellerLogoUrl?: string;
  title: string;
  description: string;
  pinnedProductIds: string[];
  featuredProductId?: string | null;
  status: 'live' | 'ended';
  viewerCount: number;
  peakViewers: number;
  likesCount: number;
  startedAtMs: number;
  endedAtMs?: number | null;
}

export interface MarketplaceFraudAlert {
  id: string;
  severity: 'low' | 'medium' | 'high';
  category: 'duplicate_trx' | 'suspicious_price' | 'order_velocity' | 'fake_product_report' | 'seller_risk';
  targetType: 'product' | 'order' | 'seller' | 'payment' | 'user';
  targetId: string;
  reportedByUid?: string;
  title: string;
  details: string;
  status: 'open' | 'investigating' | 'resolved' | 'dismissed';
  adminNote?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MarketplaceBootstrapResponse {
  ok: boolean;
  serverTimeMs?: number;
  config: MarketplaceConfig;
  campaigns: MarketplaceCampaign[];
  gateways: MarketplaceGatewayStatus[];
  featuredStores: MarketplaceSeller[];
  officialStores: MarketplaceSeller[];
  liveSessions?: MarketplaceLiveSession[];
  popularBrands: string[];
  stats: {
    activeProductsCount: number;
    approvedStoresCount: number;
    activeCampaignsCount: number;
    officialStoresCount?: number;
    liveStreamsCount?: number;
  };
}

export interface MarketplaceProductQuestion {
  id: string;
  productId: string;
  askerUid: string;
  askerName: string;
  question: string;
  answer?: string;
  answeredByUid?: string;
  answeredByName?: string;
  answeredAtMs?: number;
  createdAtMs: number;
}

/* ============================================================================
 * NEXUS PAYMENT PRO 2.0 — Hybrid Routing, Buyer Wallet & Double-Entry Ledger
 * ============================================================================ */

export type PaymentRouteMode = 'managed' | 'direct_seller' | 'hybrid';

export type PaymentProLifecycleStatus =
  | 'UNPAID'
  | 'PENDING'
  | 'PROCESSING'
  | 'PAID'
  | 'FAILED'
  | 'CANCELLED'
  | 'REFUND_PENDING'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED';

export type DoubleEntryTxType =
  | 'payment_collection'
  | 'wallet_credit'
  | 'wallet_debit'
  | 'wallet_reservation'
  | 'wallet_reservation_release'
  | 'marketplace_commission'
  | 'seller_payable'
  | 'courier_fee'
  | 'refund'
  | 'settlement'
  | 'reversal'
  | 'adjustment';

export interface DoubleEntryLedgerEntry {
  entryId: string;
  referenceId: string;
  idempotencyKey?: string;
  orderId?: string;
  intentId?: string;
  userId?: string;
  sellerId?: string;
  txType: DoubleEntryTxType;
  debitAccount: string;
  creditAccount: string;
  amountBdt: number;
  currency: 'BDT';
  status: 'completed' | 'reversed';
  source: 'system' | 'checkout' | 'webhook' | 'admin' | 'cod_reconciliation' | 'refund_engine';
  note: string;
  auditActor?: string;
  reversalOfEntryId?: string;
  createdAtMs: number;
}

export interface WalletAccount {
  userId: string;
  availableBalanceBdt: number;
  reservedBalanceBdt: number;
  pendingRefundBdt: number;
  totalCreditsBdt: number;
  totalDebitsBdt: number;
  currency: 'BDT';
  updatedAtMs: number;
}

export interface PaymentIntentRecord {
  intentId: string;
  receiptId: string;
  idempotencyKey: string;
  orderId: string;
  buyerUid: string;
  buyerName?: string;
  buyerEmail?: string;
  sellerId?: string;
  sellerName?: string;
  routeMode: PaymentRouteMode;
  effectiveRoute: 'managed' | 'direct_seller';
  directSellerMerchantId?: string;
  totalAmountBdt: number;
  walletAppliedBdt: number;
  walletReservedBdt: number;
  remainingGatewayBdt: number;
  gatewayMethod: MarketplacePaymentMethod;
  gatewayConfigured: boolean;
  gatewayTransactionId?: string;
  status: PaymentProLifecycleStatus;
  failureReason?: string;
  webhookVerified: boolean;
  webhookEvents: string[];
  expiresAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export type CodReconciliationStatus =
  | 'pending'
  | 'collected'
  | 'deposited'
  | 'discrepancy'
  | 'reconciled'
  | 'failed';

export interface CodReconciliationRecord {
  reconciliationId: string;
  orderId: string;
  groupId: string;
  sellerId?: string;
  courierName: string;
  trackingNumber?: string;
  codDueBdt: number;
  collectedBdt: number;
  depositedBdt: number;
  missingBdt: number;
  excessBdt: number;
  status: CodReconciliationStatus;
  note?: string;
  verifiedBy?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PaymentProGatewayReadiness {
  id: string;
  label: string;
  configured: boolean;
  requiredEnvVars: string[];
  supportsWebhookVerification: boolean;
  mode: 'live_env_ready' | 'missing_credentials' | 'manual_cod';
}

export interface PaymentProConfig {
  routingMode: PaymentRouteMode;
  allowMixedWalletGateway: boolean;
  allowDirectSellerRouting: boolean;
  directSellerApprovedIds: string[];
  defaultCommissionPercent: number;
  settlementWaitDays: number;
  minSettlementAmountBdt: number;
  settlementSchedule: 'daily' | 'weekly' | 'biweekly' | 'monthly';
  walletMaxOrderUsagePercent: number;
  walletReservationTtlMinutes: number;
  supportedPayoutMethods: MarketplaceWithdrawalMethod[];
  enabledPaymentMethods: MarketplacePaymentMethod[];
  updatedAtMs: number;
  updatedBy?: string;
}

