import type {
  Outlet,
  ReceiptLogoSize,
  ReceiptLogoSource,
  ReceiptLogoTone,
  ReceiptSettings
} from '../types';

export interface ProcessedReceiptLogo {
  dataUrl: string;
  width: number;
  height: number;
  byteSize: number;
}

export interface NormalizedLogoUrlResult {
  normalizedUrl: string;
  sourceLabel: string;
  isDriveLink: boolean;
  isValid: boolean;
  warning?: string;
}

export interface PdfJpegLogoPayload {
  bytes: Uint8Array;
  width: number;
  height: number;
}

const MAX_RAW_FILE_BYTES = 5 * 1024 * 1024; // 5 MB raw upload limit
const MAX_STORED_DATA_URL_BYTES = 110 * 1024; // ~110 KB safe payload for localStorage + JSONB sync
const SAFE_RASTER_DATA_URL_REGEX = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;
const IMAGE_EXTENSION_REGEX = /\.(png|jpe?g|webp|gif|bmp|svg|avif)$/i;

/**
 * Validates that a string is a safe base64-encoded raster image data URL (PNG/JPEG/WebP).
 * Explicitly rejects data:image/svg+xml and javascript: payloads.
 */
export function isValidRasterLogoDataUrl(value?: string | null): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 320_000 && SAFE_RASTER_DATA_URL_REGEX.test(trimmed);
}

/**
 * Returns the outlet's own custom uploaded Outlet Logo Data URL (if configured and valid), or null.
 * Strictly decoupled from Receipt Logo (`receiptSettings.logoImageDataUrl`).
 * Single source of truth for App Header, Pilih Outlet, Layar Pelanggan (CFD), and Monitoring Outlet Identity.
 */
export function getOutletLogoUrl(outlet?: Outlet | null): string | null {
  if (!outlet) return null;
  if (isValidRasterLogoDataUrl(outlet.logoImageDataUrl)) {
    return outlet.logoImageDataUrl.trim();
  }
  if (isValidRasterLogoDataUrl(outlet.receiptSettings?.outletLogoDataUrl)) {
    return outlet.receiptSettings!.outletLogoDataUrl!.trim();
  }
  return null;
}

/**
 * Normalizes public HTTPS image URLs and common cloud share links (e.g. Google Drive / Dropbox)
 * into direct embeddable image URLs without requiring OAuth/API tokens.
 */
export function normalizeExternalLogoUrl(rawUrl: string): NormalizedLogoUrlResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return {
      normalizedUrl: '',
      sourceLabel: 'Kosong',
      isDriveLink: false,
      isValid: false
    };
  }

  if (isValidRasterLogoDataUrl(trimmed)) {
    return {
      normalizedUrl: trimmed,
      sourceLabel: 'Data Image',
      isDriveLink: false,
      isValid: true
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      normalizedUrl: trimmed,
      sourceLabel: 'URL tidak valid',
      isDriveLink: false,
      isValid: false,
      warning: 'Format URL harus diawali https:// (contoh: https://domain.com/logo.png).'
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      normalizedUrl: trimmed,
      sourceLabel: 'Protokol ditolak',
      isDriveLink: false,
      isValid: false,
      warning: 'Hanya tautan gambar HTTPS/HTTP yang diperbolehkan.'
    };
  }

  const host = parsed.hostname.toLowerCase();

  // Google Drive public share URLs -> thumbnail CDN endpoint (renders cleanly inside <img>)
  if (host.includes('drive.google.com')) {
    const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const idParam = parsed.searchParams.get('id');
    const fileId = fileMatch?.[1] || idParam;

    if (fileId) {
      return {
        normalizedUrl: `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w400`,
        sourceLabel: 'Tautan Publik Google Drive',
        isDriveLink: true,
        isValid: true,
        warning:
          'Pastikan akses file Drive disetel "Siapa saja yang memiliki link (Pelihat)". Untuk cetak 100% offline tanpa internet, gunakan tab Upload File.'
      };
    }

    return {
      normalizedUrl: trimmed,
      sourceLabel: 'Google Drive',
      isDriveLink: true,
      isValid: parsed.pathname.includes('/thumbnail') || parsed.pathname.includes('/uc'),
      warning:
        'ID file Google Drive tidak terdeteksi. Gunakan tautan "Bagikan > Salin link" dari file gambar di Drive.'
    };
  }

  // Dropbox share URL (?dl=0 -> ?raw=1)
  if (host.includes('dropbox.com')) {
    parsed.searchParams.delete('dl');
    parsed.searchParams.set('raw', '1');
    return {
      normalizedUrl: parsed.toString(),
      sourceLabel: 'Dropbox Direct Link',
      isDriveLink: false,
      isValid: true
    };
  }

  return {
    normalizedUrl: trimmed,
    sourceLabel: 'URL Gambar Eksternal',
    isDriveLink: false,
    isValid: true
  };
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    el.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.length > 0) {
        resolve(reader.result);
      } else {
        reject(new Error('File gambar tidak dapat dibaca.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca file dari perangkat.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Resizes and compresses a logo file from the user's device client-side via HTML5 Canvas.
 * Supports mobile/desktop pickers (including empty MIME types), falls back to FileReader if
 * Object URL loading fails, and ALWAYS outputs a safe raster PNG/WebP/JPEG Data URL (< 160 KB).
 */
export async function processReceiptLogoFile(
  file: File,
  options?: { maxDimension?: number; monochrome?: boolean }
): Promise<ProcessedReceiptLogo> {
  const hasImageMime = typeof file.type === 'string' && file.type.startsWith('image/');
  const hasImageExt = typeof file.name === 'string' && IMAGE_EXTENSION_REGEX.test(file.name);
  if (!hasImageMime && !hasImageExt) {
    throw new Error('Format file harus berupa gambar (PNG, JPG, WebP, atau SVG).');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Ukuran file gambar maksimal 5 MB.');
  }

  const maxDim = options?.maxDimension ?? 320;
  let objectUrl: string | null = null;

  try {
    let img: HTMLImageElement;
    try {
      objectUrl = URL.createObjectURL(file);
      img = await loadImageElement(objectUrl);
    } catch {
      const fallbackDataUrl = await readFileAsDataUrl(file);
      img = await loadImageElement(fallbackDataUrl);
    }

    const naturalW = img.naturalWidth || img.width || maxDim;
    const naturalH = img.naturalHeight || img.height || maxDim;
    const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
    const targetW = Math.max(32, Math.round(naturalW * scale));
    const targetH = Math.max(32, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung pemrosesan Canvas untuk logo.');
    }

    ctx.clearRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Optional high-contrast grayscale conversion for thermal clarity
    if (options?.monochrome) {
      const imgData = ctx.getImageData(0, 0, targetW, targetH);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const alpha = d[i + 3];
        if (alpha === 0) continue;
        const r = d[i] ?? 0;
        const g = d[i + 1] ?? 0;
        const b = d[i + 2] ?? 0;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const contrasted =
          lum < 128 ? Math.max(0, lum * 0.85) : Math.min(255, 128 + (lum - 128) * 1.15);
        d[i] = contrasted;
        d[i + 1] = contrasted;
        d[i + 2] = contrasted;
      }
      ctx.putImageData(imgData, 0, 0);
    }

    let dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length > MAX_STORED_DATA_URL_BYTES) {
      const webpUrl = canvas.toDataURL('image/webp', 0.86);
      if (webpUrl.startsWith('data:image/webp') && webpUrl.length < dataUrl.length) {
        dataUrl = webpUrl;
      }
    }
    if (dataUrl.length > MAX_STORED_DATA_URL_BYTES) {
      const solidCanvas = document.createElement('canvas');
      solidCanvas.width = targetW;
      solidCanvas.height = targetH;
      const sCtx = solidCanvas.getContext('2d');
      if (sCtx) {
        sCtx.fillStyle = '#FFFFFF';
        sCtx.fillRect(0, 0, targetW, targetH);
        sCtx.drawImage(canvas, 0, 0);
        dataUrl = solidCanvas.toDataURL('image/jpeg', 0.86);
      }
    }

    if (!isValidRasterLogoDataUrl(dataUrl) || dataUrl.length > 260 * 1024) {
      throw new Error(
        'Resolusi gambar terlalu kompleks setelah kompresi. Gunakan logo PNG/JPG yang lebih ringan.'
      );
    }

    return {
      dataUrl,
      width: targetW,
      height: targetH,
      byteSize: Math.round((dataUrl.length * 3) / 4)
    };
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export interface ResolvedReceiptLogoDisplay {
  enabled: boolean;
  source: ReceiptLogoSource;
  imageUrl: string | null;
  monogram: string;
  size: ReceiptLogoSize;
  tone: ReceiptLogoTone;
  sizeClass: string;
  toneClass: string;
}

const SIZE_CLASS_MAP: Record<ReceiptLogoSize, string> = {
  sm: 'max-h-10 max-w-[120px]',
  md: 'max-h-16 max-w-[175px]',
  lg: 'max-h-22 max-w-[220px]'
};

/**
 * Single source of truth for Receipt Logo ONLY — used by CustomReceiptModal Live Preview,
 * ThermalReceiptModal checkout/print, hardware ESC/POS rasterization, and PDF receipt export.
 * Strictly independent from Outlet Logo (`outlet.logoImageDataUrl` / `settings.outletLogoDataUrl`).
 */
export function resolveReceiptLogoDisplay(
  settings: ReceiptSettings
): ResolvedReceiptLogoDisplay {
  const settingsUploadedLogo = isValidRasterLogoDataUrl(settings.logoImageDataUrl)
    ? settings.logoImageDataUrl.trim()
    : null;

  const source: ReceiptLogoSource =
    settings.logoSource || (settingsUploadedLogo ? 'IMAGE_UPLOAD' : 'MONOGRAM');
  const size: ReceiptLogoSize = settings.logoSize || 'md';
  const tone: ReceiptLogoTone = settings.logoTone || 'original';
  const monogram = (settings.logoMonogram || 'KF').trim().toUpperCase().slice(0, 4);

  let imageUrl: string | null = null;
  if (settings.showLogoBadge) {
    if (source === 'IMAGE_UPLOAD' && settingsUploadedLogo) {
      imageUrl = settingsUploadedLogo;
    } else if (source === 'IMAGE_URL' && settings.logoImageUrl?.trim()) {
      const normalized = normalizeExternalLogoUrl(settings.logoImageUrl);
      if (normalized.isValid) {
        imageUrl = normalized.normalizedUrl;
      } else if (settingsUploadedLogo) {
        imageUrl = settingsUploadedLogo;
      }
    }
  }

  return {
    enabled: Boolean(settings.showLogoBadge),
    source,
    imageUrl,
    monogram,
    size,
    tone,
    sizeClass: SIZE_CLASS_MAP[size],
    toneClass: tone === 'monochrome' ? 'grayscale contrast-125' : ''
  };
}

/**
 * Rasterizes an uploaded image Data URL into standard ESC/POS `GS v 0` 1-bit monochrome bitmap bytes
 * so hardware Bluetooth/USB thermal printers print the outlet's actual uploaded logo cleanly!
 */
export async function rasterizeLogoToEscPos(
  imageUrl: string,
  options?: { maxWidthPx?: number; maxHeightPx?: number }
): Promise<Uint8Array | null> {
  if (typeof document === 'undefined' || !imageUrl) return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      if (!imageUrl.startsWith('data:')) {
        el.crossOrigin = 'anonymous';
      }
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Logo tidak dapat dimuat untuk cetak thermal.'));
      el.src = imageUrl;
    });

    const maxW = options?.maxWidthPx ?? 240; // Crisp centered width for 58mm (384px) & 80mm (576px)
    const maxH = options?.maxHeightPx ?? 140;
    const naturalW = img.naturalWidth || img.width || maxW;
    const naturalH = img.naturalHeight || img.height || maxH;
    const scale = Math.min(maxW / naturalW, maxH / naturalH, 1);

    // Width MUST be a multiple of 8 pixels for ESC/POS GS v 0
    const rawW = Math.max(16, Math.round(naturalW * scale));
    const targetW = Math.max(16, Math.ceil(rawW / 8) * 8);
    const targetH = Math.max(16, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Composite onto solid white paper background so transparent PNGs print cleanly
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    const offsetX = Math.floor((targetW - rawW) / 2);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, offsetX, 0, rawW, targetH);

    const { data } = ctx.getImageData(0, 0, targetW, targetH);
    const widthBytes = targetW / 8;
    const bitmap = new Uint8Array(widthBytes * targetH);

    // Floyd-Steinberg error diffusion in float luminance buffer for clean logos & gradients
    const lum = new Float32Array(targetW * targetH);
    for (let y = 0; y < targetH; y++) {
      for (let x = 0; x < targetW; x++) {
        const idx = (y * targetW + x) * 4;
        lum[y * targetW + x] =
          0.299 * (data[idx] ?? 255) +
          0.587 * (data[idx + 1] ?? 255) +
          0.114 * (data[idx + 2] ?? 255);
      }
    }

    for (let y = 0; y < targetH; y++) {
      for (let x = 0; x < targetW; x++) {
        const p = y * targetW + x;
        const oldVal = lum[p] ?? 255;
        const isBlack = oldVal < 168;
        const newVal = isBlack ? 0 : 255;
        const err = oldVal - newVal;

        if (isBlack) {
          const byteIndex = y * widthBytes + (x >> 3);
          bitmap[byteIndex] = (bitmap[byteIndex] ?? 0) | (0x80 >> (x & 7));
        }

        if (x + 1 < targetW) lum[p + 1] = (lum[p + 1] ?? 255) + (err * 7) / 16;
        if (y + 1 < targetH) {
          if (x > 0) lum[p + targetW - 1] = (lum[p + targetW - 1] ?? 255) + (err * 3) / 16;
          lum[p + targetW] = (lum[p + targetW] ?? 255) + (err * 5) / 16;
          if (x + 1 < targetW)
            lum[p + targetW + 1] = (lum[p + targetW + 1] ?? 255) + (err * 1) / 16;
        }
      }
    }

    // ESC/POS GS v 0: 0x1D 0x76 0x30 m xL xH yL yH d1...dk
    const xL = widthBytes & 0xff;
    const xH = (widthBytes >> 8) & 0xff;
    const yL = targetH & 0xff;
    const yH = (targetH >> 8) & 0xff;

    const cmd = new Uint8Array(8 + bitmap.length);
    cmd[0] = 0x1d;
    cmd[1] = 0x76;
    cmd[2] = 0x30;
    cmd[3] = 0x00; // normal mode
    cmd[4] = xL;
    cmd[5] = xH;
    cmd[6] = yL;
    cmd[7] = yH;
    cmd.set(bitmap, 8);
    return cmd;
  } catch {
    return null;
  }
}

/**
 * Converts an uploaded logo image (PNG/WebP/JPEG Data URL or URL) into baseline JPEG bytes
 * composited on a white background for clean PDF 1.4 /DCTDecode XObject embedding.
 */
export async function convertLogoToPdfJpeg(
  imageUrl: string,
  maxDim = 180
): Promise<PdfJpegLogoPayload | null> {
  if (typeof document === 'undefined' || !imageUrl) return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      if (!imageUrl.startsWith('data:')) {
        el.crossOrigin = 'anonymous';
      }
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Logo tidak dapat dimuat untuk PDF.'));
      el.src = imageUrl;
    });

    const naturalW = img.naturalWidth || img.width || maxDim;
    const naturalH = img.naturalHeight || img.height || maxDim;
    const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
    const width = Math.max(24, Math.round(naturalW * scale));
    const height = Math.max(24, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.92);
    const commaIdx = jpegDataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const base64 = jpegDataUrl.slice(commaIdx + 1);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    return { bytes, width, height };
  } catch {
    return null;
  }
}
