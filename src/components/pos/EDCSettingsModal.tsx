import React, { useEffect, useState } from 'react';
import {
  edcService,
  type EDCAcquirerPreset,
  type EDCConfig,
  type EDCConnectionMode
} from '../../services/edcService';
import { Button, Input, Modal, Select } from '../common';
import {
  Bluetooth,
  CheckCircle2,
  CreditCard,
  AlertCircle,
  PlugZap,
  Unplug,
  Usb,
  Wifi,
  Terminal
} from 'lucide-react';

interface EDCSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  outletName?: string;
}

const ACQUIRER_OPTIONS: Array<{ value: EDCAcquirerPreset; label: string }> = [
  { value: 'BCA', label: 'EDC BCA (ECR Serial / LAN / mPOS)' },
  { value: 'MANDIRI', label: 'EDC Bank Mandiri' },
  { value: 'BRI', label: 'EDC BRI (BRILink / Merchant)' },
  { value: 'BNI', label: 'EDC BNI' },
  { value: 'CIMB', label: 'EDC CIMB Niaga' },
  { value: 'PERMATA', label: 'EDC Bank Permata' },
  { value: 'PAX_GENERIC', label: 'PAX Terminal (A920 / S900 / D210)' },
  { value: 'INGENICO_GENERIC', label: 'Ingenico (Move/Desk/Lane)' },
  { value: 'VERIFONE_GENERIC', label: 'Verifone (VX / V240m)' },
  { value: 'LAINNYA', label: 'EDC Bank / Vendor Lainnya' }
];

const BAUD_RATES = [9600, 19200, 38400, 57600, 115200];

export const EDCSettingsModal: React.FC<EDCSettingsModalProps> = ({
  isOpen,
  onClose,
  outletName
}) => {
  const [config, setConfig] = useState<EDCConfig>(() => edcService.getConfig());
  const [status, setStatus] = useState(() => edcService.getStatus());
  const [isConnecting, setIsConnecting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setConfig(edcService.getConfig());
    setStatus(edcService.getStatus());
    setFeedback(null);
    const unsub = edcService.subscribe(() => {
      setStatus(edcService.getStatus());
    });
    return unsub;
  }, [isOpen]);

  const handleModeChange = (mode: EDCConnectionMode) => {
    setFeedback(null);
    const updated = edcService.updateConfig({ ...config, mode });
    setConfig(updated);
  };

  const handleSaveConfig = () => {
    const updated = edcService.updateConfig(config);
    setConfig(updated);
    setFeedback({
      type: 'success',
      text: 'Pengaturan terminal EDC berhasil disimpan untuk perangkat kasir ini.'
    });
  };

  const handleConnect = async () => {
    setFeedback(null);
    setIsConnecting(true);
    edcService.updateConfig(config);

    try {
      let result: { success: boolean; message: string };
      if (config.mode === 'WEB_SERIAL') {
        result = await edcService.connectSerial();
      } else if (config.mode === 'WEB_BLUETOOTH') {
        result = await edcService.connectBluetooth();
      } else if (config.mode === 'NETWORK_BRIDGE') {
        result = await edcService.testNetworkBridge();
      } else {
        result = {
          success: true,
          message: 'Mode Manual Standalone aktif. Kasir dapat memasukkan kode trace/approval dari mesin EDC fisik.'
        };
      }
      setFeedback({ type: result.success ? 'success' : 'error', text: result.message });
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    setFeedback(null);
    await edcService.disconnect();
    setFeedback({ type: 'success', text: 'Koneksi alat mesin EDC diputuskan.' });
  };

  const serialSupported = edcService.isWebSerialSupported();
  const bleSupported = edcService.isWebBluetoothSupported();

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Pengaturan & Koneksi Alat Mesin EDC"
      maxWidth="lg"
    >
      <div className="space-y-4">
        {/* Status Banner */}
        <div
          className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
            status.isConnected
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-canvas border-accent/40 text-ink'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                status.isConnected ? 'bg-emerald-600 text-white' : 'bg-panel text-accent-ink'
              }`}
            >
              <CreditCard className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-extrabold text-sm">
                  {status.isConnected ? 'Alat Mesin EDC Terhubung' : 'Alat EDC Belum Terhubung'}
                </span>
                {outletName && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-surface/80 border border-line text-muted">
                    {outletName}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted truncate mt-0.5">{status.deviceName}</p>
            </div>
          </div>

          {status.isConnected && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDisconnect}
              leftIcon={<Unplug className="w-3.5 h-3.5 text-red-600" />}
              className="shrink-0"
            >
              Putuskan
            </Button>
          )}
        </div>

        {/* Connection Mode Selector */}
        <div>
          <label className="block text-xs font-extrabold text-ink mb-2">
            Pilih Metode Koneksi Alat EDC
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleModeChange('WEB_SERIAL')}
              className={`p-3 rounded-xl border text-left transition cursor-pointer flex items-start gap-2.5 ${
                config.mode === 'WEB_SERIAL'
                  ? 'bg-panel text-on-panel border-accent shadow-xs'
                  : 'bg-surface text-ink border-line hover:bg-canvas'
              }`}
            >
              <Usb
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  config.mode === 'WEB_SERIAL' ? 'text-accent-ink' : 'text-brand'
                }`}
              />
              <div className="min-w-0">
                <div className="font-extrabold text-xs">USB / Serial ECR (Kabel)</div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    config.mode === 'WEB_SERIAL' ? 'text-on-panel/75' : 'text-muted'
                  }`}
                >
                  Langsung ke mesin EDC via USB/COM (Protokol ECR STX/ETX).
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleModeChange('WEB_BLUETOOTH')}
              className={`p-3 rounded-xl border text-left transition cursor-pointer flex items-start gap-2.5 ${
                config.mode === 'WEB_BLUETOOTH'
                  ? 'bg-panel text-on-panel border-accent shadow-xs'
                  : 'bg-surface text-ink border-line hover:bg-canvas'
              }`}
            >
              <Bluetooth
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  config.mode === 'WEB_BLUETOOTH' ? 'text-accent-ink' : 'text-brand'
                }`}
              />
              <div className="min-w-0">
                <div className="font-extrabold text-xs">Bluetooth mPOS / BLE</div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    config.mode === 'WEB_BLUETOOTH' ? 'text-on-panel/75' : 'text-muted'
                  }`}
                >
                  Pairing nirkabel langsung ke reader kartu Bluetooth (Chrome/Android).
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleModeChange('NETWORK_BRIDGE')}
              className={`p-3 rounded-xl border text-left transition cursor-pointer flex items-start gap-2.5 ${
                config.mode === 'NETWORK_BRIDGE'
                  ? 'bg-panel text-on-panel border-accent shadow-xs'
                  : 'bg-surface text-ink border-line hover:bg-canvas'
              }`}
            >
              <Wifi
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  config.mode === 'NETWORK_BRIDGE' ? 'text-accent-ink' : 'text-brand'
                }`}
              />
              <div className="min-w-0">
                <div className="font-extrabold text-xs">LAN / Wi-Fi Local ECR Bridge</div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    config.mode === 'NETWORK_BRIDGE' ? 'text-on-panel/75' : 'text-muted'
                  }`}
                >
                  Terhubung ke EDC IP/Wi-Fi melalui local ECR bridge di jaringan outlet.
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleModeChange('MANUAL')}
              className={`p-3 rounded-xl border text-left transition cursor-pointer flex items-start gap-2.5 ${
                config.mode === 'MANUAL'
                  ? 'bg-panel text-on-panel border-accent shadow-xs'
                  : 'bg-surface text-ink border-line hover:bg-canvas'
              }`}
            >
              <Terminal
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  config.mode === 'MANUAL' ? 'text-accent-ink' : 'text-brand'
                }`}
              />
              <div className="min-w-0">
                <div className="font-extrabold text-xs">Manual Standalone</div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    config.mode === 'MANUAL' ? 'text-on-panel/75' : 'text-muted'
                  }`}
                >
                  Mesin EDC berdiri sendiri; kasir input kode Approval/Trace manual.
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Acquirer & Terminal Identity */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <Select
            label="Bank / Vendor Mesin EDC"
            value={config.acquirer}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, acquirer: e.target.value as EDCAcquirerPreset }))
            }
          >
            {ACQUIRER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>

          <Input
            label="Terminal ID / TID (Opsional)"
            placeholder="Contoh: 10293847"
            value={config.terminalId}
            onChange={(e) => setConfig((prev) => ({ ...prev, terminalId: e.target.value }))}
            className="font-mono"
          />
        </div>

        {/* Mode-Specific Hardware Configuration */}
        {config.mode === 'WEB_SERIAL' && (
          <div className="p-3.5 rounded-2xl bg-canvas border border-line space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Baud Rate Serial USB / RS-232"
                value={String(config.baudRate)}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, baudRate: Number(e.target.value) || 9600 }))
                }
              >
                {BAUD_RATES.map((rate) => (
                  <option key={rate} value={rate}>
                    {rate} bps {rate === 9600 ? '(Default EDC BCA/Mandiri/BRI)' : ''}
                  </option>
                ))}
              </Select>

              <Input
                label="Timeout Respons (Detik)"
                type="number"
                min={10}
                max={180}
                value={String(config.timeoutSeconds)}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    timeoutSeconds: Math.min(180, Math.max(10, Number(e.target.value) || 60))
                  }))
                }
              />
            </div>
            {!serialSupported && (
              <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                Browser saat ini belum mendukung Web Serial API. Gunakan Google Chrome atau Microsoft Edge pada Desktop/Android untuk koneksi kabel USB langsung.
              </p>
            )}
          </div>
        )}

        {config.mode === 'WEB_BLUETOOTH' && (
          <div className="p-3.5 rounded-2xl bg-canvas border border-line space-y-2.5">
            <Input
              label="Timeout Respons Bluetooth (Detik)"
              type="number"
              min={10}
              max={180}
              value={String(config.timeoutSeconds)}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  timeoutSeconds: Math.min(180, Math.max(10, Number(e.target.value) || 60))
                }))
              }
            />
            <p className="text-[11px] text-muted leading-relaxed">
              Pastikan Bluetooth perangkat kasir aktif dan mesin mPOS/EDC sudah masuk ke mode pairing BLE ECR.
            </p>
            {!bleSupported && (
              <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                Browser ini tidak mendukung Web Bluetooth API. Gunakan Google Chrome (Desktop/Android) atau beralih ke mode LAN/Wi-Fi Bridge.
              </p>
            )}
          </div>
        )}

        {config.mode === 'NETWORK_BRIDGE' && (
          <div className="p-3.5 rounded-2xl bg-canvas border border-line space-y-3">
            <Input
              label="Alamat URL Local ECR Bridge"
              placeholder="Contoh: http://127.0.0.1:8787 atau http://192.168.1.50:8787"
              value={config.bridgeUrl}
              onChange={(e) => setConfig((prev) => ({ ...prev, bridgeUrl: e.target.value }))}
              className="font-mono"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Bridge API Key / Token (Opsional)"
                type="password"
                placeholder="Kosongkan jika tanpa token"
                value={config.bridgeApiKey}
                onChange={(e) => setConfig((prev) => ({ ...prev, bridgeApiKey: e.target.value }))}
              />
              <Input
                label="Timeout Respons (Detik)"
                type="number"
                min={10}
                max={180}
                value={String(config.timeoutSeconds)}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    timeoutSeconds: Math.min(180, Math.max(10, Number(e.target.value) || 60))
                  }))
                }
              />
            </div>
            <p className="text-[11px] text-muted leading-relaxed">
              Bridge lokal harus menyediakan endpoint <code className="font-mono font-bold">GET /health</code> dan{' '}
              <code className="font-mono font-bold">POST /sale</code> (mengaktifkan CORS untuk origin aplikasi kasir).
            </p>
          </div>
        )}

        {/* Feedback Alert */}
        {feedback && (
          <div
            className={`p-3 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-line">
          <Button type="button" variant="outline" onClick={onClose}>
            Tutup
          </Button>
          <Button type="button" variant="secondary" onClick={handleSaveConfig}>
            Simpan Pengaturan
          </Button>
          {config.mode !== 'MANUAL' && (
            <Button
              type="button"
              variant="primary"
              isLoading={isConnecting}
              onClick={handleConnect}
              leftIcon={<PlugZap className="w-4 h-4 text-accent-ink" />}
            >
              {config.mode === 'NETWORK_BRIDGE' ? 'Uji & Hubungkan Bridge' : 'Hubungkan Alat EDC'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
};
