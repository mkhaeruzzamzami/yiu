export type EDCConnectionMode = 'MANUAL' | 'WEB_SERIAL' | 'WEB_BLUETOOTH' | 'NETWORK_BRIDGE';

export type EDCAcquirerPreset =
  | 'BCA'
  | 'MANDIRI'
  | 'BRI'
  | 'BNI'
  | 'CIMB'
  | 'PERMATA'
  | 'PAX_GENERIC'
  | 'INGENICO_GENERIC'
  | 'VERIFONE_GENERIC'
  | 'LAINNYA';

export interface EDCConfig {
  mode: EDCConnectionMode;
  acquirer: EDCAcquirerPreset;
  terminalId: string;
  merchantId: string;
  baudRate: number;
  bridgeUrl: string;
  bridgeApiKey: string;
  timeoutSeconds: number;
}

export interface EDCStatus {
  mode: EDCConnectionMode;
  isConnected: boolean;
  isBusy: boolean;
  deviceName: string;
  lastError: string | null;
  lastCheckedAt: string | null;
}

export interface EDCSaleRequest {
  amountRupiah: number;
  invoiceRef: string;
  cashierName?: string;
  outletName?: string;
}

export interface EDCSaleResult {
  approved: boolean;
  responseCode: string;
  approvalCode?: string;
  traceNumber?: string;
  rrn?: string;
  cardMask?: string;
  referenceText?: string;
  rawResponse?: string;
  message: string;
}

const EDC_CONFIG_STORAGE_KEY = 'khaeflow_edc_config_v1';

const DEFAULT_EDC_CONFIG: EDCConfig = {
  mode: 'MANUAL',
  acquirer: 'BCA',
  terminalId: '',
  merchantId: '',
  baudRate: 9600,
  bridgeUrl: 'http://127.0.0.1:8787',
  bridgeApiKey: '',
  timeoutSeconds: 60
};

// Common BLE GATT UART service/characteristic UUIDs used by Indonesian mPOS / ECR Bluetooth dongles
const KNOWN_BLE_EDC_SERVICES: string[] = [
  '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 / JDY / generic serial BLE
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART Service (NUS)
  '0000fff0-0000-1000-8000-00805f9b34fb', // Common mPOS / PAX BLE service
  '49535343-fe7d-4ae5-8fa9-9fafd205e455'  // Microchip Transparent UART
];

const KNOWN_BLE_WRITE_CHARACTERISTICS: string[] = [
  '0000ffe1-0000-1000-8000-00805f9b34fb',
  '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
  '0000fff2-0000-1000-8000-00805f9b34fb',
  '49535343-8841-43f4-a8d4-ecbe34729bb3'
];

const KNOWN_BLE_NOTIFY_CHARACTERISTICS: string[] = [
  '0000ffe1-0000-1000-8000-00805f9b34fb',
  '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
  '0000fff1-0000-1000-8000-00805f9b34fb',
  '49535343-1e4d-4bd9-ba61-23c647249616'
];

function loadSavedConfig(): EDCConfig {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_EDC_CONFIG };
    }
    const raw = window.localStorage.getItem(EDC_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_EDC_CONFIG };
    const parsed = JSON.parse(raw) as Partial<EDCConfig>;
    return {
      ...DEFAULT_EDC_CONFIG,
      ...parsed,
      baudRate: Number(parsed.baudRate) > 0 ? Number(parsed.baudRate) : 9600,
      timeoutSeconds:
        Number(parsed.timeoutSeconds) >= 10 && Number(parsed.timeoutSeconds) <= 180
          ? Number(parsed.timeoutSeconds)
          : 60
    };
  } catch {
    return { ...DEFAULT_EDC_CONFIG };
  }
}

function saveConfig(config: EDCConfig): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(EDC_CONFIG_STORAGE_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function validateBridgeUrl(rawUrl: string): { valid: boolean; normalizedUrl?: string; error?: string } {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { valid: false, error: 'URL Bridge EDC lokal wajib diisi (contoh: http://127.0.0.1:8787).' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'URL Bridge harus menggunakan protokol http:// atau https://.' };
    }
    const host = parsed.hostname.toLowerCase();
    const isLocalHost =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
      /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host) ||
      host.endsWith('.local');

    if (parsed.protocol === 'http:' && !isLocalHost) {
      return {
        valid: false,
        error: 'Untuk keamanan, protokol http:// hanya diizinkan untuk localhost atau IP jaringan lokal outlet (192.168.x.x / 10.x.x.x). Gunakan https:// untuk host lain.'
      };
    }
    return { valid: true, normalizedUrl: parsed.origin + parsed.pathname.replace(/\/+$/, '') };
  } catch {
    return { valid: false, error: 'Format URL Bridge EDC tidak valid.' };
  }
}

/**
 * Builds a standard Indonesian ECR (STX + Payload + ETX + LRC) ASCII frame.
 * Format: STX (0x02) | SALE|<amount12>|<invoiceRef>|<tid> | ETX (0x03) | LRC
 */
export function buildEcrSaleFrame(req: EDCSaleRequest, config: EDCConfig): Uint8Array {
  const amountPadded = String(Math.max(0, Math.round(req.amountRupiah))).padStart(12, '0');
  const cleanInvoice = req.invoiceRef.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20) || 'POS';
  const cleanTid = config.terminalId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16);
  const payload = `ECR|SALE|${amountPadded}|${cleanInvoice}|${cleanTid}|${config.acquirer}`;
  const encoder = new TextEncoder();
  const payloadBytes = encoder.encode(payload);

  const frame = new Uint8Array(payloadBytes.length + 3);
  frame[0] = 0x02; // STX
  frame.set(payloadBytes, 1);
  frame[payloadBytes.length + 1] = 0x03; // ETX

  let lrc = 0;
  for (let i = 1; i <= payloadBytes.length + 1; i++) {
    lrc ^= frame[i] ?? 0;
  }
  frame[payloadBytes.length + 2] = lrc;
  return frame;
}

/**
 * Parses an ASCII / STX-ETX response frame from an ECR terminal.
 * Recognizes JSON responses or pipe/field-delimited ECR responses containing RC=00 / APPROVED.
 */
export function parseEcrTerminalResponse(rawText: string): EDCSaleResult {
  const cleaned = rawText.replace(/[\x00-\x06\x15]/g, '').trim();
  if (!cleaned) {
    return {
      approved: false,
      responseCode: 'EMPTY',
      rawResponse: rawText,
      message: 'Tidak ada data respons dari mesin EDC.'
    };
  }

  // 1. Try JSON payload (used by modern LAN/BLE bridges & Android PAX ECR)
  try {
    const json = JSON.parse(cleaned) as Record<string, unknown>;
    const rc = String(json.responseCode ?? json.rc ?? json.statusCode ?? '').trim().toUpperCase();
    const approved =
      json.approved === true ||
      rc === '00' ||
      rc === 'APPROVED' ||
      String(json.status ?? '').toUpperCase() === 'APPROVED';

    const approvalCode = String(json.approvalCode ?? json.authCode ?? '').trim() || undefined;
    const traceNumber = String(json.traceNumber ?? json.stan ?? json.trace ?? '').trim() || undefined;
    const rrn = String(json.rrn ?? json.referenceNumber ?? '').trim() || undefined;
    const cardMask = String(json.cardMask ?? json.maskedPan ?? '').trim() || undefined;

    const refParts = [
      approvalCode ? `APPR-${approvalCode}` : null,
      traceNumber ? `TRC-${traceNumber}` : null,
      rrn ? `RRN-${rrn}` : null
    ].filter(Boolean);

    return {
      approved,
      responseCode: rc || (approved ? '00' : 'ERR'),
      approvalCode,
      traceNumber,
      rrn,
      cardMask,
      referenceText: refParts.length > 0 ? refParts.join(' / ') : undefined,
      rawResponse: cleaned,
      message:
        String(json.message ?? '').trim() ||
        (approved
          ? 'Transaksi disetujui oleh mesin EDC.'
          : `Transaksi ditolak oleh mesin EDC (RC: ${rc || 'ERR'}).`)
    };
  } catch {
    // Fall through to pipe/key-value ASCII ECR parser
  }

  // 2. Pipe or semicolon delimited ASCII ECR response (e.g. "RC=00|APPR=123456|TRACE=000412|RRN=991122")
  const rcMatch = cleaned.match(/(?:RC|RESP|CODE)[=:]\s*([A-Z0-9]{2,8})/i);
  const apprMatch = cleaned.match(/(?:APPR|AUTH|APPROVAL)[=:]\s*([A-Z0-9]{4,12})/i);
  const traceMatch = cleaned.match(/(?:TRACE|TRC|STAN)[=:]\s*([A-Z0-9]{3,12})/i);
  const rrnMatch = cleaned.match(/(?:RRN|REF)[=:]\s*([A-Z0-9]{6,20})/i);

  const responseCode = (rcMatch?.[1] || '').toUpperCase();
  const approved = responseCode === '00' || /\bAPPROVED\b/i.test(cleaned);
  const approvalCode = apprMatch?.[1];
  const traceNumber = traceMatch?.[1];
  const rrn = rrnMatch?.[1];

  const refParts = [
    approvalCode ? `APPR-${approvalCode}` : null,
    traceNumber ? `TRC-${traceNumber}` : null,
    rrn ? `RRN-${rrn}` : null
  ].filter(Boolean);

  return {
    approved,
    responseCode: responseCode || (approved ? '00' : 'UNKNOWN'),
    approvalCode,
    traceNumber,
    rrn,
    referenceText: refParts.length > 0 ? refParts.join(' / ') : undefined,
    rawResponse: cleaned,
    message: approved
      ? 'Transaksi disetujui oleh mesin EDC.'
      : `Mesin EDC mengembalikan status gagal/ditolak (${responseCode || cleaned.slice(0, 60)}).`
  };
}

class EDCHardwareService {
  private config: EDCConfig = loadSavedConfig();
  private listeners = new Set<() => void>();

  // Active browser hardware handles
  private serialPort: any = null;
  private bleDevice: any = null;
  private bleWriteChar: any = null;
  private bleNotifyChar: any = null;
  private activeAbortController: AbortController | null = null;

  private status: EDCStatus = {
    mode: this.config.mode,
    isConnected: false,
    isBusy: false,
    deviceName: this.config.mode === 'MANUAL' ? 'Mode Manual (Standalone)' : 'Belum terhubung',
    lastError: null,
    lastCheckedAt: null
  };

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // Ignore subscriber error
      }
    });
  }

  getConfig(): EDCConfig {
    return { ...this.config };
  }

  getStatus(): EDCStatus {
    return { ...this.status };
  }

  isWebSerialSupported(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  isWebBluetoothSupported(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  }

  updateConfig(partial: Partial<EDCConfig>): EDCConfig {
    const prevMode = this.config.mode;
    this.config = {
      ...this.config,
      ...partial,
      baudRate: Number(partial.baudRate ?? this.config.baudRate) || 9600,
      timeoutSeconds: Math.min(180, Math.max(10, Number(partial.timeoutSeconds ?? this.config.timeoutSeconds) || 60))
    };
    saveConfig(this.config);

    if (prevMode !== this.config.mode) {
      this.status = {
        ...this.status,
        mode: this.config.mode,
        isConnected: false,
        deviceName:
          this.config.mode === 'MANUAL'
            ? 'Mode Manual (Standalone)'
            : this.config.mode === 'NETWORK_BRIDGE'
            ? this.config.bridgeUrl || 'LAN/Wi-Fi ECR Bridge'
            : 'Belum terhubung',
        lastError: null
      };
    }
    this.notify();
    return this.getConfig();
  }

  async connectSerial(): Promise<{ success: boolean; message: string }> {
    if (!this.isWebSerialSupported()) {
      const msg =
        'Browser ini tidak mendukung Web Serial API. Gunakan Google Chrome atau Microsoft Edge di komputer/tablet yang terhubung kabel USB ke mesin EDC.';
      this.status = { ...this.status, isConnected: false, lastError: msg };
      this.notify();
      return { success: false, message: msg };
    }

    try {
      await this.disconnect();
      const navSerial = (navigator as any).serial;
      const port = await navSerial.requestPort();
      await port.open({
        baudRate: this.config.baudRate || 9600,
        dataBits: 8,
        stopBits: 1,
        parity: 'none'
      });

      this.serialPort = port;
      const info = typeof port.getInfo === 'function' ? port.getInfo() : {};
      const label =
        info?.usbVendorId && info?.usbProductId
          ? `USB EDC (VID:${Number(info.usbVendorId).toString(16).toUpperCase()} PID:${Number(info.usbProductId).toString(16).toUpperCase()})`
          : `USB Serial EDC (${this.config.baudRate} bps)`;

      this.config.mode = 'WEB_SERIAL';
      saveConfig(this.config);

      this.status = {
        mode: 'WEB_SERIAL',
        isConnected: true,
        isBusy: false,
        deviceName: label,
        lastError: null,
        lastCheckedAt: new Date().toISOString()
      };
      this.notify();
      return { success: true, message: `Mesin EDC berhasil terhubung melalui ${label}.` };
    } catch (err: any) {
      const isCancelled = err?.name === 'NotFoundError';
      const msg = isCancelled
        ? 'Pemilihan port USB EDC dibatalkan oleh pengguna.'
        : err?.message || 'Gagal membuka koneksi port USB Serial mesin EDC.';
      this.status = { ...this.status, isConnected: false, lastError: msg };
      this.notify();
      return { success: false, message: msg };
    }
  }

  async connectBluetooth(): Promise<{ success: boolean; message: string }> {
    if (!this.isWebBluetoothSupported()) {
      const msg =
        'Browser ini tidak mendukung Web Bluetooth API. Gunakan Google Chrome (Desktop/Android) untuk menghubungkan mPOS / EDC Bluetooth.';
      this.status = { ...this.status, isConnected: false, lastError: msg };
      this.notify();
      return { success: false, message: msg };
    }

    try {
      await this.disconnect();
      const navBle = (navigator as any).bluetooth;
      const device = await navBle.requestDevice({
        acceptAllDevices: true,
        optionalServices: KNOWN_BLE_EDC_SERVICES
      });

      if (!device.gatt) {
        throw new Error('Perangkat Bluetooth yang dipilih tidak mendukung layanan GATT.');
      }

      const server = await device.gatt.connect();
      let writeChar: any = null;
      let notifyChar: any = null;

      for (const svcUuid of KNOWN_BLE_EDC_SERVICES) {
        try {
          const service = await server.getPrimaryService(svcUuid);
          const chars = await service.getCharacteristics();
          for (const ch of chars) {
            const uuidLower = String(ch.uuid || '').toLowerCase();
            if (
              !writeChar &&
              (ch.properties?.write ||
                ch.properties?.writeWithoutResponse ||
                KNOWN_BLE_WRITE_CHARACTERISTICS.includes(uuidLower))
            ) {
              writeChar = ch;
            }
            if (
              !notifyChar &&
              (ch.properties?.notify ||
                ch.properties?.indicate ||
                KNOWN_BLE_NOTIFY_CHARACTERISTICS.includes(uuidLower))
            ) {
              notifyChar = ch;
            }
          }
          if (writeChar) break;
        } catch {
          // Try next service UUID
        }
      }

      if (!writeChar) {
        server.disconnect();
        throw new Error(
          'Perangkat Bluetooth terdeteksi, tetapi tidak ditemukan karakteristik UART/ECR yang kompatibel. Pastikan mesin EDC dalam mode BLE ECR.'
        );
      }

      this.bleDevice = device;
      this.bleWriteChar = writeChar;
      this.bleNotifyChar = notifyChar;

      device.addEventListener?.('gattserverdisconnected', () => {
        this.bleWriteChar = null;
        this.bleNotifyChar = null;
        this.status = {
          ...this.status,
          isConnected: false,
          lastError: 'Koneksi Bluetooth mesin EDC terputus.'
        };
        this.notify();
      });

      this.config.mode = 'WEB_BLUETOOTH';
      saveConfig(this.config);

      const devName = device.name || 'Bluetooth mPOS / EDC';
      this.status = {
        mode: 'WEB_BLUETOOTH',
        isConnected: true,
        isBusy: false,
        deviceName: devName,
        lastError: null,
        lastCheckedAt: new Date().toISOString()
      };
      this.notify();
      return { success: true, message: `Mesin EDC Bluetooth "${devName}" berhasil terhubung.` };
    } catch (err: any) {
      const isCancelled = err?.name === 'NotFoundError';
      const msg = isCancelled
        ? 'Pemilihan perangkat Bluetooth EDC dibatalkan.'
        : err?.message || 'Gagal menghubungkan mesin EDC Bluetooth.';
      this.status = { ...this.status, isConnected: false, lastError: msg };
      this.notify();
      return { success: false, message: msg };
    }
  }

  async testNetworkBridge(): Promise<{ success: boolean; message: string }> {
    const check = validateBridgeUrl(this.config.bridgeUrl);
    if (!check.valid || !check.normalizedUrl) {
      const msg = check.error || 'URL Bridge EDC tidak valid.';
      this.status = { ...this.status, isConnected: false, lastError: msg };
      this.notify();
      return { success: false, message: msg };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (this.config.bridgeApiKey.trim()) {
        headers['X-API-Key'] = this.config.bridgeApiKey.trim();
      }
      const res = await fetch(`${check.normalizedUrl}/health`, {
        method: 'GET',
        headers,
        signal: controller.signal
      });
      if (!res.ok) {
        throw new Error(`Bridge EDC merespons HTTP ${res.status}.`);
      }
      let deviceLabel = `LAN ECR Bridge (${check.normalizedUrl})`;
      try {
        const body = (await res.json()) as { terminalName?: string; deviceName?: string };
        if (body.terminalName || body.deviceName) {
          deviceLabel = `${body.terminalName || body.deviceName} (${check.normalizedUrl})`;
        }
      } catch {
        // Non-JSON 200 OK is still reachable
      }

      this.config.mode = 'NETWORK_BRIDGE';
      this.config.bridgeUrl = check.normalizedUrl;
      saveConfig(this.config);

      this.status = {
        mode: 'NETWORK_BRIDGE',
        isConnected: true,
        isBusy: false,
        deviceName: deviceLabel,
        lastError: null,
        lastCheckedAt: new Date().toISOString()
      };
      this.notify();
      return { success: true, message: `Terhubung ke ${deviceLabel}.` };
    } catch (err: any) {
      const msg =
        err?.name === 'AbortError'
          ? 'Koneksi ke Local ECR Bridge timeout (8 detik). Pastikan aplikasi bridge berjalan dan alamat IP benar.'
          : `Gagal menghubungi Local ECR Bridge: ${err?.message || 'Network error'}. Pastikan bridge aktif dan CORS diizinkan.`;
      this.status = { ...this.status, isConnected: false, lastError: msg };
      this.notify();
      return { success: false, message: msg };
    } finally {
      clearTimeout(timer);
    }
  }

  async disconnect(): Promise<void> {
    this.cancelActiveTransaction();

    if (this.serialPort) {
      try {
        await this.serialPort.close();
      } catch {
        // Ignore close errors
      }
      this.serialPort = null;
    }

    if (this.bleDevice?.gatt?.connected) {
      try {
        this.bleDevice.gatt.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    this.bleDevice = null;
    this.bleWriteChar = null;
    this.bleNotifyChar = null;

    this.status = {
      ...this.status,
      isConnected: false,
      isBusy: false,
      deviceName: this.config.mode === 'MANUAL' ? 'Mode Manual (Standalone)' : 'Terputus',
      lastError: null
    };
    this.notify();
  }

  cancelActiveTransaction(): void {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    if (this.status.isBusy) {
      this.status = { ...this.status, isBusy: false };
      this.notify();
    }
  }

  async sendSaleToTerminal(req: EDCSaleRequest): Promise<EDCSaleResult> {
    if (!Number.isFinite(req.amountRupiah) || req.amountRupiah <= 0) {
      return {
        approved: false,
        responseCode: 'INVALID_AMOUNT',
        message: 'Nominal pembayaran ke mesin EDC harus lebih dari Rp 0.'
      };
    }

    if (this.config.mode === 'MANUAL') {
      return {
        approved: false,
        responseCode: 'MANUAL_MODE',
        message:
          'Mode EDC sedang diatur ke Manual Standalone. Hubungkan alat EDC terlebih dahulu melalui "Atur / Hubungkan Alat" atau ketik kode Approval secara manual.'
      };
    }

    this.cancelActiveTransaction();
    const controller = new AbortController();
    this.activeAbortController = controller;
    this.status = { ...this.status, isBusy: true, lastError: null };
    this.notify();

    try {
      if (this.config.mode === 'NETWORK_BRIDGE') {
        return await this.sendViaNetworkBridge(req, controller.signal);
      }
      if (this.config.mode === 'WEB_SERIAL') {
        return await this.sendViaSerial(req, controller.signal);
      }
      if (this.config.mode === 'WEB_BLUETOOTH') {
        return await this.sendViaBluetooth(req, controller.signal);
      }
      return {
        approved: false,
        responseCode: 'UNSUPPORTED',
        message: 'Mode koneksi EDC tidak dikenali.'
      };
    } catch (err: any) {
      const msg =
        err?.name === 'AbortError'
          ? 'Permintaan pembayaran ke mesin EDC dibatalkan atau melewati batas waktu.'
          : err?.message || 'Gagal mengirim nominal ke mesin EDC.';
      this.status = { ...this.status, lastError: msg };
      return { approved: false, responseCode: 'ERROR', message: msg };
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
      this.status = { ...this.status, isBusy: false };
      this.notify();
    }
  }

  private async sendViaNetworkBridge(req: EDCSaleRequest, signal: AbortSignal): Promise<EDCSaleResult> {
    const check = validateBridgeUrl(this.config.bridgeUrl);
    if (!check.valid || !check.normalizedUrl) {
      return {
        approved: false,
        responseCode: 'INVALID_URL',
        message: check.error || 'URL Bridge EDC tidak valid.'
      };
    }

    const timeoutMs = (this.config.timeoutSeconds || 60) * 1000;
    const timer = setTimeout(() => this.activeAbortController?.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      };
      if (this.config.bridgeApiKey.trim()) {
        headers['X-API-Key'] = this.config.bridgeApiKey.trim();
      }

      const res = await fetch(`${check.normalizedUrl}/sale`, {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify({
          amount: Math.round(req.amountRupiah),
          currency: 'IDR',
          invoiceRef: req.invoiceRef,
          acquirer: this.config.acquirer,
          terminalId: this.config.terminalId || undefined,
          merchantId: this.config.merchantId || undefined,
          cashierName: req.cashierName,
          outletName: req.outletName
        })
      });

      const rawText = await res.text();
      if (!res.ok) {
        const parsedErr = parseEcrTerminalResponse(rawText);
        return {
          ...parsedErr,
          approved: false,
          message: parsedErr.message || `Bridge EDC mengembalikan HTTP ${res.status}.`
        };
      }

      this.status = { ...this.status, isConnected: true, lastCheckedAt: new Date().toISOString() };
      return parseEcrTerminalResponse(rawText);
    } finally {
      clearTimeout(timer);
    }
  }

  private async sendViaSerial(req: EDCSaleRequest, signal: AbortSignal): Promise<EDCSaleResult> {
    if (!this.serialPort || !this.serialPort.writable || !this.serialPort.readable) {
      return {
        approved: false,
        responseCode: 'NOT_CONNECTED',
        message: 'Port USB Serial mesin EDC belum terhubung. Klik "Atur / Hubungkan Alat" untuk memilih port USB EDC.'
      };
    }

    const frame = buildEcrSaleFrame(req, this.config);
    const writer = this.serialPort.writable.getWriter();
    try {
      await writer.write(frame);
    } finally {
      writer.releaseLock();
    }

    const reader = this.serialPort.readable.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const timeoutMs = (this.config.timeoutSeconds || 60) * 1000;

    const onAbort = () => {
      reader.cancel().catch(() => {});
    };
    signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      reader.cancel().catch(() => {});
    }, timeoutMs);

    try {
      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          buffer += decoder.decode(value, { stream: true });
          if (buffer.includes('\x03') || buffer.includes('\n') || buffer.includes('}')) {
            break;
          }
        }
      }
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      try {
        reader.releaseLock();
      } catch {
        // Ignore release error
      }
    }

    if (signal.aborted) {
      return {
        approved: false,
        responseCode: 'CANCELLED',
        message: 'Menunggu respons mesin EDC dibatalkan.'
      };
    }

    return parseEcrTerminalResponse(buffer);
  }

  private async sendViaBluetooth(req: EDCSaleRequest, signal: AbortSignal): Promise<EDCSaleResult> {
    if (!this.bleDevice?.gatt?.connected || !this.bleWriteChar) {
      return {
        approved: false,
        responseCode: 'NOT_CONNECTED',
        message: 'Mesin EDC Bluetooth belum terhubung. Klik "Atur / Hubungkan Alat" untuk menyambungkan perangkat.'
      };
    }

    const frame = buildEcrSaleFrame(req, this.config);
    const timeoutMs = (this.config.timeoutSeconds || 60) * 1000;

    let responsePromise: Promise<string> | null = null;
    if (this.bleNotifyChar) {
      await this.bleNotifyChar.startNotifications();
      responsePromise = new Promise<string>((resolve, reject) => {
        const decoder = new TextDecoder();
        let buffer = '';

        const cleanup = () => {
          clearTimeout(timer);
          signal.removeEventListener('abort', onAbort);
          this.bleNotifyChar?.removeEventListener?.('characteristicvaluechanged', onData);
        };

        const onAbort = () => {
          cleanup();
          reject(new DOMException('Cancelled', 'AbortError'));
        };

        const onData = (event: any) => {
          const dv: DataView | undefined = event?.target?.value;
          if (!dv) return;
          buffer += decoder.decode(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength), {
            stream: true
          });
          if (buffer.includes('\x03') || buffer.includes('\n') || buffer.includes('}')) {
            cleanup();
            resolve(buffer);
          }
        };

        const timer = setTimeout(() => {
          cleanup();
          resolve(buffer);
        }, timeoutMs);

        signal.addEventListener('abort', onAbort, { once: true });
        this.bleNotifyChar.addEventListener('characteristicvaluechanged', onData);
      });
    }

    // Write frame in 20-byte BLE MTU chunks
    const CHUNK_SIZE = 20;
    for (let offset = 0; offset < frame.length; offset += CHUNK_SIZE) {
      const slice = frame.slice(offset, offset + CHUNK_SIZE);
      if (this.bleWriteChar.properties?.writeWithoutResponse && this.bleWriteChar.writeValueWithoutResponse) {
        await this.bleWriteChar.writeValueWithoutResponse(slice);
      } else {
        await this.bleWriteChar.writeValue(slice);
      }
    }

    if (!responsePromise) {
      return {
        approved: false,
        responseCode: 'SENT_NO_NOTIFY',
        message:
          'Nominal terkirim ke mesin EDC Bluetooth, namun perangkat tidak menyediakan kanal notifikasi balik. Silakan masukkan nomor Approval dari struk EDC.'
      };
    }

    const rawResp = await responsePromise;
    return parseEcrTerminalResponse(rawResp);
  }
}

export const edcService = new EDCHardwareService();
