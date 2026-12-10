import type { User, Tenant, Outlet, ReceiptSettings, SubscriptionTier, SubscriptionInvoice } from '../types';

const TOKEN_KEY = 'khaeflow_auth_token';
const LEGACY_TOKEN_KEY = 'kopirea_auth_token';

export interface AuthResponse {
  success: boolean;
  token?: string;
  user?: User;
  users?: User[];
  tenant?: Tenant;
  outlet?: Outlet;
  outlets?: Outlet[];
  invoice?: SubscriptionInvoice;
  requiresMidtransPayment?: boolean;
  pendingUpgrade?: {
    tier: SubscriptionTier;
    billingMonths: number;
    paymentMethod: string;
  };
  error?: string;
  message?: string;
}

let memoryToken: string | null = null;
let inFlightRefresh: Promise<AuthResponse> | null = null;
const sessionExpiredListeners = new Set<() => void>();

function notifySessionExpired(): void {
  sessionExpiredListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  });
}

function isAccessTokenExpiringSoon(token: string, skewSeconds = 30): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1]) return true;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded = typeof atob === 'function' ? atob(padded) : '';
    if (!decoded) return false;
    const payload = JSON.parse(decoded) as { exp?: number };
    if (typeof payload.exp !== 'number') return false;
    return payload.exp * 1000 <= Date.now() + skewSeconds * 1000;
  } catch {
    return false;
  }
}

function purgeLegacyLocalStorageTokens(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(LEGACY_TOKEN_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
}

purgeLegacyLocalStorageTokens();

export function normalizeClientEmail(rawEmail: string): string {
  return String(rawEmail || '').trim().toLowerCase();
}

export function normalizeClientIndonesianPhone(rawPhone: string): string {
  let cleaned = String(rawPhone || '')
    .trim()
    .replace(/[\s\-+]/g, '');
  if (cleaned.startsWith('08')) {
    cleaned = '62' + cleaned.slice(1);
  }
  return cleaned;
}

export function validateClientIndonesianPhone(rawPhone: string): {
  valid: boolean;
  normalizedPhone: string;
  error?: string;
} {
  const normalizedPhone = normalizeClientIndonesianPhone(rawPhone);
  if (!normalizedPhone) {
    return {
      valid: false,
      normalizedPhone: '',
      error: 'Nomor HP/WhatsApp wajib diisi (format 08..., 628..., atau +628...).'
    };
  }
  if (!/^\d{10,15}$/.test(normalizedPhone)) {
    return {
      valid: false,
      normalizedPhone,
      error:
        'Nomor HP/WhatsApp tidak valid. Gunakan format 08..., 628..., atau +628... dengan panjang 10 hingga 15 digit angka.'
    };
  }
  return {
    valid: true,
    normalizedPhone
  };
}

export const authApi = {
  getToken(): string | null {
    return memoryToken;
  },

  setToken(token: string): void {
    memoryToken = token;
    purgeLegacyLocalStorageTokens();
  },

  clearToken(): void {
    memoryToken = null;
    purgeLegacyLocalStorageTokens();
  },

  onSessionExpired(listener: () => void): () => void {
    sessionExpiredListeners.add(listener);
    return () => {
      sessionExpiredListeners.delete(listener);
    };
  },

  /**
   * Single-flight rotating refresh token exchange.
   * Deduplicates concurrent refresh calls and guards against staggered 401 races
   * so rotating refresh token reuse detection is never triggered by valid parallel requests.
   */
  async refreshToken(options?: { failedToken?: string | null; force?: boolean }): Promise<AuthResponse> {
    if (
      options?.failedToken !== undefined &&
      memoryToken &&
      memoryToken !== options.failedToken &&
      !isAccessTokenExpiringSoon(memoryToken)
    ) {
      return { success: true, token: memoryToken };
    }

    if (!options?.force && memoryToken && !isAccessTokenExpiringSoon(memoryToken)) {
      return { success: true, token: memoryToken };
    }

    if (inFlightRefresh) {
      return inFlightRefresh;
    }

    const refreshPromise: Promise<AuthResponse> = (async () => {
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' }
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !data.token) {
          if (res.status === 401 || res.status === 403) {
            this.clearToken();
            notifySessionExpired();
          }
          return {
            success: false,
            error: data.error || 'Sesi tidak dapat diperbarui. Silakan login kembali.'
          };
        }
        this.setToken(data.token);
        return {
          success: true,
          token: data.token,
          user: data.user
        };
      } catch (err: any) {
        return {
          success: false,
          error: err.message || 'Gagal memperbarui sesi.'
        };
      }
    })().finally(() => {
      inFlightRefresh = null;
    });

    inFlightRefresh = refreshPromise;
    return refreshPromise;
  },

  async ensureAccessToken(): Promise<string | null> {
    if (memoryToken && !isAccessTokenExpiringSoon(memoryToken)) {
      return memoryToken;
    }
    const refreshed = await this.refreshToken();
    return refreshed.success && refreshed.token ? refreshed.token : memoryToken;
  },

  /**
   * Performs an authenticated fetch with credentials:'include', automatic pre-flight
   * token hydration via single-flight refresh, and a single automatic retry on HTTP 401.
   */
  async authenticatedFetch(input: string, init: RequestInit = {}): Promise<Response> {
    const token = await this.ensureAccessToken();
    const buildHeaders = (bearer: string | null): Headers => {
      const headers = new Headers(init.headers);
      if (bearer) {
        headers.set('Authorization', `Bearer ${bearer}`);
      }
      return headers;
    };

    let res = await fetch(input, {
      ...init,
      credentials: 'include',
      headers: buildHeaders(token)
    });

    if (res.status === 401) {
      let shouldRefresh = true;
      try {
        const body = (await res.clone().json().catch(() => null)) as {
          code?: string;
          error?: string;
        } | null;
        if (body) {
          const isAuthMiddlewareError =
            typeof body.code === 'string' && body.code.startsWith('AUTH_');
          const errText = typeof body.error === 'string' ? body.error : '';
          if (!isAuthMiddlewareError && /\b(pin|password|sandi)\b/i.test(errText)) {
            shouldRefresh = false;
          }
        }
      } catch {
        // Default to attempting refresh
      }

      if (shouldRefresh) {
        const refreshed = await this.refreshToken({ failedToken: token, force: true });
        if (refreshed.success && refreshed.token) {
          res = await fetch(input, {
            ...init,
            credentials: 'include',
            headers: buildHeaders(refreshed.token)
          });
        }
      }
    }

    return res;
  },

  async changePassword(params: {
    currentPassword: string;
    newPassword: string;
  }): Promise<AuthResponse> {
    try {
      const res = await this.authenticatedFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        return {
          success: false,
          error: data.error || 'Gagal memperbarui password.'
        };
      }
      if (data.token) {
        this.setToken(data.token);
      }
      return {
        success: true,
        token: data.token,
        message: data.message
      };
    } catch (err: any) {
      return {
        success: false,
        error: err.message || 'Koneksi ke server gagal.'
      };
    }
  },

  async registerOwner(params: {
    ownerName: string;
    businessName: string;
    email: string;
    phone: string;
    password: string;
    outletName: string;
    outletAddress: string;
    tier?: SubscriptionTier;
    billingMode?: 'TRIAL' | 'PAID';
    billingMonths?: number;
    paymentMethod?: string;
  }): Promise<AuthResponse> {
    try {
      const res = await fetch('/api/auth/register-owner', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
      const data = await res.json();
      if (!res.ok) {
        return { success: false, error: data.error || 'Gagal mendaftarkan bisnis.' };
      }
      if (data.token) {
        this.setToken(data.token);
      }
      return {
        success: true,
        token: data.token,
        user: data.user,
        tenant: data.tenant,
        outlet: data.outlet,
        invoice: data.invoice,
        requiresMidtransPayment: Boolean(data.requiresMidtransPayment),
        pendingUpgrade: data.pendingUpgrade
      };
    } catch (err: any) {
      return { success: false, error: err.message || 'Koneksi ke server gagal.' };
    }
  },

  async verifyGoogleEmail(email: string): Promise<{
    valid: boolean;
    normalizedEmail?: string;
    message?: string;
    error?: string;
  }> {
    try {
      const cleanEmail = email.trim().toLowerCase();
      const res = await fetch('/api/auth/verify-google-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.valid) {
        return {
          valid: false,
          error:
            data.error ||
            'Format alamat email tidak valid. Gunakan email aktif (@gmail.com, @yahoo.com, @icloud.com, atau domain bisnis resmi).'
        };
      }
      return {
        valid: true,
        normalizedEmail: data.normalizedEmail,
        message: data.message
      };
    } catch (err: any) {
      return { valid: false, error: err.message || 'Gagal memverifikasi alamat email.' };
    }
  },

  async login(
    emailOrPhone: string,
    password: string
  ): Promise<AuthResponse> {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailOrPhone, password })
      });
      const data = await res.json();
      if (!res.ok) {
        return { success: false, error: data.error || 'Email/telepon atau password tidak valid.' };
      }
      if (data.token) {
        this.setToken(data.token);
      }
      return {
        success: true,
        token: data.token,
        user: data.user,
        users: data.users,
        tenant: data.tenant,
        outlets: data.outlets
      };
    } catch (err: any) {
      return { success: false, error: err.message || 'Koneksi ke server gagal.' };
    }
  },

  async fetchMe(): Promise<{ user: User; users?: User[]; tenant: Tenant; outlets: Outlet[] } | null> {
    try {
      const res = await this.authenticatedFetch('/api/auth/me', { method: 'GET' });
      if (!res.ok) {
        if (res.status === 401) {
          this.clearToken();
        }
        return null;
      }
      return await res.json();
    } catch {
      return null;
    }
  },

  async updateProfile(updates: {
    name?: string;
    phone?: string;
    operationalPin?: string;
  }): Promise<{ success: boolean; user?: User; message?: string; error?: string }> {
    try {
      const res = await this.authenticatedFetch('/api/auth/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error:
            res.status === 401
              ? data.error || 'Sesi kedaluwarsa. Silakan login kembali.'
              : data.error || 'Gagal memperbarui profil akun.'
        };
      }
      return {
        success: true,
        user: data.user,
        message: data.message || 'Profil akun berhasil diperbarui.'
      };
    } catch (err: any) {
      return { success: false, error: err.message || 'Koneksi ke server gagal.' };
    }
  },

  async addEmployee(params: {
    name: string;
    email: string;
    phone: string;
    role: 'ADMIN' | 'KARYAWAN';
    password: string;
    operationalPin?: string;
    assignedOutletIds: string[];
  }): Promise<{ success: boolean; employee?: User; error?: string }> {
    try {
      const res = await this.authenticatedFetch('/api/auth/add-employee', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error:
            res.status === 401
              ? data.error || 'Sesi kedaluwarsa. Silakan login kembali.'
              : data.error || 'Gagal menambahkan staf.'
        };
      }
      return { success: true, employee: data.employee };
    } catch (err: any) {
      return { success: false, error: err.message || 'Koneksi ke server gagal.' };
    }
  },

  async fetchEmployees(outletId?: string): Promise<{ success: boolean; employees?: User[]; error?: string }> {
    try {
      const query = outletId && outletId !== 'ALL' ? `?outletId=${encodeURIComponent(outletId)}` : '';
      const res = await this.authenticatedFetch(`/api/auth/employees${query}`, { method: 'GET' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error:
            res.status === 401
              ? data.error || 'Sesi kedaluwarsa. Silakan login kembali.'
              : data.error || 'Gagal memuat daftar karyawan.'
        };
      }
      return { success: true, employees: data.employees || data.users || [] };
    } catch (err: any) {
      return { success: false, error: err.message || 'Koneksi ke server gagal.' };
    }
  },

  async updateEmployee(
    id: string,
    updates: {
      name?: string;
      phone?: string;
      role?: 'ADMIN' | 'KARYAWAN';
      assignedOutletIds?: string[];
      operationalPin?: string;
      password?: string;
      isActive?: boolean;
    }
  ): Promise<{ success: boolean; employee?: User; error?: string }> {
    try {
      const res = await this.authenticatedFetch(`/api/auth/employees/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error:
            res.status === 401
              ? data.error || 'Sesi kedaluwarsa. Silakan login kembali.'
              : data.error || 'Gagal memperbarui akun karyawan.'
        };
      }
      return { success: true, employee: data.employee };
    } catch (err: any) {
      return { success: false, error: err.message || 'Koneksi ke server gagal.' };
    }
  },

  async deactivateEmployee(id: string): Promise<{ success: boolean; employee?: User; error?: string }> {
    try {
      const res = await this.authenticatedFetch(`/api/auth/employees/${encodeURIComponent(id)}/deactivate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error:
            res.status === 401
              ? data.error || 'Sesi kedaluwarsa. Silakan login kembali.'
              : data.error || 'Gagal menonaktifkan akun karyawan.'
        };
      }
      return { success: true, employee: data.employee };
    } catch (err: any) {
      return { success: false, error: err.message || 'Koneksi ke server gagal.' };
    }
  },

  async createOutlet(params: {
    name: string;
    address: string;
    phone: string;
  }): Promise<{ success: boolean; outlet?: Outlet; error?: string }> {
    try {
      const res = await this.authenticatedFetch('/api/auth/create-outlet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error:
            res.status === 401
              ? data.error || 'Sesi kedaluwarsa. Silakan login kembali.'
              : data.error || 'Gagal membuat outlet.'
        };
      }
      return { success: true, outlet: data.outlet };
    } catch (err: any) {
      return { success: false, error: err.message || 'Koneksi ke server gagal.' };
    }
  },

  async getSuperAdminStatus(): Promise<{ isBootstrapped: boolean }> {
    try {
      const res = await fetch('/api/superadmin/status');
      if (!res.ok) return { isBootstrapped: false };
      return await res.json();
    } catch {
      return { isBootstrapped: false };
    }
  },

  async bootstrapSuperAdmin(params: {
    name: string;
    email: string;
    password: string;
    bootstrapSecret: string;
  }): Promise<AuthResponse> {
    try {
      const res = await fetch('/api/superadmin/bootstrap', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
      const data = await res.json();
      if (!res.ok) {
        return { success: false, error: data.error || 'Gagal melakukan inisialisasi Super Admin.' };
      }
      if (data.token) {
        this.setToken(data.token);
      }
      return {
        success: true,
        token: data.token,
        user: data.user,
        message: data.message
      };
    } catch (err: any) {
      return { success: false, error: err.message || 'Koneksi ke server gagal.' };
    }
  },

  async fetchSubscriptionInvoices(): Promise<{ success: boolean; invoices: SubscriptionInvoice[]; error?: string }> {
    try {
      const res = await this.authenticatedFetch('/api/auth/subscription/invoices', { method: 'GET' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          invoices: [],
          error:
            res.status === 401
              ? data.error || 'Sesi kedaluwarsa.'
              : data.error || 'Gagal memuat riwayat tagihan.'
        };
      }
      return { success: true, invoices: Array.isArray(data.invoices) ? data.invoices : [] };
    } catch (err: any) {
      return { success: false, invoices: [], error: err.message || 'Koneksi ke server gagal.' };
    }
  },

  async checkoutSubscription(params: {
    tier: SubscriptionTier;
    billingMonths: number;
    billingCycle?: 'MONTHLY' | 'ANNUAL';
    paymentMethod: string;
    idempotencyKey?: string;
  }): Promise<{
    success: boolean;
    tenant?: Tenant;
    invoice?: SubscriptionInvoice;
    message?: string;
    error?: string;
  }> {
    try {
      const res = await this.authenticatedFetch('/api/auth/subscription/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error:
            res.status === 401
              ? data.error || 'Sesi kedaluwarsa. Silakan login kembali.'
              : data.error || 'Gagal memproses pembayaran paket.'
        };
      }
      return {
        success: true,
        tenant: data.tenant,
        invoice: data.invoice,
        message: data.message
      };
    } catch (err: any) {
      return { success: false, error: err.message || 'Koneksi ke server gagal.' };
    }
  },

  async getMidtransConfig(): Promise<{
    success: boolean;
    configured: boolean;
    hasServerKey?: boolean;
    hasClientKey?: boolean;
    isProduction: boolean;
    readyForProduction?: boolean;
    keyModeMismatch?: boolean;
    keyModeMismatchReason?: string | null;
    simulationAllowed?: boolean;
    clientKey: string | null;
    snapScriptUrl: string;
    webhookPath?: string;
    error?: string;
  }> {
    try {
      const res = await this.authenticatedFetch('/api/auth/subscription/midtrans-config', { method: 'GET' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          configured: false,
          isProduction: false,
          readyForProduction: false,
          keyModeMismatch: false,
          keyModeMismatchReason: null,
          simulationAllowed: false,
          clientKey: null,
          snapScriptUrl: 'https://app.sandbox.midtrans.com/snap/snap.js',
          error:
            res.status === 401
              ? data.error || 'Sesi kedaluwarsa.'
              : data.error || 'Gagal memuat konfigurasi Midtrans.'
        };
      }
      return {
        success: true,
        configured: Boolean(data.configured),
        hasServerKey: Boolean(data.hasServerKey),
        hasClientKey: Boolean(data.hasClientKey),
        isProduction: Boolean(data.isProduction),
        readyForProduction: Boolean(data.readyForProduction),
        keyModeMismatch: Boolean(data.keyModeMismatch),
        keyModeMismatchReason: data.keyModeMismatchReason || null,
        simulationAllowed: Boolean(data.simulationAllowed),
        clientKey: data.clientKey || null,
        snapScriptUrl: data.snapScriptUrl || 'https://app.sandbox.midtrans.com/snap/snap.js',
        webhookPath: data.webhookPath
      };
    } catch (err: any) {
      return {
        success: false,
        configured: false,
        isProduction: false,
        readyForProduction: false,
        keyModeMismatch: false,
        keyModeMismatchReason: null,
        simulationAllowed: false,
        clientKey: null,
        snapScriptUrl: 'https://app.sandbox.midtrans.com/snap/snap.js',
        error: err.message || 'Koneksi ke server gagal.'
      };
    }
  },

  async createMidtransSnapTransaction(params: {
    tier: SubscriptionTier;
    billingMonths: number;
    billingCycle?: 'MONTHLY' | 'ANNUAL';
    paymentMethod?: string;
  }): Promise<{
    success: boolean;
    code?: string;
    orderId?: string;
    snapToken?: string;
    redirectUrl?: string;
    clientKey?: string;
    snapScriptUrl?: string;
    isProduction?: boolean;
    invoice?: SubscriptionInvoice;
    error?: string;
  }> {
    try {
      const res = await this.authenticatedFetch('/api/auth/subscription/midtrans-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        return {
          success: false,
          code: data.code,
          error:
            res.status === 401
              ? data.error || 'Sesi kedaluwarsa. Silakan login kembali.'
              : data.error || 'Gagal membuat transaksi Midtrans Snap.'
        };
      }
      return {
        success: true,
        orderId: data.orderId,
        snapToken: data.snapToken,
        redirectUrl: data.redirectUrl,
        clientKey: data.clientKey,
        snapScriptUrl: data.snapScriptUrl,
        isProduction: Boolean(data.isProduction),
        invoice: data.invoice
      };
    } catch (err: any) {
      return { success: false, error: err.message || 'Koneksi ke server gagal.' };
    }
  },

  async checkMidtransTransactionStatus(orderId: string): Promise<{
    success: boolean;
    paid?: boolean;
    transactionStatus?: string;
    tenant?: Tenant;
    invoice?: SubscriptionInvoice;
    message?: string;
    error?: string;
  }> {
    try {
      const res = await this.authenticatedFetch('/api/auth/subscription/midtrans-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        return {
          success: false,
          error:
            res.status === 401
              ? data.error || 'Sesi kedaluwarsa. Silakan login kembali.'
              : data.error || 'Gagal mengecek status pembayaran Midtrans.'
        };
      }
      return {
        success: true,
        paid: Boolean(data.paid),
        transactionStatus: data.transactionStatus,
        tenant: data.tenant,
        invoice: data.invoice,
        message: data.message
      };
    } catch (err: any) {
      return { success: false, error: err.message || 'Koneksi ke server gagal.' };
    }
  },

  async verifyPin(pin: string): Promise<{
    valid: boolean;
    message?: string;
    error?: string;
    status?: number;
  }> {
    try {
      const res = await this.authenticatedFetch('/api/auth/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.valid) {
        return {
          valid: false,
          status: res.status,
          error: data.error || 'PIN operasional tidak valid.'
        };
      }
      return {
        valid: true,
        status: res.status,
        message: data.message || 'Layar kasir berhasil dibuka.'
      };
    } catch (err: any) {
      return {
        valid: false,
        error: err.message || 'Gagal menghubungi server untuk memverifikasi PIN.'
      };
    }
  },

  async logout(): Promise<{
    success: boolean;
    message?: string;
    error?: string;
  }> {
    const token = this.getToken();
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers
      });
      const data = await res.json().catch(() => ({}));
      this.clearToken();
      return {
        success: res.ok && Boolean(data.success),
        message: data.message,
        error: !res.ok ? data.error : undefined
      };
    } catch (err: any) {
      this.clearToken();
      return {
        success: false,
        error: err.message || 'Koneksi server gagal saat logout, token lokal telah dihapus.'
      };
    }
  },

  async updateOutletQris(
    outletId: string,
    qrisImageDataUrl: string | null
  ): Promise<{
    success: boolean;
    outlet?: Outlet;
    message?: string;
    error?: string;
  }> {
    try {
      const res = await this.authenticatedFetch(`/api/auth/outlets/${encodeURIComponent(outletId)}/qris`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qrisImageDataUrl })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        return {
          success: false,
          error:
            res.status === 401
              ? data.error || 'Sesi kedaluwarsa. Silakan login kembali.'
              : data.error || 'Gagal memperbarui gambar QRIS outlet.'
        };
      }
      return {
        success: true,
        outlet: data.outlet,
        message: data.message
      };
    } catch (err: any) {
      return {
        success: false,
        error: err.message || 'Gagal menghubungi server saat menyimpan QRIS outlet.'
      };
    }
  },

  async updateOutletLogo(
    outletId: string,
    logoImageDataUrl: string | null
  ): Promise<{
    success: boolean;
    outlet?: Outlet;
    message?: string;
    error?: string;
    status?: number;
  }> {
    try {
      const res = await this.authenticatedFetch(
        `/api/auth/outlets/${encodeURIComponent(outletId)}/logo`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ logoImageDataUrl })
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        return {
          success: false,
          status: res.status,
          error:
            res.status === 401
              ? data.error || 'Sesi kedaluwarsa. Silakan login kembali.'
              : data.error || 'Gagal menyimpan Logo Outlet ke server.'
        };
      }
      return {
        success: true,
        status: res.status,
        outlet: data.outlet,
        message: data.message
      };
    } catch (err: any) {
      return {
        success: false,
        error: err.message || 'Gagal menghubungi server saat menyimpan Logo Outlet.'
      };
    }
  },

  async updateOutletReceiptSettings(
    outletId: string,
    receiptSettings: ReceiptSettings
  ): Promise<{
    success: boolean;
    outlet?: Outlet;
    message?: string;
    error?: string;
    status?: number;
  }> {
    try {
      const res = await this.authenticatedFetch(
        `/api/auth/outlets/${encodeURIComponent(outletId)}/receipt-settings`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ receiptSettings })
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        return {
          success: false,
          status: res.status,
          error:
            res.status === 401
              ? data.error || 'Sesi kedaluwarsa. Silakan login kembali.'
              : data.error || 'Gagal menyimpan pengaturan Custom Struk ke server.'
        };
      }
      return {
        success: true,
        status: res.status,
        outlet: data.outlet,
        message: data.message
      };
    } catch (err: any) {
      return {
        success: false,
        error: err.message || 'Gagal menghubungi server saat menyimpan pengaturan Custom Struk.'
      };
    }
  }
};


