import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import {
  activateSubscriptionFromVerifiedCheckout,
  isAuthorizedAdmin,
  type PlanBillingCycle,
  resolveSubscriptionCheckoutQuote,
  type SubscriptionPlanId,
} from './serverBilling.ts';
import {
  resolveBankCardCheckoutQuote,
  reviewBankPurchaseFromCheckout,
  settleBankCardFromVerifiedCheckout,
} from './serverBank.ts';
import {
  getOptionalServiceAccountAccessToken,
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { dispatchGlobalNotificationEvent } from './serverGlobalNotifications.ts';
import type { NexusCardDurationType } from './src/types.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const CHECKOUT_STORE_FILE = getServerDataFilePath('.checkout-store.json', __dirname);
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32).toString('hex');

export type CheckoutProviderId =
  | 'stripe'
  | 'visa'
  | 'mastercard'
  | 'amex'
  | 'paypal'
  | 'bank_transfer'
  | 'bkash'
  | 'bkash_personal'
  | 'bkash_agent'
  | 'bkash_merchant'
  | 'nagad'
  | 'nagad_personal'
  | 'nagad_agent'
  | 'nagad_merchant'
  | 'rocket';

export type CheckoutCategory = 'international' | 'bangladesh' | 'bank';
export type CheckoutPurpose = 'subscription' | 'bank_card' | 'bank_card_renewal';
export type CheckoutMode = 'sandbox' | 'live';

const ALL_PROVIDER_IDS: CheckoutProviderId[] = [
  'stripe',
  'visa',
  'mastercard',
  'amex',
  'paypal',
  'bank_transfer',
  'bkash_personal',
  'bkash_agent',
  'bkash_merchant',
  'nagad_personal',
  'nagad_agent',
  'nagad_merchant',
  'rocket',
  'bkash',
  'nagad',
];

const MANUAL_PROVIDER_IDS: CheckoutProviderId[] = [
  'bkash',
  'bkash_personal',
  'bkash_agent',
  'bkash_merchant',
  'nagad',
  'nagad_personal',
  'nagad_agent',
  'nagad_merchant',
  'rocket',
  'bank_transfer',
];

export interface CheckoutInstructionRule {
  id: string;
  titleEn: string;
  titleBn: string;
  bodyEn: string;
  bodyBn: string;
  enabled: boolean;
}

export interface CheckoutProviderPublicConfig {
  id: CheckoutProviderId;
  name: string;
  category: CheckoutCategory;
  enabled: boolean;
  mode: CheckoutMode;
  supportedCurrencies: string[];
  feePercent: number;
  feeFixedBdt: number;
  minAmountBdt: number;
  maxAmountBdt: number;
  instructions: string;
  instructionsBn?: string;
  instructionsVisible?: boolean;
  instructionsMandatory?: boolean;
  instructionRules?: CheckoutInstructionRule[];
  apiConfigured: boolean;
  manualEnabled: boolean;
  manualAccountNumber: string;
  manualAccountType: string;
  manualAccountTitle: string;
  bankName?: string;
  bankBranch?: string;
  routingNumber?: string;
  active: boolean;
  inactiveReason: string;
}

export interface NexusCheckoutPublicConfig {
  configId: string;
  autoPaymentEnabled: boolean;
  defaultCurrency: 'USD' | 'BDT' | 'EUR' | 'GBP';
  usdToBdtRate: number;
  eurToBdtRate: number;
  gbpToBdtRate: number;
  providers: Record<CheckoutProviderId, CheckoutProviderPublicConfig>;
  updatedAtMs: number;
  updatedByUid: string;
}

export interface NexusCheckoutSecretsPayload {
  stripePublishableKey?: string;
  stripeSecretKey?: string;
  stripeWebhookSecret?: string;
  paypalClientId?: string;
  paypalClientSecret?: string;
  paypalWebhookId?: string;
  bkashAppKey?: string;
  bkashAppSecret?: string;
  bkashUsername?: string;
  bkashPassword?: string;
  nagadMerchantId?: string;
  nagadMerchantPrivateKey?: string;
  nagadPgPublicKey?: string;
  rocketMerchantId?: string;
  rocketApiKey?: string;
  sslczStoreId?: string;
  sslczStorePasswd?: string;
}

export interface NexusCheckoutTransactionRecord {
  txId: string;
  idempotencyKey?: string;
  uid: string;
  userEmail: string;
  userName: string;
  purpose: CheckoutPurpose;
  providerId: CheckoutProviderId;
  category: CheckoutCategory;
  currency: string;
  amountBdtEquivalent: number;
  baseAmount: number;
  feeAmount: number;
  totalAmount: number;
  status: 'pending' | 'verified' | 'failed' | 'rejected' | 'refunded' | 'cancelled';
  approvalStatus: 'pending' | 'approved' | 'rejected' | 'not_required';
  environment: 'sandbox' | 'live' | 'manual';
  gatewaySessionId?: string;
  gatewayPaymentIntentId?: string;
  checkoutUrl?: string;
  externalTrxId?: string;
  senderNumber?: string;
  note?: string;
  planId?: Exclude<SubscriptionPlanId, 'free'>;
  billingCycle?: PlanBillingCycle;
  catalogId?: string;
  cardId?: string;
  durationType?: NexusCardDurationType;
  durationDays?: number;
  linkedBankPurchaseId?: string;
  issuedCardId?: string;
  issuedCardIdCode?: string;
  errorMessage?: string;
  reviewedByUid?: string;
  reviewedByEmail?: string;
  reviewedAtMs?: number;
  refundReason?: string;
  refundedAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
}

interface CheckoutStoreData {
  config: NexusCheckoutPublicConfig;
  secrets: NexusCheckoutSecretsPayload;
  transactions: Record<string, NexusCheckoutTransactionRecord>;
  usedManualKeys: Record<string, { txId: string; uid: string; createdAtMs: number }>;
  processedWebhookEvents: Record<string, number>;
}

const DEFAULT_PUBLIC_CONFIG: NexusCheckoutPublicConfig = {
  configId: 'global',
  autoPaymentEnabled: false,
  defaultCurrency: 'USD',
  usdToBdtRate: 120,
  eurToBdtRate: 130,
  gbpToBdtRate: 152,
  providers: {
    stripe: {
      id: 'stripe',
      name: 'Stripe Checkout',
      category: 'international',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['USD', 'EUR', 'GBP', 'BDT'],
      feePercent: 2.9,
      feeFixedBdt: 36,
      minAmountBdt: 100,
      maxAmountBdt: 500000,
      instructions: 'Pay securely via Stripe hosted checkout (Cards, Apple Pay, Google Pay).',
      apiConfigured: false,
      manualEnabled: false,
      manualAccountNumber: '',
      manualAccountType: 'Merchant API',
      manualAccountTitle: 'NEXUS CHAT PRO',
      active: false,
      inactiveReason: 'Configure Stripe Secret Key and enable Stripe in Admin Control Center.',
    },
    visa: {
      id: 'visa',
      name: 'Visa',
      category: 'international',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['USD', 'EUR', 'GBP', 'BDT'],
      feePercent: 2.9,
      feeFixedBdt: 36,
      minAmountBdt: 100,
      maxAmountBdt: 500000,
      instructions: 'Pay with any international Visa Debit or Credit card via Stripe merchant gateway.',
      apiConfigured: false,
      manualEnabled: false,
      manualAccountNumber: '',
      manualAccountType: 'Merchant API',
      manualAccountTitle: 'NEXUS CHAT PRO',
      active: false,
      inactiveReason: 'Requires active Stripe card acquiring credentials.',
    },
    mastercard: {
      id: 'mastercard',
      name: 'Mastercard',
      category: 'international',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['USD', 'EUR', 'GBP', 'BDT'],
      feePercent: 2.9,
      feeFixedBdt: 36,
      minAmountBdt: 100,
      maxAmountBdt: 500000,
      instructions: 'Pay with any international Mastercard Debit or Credit card via Stripe merchant gateway.',
      apiConfigured: false,
      manualEnabled: false,
      manualAccountNumber: '',
      manualAccountType: 'Merchant API',
      manualAccountTitle: 'NEXUS CHAT PRO',
      active: false,
      inactiveReason: 'Requires active Stripe card acquiring credentials.',
    },
    amex: {
      id: 'amex',
      name: 'American Express',
      category: 'international',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['USD', 'EUR', 'GBP', 'BDT'],
      feePercent: 3.1,
      feeFixedBdt: 36,
      minAmountBdt: 100,
      maxAmountBdt: 500000,
      instructions: 'Pay with American Express (AMEX) via configured Stripe merchant gateway.',
      apiConfigured: false,
      manualEnabled: false,
      manualAccountNumber: '',
      manualAccountType: 'Merchant API',
      manualAccountTitle: 'NEXUS CHAT PRO',
      active: false,
      inactiveReason: 'Requires active Stripe card acquiring credentials.',
    },
    paypal: {
      id: 'paypal',
      name: 'PayPal',
      category: 'international',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['USD', 'EUR', 'GBP'],
      feePercent: 3.4,
      feeFixedBdt: 40,
      minAmountBdt: 120,
      maxAmountBdt: 500000,
      instructions: 'Pay securely using your PayPal balance or linked international card.',
      apiConfigured: false,
      manualEnabled: false,
      manualAccountNumber: '',
      manualAccountType: 'Merchant API',
      manualAccountTitle: 'NEXUS CHAT PRO',
      active: false,
      inactiveReason: 'Configure PayPal Client ID & Secret in Admin Control Center.',
    },
    bank_transfer: {
      id: 'bank_transfer',
      name: 'Bank Transfer',
      category: 'bank',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['BDT', 'USD'],
      feePercent: 0,
      feeFixedBdt: 0,
      minAmountBdt: 100,
      maxAmountBdt: 1000000,
      instructions: 'Transfer the exact amount to the official bank account and submit your deposit/reference number for Admin verification.',
      apiConfigured: false,
      manualEnabled: true,
      manualAccountNumber: '',
      manualAccountType: 'Bank Account',
      manualAccountTitle: 'NEXUS CHAT PRO',
      bankName: '',
      bankBranch: '',
      routingNumber: '',
      active: false,
      inactiveReason: 'Configure official Bank Name and Account Number in Admin Control Center.',
    },
    bkash_personal: {
      id: 'bkash_personal',
      name: 'bKash Personal',
      category: 'bangladesh',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['BDT'],
      feePercent: 1.5,
      feeFixedBdt: 0,
      minAmountBdt: 20,
      maxAmountBdt: 250000,
      instructions: 'Use bKash Send Money to the Personal number below, then submit your sender number & TrxID for Admin verification.',
      apiConfigured: false,
      manualEnabled: true,
      manualAccountNumber: '',
      manualAccountType: 'Personal',
      manualAccountTitle: 'NEXUS CHAT PRO',
      active: false,
      inactiveReason: 'Enable and add a bKash Personal number in Admin Control Center.',
    },
    bkash_agent: {
      id: 'bkash_agent',
      name: 'bKash Agent',
      category: 'bangladesh',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['BDT'],
      feePercent: 1.85,
      feeFixedBdt: 0,
      minAmountBdt: 20,
      maxAmountBdt: 250000,
      instructions: 'Use bKash Cash Out to the Agent number below, then submit your sender number & TrxID for Admin verification.',
      apiConfigured: false,
      manualEnabled: true,
      manualAccountNumber: '',
      manualAccountType: 'Agent',
      manualAccountTitle: 'NEXUS CHAT PRO',
      active: false,
      inactiveReason: 'Enable and add a bKash Agent number in Admin Control Center.',
    },
    bkash_merchant: {
      id: 'bkash_merchant',
      name: 'bKash Merchant',
      category: 'bangladesh',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['BDT'],
      feePercent: 1.5,
      feeFixedBdt: 0,
      minAmountBdt: 20,
      maxAmountBdt: 250000,
      instructions: 'Use bKash Make Payment to the Merchant number below or complete bKash Tokenized Checkout.',
      apiConfigured: false,
      manualEnabled: false,
      manualAccountNumber: '',
      manualAccountType: 'Merchant',
      manualAccountTitle: 'NEXUS CHAT PRO',
      active: false,
      inactiveReason: 'Enable bKash Merchant API or add a Merchant number in Admin Control Center.',
    },
    nagad_personal: {
      id: 'nagad_personal',
      name: 'Nagad Personal',
      category: 'bangladesh',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['BDT'],
      feePercent: 1.2,
      feeFixedBdt: 0,
      minAmountBdt: 20,
      maxAmountBdt: 250000,
      instructions: 'Use Nagad Send Money to the Personal number below, then submit your sender number & TrxID for Admin verification.',
      apiConfigured: false,
      manualEnabled: true,
      manualAccountNumber: '',
      manualAccountType: 'Personal',
      manualAccountTitle: 'NEXUS CHAT PRO',
      active: false,
      inactiveReason: 'Enable and add a Nagad Personal number in Admin Control Center.',
    },
    nagad_agent: {
      id: 'nagad_agent',
      name: 'Nagad Agent',
      category: 'bangladesh',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['BDT'],
      feePercent: 1.4,
      feeFixedBdt: 0,
      minAmountBdt: 20,
      maxAmountBdt: 250000,
      instructions: 'Use Nagad Cash Out to the Agent number below, then submit your sender number & TrxID for Admin verification.',
      apiConfigured: false,
      manualEnabled: true,
      manualAccountNumber: '',
      manualAccountType: 'Agent',
      manualAccountTitle: 'NEXUS CHAT PRO',
      active: false,
      inactiveReason: 'Enable and add a Nagad Agent number in Admin Control Center.',
    },
    nagad_merchant: {
      id: 'nagad_merchant',
      name: 'Nagad Merchant',
      category: 'bangladesh',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['BDT'],
      feePercent: 1.2,
      feeFixedBdt: 0,
      minAmountBdt: 20,
      maxAmountBdt: 250000,
      instructions: 'Use Nagad Merchant Payment to the number below or verified SSLCommerz checkout.',
      apiConfigured: false,
      manualEnabled: false,
      manualAccountNumber: '',
      manualAccountType: 'Merchant',
      manualAccountTitle: 'NEXUS CHAT PRO',
      active: false,
      inactiveReason: 'Enable Nagad Merchant API / SSLCommerz or add a Merchant number in Admin Control Center.',
    },
    bkash: {
      id: 'bkash',
      name: 'bKash',
      category: 'bangladesh',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['BDT'],
      feePercent: 1.5,
      feeFixedBdt: 0,
      minAmountBdt: 20,
      maxAmountBdt: 250000,
      instructions: 'Send exact BDT total via bKash Payment / Send Money or complete bKash Tokenized Checkout.',
      apiConfigured: false,
      manualEnabled: false,
      manualAccountNumber: '',
      manualAccountType: 'Merchant',
      manualAccountTitle: 'NEXUS CHAT PRO',
      active: false,
      inactiveReason: 'Enable bKash Merchant API or configure an official bKash receiving number in Admin.',
    },
    nagad: {
      id: 'nagad',
      name: 'Nagad',
      category: 'bangladesh',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['BDT'],
      feePercent: 1.2,
      feeFixedBdt: 0,
      minAmountBdt: 20,
      maxAmountBdt: 250000,
      instructions: 'Send exact BDT total via Nagad Payment / Send Money or verified Nagad aggregator checkout.',
      apiConfigured: false,
      manualEnabled: false,
      manualAccountNumber: '',
      manualAccountType: 'Merchant',
      manualAccountTitle: 'NEXUS CHAT PRO',
      active: false,
      inactiveReason: 'Enable Nagad Merchant API / SSLCommerz or configure a Nagad receiving number in Admin.',
    },
    rocket: {
      id: 'rocket',
      name: 'Rocket',
      category: 'bangladesh',
      enabled: false,
      mode: 'sandbox',
      supportedCurrencies: ['BDT'],
      feePercent: 1.5,
      feeFixedBdt: 0,
      minAmountBdt: 20,
      maxAmountBdt: 250000,
      instructions: 'Send exact BDT total via Dutch-Bangla Bank Rocket or verified SSLCommerz checkout.',
      apiConfigured: false,
      manualEnabled: false,
      manualAccountNumber: '',
      manualAccountType: 'Merchant',
      manualAccountTitle: 'NEXUS CHAT PRO',
      active: false,
      inactiveReason: 'Enable Rocket / SSLCommerz API or configure an official Rocket receiving number in Admin.',
    },
  },
  updatedAtMs: 0,
  updatedByUid: 'system',
};

function deriveCheckoutAesKey(): Buffer {
  const seed =
    process.env.CHECKOUT_ENCRYPTION_SECRET ||
    process.env.FIREBASE_PRIVATE_KEY ||
    process.env.SESSION_SECRET ||
    process.env.GEMINI_API_KEY ||
    EPHEMERAL_FALLBACK_KEY;
  return crypto.createHash('sha256').update(`nexus-checkout-aes:${seed}`).digest();
}

function encryptSecretsPayload(secrets: NexusCheckoutSecretsPayload): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveCheckoutAesKey(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(secrets), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${enc.toString('base64url')}`;
}

function decryptSecretsPayload(blob: string): NexusCheckoutSecretsPayload {
  try {
    const parts = blob.split('.');
    if (parts.length !== 3) return {};
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const data = Buffer.from(parts[2], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveCheckoutAesKey(), iv);
    decipher.setAuthTag(tag);
    const dec = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    return JSON.parse(dec) as NexusCheckoutSecretsPayload;
  } catch {
    return {};
  }
}

function cloneDefaultPublicConfig(): NexusCheckoutPublicConfig {
  return JSON.parse(JSON.stringify(DEFAULT_PUBLIC_CONFIG)) as NexusCheckoutPublicConfig;
}

function resolveEffectiveSecrets(storedSecrets: NexusCheckoutSecretsPayload): NexusCheckoutSecretsPayload {
  return {
    stripePublishableKey: (storedSecrets.stripePublishableKey || process.env.STRIPE_PUBLISHABLE_KEY || '').trim(),
    stripeSecretKey: (storedSecrets.stripeSecretKey || process.env.STRIPE_SECRET_KEY || '').trim(),
    stripeWebhookSecret: (storedSecrets.stripeWebhookSecret || process.env.STRIPE_WEBHOOK_SECRET || '').trim(),
    paypalClientId: (storedSecrets.paypalClientId || process.env.PAYPAL_CLIENT_ID || '').trim(),
    paypalClientSecret: (storedSecrets.paypalClientSecret || process.env.PAYPAL_CLIENT_SECRET || '').trim(),
    paypalWebhookId: (storedSecrets.paypalWebhookId || process.env.PAYPAL_WEBHOOK_ID || '').trim(),
    bkashAppKey: (storedSecrets.bkashAppKey || process.env.BKASH_APP_KEY || '').trim(),
    bkashAppSecret: (storedSecrets.bkashAppSecret || process.env.BKASH_APP_SECRET || '').trim(),
    bkashUsername: (storedSecrets.bkashUsername || process.env.BKASH_USERNAME || '').trim(),
    bkashPassword: (storedSecrets.bkashPassword || process.env.BKASH_PASSWORD || '').trim(),
    nagadMerchantId: (storedSecrets.nagadMerchantId || process.env.NAGAD_MERCHANT_ID || '').trim(),
    nagadMerchantPrivateKey: (storedSecrets.nagadMerchantPrivateKey || process.env.NAGAD_MERCHANT_PRIVATE_KEY || '').trim(),
    nagadPgPublicKey: (storedSecrets.nagadPgPublicKey || process.env.NAGAD_PG_PUBLIC_KEY || '').trim(),
    rocketMerchantId: (storedSecrets.rocketMerchantId || process.env.ROCKET_MERCHANT_ID || '').trim(),
    rocketApiKey: (storedSecrets.rocketApiKey || process.env.ROCKET_API_KEY || '').trim(),
    sslczStoreId: (storedSecrets.sslczStoreId || process.env.SSLCZ_STORE_ID || '').trim(),
    sslczStorePasswd: (storedSecrets.sslczStorePasswd || process.env.SSLCZ_STORE_PASSWD || '').trim(),
  };
}

function isProviderApiConfigured(id: CheckoutProviderId, secrets: NexusCheckoutSecretsPayload): boolean {
  if (id === 'stripe' || id === 'visa' || id === 'mastercard' || id === 'amex') {
    return Boolean(secrets.stripeSecretKey && secrets.stripeSecretKey.startsWith('sk_'));
  }
  if (id === 'paypal') {
    return Boolean(secrets.paypalClientId && secrets.paypalClientSecret);
  }
  if (id === 'bkash' || id === 'bkash_merchant') {
    return Boolean(
      (secrets.bkashAppKey && secrets.bkashAppSecret && secrets.bkashUsername && secrets.bkashPassword) ||
        (secrets.sslczStoreId && secrets.sslczStorePasswd)
    );
  }
  if (id === 'nagad' || id === 'nagad_merchant' || id === 'rocket') {
    return Boolean(secrets.sslczStoreId && secrets.sslczStorePasswd);
  }
  return false;
}

function getDefaultInstructionMeta(id: CheckoutProviderId): {
  instructionsBn: string;
  instructionRules: CheckoutInstructionRule[];
} {
  if (id === 'bkash_personal' || id === 'nagad_personal') {
    const appName = id.startsWith('bkash') ? 'bKash' : 'Nagad';
    const appBn = id.startsWith('bkash') ? 'বিকাশ' : 'নগদ';
    return {
      instructionsBn: `আপনার ${appBn} অ্যাপ থেকে 'Send Money' ব্যবহার করে নিচের Personal নম্বরে সঠিক টাকা পাঠান এবং Sender নম্বর ও TrxID জমা দিন।`,
      instructionRules: [
        {
          id: `${id}_rule_1`,
          titleEn: 'Send Exact Total',
          titleBn: 'সঠিক মোট টাকা পাঠান',
          bodyEn: `Send Money only from your active ${appName} Personal wallet matching the exact BDT payable total.`,
          bodyBn: `আপনার সচল ${appBn} পার্সোনাল অ্যাকাউন্ট থেকে প্রদর্শিত সঠিক মোট টাকা Send Money করুন।`,
          enabled: true,
        },
        {
          id: `${id}_rule_2`,
          titleEn: 'Submit Accurate Sender & TrxID',
          titleBn: 'সঠিক নম্বর ও TrxID দিন',
          bodyEn: 'Enter the 11-digit sender mobile number and exact Transaction ID (TrxID) shown in confirmation SMS.',
          bodyBn: 'যে নম্বর থেকে টাকা পাঠিয়েছেন সেই ১১ সংখ্যার নম্বর এবং কনফার্মেশন মেসেজের সঠিক TrxID লিখুন।',
          enabled: true,
        },
        {
          id: `${id}_rule_3`,
          titleEn: 'Admin Verification Queue',
          titleBn: 'অ্যাডমিন যাচাইকরণ',
          bodyEn: 'Manual transfers stay Pending until Admin verifies the transaction. Duplicate TrxIDs are rejected.',
          bodyBn: 'ম্যানুয়াল পেমেন্ট অ্যাডমিন যাচাই করা পর্যন্ত Pending থাকবে। ডুপ্লিকেট TrxID গ্রহণ করা হবে না।',
          enabled: true,
        },
      ],
    };
  }
  if (id === 'bkash_agent' || id === 'nagad_agent') {
    const appName = id.startsWith('bkash') ? 'bKash' : 'Nagad';
    const appBn = id.startsWith('bkash') ? 'বিকাশ' : 'নগদ';
    return {
      instructionsBn: `আপনার ${appBn} অ্যাপ থেকে 'Cash Out' করে নিচের Agent নম্বরে পেমেন্ট সম্পন্ন করুন এবং Sender নম্বর ও TrxID জমা দিন।`,
      instructionRules: [
        {
          id: `${id}_rule_1`,
          titleEn: 'Use Cash Out Only',
          titleBn: 'শুধুমাত্র Cash Out ব্যবহার করুন',
          bodyEn: `Select Cash Out in ${appName} to the listed Agent number and ensure the payable amount matches.`,
          bodyBn: `${appBn} অ্যাপে Cash Out অপশন নির্বাচন করে নির্ধারিত এজেন্ট নম্বরে সঠিক পরিমাণ টাকা পাঠান।`,
          enabled: true,
        },
        {
          id: `${id}_rule_2`,
          titleEn: 'Verify TrxID Before Submitting',
          titleBn: 'জমা দেওয়ার আগে TrxID মিলিয়ে নিন',
          bodyEn: 'Double-check your TrxID and sender number. Wrong TrxID delays verification.',
          bodyBn: 'সাবমিট করার আগে TrxID এবং সেন্ডার নম্বর ভালোভাবে মিলিয়ে নিন। ভুল তথ্য দিলে যাচাই বিলম্বিত হবে।',
          enabled: true,
        },
      ],
    };
  }
  if (id === 'bkash_merchant' || id === 'nagad_merchant' || id === 'bkash' || id === 'nagad' || id === 'rocket') {
    const appName = id.startsWith('bkash') ? 'bKash' : id.startsWith('nagad') ? 'Nagad' : 'Rocket';
    const appBn = id.startsWith('bkash') ? 'বিকাশ' : id.startsWith('nagad') ? 'নগদ' : 'রকেট';
    return {
      instructionsBn: `${appBn} 'Payment' / অনলাইন গেটওয়ে ব্যবহার করে নির্ধারিত মার্চেন্ট নম্বরে পেমেন্ট করুন এবং রেফারেন্স/TrxID প্রদান করুন।`,
      instructionRules: [
        {
          id: `${id}_rule_1`,
          titleEn: 'Merchant Payment Channel',
          titleBn: 'মার্চেন্ট পেমেন্ট চ্যানেল',
          bodyEn: `Use ${appName} Make Payment (or hosted gateway if enabled) to complete payment without deduction errors.`,
          bodyBn: `${appBn} Make Payment অথবা সক্রিয় গেটওয়ে ব্যবহার করে নির্ধারিত পরিমাণ টাকা পরিশোধ করুন।`,
          enabled: true,
        },
        {
          id: `${id}_rule_2`,
          titleEn: 'Keep Reference Receipt',
          titleBn: 'রসিদ ও TrxID সংরক্ষণ করুন',
          bodyEn: 'Keep your payment TrxID screenshot until Admin or gateway verification completes.',
          bodyBn: 'পেমেন্ট যাচাই সম্পন্ন না হওয়া পর্যন্ত TrxID বা রসিদ সংরক্ষণ করুন।',
          enabled: true,
        },
      ],
    };
  }
  if (id === 'bank_transfer') {
    return {
      instructionsBn: 'অফিশিয়াল ব্যাংক অ্যাকাউন্টে সঠিক পরিমাণ টাকা জমা দিন এবং ব্যাংক রেফারেন্স/স্লিপ নম্বর জমা দিন।',
      instructionRules: [
        {
          id: 'bank_transfer_rule_1',
          titleEn: 'Verify Account & Routing Number',
          titleBn: 'অ্যাকাউন্ট ও রাউটিং নম্বর যাচাই',
          bodyEn: 'Transfer via BEFTN, NPSB, RTGS, or branch deposit to the exact account details displayed above.',
          bodyBn: 'উপরে প্রদর্শিত ব্যাংক অ্যাকাউন্ট ও রাউটিং নম্বরে BEFTN/NPSB/RTGS বা ব্রাঞ্চ ডিপোজিট করুন।',
          enabled: true,
        },
        {
          id: 'bank_transfer_rule_2',
          titleEn: 'Provide Sender Reference & Slip ID',
          titleBn: 'প্রেরকের হিসাব ও রেফারেন্স দিন',
          bodyEn: 'Include your sender bank account / name and exact deposit reference ID for Admin approval.',
          bodyBn: 'অ্যাডমিন অনুমোদনের জন্য প্রেরকের অ্যাকাউন্ট নম্বর ও সঠিক ডিপোজিট রেফারেন্স নম্বর লিখুন।',
          enabled: true,
        },
      ],
    };
  }
  return {
    instructionsBn: `${id.toUpperCase()} কার্ড বা অনুমোদিত পেমেন্ট গেটওয়ে দিয়ে নিরাপদে পেমেন্ট সম্পন্ন করুন। ৩ডি-সিকিউর যাচাই প্রয়োজন হতে পারে।`,
    instructionRules: [
      {
        id: `${id}_rule_1`,
        titleEn: 'E-Commerce & International Access',
        titleBn: 'ই-কমার্স ও আন্তর্জাতিক লেনদেন সচল রাখুন',
        bodyEn: 'Ensure online/e-commerce transactions and 3D Secure (OTP) are active on your card or wallet.',
        bodyBn: 'আপনার কার্ডে অনলাইন/ই-কমার্স পেমেন্ট এবং 3D Secure (OTP) সুবিধা চালু আছে তা নিশ্চিত করুন।',
        enabled: true,
      },
      {
        id: `${id}_rule_2`,
        titleEn: 'Encrypted Gateway Session',
        titleBn: 'নিরাপদ এনক্রিপ্টেড গেটওয়ে',
        bodyEn: 'You will be redirected to the official encrypted gateway checkout after final confirmation.',
        bodyBn: 'চূড়ান্ত নিশ্চিতকরণের পর আপনাকে অফিসিয়াল এনক্রিপ্টেড পেমেন্ট গেটওয়েতে নেওয়া হবে।',
        enabled: true,
      },
    ],
  };
}

function sanitizeInstructionRules(
  raw: unknown,
  fallbackRules: CheckoutInstructionRule[]
): CheckoutInstructionRule[] {
  if (!Array.isArray(raw)) return fallbackRules;
  const out: CheckoutInstructionRule[] = [];
  for (let i = 0; i < Math.min(raw.length, 15); i += 1) {
    const item = raw[i] as Partial<CheckoutInstructionRule> | null;
    if (!item || typeof item !== 'object') continue;
    const titleEn = String(item.titleEn || '').trim().slice(0, 100);
    const titleBn = String(item.titleBn || '').trim().slice(0, 120);
    const bodyEn = String(item.bodyEn || '').trim().slice(0, 320);
    const bodyBn = String(item.bodyBn || '').trim().slice(0, 360);
    if (!titleEn && !titleBn && !bodyEn && !bodyBn) continue;
    out.push({
      id: String(item.id || `rule_${i + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || `rule_${i + 1}`,
      titleEn: titleEn || titleBn || 'Payment Rule',
      titleBn: titleBn || titleEn || 'পেমেন্ট নিয়ম',
      bodyEn: bodyEn || bodyBn,
      bodyBn: bodyBn || bodyEn,
      enabled: item.enabled !== false,
    });
  }
  return out;
}

function computePublicProviders(
  cfg: NexusCheckoutPublicConfig,
  secrets: NexusCheckoutSecretsPayload
): NexusCheckoutPublicConfig {
  const effective = resolveEffectiveSecrets(secrets);
  const out = cloneDefaultPublicConfig();
  out.autoPaymentEnabled = Boolean(cfg.autoPaymentEnabled);
  out.defaultCurrency =
    cfg.defaultCurrency === 'BDT' || cfg.defaultCurrency === 'EUR' || cfg.defaultCurrency === 'GBP'
      ? cfg.defaultCurrency
      : 'USD';
  out.usdToBdtRate = Math.max(50, Math.min(500, Number(cfg.usdToBdtRate || 120)));
  out.eurToBdtRate = Math.max(50, Math.min(500, Number(cfg.eurToBdtRate || 130)));
  out.gbpToBdtRate = Math.max(50, Math.min(500, Number(cfg.gbpToBdtRate || 152)));
  out.updatedAtMs = Number(cfg.updatedAtMs || 0);
  out.updatedByUid = String(cfg.updatedByUid || 'system');

  for (const id of ALL_PROVIDER_IDS) {
    const def = DEFAULT_PUBLIC_CONFIG.providers[id];
    const cur = cfg.providers?.[id] || def;
    const defaultMeta = getDefaultInstructionMeta(id);
    const apiConfigured = isProviderApiConfigured(id, effective);
    const autoReady = out.autoPaymentEnabled && apiConfigured;
    const manualAccountNumber = String(cur.manualAccountNumber || '').trim().slice(0, 64);
    const supportsManual = def.category === 'bangladesh' || def.category === 'bank';
    const manualReady =
      supportsManual && Boolean(cur.manualEnabled) && manualAccountNumber.length >= 6 &&
      (def.category !== 'bank' || String(cur.bankName || def.bankName || '').trim().length >= 2);
    const enabled = Boolean(cur.enabled);
    const active = enabled && (autoReady || manualReady);

    let inactiveReason = '';
    if (!enabled) {
      inactiveReason = `${def.name} is currently disabled by Admin.`;
    } else if (!out.autoPaymentEnabled && !manualReady) {
      inactiveReason =
        'Auto Payment System is currently turned OFF by Admin. Please use an enabled manual payment method.';
    } else if (!autoReady && !manualReady) {
      inactiveReason =
        def.category === 'international'
          ? `${def.name} merchant API credentials are not configured yet.`
          : def.category === 'bank'
            ? `${def.name} requires Bank Name and Account Number in Admin Control Center.`
            : `${def.name} API credentials or official receiving number not configured yet.`;
    }

    out.providers[id] = {
      id,
      name: def.name,
      category: def.category,
      enabled,
      mode: cur.mode === 'live' ? 'live' : 'sandbox',
      supportedCurrencies:
        Array.isArray(cur.supportedCurrencies) && cur.supportedCurrencies.length > 0
          ? cur.supportedCurrencies.map((c) => String(c).toUpperCase()).filter(Boolean)
          : def.supportedCurrencies,
      feePercent: Math.max(0, Math.min(25, Number(cur.feePercent ?? def.feePercent))),
      feeFixedBdt: Math.max(0, Math.min(5000, Number(cur.feeFixedBdt ?? def.feeFixedBdt))),
      minAmountBdt: Math.max(1, Number(cur.minAmountBdt ?? def.minAmountBdt)),
      maxAmountBdt: Math.max(100, Number(cur.maxAmountBdt ?? def.maxAmountBdt)),
      instructions: String(cur.instructions || def.instructions).slice(0, 500),
      instructionsBn: String(cur.instructionsBn ?? defaultMeta.instructionsBn).slice(0, 600),
      instructionsVisible: cur.instructionsVisible !== false,
      instructionsMandatory: Boolean(cur.instructionsMandatory),
      instructionRules: sanitizeInstructionRules(
        cur.instructionRules,
        defaultMeta.instructionRules
      ),
      apiConfigured,
      manualEnabled: supportsManual ? Boolean(cur.manualEnabled) : false,
      manualAccountNumber,
      manualAccountType: String(cur.manualAccountType || def.manualAccountType).slice(0, 32),
      manualAccountTitle: String(cur.manualAccountTitle || def.manualAccountTitle).slice(0, 64),
      ...(def.category === 'bank'
        ? {
            bankName: String(cur.bankName || def.bankName || '').trim().slice(0, 80),
            bankBranch: String(cur.bankBranch || def.bankBranch || '').trim().slice(0, 80),
            routingNumber: String(cur.routingNumber || def.routingNumber || '').trim().slice(0, 40),
          }
        : {}),
      active,
      inactiveReason,
    };
  }
  return out;
}

function loadCheckoutStore(): CheckoutStoreData {
  try {
    if (fs.existsSync(CHECKOUT_STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CHECKOUT_STORE_FILE, 'utf8')) as Partial<CheckoutStoreData>;
      const secrets = parsed.secrets || {};
      return {
        config: computePublicProviders(parsed.config || cloneDefaultPublicConfig(), secrets),
        secrets,
        transactions: parsed.transactions || {},
        usedManualKeys: parsed.usedManualKeys || {},
        processedWebhookEvents: parsed.processedWebhookEvents || {},
      };
    }
  } catch {
    // fallback cleanly
  }
  return {
    config: computePublicProviders(cloneDefaultPublicConfig(), {}),
    secrets: {},
    transactions: {},
    usedManualKeys: {},
    processedWebhookEvents: {},
  };
}

function saveCheckoutStore(store: CheckoutStoreData): void {
  try {
    fs.writeFileSync(CHECKOUT_STORE_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // tolerated on read-only serverless workers
  }
}

function getBearerToken(authHeader?: string): string {
  const raw = String(authHeader || '').trim();
  return raw.startsWith('Bearer ') ? raw.slice(7).trim() : raw;
}

function getFsDocsBaseUrl(): string {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return '';
  const dbId = cfg.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
}

function toFsValue(v: unknown): Record<string, unknown> {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) {
    return { arrayValue: { values: v.map((x) => toFsValue(x)) } };
  }
  if (typeof v === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (val !== undefined) fields[k] = toFsValue(val);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

function toFsFields(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = toFsValue(v);
  }
  return out;
}

function fromFsValue(v: any): unknown {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return String(v.stringValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue?.values || []).map(fromFsValue);
  if ('mapValue' in v) {
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(v.mapValue?.fields || {})) {
      out[k] = fromFsValue(fv);
    }
    return out;
  }
  return undefined;
}

function fromFsDoc(fields: Record<string, any> | undefined): Record<string, unknown> | null {
  if (!fields) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFsValue(v);
  }
  return out;
}

async function resolveToken(preferredToken?: string): Promise<string> {
  const sa = await getOptionalServiceAccountAccessToken();
  if (sa) return sa;
  return (preferredToken || '').trim();
}

async function readFsDoc(docPath: string, token: string): Promise<Record<string, unknown> | null> {
  const base = getFsDocsBaseUrl();
  if (!base || !token) return null;
  try {
    const res = await fetch(`${base}/${docPath}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { fields?: Record<string, any> };
    return fromFsDoc(json.fields);
  } catch {
    return null;
  }
}

async function writeFsDoc(docPath: string, obj: Record<string, unknown>, token: string): Promise<boolean> {
  const base = getFsDocsBaseUrl();
  if (!base || !token) return false;
  try {
    const res = await fetch(`${base}/${docPath}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields: toFsFields(obj) }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function listFsCollection(collectionName: string, token: string, pageSize = 250): Promise<Array<Record<string, unknown>>> {
  const base = getFsDocsBaseUrl();
  if (!base || !token) return [];
  try {
    const res = await fetch(`${base}/${collectionName}?pageSize=${pageSize}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { documents?: Array<{ fields?: Record<string, any> }> };
    return (json.documents || [])
      .map((d) => fromFsDoc(d.fields))
      .filter((d): d is Record<string, unknown> => Boolean(d));
  } catch {
    return [];
  }
}

async function hydrateCheckoutConfig(store: CheckoutStoreData, token?: string): Promise<void> {
  const t = await resolveToken(token);
  if (!t) return;
  const remoteSecrets = await readFsDoc('nexus_checkout_secrets/global', t);
  if (remoteSecrets && typeof remoteSecrets.encryptedPayload === 'string') {
    const dec = decryptSecretsPayload(remoteSecrets.encryptedPayload);
    if (Object.keys(dec).length > 0) {
      store.secrets = { ...store.secrets, ...dec };
    }
  }
  const remoteCfg = await readFsDoc('nexus_checkout_config/global', t);
  if (remoteCfg) {
    store.config = computePublicProviders(remoteCfg as unknown as NexusCheckoutPublicConfig, store.secrets);
  } else {
    store.config = computePublicProviders(store.config, store.secrets);
  }
}

function convertBdtToCurrency(amountBdt: number, currency: string, cfg: NexusCheckoutPublicConfig): number {
  const c = currency.toUpperCase();
  if (c === 'BDT') return Math.round(amountBdt);
  if (c === 'USD') return Math.max(0.5, Number((amountBdt / cfg.usdToBdtRate).toFixed(2)));
  if (c === 'EUR') return Math.max(0.5, Number((amountBdt / cfg.eurToBdtRate).toFixed(2)));
  if (c === 'GBP') return Math.max(0.5, Number((amountBdt / cfg.gbpToBdtRate).toFixed(2)));
  return Math.max(0.5, Number((amountBdt / cfg.usdToBdtRate).toFixed(2)));
}

function calculateCheckoutBreakdown(
  baseAmountBdt: number,
  currency: string,
  provider: CheckoutProviderPublicConfig,
  cfg: NexusCheckoutPublicConfig
): { baseAmount: number; feeAmount: number; totalAmount: number; currency: string } {
  const c = currency.toUpperCase();
  const baseAmount = convertBdtToCurrency(baseAmountBdt, c, cfg);
  const feePct = baseAmount * (provider.feePercent / 100);
  const feeFixed = convertBdtToCurrency(provider.feeFixedBdt, c, cfg);
  const feeRaw = provider.feeFixedBdt > 0 ? feePct + feeFixed : feePct;
  const decimals = c === 'BDT' ? 0 : 2;
  const feeAmount = Number(feeRaw.toFixed(decimals));
  const totalAmount = Number((baseAmount + feeAmount).toFixed(decimals));
  return { baseAmount, feeAmount, totalAmount, currency: c };
}

function maskKeyHint(val?: string): string {
  const clean = String(val || '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return '****';
  return `${clean.slice(0, 6)}••••${clean.slice(-4)}`;
}

function resolveReturnBaseUrl(req: express.Request): string {
  const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (reqOrigin.startsWith('https://') || reqOrigin.startsWith('http://localhost') || reqOrigin.startsWith('http://127.0.0.1')) {
    return reqOrigin;
  }
  const envUrl = (process.env.APP_URL || process.env.URL || 'https://nexuschatpro.netlify.app').trim();
  return envUrl.replace(/\/+$/, '');
}

function normalizePhoneNumber(raw: unknown): string {
  const digits = String(raw || '').replace(/[\s\-+]/g, '');
  if (/^8801[3-9]\d{8}$/.test(digits)) return `0${digits.slice(2)}`;
  if (/^01[3-9]\d{8}$/.test(digits)) return digits;
  return '';
}

function normalizeTrxId(raw: unknown): string {
  const clean = String(raw || '').trim().replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z0-9_-]{4,64}$/.test(clean)) return '';
  return clean;
}

// ===== REAL PROVIDER HTTP CALLS =====
async function createStripeCheckoutSession(params: {
  secretKey: string;
  txId: string;
  uid: string;
  email: string;
  productTitle: string;
  currency: string;
  totalAmount: number;
  successUrl: string;
  cancelUrl: string;
}): Promise<{ sessionId: string; url: string }> {
  const unitAmount =
    params.currency.toUpperCase() === 'BDT'
      ? Math.round(params.totalAmount * 100)
      : Math.round(params.totalAmount * 100);
  const body = new URLSearchParams();
  body.set('mode', 'payment');
  body.set('payment_method_types[0]', 'card');
  body.set('line_items[0][price_data][currency]', params.currency.toLowerCase());
  body.set('line_items[0][price_data][product_data][name]', params.productTitle.slice(0, 120));
  body.set('line_items[0][price_data][unit_amount]', String(Math.max(50, unitAmount)));
  body.set('line_items[0][quantity]', '1');
  body.set('success_url', params.successUrl);
  body.set('cancel_url', params.cancelUrl);
  body.set('client_reference_id', params.txId);
  body.set('metadata[txId]', params.txId);
  body.set('metadata[uid]', params.uid);
  if (params.email) body.set('customer_email', params.email);

  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });
  const json = (await res.json()) as { id?: string; url?: string; error?: { message?: string } };
  if (!res.ok || !json.id || !json.url) {
    throw new Error(json.error?.message || 'Stripe could not create checkout session.');
  }
  return { sessionId: json.id, url: json.url };
}

async function fetchStripeCheckoutSessionStatus(secretKey: string, sessionId: string): Promise<{
  paid: boolean;
  paymentStatus: string;
  paymentIntentId?: string;
}> {
  const res = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
    headers: { Authorization: `Bearer ${secretKey}` },
    cache: 'no-store',
  });
  const json = (await res.json()) as {
    payment_status?: string;
    payment_intent?: string;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(json.error?.message || 'Unable to verify Stripe payment status.');
  }
  const st = String(json.payment_status || '');
  return {
    paid: st === 'paid' || st === 'no_payment_required',
    paymentStatus: st,
    paymentIntentId: typeof json.payment_intent === 'string' ? json.payment_intent : undefined,
  };
}

function verifyStripeWebhookSignature(rawBody: Buffer, sigHeader: string, webhookSecret: string): boolean {
  const parts = sigHeader.split(',').map((s) => s.trim());
  const timestampPart = parts.find((p) => p.startsWith('t='));
  const v1Parts = parts.filter((p) => p.startsWith('v1='));
  if (!timestampPart || v1Parts.length === 0) return false;
  const timestamp = timestampPart.slice(2);
  const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`;
  const expected = crypto.createHmac('sha256', webhookSecret).update(signedPayload).digest('hex');
  return v1Parts.some((p) => {
    const v1 = p.slice(3);
    const a = Buffer.from(v1, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
}

async function getPayPalAccessToken(clientId: string, clientSecret: string, mode: CheckoutMode): Promise<string> {
  const baseUrl = mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch(`${baseUrl}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  const json = (await res.json()) as { access_token?: string; error_description?: string };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || 'PayPal authentication failed.');
  }
  return json.access_token;
}

async function createPayPalOrder(params: {
  clientId: string;
  clientSecret: string;
  mode: CheckoutMode;
  txId: string;
  productTitle: string;
  currency: string;
  totalAmount: number;
  returnUrl: string;
  cancelUrl: string;
}): Promise<{ orderId: string; approveUrl: string }> {
  const baseUrl = params.mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
  const accessToken = await getPayPalAccessToken(params.clientId, params.clientSecret, params.mode);
  const res = await fetch(`${baseUrl}/v2/checkout/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: params.txId,
          custom_id: params.txId,
          description: params.productTitle.slice(0, 120),
          amount: {
            currency_code: params.currency.toUpperCase(),
            value: params.totalAmount.toFixed(2),
          },
        },
      ],
      application_context: {
        brand_name: 'NEXUS CHAT PRO',
        user_action: 'PAY_NOW',
        return_url: params.returnUrl,
        cancel_url: params.cancelUrl,
      },
    }),
  });
  const json = (await res.json()) as {
    id?: string;
    links?: Array<{ rel?: string; href?: string }>;
    message?: string;
  };
  const approveUrl = json.links?.find((l) => l.rel === 'approve' || l.rel === 'payer-action')?.href || '';
  if (!res.ok || !json.id || !approveUrl) {
    throw new Error(json.message || 'PayPal could not create payment order.');
  }
  return { orderId: json.id, approveUrl };
}

async function captureAndVerifyPayPalOrder(params: {
  clientId: string;
  clientSecret: string;
  mode: CheckoutMode;
  orderId: string;
}): Promise<{ paid: boolean; status: string; captureId?: string }> {
  const baseUrl = params.mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
  const accessToken = await getPayPalAccessToken(params.clientId, params.clientSecret, params.mode);
  const capRes = await fetch(`${baseUrl}/v2/checkout/orders/${encodeURIComponent(params.orderId)}/capture`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
  });
  const capJson = (await capRes.json()) as { status?: string; message?: string };
  if (capRes.ok && capJson.status === 'COMPLETED') {
    return { paid: true, status: 'COMPLETED' };
  }
  const getRes = await fetch(`${baseUrl}/v2/checkout/orders/${encodeURIComponent(params.orderId)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const getJson = (await getRes.json()) as { status?: string };
  const st = String(getJson.status || capJson.status || '');
  return { paid: st === 'COMPLETED', status: st };
}

async function createBkashTokenizedCheckout(params: {
  appKey: string;
  appSecret: string;
  username: string;
  password: string;
  mode: CheckoutMode;
  txId: string;
  amountBdt: number;
  callbackUrl: string;
  payerRef: string;
}): Promise<{ paymentId: string; bkashUrl: string }> {
  const baseUrl =
    params.mode === 'live'
      ? 'https://tokenized.pay.bka.sh/v1.2.0-beta'
      : 'https://tokenized.sandbox.bka.sh/v1.2.0-beta';
  const grantRes = await fetch(`${baseUrl}/tokenized/checkout/token/grant`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      username: params.username,
      password: params.password,
    },
    body: JSON.stringify({ app_key: params.appKey, app_secret: params.appSecret }),
  });
  const grantJson = (await grantRes.json()) as { id_token?: string; statusMessage?: string };
  if (!grantRes.ok || !grantJson.id_token) {
    throw new Error(grantJson.statusMessage || 'bKash token grant failed.');
  }

  const createRes = await fetch(`${baseUrl}/tokenized/checkout/create`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: grantJson.id_token,
      'X-App-Key': params.appKey,
    },
    body: JSON.stringify({
      mode: '0011',
      payerReference: params.payerRef.slice(0, 40),
      callbackURL: params.callbackUrl,
      amount: String(Math.round(params.amountBdt)),
      currency: 'BDT',
      intent: 'sale',
      merchantInvoiceNumber: params.txId,
    }),
  });
  const createJson = (await createRes.json()) as {
    paymentID?: string;
    bkashURL?: string;
    statusMessage?: string;
  };
  if (!createRes.ok || !createJson.paymentID || !createJson.bkashURL) {
    throw new Error(createJson.statusMessage || 'bKash could not initialize payment.');
  }
  return { paymentId: createJson.paymentID, bkashUrl: createJson.bkashURL };
}

async function executeBkashTokenizedPayment(params: {
  appKey: string;
  appSecret: string;
  username: string;
  password: string;
  mode: CheckoutMode;
  paymentId: string;
}): Promise<{ paid: boolean; trxId?: string; status: string }> {
  const baseUrl =
    params.mode === 'live'
      ? 'https://tokenized.pay.bka.sh/v1.2.0-beta'
      : 'https://tokenized.sandbox.bka.sh/v1.2.0-beta';
  const grantRes = await fetch(`${baseUrl}/tokenized/checkout/token/grant`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      username: params.username,
      password: params.password,
    },
    body: JSON.stringify({ app_key: params.appKey, app_secret: params.appSecret }),
  });
  const grantJson = (await grantRes.json()) as { id_token?: string };
  if (!grantRes.ok || !grantJson.id_token) {
    throw new Error('bKash token verification failed.');
  }
  const execRes = await fetch(`${baseUrl}/tokenized/checkout/execute`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: grantJson.id_token,
      'X-App-Key': params.appKey,
    },
    body: JSON.stringify({ paymentID: params.paymentId }),
  });
  const execJson = (await execRes.json()) as { transactionStatus?: string; trxID?: string };
  const st = String(execJson.transactionStatus || '');
  return { paid: st === 'Completed', trxId: execJson.trxID, status: st };
}

async function createSslCommerzSession(params: {
  storeId: string;
  storePasswd: string;
  mode: CheckoutMode;
  txId: string;
  amountBdt: number;
  productTitle: string;
  providerHint: 'bkash' | 'nagad' | 'rocket';
  customerName: string;
  customerEmail: string;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
}): Promise<{ sessionKey: string; gatewayUrl: string }> {
  const baseUrl =
    params.mode === 'live'
      ? 'https://securepay.sslcommerz.com'
      : 'https://sandbox.sslcommerz.com';
  const form = new URLSearchParams();
  form.set('store_id', params.storeId);
  form.set('store_passwd', params.storePasswd);
  form.set('total_amount', String(Math.max(10, Math.round(params.amountBdt))));
  form.set('currency', 'BDT');
  form.set('tran_id', params.txId);
  form.set('success_url', params.successUrl);
  form.set('fail_url', params.failUrl);
  form.set('cancel_url', params.cancelUrl);
  form.set('product_name', params.productTitle.slice(0, 120));
  form.set('product_category', 'Digital');
  form.set('product_profile', 'non-physical-goods');
  form.set('shipping_method', 'NO');
  form.set('cus_name', params.customerName || 'Nexus User');
  form.set('cus_email', params.customerEmail || 'user@nexuschatpro.app');
  form.set('cus_add1', 'Dhaka');
  form.set('cus_city', 'Dhaka');
  form.set('cus_country', 'Bangladesh');
  form.set('cus_phone', '01700000000');
  if (params.providerHint === 'bkash') form.set('multi_card_name', 'bkash');
  if (params.providerHint === 'nagad') form.set('multi_card_name', 'nagad');
  if (params.providerHint === 'rocket') form.set('multi_card_name', 'dbblmobilebanking');

  const res = await fetch(`${baseUrl}/gwprocess/v4/api.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const json = (await res.json()) as {
    status?: string;
    GatewayPageURL?: string;
    sessionkey?: string;
    failedreason?: string;
  };
  if (!res.ok || json.status !== 'SUCCESS' || !json.GatewayPageURL) {
    throw new Error(json.failedreason || 'Payment aggregator could not create session.');
  }
  return { sessionKey: json.sessionkey || params.txId, gatewayUrl: json.GatewayPageURL };
}

async function settleVerifiedCheckoutTransaction(
  store: CheckoutStoreData,
  tx: NexusCheckoutTransactionRecord,
  idToken?: string
): Promise<NexusCheckoutTransactionRecord> {
  if (tx.status === 'verified' && (tx.linkedBankPurchaseId || tx.purpose === 'subscription')) {
    return tx;
  }

  const now = Date.now();
  const autoFulfillAllowed = Boolean(store.config.autoPaymentEnabled) && tx.environment !== 'manual';
  let updatedTx: NexusCheckoutTransactionRecord = {
    ...tx,
    status: autoFulfillAllowed ? 'verified' : 'pending',
    approvalStatus: autoFulfillAllowed ? 'not_required' : 'pending',
    updatedAtMs: now,
  };

  if (!autoFulfillAllowed) {
    store.transactions[tx.txId] = updatedTx;
    saveCheckoutStore(store);
    const token = await resolveToken(idToken);
    if (token) {
      await writeFsDoc(`nexus_checkout_transactions/${updatedTx.txId}`, updatedTx as unknown as Record<string, unknown>, token);
    }
    return updatedTx;
  }

  if (tx.purpose === 'subscription' && tx.planId && tx.billingCycle) {
    await activateSubscriptionFromVerifiedCheckout({
      uid: tx.uid,
      email: tx.userEmail,
      displayName: tx.userName,
      planId: tx.planId,
      billingCycle: tx.billingCycle,
      providerId: tx.providerId,
      txId: tx.txId,
      amountBdt: tx.amountBdtEquivalent,
      idToken,
    });
    updatedTx.approvalStatus = 'not_required';
  } else if ((tx.purpose === 'bank_card' || tx.purpose === 'bank_card_renewal') && tx.catalogId) {
    const bankRes = await settleBankCardFromVerifiedCheckout({
      uid: tx.uid,
      email: tx.userEmail,
      displayName: tx.userName,
      catalogId: tx.catalogId,
      cardId: tx.cardId,
      isRenewal: tx.purpose === 'bank_card_renewal',
      durationType: tx.durationType,
      durationDays: tx.durationDays,
      providerId: tx.providerId,
      txId: tx.txId,
      externalTrxId: tx.externalTrxId || tx.gatewaySessionId || tx.txId,
      senderNumber: tx.senderNumber,
      amountBdt: tx.amountBdtEquivalent,
      requiresAdminApproval: tx.environment === 'manual',
      idToken,
    });
    updatedTx.linkedBankPurchaseId = bankRes.purchase.purchaseId;
    updatedTx.issuedCardId = bankRes.issuedCard?.cardId;
    updatedTx.issuedCardIdCode = bankRes.issuedCard?.cardIdCode;
    updatedTx.approvalStatus = bankRes.requiresAdminApproval ? 'pending' : 'approved';
  }

  store.transactions[tx.txId] = updatedTx;
  saveCheckoutStore(store);

  const token = await resolveToken(idToken);
  if (token) {
    await writeFsDoc(`nexus_checkout_transactions/${updatedTx.txId}`, updatedTx as unknown as Record<string, unknown>, token);
  }

  void dispatchGlobalNotificationEvent({
    targetUid: updatedTx.uid,
    actorUid: updatedTx.uid,
    category: 'payments',
    eventType: 'payment_approved',
    title: `Payment Approved · ${updatedTx.totalAmount} ${updatedTx.currency}`,
    message: `Your ${updatedTx.providerId.toUpperCase()} checkout (${updatedTx.txId}) was verified and fulfilled automatically.`,
    priority: 'high',
    destination: {
      kind: updatedTx.purpose === 'subscription' ? 'subscription' : 'bank_card',
      targetId: updatedTx.txId,
      label: updatedTx.purpose === 'subscription' ? 'View Subscription' : 'Open NEXUS Card',
    },
    dedupeKey: `chk_ok_${updatedTx.txId}`,
    templateVariables: {
      amountLabel: `${updatedTx.totalAmount} ${updatedTx.currency}`,
      methodName: updatedTx.providerId.toUpperCase(),
      trxId: updatedTx.externalTrxId || updatedTx.txId,
    },
    idToken,
  }).catch(() => {});

  return updatedTx;
}

export function registerCheckoutRoutes(app: express.Application): void {
  // Raw body parser specifically for Stripe webhook HMAC verification BEFORE JSON parsing
  app.post('/api/checkout/webhook/stripe', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
    try {
      const store = loadCheckoutStore();
      await hydrateCheckoutConfig(store);
      const effective = resolveEffectiveSecrets(store.secrets);
      const webhookSecret = effective.stripeWebhookSecret || '';
      const sigHeader = String(req.headers['stripe-signature'] || '');
      if (!webhookSecret) {
        res.status(503).json({ ok: false, error: 'Stripe webhook secret not configured.' });
        return;
      }
      const rawBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
      if (!sigHeader || !verifyStripeWebhookSignature(rawBuf, sigHeader, webhookSecret)) {
        res.status(400).json({ ok: false, error: 'Invalid Stripe webhook signature.' });
        return;
      }

      const evt = JSON.parse(rawBuf.toString('utf8')) as {
        id?: string;
        type?: string;
        data?: { object?: { id?: string; metadata?: { txId?: string }; payment_status?: string; payment_intent?: string } };
      };
      const eventId = String(evt.id || '');
      if (eventId && store.processedWebhookEvents[eventId]) {
        res.json({ ok: true, duplicate: true });
        return;
      }

      if (evt.type === 'checkout.session.completed' || evt.type === 'checkout.session.async_payment_succeeded') {
        const obj = evt.data?.object;
        const txId = String(obj?.metadata?.txId || '');
        const sessionId = String(obj?.id || '');
        let tx = txId ? store.transactions[txId] : Object.values(store.transactions).find((t) => t.gatewaySessionId === sessionId);
        if (!tx && txId) {
          const saToken = await getOptionalServiceAccountAccessToken();
          if (saToken) {
            const remote = await readFsDoc(`nexus_checkout_transactions/${txId}`, saToken);
            if (remote) tx = remote as unknown as NexusCheckoutTransactionRecord;
          }
        }
        if (tx) {
          tx.gatewayPaymentIntentId = typeof obj?.payment_intent === 'string' ? obj.payment_intent : tx.gatewayPaymentIntentId;
          await settleVerifiedCheckoutTransaction(store, tx);
        }
      }

      if (eventId) {
        store.processedWebhookEvents[eventId] = Date.now();
        saveCheckoutStore(store);
      }
      res.json({ ok: true, received: true });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Stripe webhook error.' });
    }
  });

  app.post('/api/checkout/webhook/paypal', express.json({ limit: '256kb' }), async (req, res) => {
    try {
      const store = loadCheckoutStore();
      await hydrateCheckoutConfig(store);
      const effective = resolveEffectiveSecrets(store.secrets);
      const body = (req.body || {}) as {
        id?: string;
        event_type?: string;
        resource?: { id?: string; custom_id?: string; purchase_units?: Array<{ custom_id?: string }> };
      };
      const webhookId = effective.paypalWebhookId || '';
      if (!effective.paypalClientId || !effective.paypalClientSecret || !webhookId) {
        res.status(503).json({ ok: false, error: 'PayPal webhook verification credentials not configured.' });
        return;
      }

      const mode = store.config.providers.paypal.mode;
      const baseUrl = mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
      const accessToken = await getPayPalAccessToken(effective.paypalClientId, effective.paypalClientSecret, mode);
      const verifyRes = await fetch(`${baseUrl}/v1/notifications/verify-webhook-signature`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          auth_algo: req.headers['paypal-auth-algo'],
          cert_url: req.headers['paypal-cert-url'],
          transmission_id: req.headers['paypal-transmission-id'],
          transmission_sig: req.headers['paypal-transmission-sig'],
          transmission_time: req.headers['paypal-transmission-time'],
          webhook_id: webhookId,
          webhook_event: body,
        }),
      });
      const verifyJson = (await verifyRes.json()) as { verification_status?: string };
      if (!verifyRes.ok || verifyJson.verification_status !== 'SUCCESS') {
        res.status(400).json({ ok: false, error: 'PayPal webhook signature verification failed.' });
        return;
      }

      const evtId = String(body.id || '');
      if (evtId && store.processedWebhookEvents[evtId]) {
        res.json({ ok: true, duplicate: true });
        return;
      }

      if (body.event_type === 'PAYMENT.CAPTURE.COMPLETED' || body.event_type === 'CHECKOUT.ORDER.APPROVED') {
        const orderId = String(body.resource?.id || '');
        const customId = String(body.resource?.custom_id || body.resource?.purchase_units?.[0]?.custom_id || '');
        const tx =
          (customId ? store.transactions[customId] : undefined) ||
          Object.values(store.transactions).find((t) => t.gatewaySessionId === orderId);
        if (tx) {
          await settleVerifiedCheckoutTransaction(store, tx);
        }
      }
      if (evtId) {
        store.processedWebhookEvents[evtId] = Date.now();
        saveCheckoutStore(store);
      }
      res.json({ ok: true, received: true });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'PayPal webhook error.' });
    }
  });

  app.use('/api/checkout', express.json({ limit: '512kb' }));

  // 1. Public/Authenticated Checkout Config (NEVER returns secrets)
  app.get('/api/checkout/config', async (req, res) => {
    try {
      const idToken = getBearerToken(req.headers.authorization);
      const store = loadCheckoutStore();
      await hydrateCheckoutConfig(store, idToken);
      res.json({ ok: true, config: store.config });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to load checkout configuration.' });
    }
  });

  // 2. Quote Breakdown (Authoritative currency + fees)
  app.post('/api/checkout/quote', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        purpose?: CheckoutPurpose;
        providerId?: CheckoutProviderId;
        currency?: string;
        planId?: Exclude<SubscriptionPlanId, 'free'>;
        billingCycle?: PlanBillingCycle;
        catalogId?: string;
        cardId?: string;
        durationType?: NexusCardDurationType;
        durationDays?: number;
      };
      const store = loadCheckoutStore();
      await hydrateCheckoutConfig(store, idToken);

      let amountBdt = 0;
      let productTitle = '';
      let requiresAdminApproval = false;
      if (body.purpose === 'subscription') {
        if (!body.planId) throw new Error('Select a subscription plan.');
        const q = await resolveSubscriptionCheckoutQuote(body.planId, body.billingCycle || 'monthly', idToken);
        amountBdt = q.amountBdt;
        productTitle = `${q.planCfg.name} (${body.billingCycle || 'monthly'} · ${q.durationDays}d)`;
      } else {
        if (!body.catalogId) throw new Error('Select a card edition.');
        const q = await resolveBankCardCheckoutQuote({
          catalogId: body.catalogId,
          durationType: body.durationType,
          durationDays: body.durationDays,
          isRenewal: body.purpose === 'bank_card_renewal',
          idToken,
        });
        amountBdt = q.amountBdt;
        productTitle = q.catalogCard.title;
        requiresAdminApproval = q.requiresAdminApproval;
      }

      const providerId = body.providerId || 'stripe';
      const provider = store.config.providers[providerId];
      if (!provider) throw new Error('Unsupported payment provider.');
      const requestedCurrency = (body.currency || provider.supportedCurrencies[0] || store.config.defaultCurrency).toUpperCase();
      const currency = provider.supportedCurrencies.includes(requestedCurrency)
        ? requestedCurrency
        : provider.supportedCurrencies[0] || 'USD';
      const breakdown = calculateCheckoutBreakdown(amountBdt, currency, provider, store.config);

      res.json({
        ok: true,
        uid: authUser.uid,
        productTitle,
        amountBdtEquivalent: amountBdt,
        requiresAdminApproval,
        provider,
        ...breakdown,
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to calculate quote.' });
    }
  });

  // 3. Create Automated Hosted Checkout Session (Stripe / Visa / Mastercard / PayPal / bKash / Nagad / Rocket APIs)
  app.post('/api/checkout/create-session', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        purpose?: CheckoutPurpose;
        providerId?: CheckoutProviderId;
        currency?: string;
        planId?: Exclude<SubscriptionPlanId, 'free'>;
        billingCycle?: PlanBillingCycle;
        catalogId?: string;
        cardId?: string;
        durationType?: NexusCardDurationType;
        durationDays?: number;
        userName?: string;
        idempotencyKey?: string;
      };

      const store = loadCheckoutStore();
      await hydrateCheckoutConfig(store, idToken);
      if (!store.config.autoPaymentEnabled) {
        res.status(403).json({
          ok: false,
          code: 'AUTO_PAYMENT_DISABLED',
          error:
            'Auto Payment System is currently turned OFF by Admin. Please use manual payment verification (bKash / Nagad / Rocket / Bank Transfer).',
        });
        return;
      }
      const providerId = body.providerId;
      if (!providerId || !store.config.providers[providerId]) {
        res.status(400).json({ ok: false, error: 'Invalid payment provider.' });
        return;
      }
      const provider = store.config.providers[providerId];
      if (!provider.enabled || !provider.apiConfigured) {
        res.status(503).json({
          ok: false,
          code: 'GATEWAY_NOT_CONFIGURED',
          error: provider.inactiveReason || `${provider.name} merchant API credentials are not configured yet.`,
        });
        return;
      }

      if (body.idempotencyKey) {
        const existing = Object.values(store.transactions).find(
          (t) => t.uid === authUser.uid && t.idempotencyKey === body.idempotencyKey
        );
        if (existing) {
          res.json({ ok: true, transaction: existing, checkoutUrl: existing.checkoutUrl });
          return;
        }
      }

      const purpose: CheckoutPurpose =
        body.purpose === 'subscription' || body.purpose === 'bank_card_renewal' ? body.purpose : 'bank_card';
      let amountBdt = 0;
      let productTitle = '';
      let resolvedDurationType: NexusCardDurationType | undefined;
      let resolvedDurationDays: number | undefined;
      let requiresAdminApproval = false;

      if (purpose === 'subscription') {
        if (!body.planId) throw new Error('Plan selection is required.');
        const q = await resolveSubscriptionCheckoutQuote(body.planId, body.billingCycle || 'monthly', idToken);
        amountBdt = q.amountBdt;
        productTitle = `NEXUS ${q.planCfg.name} Subscription (${q.durationDays} days)`;
        resolvedDurationDays = q.durationDays;
      } else {
        if (!body.catalogId) throw new Error('Bank card catalog selection is required.');
        const q = await resolveBankCardCheckoutQuote({
          catalogId: body.catalogId,
          durationType: body.durationType,
          durationDays: body.durationDays,
          isRenewal: purpose === 'bank_card_renewal',
          idToken,
        });
        amountBdt = q.amountBdt;
        productTitle = `NEXUS BANK ${q.catalogCard.title} (${q.durationDays} days)`;
        resolvedDurationType = q.durationType;
        resolvedDurationDays = q.durationDays;
        requiresAdminApproval = q.requiresAdminApproval;
      }

      const requestedCurrency = (body.currency || provider.supportedCurrencies[0] || store.config.defaultCurrency).toUpperCase();
      if (!provider.supportedCurrencies.includes(requestedCurrency)) {
        res.status(400).json({
          ok: false,
          error: `${provider.name} does not support ${requestedCurrency}. Supported: ${provider.supportedCurrencies.join(', ')}.`,
        });
        return;
      }

      const breakdown = calculateCheckoutBreakdown(amountBdt, requestedCurrency, provider, store.config);
      const effective = resolveEffectiveSecrets(store.secrets);
      const now = Date.now();
      const txId = `nchk_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const baseOrigin = resolveReturnBaseUrl(req);
      const successUrl = `${baseOrigin}/?checkout_tx=${encodeURIComponent(txId)}&checkout_status=success`;
      const cancelUrl = `${baseOrigin}/?checkout_tx=${encodeURIComponent(txId)}&checkout_status=cancelled`;

      let gatewaySessionId = '';
      let checkoutUrl = '';

      if (providerId === 'stripe' || providerId === 'visa' || providerId === 'mastercard' || providerId === 'amex') {
        const s = await createStripeCheckoutSession({
          secretKey: effective.stripeSecretKey || '',
          txId,
          uid: authUser.uid,
          email: authUser.email || '',
          productTitle,
          currency: breakdown.currency,
          totalAmount: breakdown.totalAmount,
          successUrl: `${successUrl}&session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl,
        });
        gatewaySessionId = s.sessionId;
        checkoutUrl = s.url;
      } else if (providerId === 'paypal') {
        const o = await createPayPalOrder({
          clientId: effective.paypalClientId || '',
          clientSecret: effective.paypalClientSecret || '',
          mode: provider.mode,
          txId,
          productTitle,
          currency: breakdown.currency,
          totalAmount: breakdown.totalAmount,
          returnUrl: successUrl,
          cancelUrl,
        });
        gatewaySessionId = o.orderId;
        checkoutUrl = o.approveUrl;
      } else if (
        (providerId === 'bkash' || providerId === 'bkash_merchant') &&
        effective.bkashAppKey &&
        effective.bkashAppSecret &&
        effective.bkashUsername &&
        effective.bkashPassword
      ) {
        const bk = await createBkashTokenizedCheckout({
          appKey: effective.bkashAppKey,
          appSecret: effective.bkashAppSecret,
          username: effective.bkashUsername,
          password: effective.bkashPassword,
          mode: provider.mode,
          txId,
          amountBdt: breakdown.totalAmount,
          callbackUrl: successUrl,
          payerRef: authUser.uid,
        });
        gatewaySessionId = bk.paymentId;
        checkoutUrl = bk.bkashUrl;
      } else if (effective.sslczStoreId && effective.sslczStorePasswd) {
        const ssl = await createSslCommerzSession({
          storeId: effective.sslczStoreId,
          storePasswd: effective.sslczStorePasswd,
          mode: provider.mode,
          txId,
          amountBdt: breakdown.totalAmount,
          productTitle,
          providerHint: providerId.startsWith('bkash') ? 'bkash' : providerId.startsWith('nagad') ? 'nagad' : 'rocket',
          customerName: body.userName || authUser.email?.split('@')[0] || 'Nexus User',
          customerEmail: authUser.email || '',
          successUrl,
          failUrl: cancelUrl,
          cancelUrl,
        });
        gatewaySessionId = ssl.sessionKey;
        checkoutUrl = ssl.gatewayUrl;
      } else {
        res.status(503).json({
          ok: false,
          code: 'GATEWAY_NOT_CONFIGURED',
          error: `${provider.name} automated API keys are not configured. Configure keys or use Admin Manual Verification if enabled.`,
        });
        return;
      }

      const tx: NexusCheckoutTransactionRecord = {
        txId,
        ...(body.idempotencyKey ? { idempotencyKey: body.idempotencyKey } : {}),
        uid: authUser.uid,
        userEmail: authUser.email || '',
        userName: String(body.userName || authUser.email?.split('@')[0] || 'Nexus User').slice(0, 80),
        purpose,
        providerId,
        category: provider.category,
        currency: breakdown.currency,
        amountBdtEquivalent: amountBdt,
        baseAmount: breakdown.baseAmount,
        feeAmount: breakdown.feeAmount,
        totalAmount: breakdown.totalAmount,
        status: 'pending',
        approvalStatus: requiresAdminApproval ? 'pending' : 'not_required',
        environment: provider.mode,
        gatewaySessionId,
        checkoutUrl,
        ...(body.planId ? { planId: body.planId } : {}),
        ...(body.billingCycle ? { billingCycle: body.billingCycle } : {}),
        ...(body.catalogId ? { catalogId: body.catalogId } : {}),
        ...(body.cardId ? { cardId: body.cardId } : {}),
        ...(resolvedDurationType ? { durationType: resolvedDurationType } : {}),
        ...(resolvedDurationDays ? { durationDays: resolvedDurationDays } : {}),
        createdAtMs: now,
        updatedAtMs: now,
      };

      store.transactions[txId] = tx;
      saveCheckoutStore(store);
      const t = await resolveToken(idToken);
      if (t) {
        await writeFsDoc(`nexus_checkout_transactions/${txId}`, tx as unknown as Record<string, unknown>, t);
      }

      res.status(201).json({ ok: true, transaction: tx, checkoutUrl });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to initialize checkout session.' });
    }
  });

  // 4. Verify & Settle Hosted Gateway Payment Session (Called when user returns from Stripe / PayPal / bKash)
  app.post('/api/checkout/verify-session', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const body = (req.body || {}) as { txId?: string };
      const txId = String(body.txId || '').trim();
      if (!txId) {
        res.status(400).json({ ok: false, error: 'Missing transaction reference.' });
        return;
      }

      const store = loadCheckoutStore();
      await hydrateCheckoutConfig(store, idToken);
      let tx = store.transactions[txId];
      if (!tx) {
        const t = await resolveToken(idToken);
        if (t) {
          const remote = await readFsDoc(`nexus_checkout_transactions/${txId}`, t);
          if (remote) tx = remote as unknown as NexusCheckoutTransactionRecord;
        }
      }
      if (!tx || tx.uid !== authUser.uid) {
        res.status(404).json({ ok: false, error: 'Checkout transaction not found.' });
        return;
      }
      if (tx.status === 'verified') {
        res.json({ ok: true, transaction: tx, alreadyVerified: true });
        return;
      }
      if (tx.environment === 'manual') {
        res.json({ ok: true, transaction: tx, pendingAdminReview: true });
        return;
      }

      const effective = resolveEffectiveSecrets(store.secrets);
      let paid = false;
      let externalTrxId = tx.gatewaySessionId || tx.txId;
      let paymentIntentId = tx.gatewayPaymentIntentId;

      if (tx.providerId === 'stripe' || tx.providerId === 'visa' || tx.providerId === 'mastercard' || tx.providerId === 'amex') {
        if (!effective.stripeSecretKey || !tx.gatewaySessionId) {
          throw new Error('Stripe configuration missing for verification.');
        }
        const st = await fetchStripeCheckoutSessionStatus(effective.stripeSecretKey, tx.gatewaySessionId);
        paid = st.paid;
        paymentIntentId = st.paymentIntentId;
      } else if (tx.providerId === 'paypal') {
        if (!effective.paypalClientId || !effective.paypalClientSecret || !tx.gatewaySessionId) {
          throw new Error('PayPal configuration missing for verification.');
        }
        const cap = await captureAndVerifyPayPalOrder({
          clientId: effective.paypalClientId,
          clientSecret: effective.paypalClientSecret,
          mode: store.config.providers.paypal.mode,
          orderId: tx.gatewaySessionId,
        });
        paid = cap.paid;
      } else if (
        (tx.providerId === 'bkash' || tx.providerId === 'bkash_merchant') &&
        effective.bkashAppKey &&
        effective.bkashAppSecret &&
        effective.bkashUsername &&
        effective.bkashPassword &&
        tx.gatewaySessionId
      ) {
        const exec = await executeBkashTokenizedPayment({
          appKey: effective.bkashAppKey,
          appSecret: effective.bkashAppSecret,
          username: effective.bkashUsername,
          password: effective.bkashPassword,
          mode: store.config.providers.bkash.mode,
          paymentId: tx.gatewaySessionId,
        });
        paid = exec.paid;
        if (exec.trxId) externalTrxId = exec.trxId;
      } else {
        throw new Error('Automatic verification for this payment method requires webhook or Admin confirmation.');
      }

      if (!paid) {
        tx = { ...tx, status: 'pending', updatedAtMs: Date.now() };
        store.transactions[txId] = tx;
        saveCheckoutStore(store);
        res.status(202).json({ ok: false, pending: true, transaction: tx, error: 'Payment has not completed yet.' });
        return;
      }

      tx.externalTrxId = externalTrxId;
      tx.gatewayPaymentIntentId = paymentIntentId;
      const settled = await settleVerifiedCheckoutTransaction(store, tx, idToken);
      res.json({ ok: true, transaction: settled });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to verify checkout session.' });
    }
  });

  // 5. Submit Bangladesh Manual MFS Payment (bKash / Nagad / Rocket) -> ALWAYS Pending Admin Verification
  app.post('/api/checkout/submit-manual', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const body = (req.body || {}) as {
        purpose?: CheckoutPurpose;
        providerId?: CheckoutProviderId;
        planId?: Exclude<SubscriptionPlanId, 'free'>;
        billingCycle?: PlanBillingCycle;
        catalogId?: string;
        cardId?: string;
        durationType?: NexusCardDurationType;
        durationDays?: number;
        senderNumber?: string;
        transactionId?: string;
        note?: string;
        userName?: string;
      };

      const providerId = body.providerId;
      if (!providerId || !MANUAL_PROVIDER_IDS.includes(providerId)) {
        res.status(400).json({ ok: false, error: 'Manual submission is supported for bKash, Nagad, Rocket, and Bank Transfer only.' });
        return;
      }

      const store = loadCheckoutStore();
      await hydrateCheckoutConfig(store, idToken);
      const provider = store.config.providers[providerId];
      if (!provider.enabled || !provider.manualEnabled || !provider.manualAccountNumber) {
        res.status(503).json({
          ok: false,
          error: `${provider.name} receiving account has not been enabled or configured by Admin yet.`,
        });
        return;
      }

      const isBankTransfer = providerId === 'bank_transfer';
      const senderNumber = isBankTransfer
        ? String(body.senderNumber || '').trim().slice(0, 64)
        : normalizePhoneNumber(body.senderNumber);
      if (!senderNumber || (isBankTransfer && senderNumber.length < 4)) {
        res.status(400).json({
          ok: false,
          error: isBankTransfer
            ? 'Enter the sender bank account number or account holder reference (min 4 characters).'
            : `Enter a valid Bangladesh ${provider.name} number (01XXXXXXXXX).`,
        });
        return;
      }
      const trxNorm = normalizeTrxId(body.transactionId);
      if (!trxNorm) {
        res.status(400).json({ ok: false, error: 'Enter a valid Transaction / Reference ID (4-64 letters/numbers).' });
        return;
      }

      const dupKey = `${providerId}_${trxNorm}`;
      if (store.usedManualKeys[dupKey]) {
        res.status(409).json({
          ok: false,
          code: 'DUPLICATE_TRANSACTION_ID',
          error: 'This Transaction ID has already been submitted and cannot be reused.',
        });
        return;
      }

      const purpose: CheckoutPurpose =
        body.purpose === 'subscription' || body.purpose === 'bank_card_renewal' ? body.purpose : 'bank_card';
      let amountBdt = 0;
      let resolvedDurationType: NexusCardDurationType | undefined;
      let resolvedDurationDays: number | undefined;

      if (purpose === 'subscription') {
        if (!body.planId) throw new Error('Select a subscription plan.');
        const q = await resolveSubscriptionCheckoutQuote(body.planId, body.billingCycle || 'monthly', idToken);
        amountBdt = q.amountBdt;
        resolvedDurationDays = q.durationDays;
      } else {
        if (!body.catalogId) throw new Error('Select a bank card edition.');
        const q = await resolveBankCardCheckoutQuote({
          catalogId: body.catalogId,
          durationType: body.durationType,
          durationDays: body.durationDays,
          isRenewal: purpose === 'bank_card_renewal',
          idToken,
        });
        amountBdt = q.amountBdt;
        resolvedDurationType = q.durationType;
        resolvedDurationDays = q.durationDays;
      }

      const breakdown = calculateCheckoutBreakdown(amountBdt, 'BDT', provider, store.config);
      const now = Date.now();
      const txId = `nchk_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const userName = String(body.userName || authUser.email?.split('@')[0] || 'Nexus User').slice(0, 80);

      let linkedBankPurchaseId: string | undefined;
      if ((purpose === 'bank_card' || purpose === 'bank_card_renewal') && body.catalogId) {
        const bankRes = await settleBankCardFromVerifiedCheckout({
          uid: authUser.uid,
          email: authUser.email,
          displayName: userName,
          catalogId: body.catalogId,
          cardId: body.cardId,
          isRenewal: purpose === 'bank_card_renewal',
          durationType: resolvedDurationType,
          durationDays: resolvedDurationDays,
          providerId,
          txId,
          externalTrxId: trxNorm,
          senderNumber,
          amountBdt: breakdown.totalAmount,
          requiresAdminApproval: true,
          idToken,
        });
        linkedBankPurchaseId = bankRes.purchase.purchaseId;
      }

      const tx: NexusCheckoutTransactionRecord = {
        txId,
        uid: authUser.uid,
        userEmail: authUser.email || '',
        userName,
        purpose,
        providerId,
        category: isBankTransfer ? 'bank' : 'bangladesh',
        currency: 'BDT',
        amountBdtEquivalent: amountBdt,
        baseAmount: breakdown.baseAmount,
        feeAmount: breakdown.feeAmount,
        totalAmount: breakdown.totalAmount,
        status: 'pending',
        approvalStatus: 'pending',
        environment: 'manual',
        externalTrxId: trxNorm,
        senderNumber,
        ...(body.note ? { note: String(body.note).slice(0, 240) } : {}),
        ...(body.planId ? { planId: body.planId } : {}),
        ...(body.billingCycle ? { billingCycle: body.billingCycle } : {}),
        ...(body.catalogId ? { catalogId: body.catalogId } : {}),
        ...(body.cardId ? { cardId: body.cardId } : {}),
        ...(resolvedDurationType ? { durationType: resolvedDurationType } : {}),
        ...(resolvedDurationDays ? { durationDays: resolvedDurationDays } : {}),
        ...(linkedBankPurchaseId ? { linkedBankPurchaseId } : {}),
        createdAtMs: now,
        updatedAtMs: now,
      };

      store.usedManualKeys[dupKey] = { txId, uid: authUser.uid, createdAtMs: now };
      store.transactions[txId] = tx;
      saveCheckoutStore(store);

      const t = await resolveToken(idToken);
      if (t) {
        await writeFsDoc(`nexus_checkout_transactions/${txId}`, tx as unknown as Record<string, unknown>, t);
      }

      void dispatchGlobalNotificationEvent({
        targetUid: authUser.uid,
        actorUid: authUser.uid,
        category: 'payments',
        eventType: 'payment_submitted',
        title: `Payment Submitted · ${provider.name}`,
        message: `Your ${provider.name} payment (৳${breakdown.totalAmount}, Ref: ${trxNorm}) is received and queued for Admin review.`,
        priority: 'normal',
        destination: { kind: 'payment_details', targetId: txId, label: 'View Payment Status' },
        dedupeKey: `chk_sub_${txId}`,
        templateVariables: {
          methodName: provider.name,
          amountLabel: `৳${breakdown.totalAmount}`,
          trxId: trxNorm,
        },
        idToken,
      }).catch(() => {});

      res.status(201).json({ ok: true, transaction: tx });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Manual payment submission failed.' });
    }
  });

  // 6. User Transaction History
  app.get('/api/checkout/my-transactions', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      const store = loadCheckoutStore();
      const t = await resolveToken(idToken);
      if (t) {
        const docs = await listFsCollection('nexus_checkout_transactions', t, 200);
        for (const row of docs) {
          const id = String(row.txId || '');
          if (id && (!store.transactions[id] || Number(row.updatedAtMs || 0) > store.transactions[id].updatedAtMs)) {
            store.transactions[id] = row as unknown as NexusCheckoutTransactionRecord;
          }
        }
      }
      const list = Object.values(store.transactions)
        .filter((tx) => tx.uid === authUser.uid)
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 60);
      res.json({ ok: true, transactions: list });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // 7. Admin Control Center Overview (Never returns plaintext secrets — only masked indicators)
  app.get('/api/checkout/admin/overview', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Administrator privileges required.' });
        return;
      }

      const store = loadCheckoutStore();
      await hydrateCheckoutConfig(store, idToken);
      const t = await resolveToken(idToken);
      if (t) {
        const docs = await listFsCollection('nexus_checkout_transactions', t, 300);
        for (const row of docs) {
          const id = String(row.txId || '');
          if (id && (!store.transactions[id] || Number(row.updatedAtMs || 0) > store.transactions[id].updatedAtMs)) {
            store.transactions[id] = row as unknown as NexusCheckoutTransactionRecord;
          }
        }
        saveCheckoutStore(store);
      }

      const effective = resolveEffectiveSecrets(store.secrets);
      const secretHints = {
        stripeSecretKey: { configured: Boolean(effective.stripeSecretKey), mask: maskKeyHint(effective.stripeSecretKey) },
        stripePublishableKey: { configured: Boolean(effective.stripePublishableKey), mask: maskKeyHint(effective.stripePublishableKey) },
        stripeWebhookSecret: { configured: Boolean(effective.stripeWebhookSecret), mask: maskKeyHint(effective.stripeWebhookSecret) },
        paypalClientId: { configured: Boolean(effective.paypalClientId), mask: maskKeyHint(effective.paypalClientId) },
        paypalClientSecret: { configured: Boolean(effective.paypalClientSecret), mask: maskKeyHint(effective.paypalClientSecret) },
        paypalWebhookId: { configured: Boolean(effective.paypalWebhookId), mask: maskKeyHint(effective.paypalWebhookId) },
        bkashAppKey: { configured: Boolean(effective.bkashAppKey), mask: maskKeyHint(effective.bkashAppKey) },
        bkashAppSecret: { configured: Boolean(effective.bkashAppSecret), mask: maskKeyHint(effective.bkashAppSecret) },
        bkashUsername: { configured: Boolean(effective.bkashUsername), mask: maskKeyHint(effective.bkashUsername) },
        bkashPassword: { configured: Boolean(effective.bkashPassword), mask: maskKeyHint(effective.bkashPassword) },
        sslczStoreId: { configured: Boolean(effective.sslczStoreId), mask: maskKeyHint(effective.sslczStoreId) },
        sslczStorePasswd: { configured: Boolean(effective.sslczStorePasswd), mask: maskKeyHint(effective.sslczStorePasswd) },
        nagadMerchantId: { configured: Boolean(effective.nagadMerchantId), mask: maskKeyHint(effective.nagadMerchantId) },
        rocketMerchantId: { configured: Boolean(effective.rocketMerchantId), mask: maskKeyHint(effective.rocketMerchantId) },
      };

      const txs = Object.values(store.transactions).sort((a, b) => b.createdAtMs - a.createdAtMs);
      res.json({
        ok: true,
        config: store.config,
        secretHints,
        transactions: txs,
      });
    } catch (err) {
      res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  // 8. Admin Save Config & Encrypted Secrets
  app.post('/api/checkout/admin/config', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Administrator privileges required.' });
        return;
      }

      const body = (req.body || {}) as {
        config?: Partial<NexusCheckoutPublicConfig>;
        secrets?: Partial<NexusCheckoutSecretsPayload>;
      };

      const store = loadCheckoutStore();
      await hydrateCheckoutConfig(store, idToken);

      if (body.secrets && typeof body.secrets === 'object') {
        const nextSecrets = { ...store.secrets };
        for (const [k, v] of Object.entries(body.secrets)) {
          if (typeof v === 'string' && v.trim() && !v.includes('••••')) {
            (nextSecrets as Record<string, string>)[k] = v.trim();
          }
        }
        store.secrets = nextSecrets;
      }

      const mergedRaw: NexusCheckoutPublicConfig = {
        ...store.config,
        ...(body.config || {}),
        providers: {
          ...store.config.providers,
          ...(body.config?.providers || {}),
        },
        updatedAtMs: Date.now(),
        updatedByUid: authUser.uid,
      };
      store.config = computePublicProviders(mergedRaw, store.secrets);
      saveCheckoutStore(store);

      const t = await resolveToken(idToken);
      if (t) {
        await writeFsDoc('nexus_checkout_config/global', store.config as unknown as Record<string, unknown>, t);
        await writeFsDoc(
          'nexus_checkout_secrets/global',
          {
            configId: 'global',
            encryptedPayload: encryptSecretsPayload(store.secrets),
            updatedAtMs: Date.now(),
            updatedByUid: authUser.uid,
          },
          t
        );
      }

      res.json({ ok: true, config: store.config });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to save checkout configuration.' });
    }
  });

  // 9. Admin Approve / Reject Pending Manual Checkout Transaction
  app.post('/api/checkout/admin/transactions/:txId/review', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Administrator privileges required.' });
        return;
      }

      const txId = String(req.params.txId || '').trim();
      const body = (req.body || {}) as { decision?: 'approve' | 'reject'; rejectionReason?: string };
      if (body.decision !== 'approve' && body.decision !== 'reject') {
        res.status(400).json({ ok: false, error: 'Decision must be approve or reject.' });
        return;
      }

      const store = loadCheckoutStore();
      await hydrateCheckoutConfig(store, idToken);
      let tx = store.transactions[txId];
      if (!tx) {
        const t = await resolveToken(idToken);
        if (t) {
          const remote = await readFsDoc(`nexus_checkout_transactions/${txId}`, t);
          if (remote) {
            tx = remote as unknown as NexusCheckoutTransactionRecord;
            store.transactions[txId] = tx;
          }
        }
      }
      if (!tx) {
        res.status(404).json({ ok: false, error: 'Checkout transaction not found.' });
        return;
      }

      const now = Date.now();
      let updatedTx: NexusCheckoutTransactionRecord = { ...tx, updatedAtMs: now };

      if (body.decision === 'approve') {
        if (tx.purpose === 'subscription' && tx.planId && tx.billingCycle) {
          await activateSubscriptionFromVerifiedCheckout({
            uid: tx.uid,
            email: tx.userEmail,
            displayName: tx.userName,
            planId: tx.planId,
            billingCycle: tx.billingCycle,
            providerId: tx.providerId,
            txId: tx.txId,
            amountBdt: tx.amountBdtEquivalent,
            idToken,
          });
        } else if (tx.linkedBankPurchaseId) {
          const bankReview = await reviewBankPurchaseFromCheckout({
            purchaseId: tx.linkedBankPurchaseId,
            decision: 'approve',
            adminUid: authUser.uid,
            adminEmail: authUser.email || 'admin',
            idToken,
          });
          updatedTx.issuedCardId = bankReview.issuedCard?.cardId;
          updatedTx.issuedCardIdCode = bankReview.issuedCard?.cardIdCode;
        }
        updatedTx.status = 'verified';
        updatedTx.approvalStatus = 'approved';
      } else {
        if (tx.linkedBankPurchaseId) {
          await reviewBankPurchaseFromCheckout({
            purchaseId: tx.linkedBankPurchaseId,
            decision: 'reject',
            adminUid: authUser.uid,
            adminEmail: authUser.email || 'admin',
            rejectionReason: body.rejectionReason,
            idToken,
          }).catch(() => {});
        }
        updatedTx.status = 'rejected';
        updatedTx.approvalStatus = 'rejected';
        updatedTx.errorMessage = String(body.rejectionReason || 'Declined by Administrator').slice(0, 240);
      }

      updatedTx.reviewedByUid = authUser.uid;
      updatedTx.reviewedByEmail = authUser.email || 'admin';
      updatedTx.reviewedAtMs = now;
      store.transactions[txId] = updatedTx;
      saveCheckoutStore(store);

      const t = await resolveToken(idToken);
      if (t) {
        await writeFsDoc(`nexus_checkout_transactions/${txId}`, updatedTx as unknown as Record<string, unknown>, t);
      }

      void dispatchGlobalNotificationEvent({
        targetUid: updatedTx.uid,
        actorUid: authUser.uid,
        category: 'payments',
        eventType: body.decision === 'approve' ? 'payment_approved' : 'payment_rejected',
        title: body.decision === 'approve' ? `Payment Approved · ${updatedTx.totalAmount} ${updatedTx.currency}` : 'Payment Declined · Action Needed',
        message:
          body.decision === 'approve'
            ? `Your ${updatedTx.providerId.toUpperCase()} payment (${updatedTx.externalTrxId || updatedTx.txId}) was approved and fulfilled.`
            : `Your ${updatedTx.providerId.toUpperCase()} payment (${updatedTx.externalTrxId || updatedTx.txId}) was declined: ${updatedTx.errorMessage || 'Verification failed'}`,
        priority: 'high',
        destination: {
          kind: updatedTx.purpose === 'subscription' ? 'subscription' : 'payment_details',
          targetId: updatedTx.txId,
          label: 'View Details',
        },
        dedupeKey: `chk_rev_${txId}_${body.decision}`,
        templateVariables: {
          amountLabel: `${updatedTx.totalAmount} ${updatedTx.currency}`,
          methodName: updatedTx.providerId.toUpperCase(),
          trxId: updatedTx.externalTrxId || updatedTx.txId,
          reason: updatedTx.errorMessage || 'Verification declined',
        },
        idToken,
      }).catch(() => {});

      res.json({ ok: true, transaction: updatedTx });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to review transaction.' });
    }
  });

  // 10. Admin Refund Verified Transaction
  app.post('/api/checkout/admin/transactions/:txId/refund', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const idToken = getBearerToken(req.headers.authorization);
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Administrator privileges required.' });
        return;
      }

      const txId = String(req.params.txId || '').trim();
      const body = (req.body || {}) as { reason?: string };
      const store = loadCheckoutStore();
      await hydrateCheckoutConfig(store, idToken);
      const tx = store.transactions[txId];
      if (!tx) {
        res.status(404).json({ ok: false, error: 'Checkout transaction not found.' });
        return;
      }
      if (tx.status !== 'verified') {
        res.status(400).json({ ok: false, error: 'Only verified transactions can be refunded.' });
        return;
      }

      const effective = resolveEffectiveSecrets(store.secrets);
      if (
        (tx.providerId === 'stripe' || tx.providerId === 'visa' || tx.providerId === 'mastercard' || tx.providerId === 'amex') &&
        tx.gatewayPaymentIntentId &&
        effective.stripeSecretKey
      ) {
        const params = new URLSearchParams();
        params.set('payment_intent', tx.gatewayPaymentIntentId);
        const refRes = await fetch('https://api.stripe.com/v1/refunds', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${effective.stripeSecretKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: params.toString(),
        });
        if (!refRes.ok) {
          const refErr = (await refRes.json().catch(() => ({}))) as { error?: { message?: string } };
          throw new Error(refErr.error?.message || 'Stripe refund request failed.');
        }
      }

      const now = Date.now();
      const updatedTx: NexusCheckoutTransactionRecord = {
        ...tx,
        status: 'refunded',
        refundReason: String(body.reason || 'Admin refunded').slice(0, 200),
        refundedAtMs: now,
        reviewedByUid: authUser.uid,
        reviewedByEmail: authUser.email || 'admin',
        updatedAtMs: now,
      };
      store.transactions[txId] = updatedTx;
      saveCheckoutStore(store);

      const t = await resolveToken(idToken);
      if (t) {
        await writeFsDoc(`nexus_checkout_transactions/${txId}`, updatedTx as unknown as Record<string, unknown>, t);
      }

      void dispatchGlobalNotificationEvent({
        targetUid: updatedTx.uid,
        actorUid: authUser.uid,
        category: 'payments',
        eventType: 'payment_refunded',
        title: `Payment Refunded · ${updatedTx.totalAmount} ${updatedTx.currency}`,
        message: `Your payment (${updatedTx.txId}) has been refunded. Reason: ${updatedTx.refundReason || 'Administrator refund'}.`,
        priority: 'high',
        destination: { kind: 'payment_details', targetId: updatedTx.txId, label: 'View Refund Details' },
        dedupeKey: `chk_ref_${txId}`,
        idToken,
      }).catch(() => {});

      res.json({ ok: true, transaction: updatedTx });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to process refund.' });
    }
  });
}
