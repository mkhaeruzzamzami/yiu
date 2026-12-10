import type {
  ReceiptLogoSize,
  ReceiptLogoSource,
  ReceiptLogoTone,
  ReceiptSettings
} from '../../types';

const ALLOWED_DATA_URL_REGEX = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;
const MAX_LOGO_DATA_URL_LENGTH = 320_000; // ~240 KB base64 ceiling for safe JSONB + thermal print storage
const MAX_LOGO_URL_LENGTH = 2048;

const ALLOWED_LOGO_SOURCES = new Set<ReceiptLogoSource>(['MONOGRAM', 'IMAGE_UPLOAD', 'IMAGE_URL']);
const ALLOWED_LOGO_SIZES = new Set<ReceiptLogoSize>(['sm', 'md', 'lg']);
const ALLOWED_LOGO_TONES = new Set<ReceiptLogoTone>(['monochrome', 'original']);

function clampOptionalText(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : undefined;
}

function clampRequiredText(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function toBool(val: unknown, fallback: boolean): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

export interface ReceiptSettingsValidationResult {
  valid: boolean;
  error?: string;
  sanitized?: ReceiptSettings;
}

export interface OutletLogoValidationResult {
  valid: boolean;
  error?: string;
  sanitizedDataUrl?: string | null;
}

/**
 * Strictly validates a single uploaded raster image Data URL (PNG/JPEG/WebP) for Outlet Logo.
 * Rejects SVG/script payloads, malformed schemes, and oversized images.
 */
export function validateOutletLogoDataUrl(raw: unknown): OutletLogoValidationResult {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, sanitizedDataUrl: null };
  }
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Format Logo Outlet tidak valid.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, sanitizedDataUrl: null };
  }
  if (trimmed.length > MAX_LOGO_DATA_URL_LENGTH) {
    return {
      valid: false,
      error:
        'Ukuran file Logo Outlet melebihi batas maksimum server (maks. ~240 KB). Silakan unggah ulang agar dikompresi otomatis.'
    };
  }
  if (!ALLOWED_DATA_URL_REGEX.test(trimmed)) {
    return {
      valid: false,
      error:
        'Format Logo Outlet tidak didukung atau tidak aman. Hanya gambar raster PNG, JPG/JPEG, atau WEBP (base64 Data URL) yang diizinkan.'
    };
  }
  return { valid: true, sanitizedDataUrl: trimmed };
}

/**
 * Server-side strict validator & sanitizer for per-outlet ReceiptSettings (Custom Struk).
 * Keeps Receipt Logo (`logoImageDataUrl`) completely independent from Outlet Logo (`outletLogoDataUrl`).
 */
export function validateAndSanitizeReceiptSettings(
  raw: unknown,
  existingOutletLogoDataUrl?: string
): ReceiptSettingsValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'Payload receiptSettings harus berupa objek yang valid.' };
  }

  const input = raw as Record<string, unknown>;

  let logoImageDataUrl: string | undefined;
  if (
    input.logoImageDataUrl !== undefined &&
    input.logoImageDataUrl !== null &&
    input.logoImageDataUrl !== ''
  ) {
    const check = validateOutletLogoDataUrl(input.logoImageDataUrl);
    if (!check.valid) {
      return {
        valid: false,
        error: check.error?.replace('Logo Outlet', 'Logo Struk') || 'Format Logo Struk tidak valid.'
      };
    }
    logoImageDataUrl = check.sanitizedDataUrl || undefined;
  }

  // Preserve existing outletLogoDataUrl unless explicitly provided & valid
  let outletLogoDataUrl: string | undefined = existingOutletLogoDataUrl;
  if (input.outletLogoDataUrl !== undefined) {
    const checkOutletLogo = validateOutletLogoDataUrl(input.outletLogoDataUrl);
    if (!checkOutletLogo.valid) {
      return { valid: false, error: checkOutletLogo.error };
    }
    outletLogoDataUrl = checkOutletLogo.sanitizedDataUrl || undefined;
  }

  let logoImageUrl: string | undefined;
  if (
    input.logoImageUrl !== undefined &&
    input.logoImageUrl !== null &&
    input.logoImageUrl !== ''
  ) {
    if (typeof input.logoImageUrl !== 'string') {
      return { valid: false, error: 'Format logoImageUrl tidak valid.' };
    }
    const trimmedUrl = input.logoImageUrl.trim();
    if (trimmedUrl.length > MAX_LOGO_URL_LENGTH) {
      return { valid: false, error: 'URL logo terlalu panjang (maks. 2048 karakter).' };
    }
    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return {
          valid: false,
          error: 'URL logo hanya boleh menggunakan protokol https:// atau http://.'
        };
      }
      logoImageUrl = parsed.toString();
    } catch {
      return {
        valid: false,
        error: 'URL gambar logo tidak valid. Pastikan diawali https:// atau http://.'
      };
    }
  }

  const rawLogoSource = typeof input.logoSource === 'string' ? input.logoSource.trim() : '';
  let logoSource: ReceiptLogoSource;
  if (ALLOWED_LOGO_SOURCES.has(rawLogoSource as ReceiptLogoSource)) {
    logoSource = rawLogoSource as ReceiptLogoSource;
  } else if (logoImageDataUrl) {
    logoSource = 'IMAGE_UPLOAD';
  } else if (logoImageUrl) {
    logoSource = 'IMAGE_URL';
  } else {
    logoSource = 'MONOGRAM';
  }

  const rawLogoSize = typeof input.logoSize === 'string' ? input.logoSize.trim().toLowerCase() : 'md';
  const logoSize: ReceiptLogoSize = ALLOWED_LOGO_SIZES.has(rawLogoSize as ReceiptLogoSize)
    ? (rawLogoSize as ReceiptLogoSize)
    : 'md';

  const rawLogoTone = typeof input.logoTone === 'string' ? input.logoTone.trim().toLowerCase() : 'original';
  const logoTone: ReceiptLogoTone = ALLOWED_LOGO_TONES.has(rawLogoTone as ReceiptLogoTone)
    ? (rawLogoTone as ReceiptLogoTone)
    : 'original';

  const logoMonogram = clampRequiredText(input.logoMonogram, 6, 'KF').toUpperCase() || 'KF';

  const sanitized: ReceiptSettings = {
    businessTitle: clampOptionalText(input.businessTitle, 80),
    tagline: clampOptionalText(input.tagline, 100),
    addressOverride: clampOptionalText(input.addressOverride, 240),
    phoneOverride: clampOptionalText(input.phoneOverride, 40),
    showLogoBadge: toBool(input.showLogoBadge, true),
    logoSource,
    logoMonogram,
    logoImageDataUrl,
    logoImageUrl,
    outletLogoDataUrl,
    logoSize,
    logoTone,
    headerNote: clampOptionalText(input.headerNote, 180),
    footerMessage: clampRequiredText(input.footerMessage, 240, ''),
    socialMedia: clampOptionalText(input.socialMedia, 80),
    wifiInfo: clampOptionalText(input.wifiInfo, 80),
    showOutletInfo: toBool(input.showOutletInfo, true),
    showCashierName: toBool(input.showCashierName, true),
    showOrderTypeAndTable: toBool(input.showOrderTypeAndTable, true),
    showCustomerName: toBool(input.showCustomerName, true),
    showItemVariant: toBool(input.showItemVariant, true),
    showItemModifiers: toBool(input.showItemModifiers, true),
    showItemNotes: toBool(input.showItemNotes, true),
    showTaxAndServiceBreakdown: toBool(input.showTaxAndServiceBreakdown, true),
    showPaymentDetails: toBool(input.showPaymentDetails, true),
    showPoweredBy: toBool(input.showPoweredBy, true)
  };

  return { valid: true, sanitized };
}

/**
 * Extracts ONLY the Outlet Logo (`outletLogoDataUrl`) — strictly separate from Receipt Logo (`logoImageDataUrl`).
 */
export function extractValidOutletLogoFromSettings(
  settings: ReceiptSettings | null | undefined
): string | undefined {
  if (!settings || typeof settings.outletLogoDataUrl !== 'string') return undefined;
  const trimmed = settings.outletLogoDataUrl.trim();
  if (!trimmed || trimmed.length > MAX_LOGO_DATA_URL_LENGTH) return undefined;
  return ALLOWED_DATA_URL_REGEX.test(trimmed) ? trimmed : undefined;
}
