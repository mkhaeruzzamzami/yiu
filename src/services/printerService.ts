import type { Order, Outlet, Tenant, ReceiptSettings } from '../types';
import { formatIDR, formatDateTime } from '../utils/formatters';
import {
  rasterizeLogoToEscPos,
  resolveReceiptLogoDisplay
} from '../utils/receiptLogo';

export type PrinterConnectionType = 'SYSTEM' | 'BLUETOOTH' | 'USB' | 'SERIAL';
export type PaperWidthMm = '58mm' | '80mm';

export interface PrinterConfig {
  connectionType: PrinterConnectionType;
  paperWidth: PaperWidthMm;
  autoPrintOnCheckout: boolean;
  autoCut: boolean;
  openCashDrawer: boolean;
  baudRate: number;
  lastDeviceName: string | null;
}

export interface PrinterRuntimeStatus {
  isConnected: boolean;
  connectionType: PrinterConnectionType;
  deviceName: string | null;
  isPrinting: boolean;
  lastError: string | null;
  lastSuccessMessage: string | null;
  capabilities: {
    bluetoothSupported: boolean;
    usbSupported: boolean;
    serialSupported: boolean;
  };
}

interface WebBluetoothCharacteristic {
  properties: {
    write?: boolean;
    writeWithoutResponse?: boolean;
  };
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValue?: (value: BufferSource) => Promise<void>;
}

interface WebBluetoothGattServer {
  connected: boolean;
  connect: () => Promise<WebBluetoothGattServer>;
  disconnect: () => void;
  getPrimaryServices: () => Promise<
    Array<{
      uuid: string;
      getCharacteristics: () => Promise<WebBluetoothCharacteristic[]>;
    }>
  >;
}

interface WebBluetoothDevice {
  id: string;
  name?: string;
  gatt?: WebBluetoothGattServer;
  addEventListener: (event: string, cb: () => void) => void;
}

interface WebUsbEndpoint {
  endpointNumber: number;
  direction: 'in' | 'out';
  type: string;
}

interface WebUsbDevice {
  productName?: string;
  manufacturerName?: string;
  opened: boolean;
  configuration?: {
    configurationValue: number;
    interfaces: Array<{
      interfaceNumber: number;
      alternates: Array<{
        alternateSetting: number;
        interfaceClass: number;
        endpoints: WebUsbEndpoint[];
      }>;
    }>;
  };
  configurations: Array<{ configurationValue: number }>;
  open: () => Promise<void>;
  close: () => Promise<void>;
  selectConfiguration: (configurationValue: number) => Promise<void>;
  claimInterface: (interfaceNumber: number) => Promise<void>;
  transferOut: (endpointNumber: number, data: BufferSource) => Promise<{ status: string }>;
}

interface WebSerialPort {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  writable: WritableStream<Uint8Array> | null;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number };
}

const STORAGE_KEY = 'khaeflow_printer_config_v1';

const DEFAULT_CONFIG: PrinterConfig = {
  connectionType: 'SYSTEM',
  paperWidth: '58mm',
  autoPrintOnCheckout: false,
  autoCut: true,
  openCashDrawer: true,
  baudRate: 9600,
  lastDeviceName: null
};

const COMMON_THERMAL_BLE_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f'
];

function sanitizeAscii(input: string): string {
  return (input || '')
    .normalize('NFKD')
    .replace(/[^\x20-\x7E\n]/g, '')
    .trim();
}

export function resolveReceiptSettings(
  outlet?: Outlet | null,
  tenant?: Tenant | null
): ReceiptSettings {
  const custom = outlet?.receiptSettings;
  const receiptUploadedLogo = custom?.logoImageDataUrl?.trim() || '';
  const fallbackName = (tenant?.name || outlet?.name || 'KHAEFLOW').trim();
  const initials = fallbackName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'KF';

  return {
    businessTitle: custom?.businessTitle ?? tenant?.name ?? '',
    tagline: custom?.tagline ?? '',
    addressOverride: custom?.addressOverride ?? '',
    phoneOverride: custom?.phoneOverride ?? '',
    showLogoBadge: custom?.showLogoBadge ?? Boolean(receiptUploadedLogo),
    logoSource:
      custom?.logoSource ??
      (receiptUploadedLogo ? 'IMAGE_UPLOAD' : custom?.logoImageUrl ? 'IMAGE_URL' : 'MONOGRAM'),
    logoMonogram: custom?.logoMonogram ?? initials,
    logoImageDataUrl: receiptUploadedLogo,
    logoImageUrl: custom?.logoImageUrl ?? '',
    outletLogoDataUrl: custom?.outletLogoDataUrl ?? outlet?.logoImageDataUrl ?? undefined,
    logoSize: custom?.logoSize ?? 'md',
    logoTone: custom?.logoTone ?? 'original',
    headerNote: custom?.headerNote ?? '',
    footerMessage:
      custom?.footerMessage ||
      outlet?.receiptFooterMessage ||
      `Terima kasih telah berkunjung di ${outlet?.name || fallbackName}!`,
    socialMedia: custom?.socialMedia ?? '',
    wifiInfo: custom?.wifiInfo ?? '',
    showOutletInfo: custom?.showOutletInfo ?? true,
    showCashierName: custom?.showCashierName ?? true,
    showOrderTypeAndTable: custom?.showOrderTypeAndTable ?? true,
    showCustomerName: custom?.showCustomerName ?? true,
    showItemVariant: custom?.showItemVariant ?? true,
    showItemModifiers: custom?.showItemModifiers ?? true,
    showItemNotes: custom?.showItemNotes ?? true,
    showTaxAndServiceBreakdown: custom?.showTaxAndServiceBreakdown ?? true,
    showPaymentDetails: custom?.showPaymentDetails ?? true,
    showPoweredBy: custom?.showPoweredBy ?? true
  };
}

function padColumns(left: string, right: string, width: number): string {
  const cleanLeft = sanitizeAscii(left);
  const cleanRight = sanitizeAscii(right);
  if (cleanLeft.length + cleanRight.length + 1 <= width) {
    const spaces = width - cleanLeft.length - cleanRight.length;
    return cleanLeft + ' '.repeat(spaces) + cleanRight;
  }
  const maxLeft = Math.max(4, width - cleanRight.length - 1);
  const truncatedLeft = cleanLeft.slice(0, maxLeft);
  const spaces = Math.max(1, width - truncatedLeft.length - cleanRight.length);
  return truncatedLeft + ' '.repeat(spaces) + cleanRight;
}

function wrapText(text: string, width: number): string[] {
  const clean = sanitizeAscii(text);
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= width) {
      current += ' ' + w;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

class EscPosBuilder {
  private bytes: number[] = [];
  private encoder = new TextEncoder();

  init(): this {
    this.bytes.push(0x1b, 0x40); // ESC @
    return this;
  }

  align(mode: 'LEFT' | 'CENTER' | 'RIGHT'): this {
    const code = mode === 'CENTER' ? 1 : mode === 'RIGHT' ? 2 : 0;
    this.bytes.push(0x1b, 0x61, code); // ESC a n
    return this;
  }

  bold(on: boolean): this {
    this.bytes.push(0x1b, 0x45, on ? 1 : 0); // ESC E n
    return this;
  }

  size(scale: 'NORMAL' | 'DOUBLE'): this {
    this.bytes.push(0x1d, 0x21, scale === 'DOUBLE' ? 0x11 : 0x00); // GS ! n
    return this;
  }

  textLine(text: string): this {
    const encoded = this.encoder.encode(sanitizeAscii(text) + '\n');
    for (const b of encoded) this.bytes.push(b);
    return this;
  }

  rawLine(text: string): this {
    const encoded = this.encoder.encode(text + '\n');
    for (const b of encoded) this.bytes.push(b);
    return this;
  }

  rawBytes(data: Uint8Array): this {
    for (let i = 0; i < data.length; i++) {
      this.bytes.push(data[i] ?? 0);
    }
    return this;
  }

  feed(lines = 1): this {
    this.bytes.push(0x1b, 0x64, Math.max(1, Math.min(10, lines))); // ESC d n
    return this;
  }

  openCashDrawer(): this {
    this.bytes.push(0x1b, 0x70, 0x00, 0x19, 0xfa); // ESC p 0 25 250
    return this;
  }

  cut(): this {
    this.bytes.push(0x1d, 0x56, 0x42, 0x00); // GS V 66 0 (Partial cut with feed)
    return this;
  }

  build(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

class ThermalPrinterService {
  private config: PrinterConfig;
  private listeners: Set<() => void> = new Set();

  private bleDevice: WebBluetoothDevice | null = null;
  private bleChar: WebBluetoothCharacteristic | null = null;

  private usbDevice: WebUsbDevice | null = null;
  private usbEndpointNumber: number | null = null;

  private serialPort: WebSerialPort | null = null;

  private status: PrinterRuntimeStatus;

  constructor() {
    this.config = this.loadConfig();
    this.status = {
      isConnected: false,
      connectionType: this.config.connectionType,
      deviceName: null,
      isPrinting: false,
      lastError: null,
      lastSuccessMessage: null,
      capabilities: this.detectCapabilities()
    };
  }

  private detectCapabilities() {
    const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
    return {
      bluetoothSupported: Boolean(nav && nav.bluetooth),
      usbSupported: Boolean(nav && nav.usb),
      serialSupported: Boolean(nav && nav.serial)
    };
  }

  private loadConfig(): PrinterConfig {
    try {
      if (typeof localStorage === 'undefined') return { ...DEFAULT_CONFIG };
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_CONFIG };
      return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }

  private saveConfig() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.config));
      }
    } catch {
      // Ignore storage quota errors
    }
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getConfig(): PrinterConfig {
    return { ...this.config };
  }

  getStatus(): PrinterRuntimeStatus {
    return {
      ...this.status,
      capabilities: this.detectCapabilities()
    };
  }

  updateConfig(patch: Partial<PrinterConfig>) {
    this.config = { ...this.config, ...patch };
    if (patch.connectionType === 'SYSTEM') {
      this.status.connectionType = 'SYSTEM';
    }
    this.saveConfig();
    this.emit();
  }

  clearMessages() {
    this.status.lastError = null;
    this.status.lastSuccessMessage = null;
    this.emit();
  }

  async disconnect() {
    try {
      if (this.bleDevice?.gatt?.connected) {
        this.bleDevice.gatt.disconnect();
      }
    } catch {
      // Ignore disconnect errors
    }
    this.bleDevice = null;
    this.bleChar = null;

    try {
      if (this.usbDevice?.opened) {
        await this.usbDevice.close();
      }
    } catch {
      // Ignore close errors
    }
    this.usbDevice = null;
    this.usbEndpointNumber = null;

    try {
      if (this.serialPort) {
        await this.serialPort.close();
      }
    } catch {
      // Ignore close errors
    }
    this.serialPort = null;

    this.status.isConnected = false;
    this.status.deviceName = null;
    this.status.lastError = null;
    this.status.lastSuccessMessage = 'Koneksi printer diputuskan.';
    this.emit();
  }

  async connectBluetooth(): Promise<{ success: boolean; message: string }> {
    const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
    if (!nav?.bluetooth) {
      const msg =
        'Browser ini tidak mendukung Web Bluetooth. Gunakan Google Chrome / Edge di Android, Windows, atau Mac (atau gunakan mode Browser Print).';
      this.status.lastError = msg;
      this.emit();
      return { success: false, message: msg };
    }

    try {
      this.clearMessages();
      await this.disconnect();

      const device: WebBluetoothDevice = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: COMMON_THERMAL_BLE_SERVICES
      });

      if (!device.gatt) {
        throw new Error('Perangkat Bluetooth yang dipilih tidak memiliki layanan GATT BLE.');
      }

      const server = await device.gatt.connect();
      const services = await server.getPrimaryServices();

      let writableChar: WebBluetoothCharacteristic | null = null;
      for (const svc of services) {
        const chars = await svc.getCharacteristics();
        for (const ch of chars) {
          if (ch.properties.writeWithoutResponse || ch.properties.write) {
            writableChar = ch;
            break;
          }
        }
        if (writableChar) break;
      }

      if (!writableChar) {
        server.disconnect();
        throw new Error(
          'Tidak ditemukan karakteristik penulisan ESC/POS pada perangkat BLE ini. Jika printer memakai Bluetooth Classic (SPP), gunakan Driver OS / RawBT via mode Browser Print atau koneksi USB.'
        );
      }

      device.addEventListener('gattserverdisconnected', () => {
        this.bleChar = null;
        this.status.isConnected = false;
        this.status.lastError = 'Koneksi printer Bluetooth terputus.';
        this.emit();
      });

      const deviceName = device.name || 'Printer Thermal BLE';
      this.bleDevice = device;
      this.bleChar = writableChar;
      this.config.connectionType = 'BLUETOOTH';
      this.config.lastDeviceName = deviceName;
      this.saveConfig();

      this.status.isConnected = true;
      this.status.connectionType = 'BLUETOOTH';
      this.status.deviceName = deviceName;
      this.status.lastSuccessMessage = `Terhubung ke ${deviceName} (Bluetooth BLE).`;
      this.emit();
      return { success: true, message: this.status.lastSuccessMessage };
    } catch (err: any) {
      const cancelled = err?.name === 'NotFoundError';
      const msg = cancelled
        ? 'Pemilihan perangkat Bluetooth dibatalkan.'
        : err?.message || 'Gagal menyambungkan printer Bluetooth.';
      this.status.lastError = msg;
      this.status.isConnected = false;
      this.emit();
      return { success: false, message: msg };
    }
  }

  async connectUSB(): Promise<{ success: boolean; message: string }> {
    const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
    if (!nav?.usb) {
      const msg =
        'Browser ini tidak mendukung WebUSB. Gunakan Chrome/Edge di PC atau HP Android (via kabel OTG).';
      this.status.lastError = msg;
      this.emit();
      return { success: false, message: msg };
    }

    try {
      this.clearMessages();
      await this.disconnect();

      const device: WebUsbDevice = await nav.usb.requestDevice({
        filters: [{ classCode: 7 }, {}]
      });

      await device.open();
      const firstConfig = device.configurations[0];
      if (!device.configuration && firstConfig) {
        await device.selectConfiguration(firstConfig.configurationValue);
      }

      let claimedInterface: number | null = null;
      let outEndpoint: number | null = null;

      const interfaces = device.configuration?.interfaces || [];
      for (const iface of interfaces) {
        for (const alt of iface.alternates) {
          const ep = alt.endpoints.find((e) => e.direction === 'out');
          if (ep) {
            claimedInterface = iface.interfaceNumber;
            outEndpoint = ep.endpointNumber;
            break;
          }
        }
        if (claimedInterface !== null && outEndpoint !== null) break;
      }

      if (claimedInterface === null || outEndpoint === null) {
        await device.close();
        throw new Error('Port USB printer tidak memiliki endpoint output ESC/POS yang kompatibel.');
      }

      await device.claimInterface(claimedInterface);

      const deviceName =
        [device.manufacturerName, device.productName].filter(Boolean).join(' ') ||
        'Printer Thermal USB';
      this.usbDevice = device;
      this.usbEndpointNumber = outEndpoint;
      this.config.connectionType = 'USB';
      this.config.lastDeviceName = deviceName;
      this.saveConfig();

      this.status.isConnected = true;
      this.status.connectionType = 'USB';
      this.status.deviceName = deviceName;
      this.status.lastSuccessMessage = `Terhubung ke ${deviceName} (Kabel USB / OTG).`;
      this.emit();
      return { success: true, message: this.status.lastSuccessMessage };
    } catch (err: any) {
      const cancelled = err?.name === 'NotFoundError';
      const msg = cancelled
        ? 'Pemilihan perangkat USB dibatalkan.'
        : err?.message ||
          'Gagal menyambungkan printer USB. Pastikan driver WinUSB/OTG siap atau gunakan mode Browser Print.';
      this.status.lastError = msg;
      this.status.isConnected = false;
      this.emit();
      return { success: false, message: msg };
    }
  }

  async connectSerial(baudRate = this.config.baudRate): Promise<{ success: boolean; message: string }> {
    const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
    if (!nav?.serial) {
      const msg =
        'Browser ini tidak mendukung Web Serial API. Gunakan Google Chrome atau Microsoft Edge versi Desktop.';
      this.status.lastError = msg;
      this.emit();
      return { success: false, message: msg };
    }

    try {
      this.clearMessages();
      await this.disconnect();

      const port: WebSerialPort = await nav.serial.requestPort();
      await port.open({ baudRate });

      const info = port.getInfo?.();
      const deviceName = info?.usbVendorId
        ? `Printer Serial (VID:${info.usbVendorId.toString(16).toUpperCase()})`
        : `Printer Serial (${baudRate} bps)`;

      this.serialPort = port;
      this.config.connectionType = 'SERIAL';
      this.config.baudRate = baudRate;
      this.config.lastDeviceName = deviceName;
      this.saveConfig();

      this.status.isConnected = true;
      this.status.connectionType = 'SERIAL';
      this.status.deviceName = deviceName;
      this.status.lastSuccessMessage = `Terhubung ke ${deviceName}.`;
      this.emit();
      return { success: true, message: this.status.lastSuccessMessage };
    } catch (err: any) {
      const cancelled = err?.name === 'NotFoundError';
      const msg = cancelled
        ? 'Pemilihan port Serial dibatalkan.'
        : err?.message || 'Gagal membuka port Serial printer.';
      this.status.lastError = msg;
      this.status.isConnected = false;
      this.emit();
      return { success: false, message: msg };
    }
  }

  private async writeBytesToHardware(data: Uint8Array): Promise<void> {
    if (this.status.connectionType === 'BLUETOOTH' && this.bleChar) {
      const chunkSize = 20; // Safe cross-device BLE GATT MTU chunk
      for (let i = 0; i < data.length; i += chunkSize) {
        const chunk = data.slice(i, i + chunkSize);
        if (this.bleChar.properties.writeWithoutResponse && this.bleChar.writeValueWithoutResponse) {
          await this.bleChar.writeValueWithoutResponse(chunk);
        } else if (this.bleChar.writeValueWithResponse) {
          await this.bleChar.writeValueWithResponse(chunk);
        } else if (this.bleChar.writeValue) {
          await this.bleChar.writeValue(chunk);
        } else {
          throw new Error('Karakteristik Bluetooth tidak mendukung penulisan data.');
        }
        await new Promise((r) => setTimeout(r, 15));
      }
      return;
    }

    if (this.status.connectionType === 'USB' && this.usbDevice && this.usbEndpointNumber !== null) {
      const res = await this.usbDevice.transferOut(this.usbEndpointNumber, data.slice());
      if (res.status !== 'ok') {
        throw new Error(`USB transferOut gagal dengan status: ${res.status}`);
      }
      return;
    }

    if (this.status.connectionType === 'SERIAL' && this.serialPort?.writable) {
      const writer = this.serialPort.writable.getWriter();
      try {
        await writer.write(data);
      } finally {
        writer.releaseLock();
      }
      return;
    }

    throw new Error('Belum ada mesin printer hardware yang terhubung.');
  }

  buildOrderEscPos(
    order: Order,
    outlet: Outlet,
    tenant: Tenant,
    receiptSettings?: ReceiptSettings,
    logoRasterBytes?: Uint8Array | null
  ): Uint8Array {
    const cfg = receiptSettings || resolveReceiptSettings(outlet, tenant);
    const cols = this.config.paperWidth === '80mm' ? 48 : 32;
    const sep = '-'.repeat(cols);
    const dblSep = '='.repeat(cols);

    const title = (cfg.businessTitle || tenant.name).trim().toUpperCase();
    const address = (cfg.addressOverride || outlet.address || '').trim();
    const phone = (cfg.phoneOverride || outlet.phone || '').trim();

    const b = new EscPosBuilder().init();

    // Header Store
    b.align('CENTER');
    if (cfg.showLogoBadge) {
      if (logoRasterBytes && logoRasterBytes.length > 8) {
        b.rawBytes(logoRasterBytes).feed(1);
      } else {
        const badgeText =
          cfg.logoMonogram?.trim() ||
          title
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0] || '')
            .join('');
        if (badgeText) {
          b.bold(true).textLine(`[ ${badgeText.toUpperCase()} ]`).bold(false);
        }
      }
    }
    b.bold(true).size('DOUBLE').textLine(title).size('NORMAL');

    if (cfg.tagline?.trim()) {
      for (const tLine of wrapText(cfg.tagline.trim(), cols)) {
        b.textLine(tLine);
      }
    }

    if (cfg.showOutletInfo) {
      b.bold(true).textLine(`${outlet.name} (${outlet.code})`).bold(false);
      for (const line of wrapText(address, cols)) {
        b.textLine(line);
      }
      if (phone) {
        b.textLine(`Telp: ${phone}`);
      }
    } else {
      b.bold(false);
    }

    if (cfg.headerNote?.trim()) {
      for (const hLine of wrapText(cfg.headerNote.trim(), cols)) {
        b.textLine(hLine);
      }
    }

    b.rawLine(dblSep);

    // Order Metadata
    b.align('LEFT');
    b.rawLine(padColumns('No:', order.orderNumber, cols));
    b.rawLine(padColumns('Waktu:', formatDateTime(order.createdAt), cols));
    if (cfg.showCashierName) {
      b.rawLine(padColumns('Kasir:', order.employeeName, cols));
    }
    if (cfg.showOrderTypeAndTable) {
      const orderTypeLabel = `${order.orderType === 'DINE_IN' ? 'Dine In' : 'Take Away'}${
        order.tableNumber ? ` (Meja ${order.tableNumber})` : ''
      }`;
      b.rawLine(padColumns('Tipe:', orderTypeLabel, cols));
    }
    if (cfg.showCustomerName && order.customerName) {
      b.rawLine(padColumns('Pelanggan:', order.customerName, cols));
    }
    b.rawLine(sep);

    // Items
    for (const item of order.items) {
      const titleLine = `${item.quantity}x ${item.productName}`;
      const priceStr = formatIDR(item.itemTotal);
      b.bold(true).rawLine(padColumns(titleLine, priceStr, cols)).bold(false);
      if (cfg.showItemVariant && item.variant) {
        b.textLine(`  Varian: ${item.variant.name}`);
      }
      if (cfg.showItemModifiers) {
        for (const mod of item.selectedModifiers) {
          b.textLine(`  + ${mod.name} (${formatIDR(mod.price)})`);
        }
      }
      if (cfg.showItemNotes && item.notes) {
        for (const nLine of wrapText(`Note: ${item.notes}`, cols - 2)) {
          b.textLine(`  ${nLine}`);
        }
      }
    }
    b.rawLine(sep);

    // Summary
    b.rawLine(padColumns('Subtotal', formatIDR(order.subtotal), cols));
    if (order.discountAmount > 0) {
      b.rawLine(padColumns('Diskon', `-${formatIDR(order.discountAmount)}`, cols));
    }
    if (cfg.showTaxAndServiceBreakdown) {
      if (order.taxAmount > 0) {
        b.rawLine(padColumns(`Pajak (${outlet.taxPercentage}%)`, formatIDR(order.taxAmount), cols));
      }
      if (order.serviceChargeAmount > 0) {
        b.rawLine(padColumns('Service', formatIDR(order.serviceChargeAmount), cols));
      }
    }
    b.bold(true).rawLine(padColumns('TOTAL', formatIDR(order.totalAmount), cols)).bold(false);
    b.rawLine(dblSep);

    // Payment Info
    if (cfg.showPaymentDetails) {
      b.rawLine(padColumns('Metode:', order.paymentMethod, cols));
      if (order.paymentMethod === 'CASH' && order.cashGiven !== undefined) {
        b.rawLine(padColumns('Tunai:', formatIDR(order.cashGiven), cols));
        b.rawLine(padColumns('Kembali:', formatIDR(order.cashChange || 0), cols));
      }
      if (order.paymentReference) {
        b.rawLine(padColumns('Ref:', order.paymentReference, cols));
      }
      b.rawLine(sep);
    }

    // Footer
    b.align('CENTER');
    for (const fLine of wrapText(cfg.footerMessage || outlet.receiptFooterMessage, cols)) {
      b.textLine(fLine);
    }
    if (cfg.wifiInfo?.trim()) {
      for (const wLine of wrapText(`Wi-Fi: ${cfg.wifiInfo.trim()}`, cols)) {
        b.textLine(wLine);
      }
    }
    if (cfg.socialMedia?.trim()) {
      for (const sLine of wrapText(cfg.socialMedia.trim(), cols)) {
        b.textLine(sLine);
      }
    }
    if (cfg.showPoweredBy) {
      b.textLine('Powered by KHAEFLOW POS');
    }
    b.feed(3);

    if (this.config.openCashDrawer && order.paymentMethod === 'CASH') {
      b.openCashDrawer();
    }
    if (this.config.autoCut) {
      b.cut();
    }

    return b.build();
  }

  buildTestEscPos(
    outletName: string,
    receiptSettings?: ReceiptSettings,
    logoRasterBytes?: Uint8Array | null
  ): Uint8Array {
    const cols = this.config.paperWidth === '80mm' ? 48 : 32;
    const sep = '='.repeat(cols);
    const title = (receiptSettings?.businessTitle || 'KHAEFLOW POS').trim().toUpperCase();

    const b = new EscPosBuilder().init().align('CENTER');
    if (receiptSettings?.showLogoBadge && logoRasterBytes && logoRasterBytes.length > 8) {
      b.rawBytes(logoRasterBytes).feed(1);
    }
    b.bold(true)
      .size('DOUBLE')
      .textLine(title)
      .size('NORMAL')
      .textLine('UJI CETAK PRINTER THERMAL')
      .bold(false)
      .rawLine(sep)
      .align('LEFT')
      .rawLine(padColumns('Outlet:', outletName, cols))
      .rawLine(padColumns('Koneksi:', this.status.connectionType, cols))
      .rawLine(padColumns('Kertas:', this.config.paperWidth, cols))
      .rawLine(padColumns('Waktu:', formatDateTime(new Date().toISOString()), cols))
      .rawLine(sep)
      .align('CENTER');

    if (receiptSettings?.footerMessage) {
      for (const fLine of wrapText(receiptSettings.footerMessage, cols)) {
        b.textLine(fLine);
      }
    }
    b.textLine('Printer siap mencetak struk!').feed(3);

    if (this.config.autoCut) {
      b.cut();
    }
    return b.build();
  }

  private async waitForReceiptImagesReady(): Promise<void> {
    if (typeof document === 'undefined') return;
    const receiptEl = document.getElementById('thermal-receipt');
    if (!receiptEl) return;
    const imgs = Array.from(receiptEl.querySelectorAll('img'));
    await Promise.all(
      imgs.map(async (img) => {
        if (!img.complete) {
          await new Promise<void>((resolve) => {
            const done = () => resolve();
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
            setTimeout(done, 1500);
          });
        }
        if (typeof img.decode === 'function') {
          try {
            await img.decode();
          } catch {
            // Ignore decode error on already-rendered or broken external URLs
          }
        }
      })
    );
  }

  async printOrder(
    order: Order,
    outlet: Outlet,
    tenant: Tenant,
    forceSystemDialog = false,
    receiptSettings?: ReceiptSettings
  ): Promise<{ success: boolean; mode: 'HARDWARE' | 'SYSTEM'; message: string }> {
    if (forceSystemDialog || !this.status.isConnected || this.config.connectionType === 'SYSTEM') {
      await this.waitForReceiptImagesReady();
      window.print();
      return {
        success: true,
        mode: 'SYSTEM',
        message: 'Dialog cetak sistem browser dibuka.'
      };
    }

    try {
      this.status.isPrinting = true;
      this.status.lastError = null;
      this.emit();

      const cfg = receiptSettings || resolveReceiptSettings(outlet, tenant);
      const logoDisplay = resolveReceiptLogoDisplay(cfg);
      let logoRasterBytes: Uint8Array | null = null;
      if (logoDisplay.enabled && logoDisplay.imageUrl) {
        const sizeScale = logoDisplay.size === 'sm' ? 0.65 : logoDisplay.size === 'lg' ? 1 : 0.82;
        const baseMaxWidth = this.config.paperWidth === '80mm' ? 320 : 224;
        logoRasterBytes = await rasterizeLogoToEscPos(logoDisplay.imageUrl, {
          maxWidthPx: Math.round(baseMaxWidth * sizeScale),
          maxHeightPx: Math.round(140 * sizeScale)
        });
      }

      const bytes = this.buildOrderEscPos(order, outlet, tenant, cfg, logoRasterBytes);
      await this.writeBytesToHardware(bytes);

      this.status.isPrinting = false;
      this.status.lastSuccessMessage = `Struk ${order.orderNumber} berhasil dicetak ke ${
        this.status.deviceName || 'Printer Thermal'
      }.`;
      this.emit();
      return { success: true, mode: 'HARDWARE', message: this.status.lastSuccessMessage };
    } catch (err: any) {
      const msg: string = err?.message || 'Gagal mencetak ke printer hardware.';
      this.status.isPrinting = false;
      this.status.lastError = msg;
      this.emit();
      return { success: false, mode: 'HARDWARE', message: msg };
    }
  }

  async printTestPage(
    outletName = 'Outlet Pusat',
    receiptSettings?: ReceiptSettings
  ): Promise<{ success: boolean; message: string }> {
    if (!this.status.isConnected || this.config.connectionType === 'SYSTEM') {
      await this.waitForReceiptImagesReady();
      window.print();
      return {
        success: true,
        message: 'Dialog cetak sistem dibuka untuk test print.'
      };
    }

    try {
      this.status.isPrinting = true;
      this.status.lastError = null;
      this.emit();

      let logoRasterBytes: Uint8Array | null = null;
      if (receiptSettings) {
        const logoDisplay = resolveReceiptLogoDisplay(receiptSettings);
        if (logoDisplay.enabled && logoDisplay.imageUrl) {
          const baseMaxWidth = this.config.paperWidth === '80mm' ? 320 : 224;
          logoRasterBytes = await rasterizeLogoToEscPos(logoDisplay.imageUrl, {
            maxWidthPx: baseMaxWidth,
            maxHeightPx: 130
          });
        }
      }

      const bytes = this.buildTestEscPos(outletName, receiptSettings, logoRasterBytes);
      await this.writeBytesToHardware(bytes);

      this.status.isPrinting = false;
      this.status.lastSuccessMessage = `Test print berhasil dikirim ke ${
        this.status.deviceName || 'Printer Thermal'
      }!`;
      this.emit();
      return { success: true, message: this.status.lastSuccessMessage };
    } catch (err: any) {
      const msg: string = err?.message || 'Test print ke mesin printer gagal.';
      this.status.isPrinting = false;
      this.status.lastError = msg;
      this.emit();
      return { success: false, message: msg };
    }
  }

  async triggerCashDrawer(): Promise<{ success: boolean; message: string }> {
    if (!this.status.isConnected) {
      const msg = 'Sambungkan printer via Bluetooth/USB/Serial terlebih dahulu untuk membuka laci kasir.';
      this.status.lastError = msg;
      this.emit();
      return { success: false, message: msg };
    }
    try {
      const bytes = new EscPosBuilder().init().openCashDrawer().build();
      await this.writeBytesToHardware(bytes);
      this.status.lastSuccessMessage = 'Sinyal buka laci kasir (RJ11) berhasil dikirim.';
      this.emit();
      return { success: true, message: this.status.lastSuccessMessage };
    } catch (err: any) {
      const msg = err?.message || 'Gagal mengirim pulsa buka laci kasir.';
      this.status.lastError = msg;
      this.emit();
      return { success: false, message: msg };
    }
  }
}

export const printerService = new ThermalPrinterService();
