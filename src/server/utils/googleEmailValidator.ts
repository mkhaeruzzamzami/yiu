import dns from 'dns';

const dnsPromises = dns.promises;

// Cache MX resolution per domain for 10 minutes so repeated checks are fast and resilient
const cachedDomainMx = new Map<string, { verifiedAt: number; hosts: string[] }>();

const BLOCKED_FAKE_EMAIL_PREFIXES = [
  'test',
  'testing',
  'tester',
  'percobaan',
  'cobacoba',
  'contoh',
  'example',
  'sample',
  'dummy',
  'fake',
  'palsu',
  'anonim',
  'anonymous',
  'qwerty',
  'asdfgh',
  'zxcvbn',
  'abcdef',
  '123456',
  '1234567',
  '12345678',
  '123456789',
  'password',
  'admin12',
  'admin123',
  'owner12',
  'owner123',
  'user12',
  'user123',
  'kasir12',
  'kasir123',
  'barista12',
  'noemail',
  'noname',
  'nobody',
  'null',
  'undefined',
  'random',
  'sembarang',
  'asalasalan',
  'guest12',
  'demo123'
];

const BLOCKED_DISPOSABLE_OR_EXAMPLE_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'invalid.com',
  'localhost',
  'mailinator.com',
  'tempmail.com',
  '10minutemail.com',
  'guerrillamail.com',
  'yopmail.com',
  'trashmail.com',
  'sharklasers.com'
]);

/**
 * Normalizes any email address with .trim().toLowerCase().
 */
export function normalizeEmailInput(rawEmail?: unknown): string {
  if (typeof rawEmail !== 'string') return '';
  return rawEmail.trim().toLowerCase();
}

/**
 * Normalizes an email address into its canonical account identifier.
 * - For Gmail (@gmail.com / @googlemail.com): ignores dots (.) in the username, strips +tag,
 *   and normalizes @googlemail.com to @gmail.com.
 * - For non-Gmail (@yahoo.com, @icloud.com, custom business domains like @kopisenja.id):
 *   normalizes to trimmed lowercase and strips +tag subaddressing if present.
 */
export function normalizeCanonicalGmail(rawEmail?: string): string {
  const trimmed = normalizeEmailInput(rawEmail);
  if (!trimmed) return '';
  const parts = trimmed.split('@');
  if (parts.length !== 2) return trimmed;

  const [localPart, domain] = parts;
  if (!localPart || !domain) return trimmed;
  const withoutPlus = localPart.split('+')[0] ?? localPart;

  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    const withoutDots = withoutPlus.replace(/\./g, '');
    return `${withoutDots}@gmail.com`;
  }

  return `${withoutPlus}@${domain}`;
}

/**
 * Validates an email address for business owner or staff registration/login.
 * Supports Gmail (@gmail.com), popular providers (@yahoo.com, @icloud.com, @outlook.com),
 * and custom business domains (e.g. owner@kopisenja.id) while enforcing lowercase normalization
 * and blocking dummy/disposable/bot patterns.
 */
export async function validateOfficialGoogleEmail(rawEmail?: string): Promise<{
  valid: boolean;
  normalizedEmail: string;
  canonicalEmail: string;
  mxHosts?: string[];
  error?: string;
}> {
  const normalizedInput = normalizeEmailInput(rawEmail);
  if (!normalizedInput) {
    return {
      valid: false,
      normalizedEmail: '',
      canonicalEmail: '',
      error: 'Alamat email wajib diisi.'
    };
  }

  if (normalizedInput.length > 254) {
    return {
      valid: false,
      normalizedEmail: normalizedInput,
      canonicalEmail: '',
      error: 'Alamat email terlalu panjang (maksimal 254 karakter).'
    };
  }

  const parts = normalizedInput.split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return {
      valid: false,
      normalizedEmail: normalizedInput,
      canonicalEmail: '',
      error: 'Format alamat email tidak valid (contoh: owner@kopisenja.id atau namabisnis@gmail.com).'
    };
  }

  const [localPart, rawDomain] = parts;
  const isGmail = rawDomain === 'gmail.com' || rawDomain === 'googlemail.com';
  const domain = isGmail ? 'gmail.com' : rawDomain;
  const normalizedEmail = `${localPart}@${domain}`;

  // 1. Validasi format domain (mendukung @gmail.com, @yahoo.com, @icloud.com, dan domain bisnis custom seperti @kopisenja.id)
  const domainRegex = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
  const tldRegex = /\.[a-z]{2,24}$/;
  if (!domainRegex.test(domain) || !tldRegex.test(domain)) {
    return {
      valid: false,
      normalizedEmail,
      canonicalEmail: normalizedEmail,
      error: `Domain email "@${rawDomain}" tidak valid.`
    };
  }

  if (BLOCKED_DISPOSABLE_OR_EXAMPLE_DOMAINS.has(domain)) {
    return {
      valid: false,
      normalizedEmail,
      canonicalEmail: normalizedEmail,
      error: `Domain "@${domain}" merupakan domain sementara/contoh yang tidak diizinkan.`
    };
  }

  // 2. Tolak penggunaan tanda '+' (sub-addressing alias) agar tidak bisa mengakali akun/blacklist
  if (localPart.includes('+')) {
    return {
      valid: false,
      normalizedEmail,
      canonicalEmail: normalizeCanonicalGmail(normalizedEmail),
      error: 'Alamat email tidak boleh menggunakan alias tanda tambah (+). Gunakan alamat email utama Anda.'
    };
  }

  // 3. Tidak boleh diawali/diakhiri titik atau memiliki dua titik berurutan
  if (
    localPart.startsWith('.') ||
    localPart.endsWith('.') ||
    localPart.startsWith('-') ||
    localPart.endsWith('-') ||
    localPart.startsWith('_') ||
    localPart.endsWith('_') ||
    localPart.includes('..')
  ) {
    return {
      valid: false,
      normalizedEmail,
      canonicalEmail: normalizeCanonicalGmail(normalizedEmail),
      error: 'Format username email tidak valid (tidak boleh diawali/diakhiri simbol atau memiliki titik ganda).'
    };
  }

  // 4. Tolak pola bot trial otomatis (mis. local-part dengan ".trial.<10+ digit timestamp>")
  if (/\.trial\.\d{10,}$/.test(localPart)) {
    return {
      valid: false,
      normalizedEmail,
      canonicalEmail: normalizeCanonicalGmail(normalizedEmail),
      error: `Email "${normalizedEmail}" terdeteksi sebagai pola email trial otomatis yang tidak diizinkan.`
    };
  }

  const canonicalLocal = isGmail ? localPart.replace(/\./g, '') : localPart;
  const canonicalEmail = `${canonicalLocal}@${domain}`;

  if (isGmail) {
    // Aturan khusus akun Google Gmail (@gmail.com)
    if (!/^[a-z0-9.]+$/.test(localPart)) {
      return {
        valid: false,
        normalizedEmail,
        canonicalEmail,
        error:
          'Username Gmail tidak valid menurut standar Google (hanya boleh huruf a-z, angka 0-9, dan titik).'
      };
    }

    if (canonicalLocal.length < 6 || canonicalLocal.length > 30) {
      return {
        valid: false,
        normalizedEmail,
        canonicalEmail,
        error: `Username Gmail harus terdiri dari 6 hingga 30 karakter (saat ini ${canonicalLocal.length} karakter).`
      };
    }

    const letterCount = (canonicalLocal.match(/[a-z]/g) || []).length;
    const uniqueChars = new Set(canonicalLocal.split('')).size;
    if (letterCount < 2 || uniqueChars < 3 || /(.)\1{4,}/.test(canonicalLocal)) {
      return {
        valid: false,
        normalizedEmail,
        canonicalEmail,
        error: `Akun "${normalizedEmail}" terdeteksi sebagai username tidak valid.`
      };
    }
  } else {
    // Aturan untuk domain non-Gmail (@yahoo.com, @icloud.com, domain bisnis custom seperti owner@kopisenja.id)
    if (!/^[a-z0-9._-]+$/.test(localPart)) {
      return {
        valid: false,
        normalizedEmail,
        canonicalEmail,
        error:
          'Username email hanya boleh mengandung huruf (a-z), angka (0-9), titik (.), garis bawah (_), atau strip (-).'
      };
    }

    if (localPart.length < 2 || localPart.length > 64) {
      return {
        valid: false,
        normalizedEmail,
        canonicalEmail,
        error: 'Username email harus terdiri dari 2 hingga 64 karakter.'
      };
    }
  }

  // 5. Username tidak boleh seluruhnya hanya angka tanpa huruf
  if (/^\d+$/.test(canonicalLocal)) {
    return {
      valid: false,
      normalizedEmail,
      canonicalEmail,
      error: `Username email "${normalizedEmail}" wajib mengandung huruf alfabet (tidak boleh hanya angka).`
    };
  }

  // 6. Tolak daftar pola email dummy / palsu / contoh
  const strippedAlphaNum = canonicalLocal.replace(/[._-]/g, '');
  const isBlockedPattern = BLOCKED_FAKE_EMAIL_PREFIXES.some(
    (prefix) =>
      strippedAlphaNum === prefix ||
      strippedAlphaNum.startsWith(prefix + '123') ||
      strippedAlphaNum.startsWith(prefix + '00')
  );
  if (isBlockedPattern) {
    return {
      valid: false,
      normalizedEmail,
      canonicalEmail,
      error: `Email "${normalizedEmail}" terdeteksi sebagai email contoh/dummy yang tidak valid. Silakan gunakan alamat email aktif milik Anda.`
    };
  }

  // 7. Resolusi DNS MX secara non-blocking (dengan fallback aman saat offline/test)
  let mxHosts: string[] = isGmail ? ['gmail-smtp-in.l.google.com'] : [`mx.${domain}`];
  try {
    const cached = cachedDomainMx.get(domain);
    if (cached && Date.now() - cached.verifiedAt < 10 * 60 * 1000) {
      mxHosts = cached.hosts;
    } else {
      const records = await Promise.race([
        dnsPromises.resolveMx(domain),
        new Promise<dns.MxRecord[]>((_, reject) =>
          setTimeout(() => reject(new Error('DNS_TIMEOUT')), 1500)
        )
      ]);
      const resolvedHosts = (records || [])
        .map((r) => r.exchange.toLowerCase())
        .filter((h) => h.length > 0);

      if (resolvedHosts.length > 0) {
        mxHosts = resolvedHosts;
        cachedDomainMx.set(domain, { verifiedAt: Date.now(), hosts: resolvedHosts });
      }
    }
  } catch {
    // Jika lingkungan sedang offline/isolasi jaringan lokal atau domain internal, gunakan fallback validasi format
  }

  return {
    valid: true,
    normalizedEmail,
    canonicalEmail,
    mxHosts
  };
}
