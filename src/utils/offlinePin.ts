import { offlineDB, type OfflinePinCredential } from '../db/indexedDB';
import { STORAGE_KEYS, getOrCreateDeviceId, hasIndexedDB } from '../services/store/storage';

export const OFFLINE_PIN_PBKDF2_ITERATIONS = 100_000;
export const OFFLINE_PIN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
export const MAX_OFFLINE_PIN_FAILED_ATTEMPTS = 5;

const memoryCredentialMirror = new Map<string, OfflinePinCredential>();
const memoryDeviceSaltMirror = new Map<string, string>();

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function generateRandomSaltHex(byteLength = 16): string {
  const buf = new Uint8Array(byteLength);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < byteLength; i++) {
      buf[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(buf);
}

/**
 * Returns or creates a unique cryptographic salt per device + user credential.
 */
export function getOrCreatePerDeviceSaltHex(deviceId: string, userId: string): string {
  const key = `${STORAGE_KEYS.DEVICE_SALT_PREFIX}${deviceId}_${userId}`;
  if (typeof localStorage !== 'undefined') {
    try {
      const existing = localStorage.getItem(key);
      if (existing && /^[0-9a-f]{32,}$/i.test(existing)) {
        return existing;
      }
      const fresh = generateRandomSaltHex(16);
      localStorage.setItem(key, fresh);
      memoryDeviceSaltMirror.set(key, fresh);
      return fresh;
    } catch {
      // Fallback to memory mirror
    }
  }
  const existingMem = memoryDeviceSaltMirror.get(key);
  if (existingMem) return existingMem;
  const fresh = generateRandomSaltHex(16);
  memoryDeviceSaltMirror.set(key, fresh);
  return fresh;
}

/**
 * Derives a 256-bit PBKDF2-SHA256 hash using Web Crypto API (supported in browsers and Node.js).
 */
export async function deriveOfflinePinPbkdf2Hash(
  pin: string,
  saltHex: string,
  iterations = OFFLINE_PIN_PBKDF2_ITERATIONS
): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) tidak tersedia untuk PBKDF2.');
  }

  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(pin),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const saltBytes = hexToBytes(saltHex);
  const derivedBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    256
  );

  return bytesToHex(new Uint8Array(derivedBits));
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function buildOfflinePinCredentialId(
  tenantId: string,
  userId: string,
  deviceId = getOrCreateDeviceId()
): string {
  return `${tenantId}:${userId}:${deviceId}`;
}

export async function getOfflinePinCredential(
  tenantId: string,
  userId: string,
  deviceId = getOrCreateDeviceId()
): Promise<OfflinePinCredential | null> {
  const id = buildOfflinePinCredentialId(tenantId, userId, deviceId);
  if (hasIndexedDB()) {
    try {
      const record = await offlineDB.offlinePinCredentials.get(id);
      if (record) {
        memoryCredentialMirror.set(id, { ...record });
        return record;
      }
    } catch {
      // Fallback to memory mirror if IndexedDB is blocked
    }
  }
  const fallback = memoryCredentialMirror.get(id);
  return fallback ? { ...fallback } : null;
}

export async function saveOfflinePinCredential(record: OfflinePinCredential): Promise<void> {
  memoryCredentialMirror.set(record.id, { ...record });
  if (hasIndexedDB()) {
    try {
      await offlineDB.offlinePinCredentials.put({ ...record });
    } catch {
      // Memory mirror still holds the credential if IndexedDB fails in test runner
    }
  }
}

export async function deleteOfflinePinCredential(
  tenantId: string,
  userId: string,
  deviceId = getOrCreateDeviceId()
): Promise<void> {
  const id = buildOfflinePinCredentialId(tenantId, userId, deviceId);
  memoryCredentialMirror.delete(id);
  if (hasIndexedDB()) {
    try {
      await offlineDB.offlinePinCredentials.delete(id);
    } catch {
      // ignore
    }
  }
}

export async function clearAllOfflinePinCredentials(): Promise<void> {
  memoryCredentialMirror.clear();
  if (hasIndexedDB()) {
    try {
      await offlineDB.offlinePinCredentials.clear();
    } catch {
      // ignore
    }
  }
}

/**
 * Provisions or refreshes the offline operational PIN verifier in IndexedDB.
 * Must be called while online at shift start or after successful online /api/auth/verify-pin.
 */
export async function provisionOfflinePinCredential(params: {
  tenantId: string;
  userId: string;
  pin: string;
  deviceId?: string;
  nowMs?: number;
  ttlMs?: number;
}): Promise<OfflinePinCredential> {
  const deviceId = params.deviceId || getOrCreateDeviceId();
  const now = params.nowMs ?? Date.now();
  const ttl = params.ttlMs ?? OFFLINE_PIN_TTL_MS;
  const saltHex = getOrCreatePerDeviceSaltHex(deviceId, params.userId);
  const derivedHashHex = await deriveOfflinePinPbkdf2Hash(
    params.pin,
    saltHex,
    OFFLINE_PIN_PBKDF2_ITERATIONS
  );

  const credential: OfflinePinCredential = {
    id: buildOfflinePinCredentialId(params.tenantId, params.userId, deviceId),
    tenantId: params.tenantId,
    userId: params.userId,
    deviceId,
    saltHex,
    derivedHashHex,
    iterations: OFFLINE_PIN_PBKDF2_ITERATIONS,
    provisionedAt: now,
    expiresAt: now + ttl,
    failedAttempts: 0
  };

  await saveOfflinePinCredential(credential);
  return credential;
}

export interface OfflinePinVerificationResult {
  valid: boolean;
  reason?: 'NOT_PROVISIONED' | 'EXPIRED' | 'INVALID_PIN' | 'MAX_ATTEMPTS_EXCEEDED';
  remainingAttempts?: number;
  forceRelogin: boolean;
  message: string;
}

/**
 * Verifies the operational PIN against the local PBKDF2 credential in IndexedDB.
 * Enforces a 12-hour expiration window and locks out + forces re-login on the 5th failed attempt.
 */
export async function verifyOfflinePinCredential(params: {
  tenantId: string;
  userId: string;
  pin: string;
  deviceId?: string;
  nowMs?: number;
}): Promise<OfflinePinVerificationResult> {
  const deviceId = params.deviceId || getOrCreateDeviceId();
  const now = params.nowMs ?? Date.now();
  const record = await getOfflinePinCredential(params.tenantId, params.userId, deviceId);

  if (!record) {
    return {
      valid: false,
      reason: 'NOT_PROVISIONED',
      forceRelogin: false,
      message:
        'PIN offline belum disiapkan pada perangkat ini. Silakan buka shift atau verifikasi PIN saat online terlebih dahulu.'
    };
  }

  if (now > record.expiresAt) {
    await deleteOfflinePinCredential(params.tenantId, params.userId, deviceId);
    return {
      valid: false,
      reason: 'EXPIRED',
      remainingAttempts: 0,
      forceRelogin: true,
      message:
        'PIN operasional offline telah kedaluwarsa (melewati batas 12 jam). Demi keamanan, silakan login ulang.'
    };
  }

  const candidateHash = await deriveOfflinePinPbkdf2Hash(
    params.pin,
    record.saltHex,
    record.iterations || OFFLINE_PIN_PBKDF2_ITERATIONS
  );

  if (!timingSafeEqualHex(candidateHash, record.derivedHashHex)) {
    const nextFailedAttempts = (record.failedAttempts || 0) + 1;

    if (nextFailedAttempts >= MAX_OFFLINE_PIN_FAILED_ATTEMPTS) {
      await deleteOfflinePinCredential(params.tenantId, params.userId, deviceId);
      return {
        valid: false,
        reason: 'MAX_ATTEMPTS_EXCEEDED',
        remainingAttempts: 0,
        forceRelogin: true,
        message:
          'PIN operasional salah 5 kali berturut-turut. Kredensial PIN offline dihapus dan Anda wajib login ulang.'
      };
    }

    await saveOfflinePinCredential({
      ...record,
      failedAttempts: nextFailedAttempts
    });
    const remaining = MAX_OFFLINE_PIN_FAILED_ATTEMPTS - nextFailedAttempts;
    return {
      valid: false,
      reason: 'INVALID_PIN',
      remainingAttempts: remaining,
      forceRelogin: false,
      message: `PIN operasional salah. Sisa percobaan offline: ${remaining} kali sebelum wajib login ulang.`
    };
  }

  if (record.failedAttempts > 0) {
    await saveOfflinePinCredential({
      ...record,
      failedAttempts: 0
    });
  }

  return {
    valid: true,
    remainingAttempts: MAX_OFFLINE_PIN_FAILED_ATTEMPTS,
    forceRelogin: false,
    message: 'Layar kasir berhasil dibuka (Mode Offline).'
  };
}
