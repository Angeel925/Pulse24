export type NicheId =
  | 'tecnologia'
  | 'comida'
  | 'moda'
  | 'vehiculos'
  | 'servicios'
  | 'hogar';

export type OfferStatus = 'pending_payment' | 'queued' | 'active' | 'expired' | 'hidden';

export type UserRole = 'user' | 'admin';

export type ViewMode = 'buyers' | 'advertiser' | 'admin';

export type SortOption = 'expiring' | 'price_asc' | 'newest';

export type CurrencyCode = 'USD' | 'EUR' | 'MXN';

export type BillingType = 'free' | 'paid';

export interface Offer {
  id: string;
  title: string;
  description: string;
  price: number;
  currency: CurrencyCode;
  originalPrice?: number;
  niche: NicheId;
  ownerId: string;
  advertiserId: string;
  advertiserName: string;
  whatsappLink: string;
  imageUrl?: string;
  visualSeed: number;
  visualTag?: string;
  status: OfferStatus;
  previousStatus?: 'queued' | 'active' | 'expired' | null;
  scheduledDate: string;
  slotNumber: number;
  submittedAt: number;
  activatedAt: number | null;
  expiresAt: number | null;
  billingType: BillingType;
  paymentStatus: 'not_required' | 'pending' | 'paid';
  paymentId?: string;
  paymentReference?: string;
  isUserCreated?: boolean;
}

export interface NicheMeta {
  id: NicheId;
  label: string;
  shortLabel: string;
  maxSlots: number;
  featuredImage: string;
  tintHex: string;
  tagline: string;
  adPriceUsd?: number;
}

export interface ScheduleSlotPreview {
  niche: NicheId;
  status: 'active' | 'queued';
  scheduledDate: string;
  dayOffset: number;
  slotNumber: number;
  maxSlots: number;
  todayActiveCount: number;
  targetDateCount: number;
}

export interface NicheSummary {
  id: NicheId;
  activeCount: number;
  queuedCount: number;
  nextAvailable: ScheduleSlotPreview;
}

export interface AdvertiserState {
  id: string;
  email: string;
  displayName: string;
  hasUsedFreeAd: boolean;
  lastAdSubmittedAt: number | null;
  cooldownEndsAt: number | null;
  cooldownRemainingMs: number;
  canPublish: boolean;
  defaultAdvertiserName: string;
  defaultWhatsapp: string;
  role: UserRole;
  suspended: boolean;
}

export interface AdminUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  suspended: boolean;
  hasUsedFreeAd: boolean;
  lastAdSubmittedAt: number | null;
  createdAt: number | null;
}

export interface PaymentIntent {
  id: string;
  ownerId: string;
  nicheId: NicheId;
  scheduledDate: string;
  amount: number;
  currency: 'USD';
  status: 'pending' | 'paid' | 'consumed';
  reference: string;
  createdAt: number;
  paidAt: number | null;
  consumedAt?: number | null;
}

export const MAX_OFFERS_PER_NICHE = 21;
export const DEFAULT_PAID_AD_FEE_USD = 19;
export const OFFER_DURATION_MS = 24 * 60 * 60 * 1000;
export const COOLDOWN_DURATION_MS = 72 * 60 * 60 * 1000;
