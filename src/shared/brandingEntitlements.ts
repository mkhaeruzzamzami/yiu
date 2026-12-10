import type { SubscriptionStatus, SubscriptionTier, UserRole } from '../types';

export interface BrandingEntitlements {
  effectiveTier: SubscriptionTier;
  canCustomOutletLogo: boolean;
  canCustomReceipt: boolean;
  canMultiOutletBranding: boolean;
  outletLogoLabel: string;
  customReceiptLabel: string;
}

/**
 * Single source of truth (shared by Backend & Frontend) for SaaS feature gating
 * between Logo Outlet (App Header, Pilih Outlet, CFD) and Custom Struk (Thermal & PDF).
 *
 * - FREE_TRIAL (Paket Free Rp 0): Default KHAEFLOW logo & standard thermal receipt only.
 * - STARTER (Rp 129rb/bln & Free Trial 1 Minggu): Custom Tampilan & Logo Struk (1 Outlet); Logo Outlet tetap Default KHAEFLOW.
 * - BUSINESS (Rp 249rb/bln): Custom Logo Outlet & Custom Struk berbeda per cabang (2 Outlets).
 * - ENTERPRISE (Rp 479rb/bln): Semua fitur Business — Custom Logo Outlet & Custom Struk independen Unlimited Outlets.
 */
export function getBrandingEntitlements(
  tier?: SubscriptionTier | string | null,
  status?: SubscriptionStatus | string | null,
  role?: UserRole | string | null
): BrandingEntitlements {
  if (role === 'SUPER_ADMIN') {
    return {
      effectiveTier: 'ENTERPRISE',
      canCustomOutletLogo: true,
      canCustomReceipt: true,
      canMultiOutletBranding: true,
      outletLogoLabel: 'Custom Logo Outlet Independen (Unlimited Cabang)',
      customReceiptLabel: 'Custom Struk & Logo Struk Independen (Unlimited Cabang)'
    };
  }

  const normalizedTier = String(tier || 'FREE_TRIAL').toUpperCase() as SubscriptionTier;
  const normalizedStatus = String(status || 'ACTIVE').toUpperCase();

  // Expired/suspended paid or trial subscriptions gracefully downgrade entitlements to FREE_TRIAL
  const isDowngraded =
    normalizedTier !== 'FREE_TRIAL' &&
    (normalizedStatus === 'EXPIRED' || normalizedStatus === 'SUSPENDED');

  const effectiveTier: SubscriptionTier = isDowngraded
    ? 'FREE_TRIAL'
    : normalizedTier === 'STARTER' ||
        normalizedTier === 'BUSINESS' ||
        normalizedTier === 'ENTERPRISE'
      ? normalizedTier
      : 'FREE_TRIAL';

  if (effectiveTier === 'FREE_TRIAL') {
    return {
      effectiveTier: 'FREE_TRIAL',
      canCustomOutletLogo: false,
      canCustomReceipt: false,
      canMultiOutletBranding: false,
      outletLogoLabel: 'Logo Default KHAEFLOW (Khusus Business Multi-Outlet+)',
      customReceiptLabel: 'Struk Thermal Standar (Upgrade Starter untuk Custom Struk)'
    };
  }

  if (effectiveTier === 'STARTER') {
    return {
      effectiveTier: 'STARTER',
      canCustomOutletLogo: false,
      canCustomReceipt: true,
      canMultiOutletBranding: false,
      outletLogoLabel: 'Logo Default KHAEFLOW (Custom Logo Outlet khusus Business Multi-Outlet+)',
      customReceiptLabel: 'Custom Tampilan & Logo Struk Thermal/PDF (1 Outlet)'
    };
  }

  if (effectiveTier === 'BUSINESS') {
    return {
      effectiveTier: 'BUSINESS',
      canCustomOutletLogo: true,
      canCustomReceipt: true,
      canMultiOutletBranding: true,
      outletLogoLabel: 'Custom Logo Outlet Berbeda per Cabang (Hingga 2 Outlet)',
      customReceiptLabel: 'Custom Struk & Logo Struk Berbeda per Cabang (Hingga 2 Outlet)'
    };
  }

  return {
    effectiveTier: 'ENTERPRISE',
    canCustomOutletLogo: true,
    canCustomReceipt: true,
    canMultiOutletBranding: true,
    outletLogoLabel: 'Logo Outlet Independen Unlimited Cabang',
    customReceiptLabel: 'Custom Struk & Logo Struk Independen Unlimited Cabang'
  };
}
