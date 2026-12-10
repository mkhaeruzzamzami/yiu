import React, { useState } from 'react';
import { repo } from '../../services/store';
import type { LossIncident, IncidentType, LiabilityDecision } from '../../types';
import { formatIDR, formatDateTime } from '../../utils/formatters';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Select } from '../common/Select';
import { Badge } from '../common/Badge';
import { Modal } from '../common/Modal';
import { ExportMenu } from '../common/ExportMenu';
import {
  AlertOctagon,
  FileWarning,
  Plus,
  Scale,
  ShieldAlert,
  CheckCircle,
  Eye,
  Camera,
  Info,
  Clock,
  User as UserIcon,
  Package
} from 'lucide-react';

export const IncidentsTab: React.FC = () => {
  const currentUser = repo.getCurrentUser();
  const incidents = repo.getIncidents();
  const users = repo.getUsers();

  const [showReportModal, setShowReportModal] = useState(false);
  const [selectedIncident, setSelectedIncident] = useState<LossIncident | null>(null);

  // Report Form state
  const [itemName, setItemName] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [unit, setUnit] = useState('pcs');
  const [estimatedLoss, setEstimatedLoss] = useState(75000);
  const [type, setType] = useState<IncidentType>('BROKEN');
  const [chronology, setChronology] = useState('');
  const [involvedEmployee, setInvolvedEmployee] = useState('');

  // Resolution Form state (Owner only)
  const [decision, setDecision] = useState<LiabilityDecision>('BUSINESS_LOSS');
  const [liabilityPercent, setLiabilityPercent] = useState<number>(0);
  const [ownerNotes, setOwnerNotes] = useState('');

  const handleReportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    repo.reportIncident({
      itemName,
      quantity: Number(quantity),
      unit,
      estimatedLossValue: Number(estimatedLoss),
      type,
      chronology,
      involvedEmployeeName: involvedEmployee || undefined
    });
    setShowReportModal(false);
    setItemName('');
    setQuantity(1);
    setUnit('pcs');
    setEstimatedLoss(75000);
    setChronology('');
    setInvolvedEmployee('');
  };

  const handleResolveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIncident) return;
    repo.resolveIncident(selectedIncident.id, decision, Number(liabilityPercent), ownerNotes);
    setSelectedIncident(null);
  };

  const getTypeBadgeVariant = (incType: IncidentType) => {
    switch (incType) {
      case 'BROKEN':
      case 'DAMAGED':
        return 'warning';
      case 'LOST':
        return 'danger';
      case 'EXPIRED':
      case 'SPOILED':
        return 'neutral';
      default:
        return 'neutral';
    }
  };

  const getTypeLabel = (incType: IncidentType) => {
    switch (incType) {
      case 'BROKEN':
        return 'Pecah';
      case 'DAMAGED':
        return 'Rusak';
      case 'LOST':
        return 'Hilang';
      case 'EXPIRED':
        return 'Kedaluwarsa';
      case 'SPOILED':
        return 'Basi/Tumpah';
      default:
        return incType;
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-surface p-4 sm:p-5 rounded-2xl sm:rounded-3xl shadow-xs border border-line">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-black text-ink leading-snug">Manajemen Kehilangan & Kerusakan (Loss & Damage)</h2>
          <p className="text-xs text-brand mt-0.5">
            Catat dan tinjau insiden barang rusak, susut, atau hilang secara transparan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ExportMenu
            compact
            label="Export Berita Acara"
            options={() => ({
              filename: `laporan-insiden-kerusakan-${repo.getCurrentOutlet()?.code || 'outlet'}`,
              title: 'Berita Acara & Rekap Insiden Kehilangan / Kerusakan Barang',
              tenantName: repo.getCurrentTenant()?.name,
              outletName: repo.getCurrentOutlet()?.name,
              generatedBy: currentUser?.name,
              summaryItems: [
                { label: 'Total Kejadian', value: `${incidents.length} Insiden` },
                {
                  label: 'Total Estimasi Kerugian',
                  value: formatIDR(incidents.reduce((sum, i) => sum + i.estimatedLossValue, 0))
                }
              ],
              columns: [
                { header: 'Waktu Lapor', key: 'reportedAt', width: 1.3 },
                { header: 'Pelapor', key: 'reportedBy', width: 1.1 },
                { header: 'Barang & Jumlah', key: 'item', width: 1.5 },
                { header: 'Jenis', key: 'typeLabel', width: 0.9, align: 'center' },
                { header: 'Estimasi Nilai', key: 'lossFormatted', width: 1.2, align: 'right', isCurrency: true },
                { header: 'Status', key: 'status', width: 0.9, align: 'center' },
                { header: 'Keputusan Owner', key: 'decisionText', width: 1.6 },
                { header: 'Kronologi', key: 'chronology', width: 2 }
              ],
              rows: incidents.map((inc) => ({
                reportedAt: formatDateTime(inc.reportedAt),
                reportedBy: inc.reportedByEmployeeName,
                item: `${inc.quantity} ${inc.unit} ${inc.itemName}`,
                typeLabel: getTypeLabel(inc.type),
                lossFormatted: formatIDR(inc.estimatedLossValue),
                status: inc.status,
                decisionText: inc.liabilityDecision
                  ? inc.liabilityDecision === 'BUSINESS_LOSS'
                    ? 'Kerugian Usaha 100%'
                    : `${inc.liabilityDecision} (${inc.liabilityPercentage}%)`
                  : 'Menunggu Review Owner',
                chronology: inc.chronology
              }))
            })}
          />

          <Button
            variant="primary"
            size="md"
            leftIcon={<Plus className="w-4 h-4 text-accent-ink" />}
            onClick={() => setShowReportModal(true)}
            className="self-start sm:self-auto min-h-[44px]"
          >
            Laporkan Insiden
          </Button>
        </div>
      </div>

      {/* Concise Fair Notice Banner */}
      <div className="p-3.5 rounded-2xl bg-canvas border border-line text-xs text-brand flex items-center gap-2.5">
        <Scale className="w-4 h-4 text-brand shrink-0" />
        <span>
          <strong className="text-ink">Prinsip Akuntabilitas:</strong> Risiko operasional wajar tercatat sebagai Beban Usaha (OpEx). Pembebanan tanggung jawab staf wajib melalui verifikasi Owner.
        </span>
      </div>

      {/* Incidents Container */}
      <div className="bg-surface rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-xs border border-line">
        <div className="pb-3 border-b border-line mb-4 flex items-center justify-between gap-2">
          <h3 className="font-bold text-sm text-ink truncate">Daftar Insiden Terlaporkan</h3>
          <span className="text-xs text-muted shrink-0">Total {incidents.length} Kejadian</span>
        </div>

        {incidents.length === 0 ? (
          <div className="text-center py-12 text-muted text-xs bg-canvas rounded-2xl border border-dashed border-line">
            Tidak ada insiden barang rusak atau hilang yang tercatat. Operasional outlet berjalan prima!
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas text-brand font-bold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="p-3.5 rounded-l-xl">Waktu & Pelapor</th>
                    <th className="p-3.5">Nama Barang</th>
                    <th className="p-3.5">Jenis Insiden</th>
                    <th className="p-3.5">Estimasi Nilai</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5">Keputusan Owner</th>
                    <th className="p-3.5 rounded-r-xl text-right">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {incidents.map((inc) => (
                    <tr key={inc.id} className="hover:bg-canvas/40 transition">
                      <td className="p-3.5">
                        <div className="font-bold text-ink tabular-nums">{formatDateTime(inc.reportedAt)}</div>
                        <div className="text-[11px] text-muted">Oleh: {inc.reportedByEmployeeName}</div>
                      </td>
                      <td className="p-3.5 font-bold text-ink">
                        {inc.quantity} {inc.unit} {inc.itemName}
                      </td>
                      <td className="p-3.5">
                        <Badge variant={getTypeBadgeVariant(inc.type)} size="sm">
                          {getTypeLabel(inc.type)}
                        </Badge>
                      </td>
                      <td className="p-3.5 font-black text-danger-ink tabular-nums">
                        {formatIDR(inc.estimatedLossValue)}
                      </td>
                      <td className="p-3.5">
                        <Badge
                          variant={inc.status === 'RESOLVED' ? 'success' : 'info'}
                          size="sm"
                          dot={inc.status !== 'RESOLVED'}
                        >
                          {inc.status}
                        </Badge>
                      </td>
                      <td className="p-3.5 text-muted">
                        {inc.liabilityDecision ? (
                          <div className="text-[11px] font-semibold">
                            {inc.liabilityDecision === 'BUSINESS_LOSS'
                              ? 'Kerugian Usaha 100%'
                              : `${inc.liabilityDecision} (${inc.liabilityPercentage}%)`}
                          </div>
                        ) : (
                          <span className="text-muted italic">Menunggu Review Owner</span>
                        )}
                      </td>
                      <td className="p-3.5 text-right">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setSelectedIncident(inc);
                            setDecision(inc.liabilityDecision || 'BUSINESS_LOSS');
                            setLiabilityPercent(inc.liabilityPercentage || 0);
                            setOwnerNotes(inc.ownerResolutionNotes || '');
                          }}
                          className="min-h-[36px]"
                        >
                          Periksa
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards (< 768px) */}
            <div className="md:hidden space-y-3">
              {incidents.map((inc) => (
                <div
                  key={inc.id}
                  className="p-3.5 sm:p-4 rounded-2xl bg-canvas/60 border border-line/80 space-y-3 text-xs min-w-0 overflow-hidden"
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-sm text-ink break-words">
                        {inc.quantity} {inc.unit} {inc.itemName}
                      </div>
                      <div className="text-[11px] text-muted tabular-nums truncate">
                        {formatDateTime(inc.reportedAt)} • Oleh: {inc.reportedByEmployeeName}
                      </div>
                    </div>
                    <div className="shrink-0">
                      <Badge variant={getTypeBadgeVariant(inc.type)} size="sm">
                        {getTypeLabel(inc.type)}
                      </Badge>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-muted pt-2 border-t border-line/60">
                    <div className="min-w-0">
                      <span className="text-[11px] text-muted block">Estimasi Nilai</span>
                      <span className="font-black text-sm text-danger-ink tabular-nums break-words block">
                        {formatIDR(inc.estimatedLossValue)}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-muted block">Status Review</span>
                      <Badge
                        variant={inc.status === 'RESOLVED' ? 'success' : 'info'}
                        size="sm"
                        dot={inc.status !== 'RESOLVED'}
                      >
                        {inc.status}
                      </Badge>
                    </div>
                  </div>

                  {inc.involvedEmployeeName && (
                    <div className="pt-2 border-t border-line/60 text-muted truncate">
                      <span className="text-[11px] text-muted">Staf Terkait: </span>
                      <span className="font-semibold text-ink">{inc.involvedEmployeeName}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-line/60 gap-2 min-w-0">
                    <span className="text-[11px] text-muted truncate min-w-0">
                      {inc.liabilityDecision ? (
                        inc.liabilityDecision === 'BUSINESS_LOSS'
                          ? 'Kerugian Usaha 100%'
                          : `${inc.liabilityDecision} (${inc.liabilityPercentage}%)`
                      ) : (
                        'Menunggu Review Owner'
                      )}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setSelectedIncident(inc);
                        setDecision(inc.liabilityDecision || 'BUSINESS_LOSS');
                        setLiabilityPercent(inc.liabilityPercentage || 0);
                        setOwnerNotes(inc.ownerResolutionNotes || '');
                      }}
                      className="min-h-[44px] px-4 shrink-0"
                    >
                      Periksa
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Modal: Report Incident */}
      <Modal
        isOpen={showReportModal}
        onClose={() => setShowReportModal(false)}
        title="Formulir Pelaporan Barang Rusak / Hilang"
        subtitle="Pencatatan insiden operasional secara transparan"
        maxWidth="md"
      >
        <form onSubmit={handleReportSubmit} className="space-y-4">
          <Input
            label="Nama Barang / Peralatan"
            required
            placeholder="Misal: Server Coffee Cup V60 / Biji Kopi Tumpah"
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Jumlah"
              type="number"
              min="1"
              required
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
            />
            <Input
              label="Satuan"
              required
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            />
            <Select
              label="Tipe Insiden"
              value={type}
              onChange={(e) => setType(e.target.value as any)}
            >
              <option value="BROKEN">Pecah</option>
              <option value="DAMAGED">Rusak</option>
              <option value="EXPIRED">Kedaluwarsa</option>
              <option value="SPOILED">Basi / Tumpah</option>
              <option value="LOST">Hilang</option>
            </Select>
          </div>

          <Input
            label="Estimasi Nilai Kerugian (Rp)"
            type="number"
            min="0"
            required
            value={estimatedLoss}
            onChange={(e) => setEstimatedLoss(Number(e.target.value))}
          />

          <Select
            label="Staf Terkait (Jika Ada)"
            value={involvedEmployee}
            onChange={(e) => setInvolvedEmployee(e.target.value)}
          >
            <option value="">-- Tidak Ada / Insiden Umum --</option>
            {users.map((u) => (
              <option key={u.id} value={u.name}>
                {u.name} ({u.role})
              </option>
            ))}
          </Select>

          <div>
            <label className="block text-xs font-bold text-ink mb-1.5">Kronologi Kejadian</label>
            <textarea
              rows={3}
              required
              placeholder="Ceritakan dengan jelas bagaimana kejadian berlangsung..."
              value={chronology}
              onChange={(e) => setChronology(e.target.value)}
              className="w-full bg-canvas text-ink text-xs sm:text-sm font-medium rounded-xl border border-line/90 p-3 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent placeholder:text-muted"
            />
          </div>

          <div className="flex gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowReportModal(false)}
              className="flex-1 min-h-[44px]"
            >
              Batal
            </Button>
            <Button
              type="submit"
              variant="primary"
              className="flex-1 min-h-[44px]"
            >
              Kirim Laporan
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Incident Review & Owner Decision */}
      <Modal
        isOpen={!!selectedIncident}
        onClose={() => setSelectedIncident(null)}
        title="Pemeriksaan & Keputusan Insiden"
        subtitle={
          selectedIncident
            ? `${selectedIncident.itemName} • Dilaporkan ${formatDateTime(selectedIncident.reportedAt)}`
            : undefined
        }
        maxWidth="md"
      >
        {selectedIncident && (
          <div className="space-y-4">
            <div className="space-y-2 text-xs bg-canvas p-3.5 rounded-2xl border border-line">
              <div className="flex justify-between font-bold text-ink">
                <span>Barang:</span>
                <span>
                  {selectedIncident.quantity} {selectedIncident.unit} {selectedIncident.itemName}
                </span>
              </div>
              <div className="flex justify-between text-muted">
                <span>Nilai Kerugian:</span>
                <span className="font-bold text-danger-ink tabular-nums">
                  {formatIDR(selectedIncident.estimatedLossValue)}
                </span>
              </div>
              <div className="flex justify-between text-muted">
                <span>Pelapor:</span>
                <span className="font-semibold text-ink">{selectedIncident.reportedByEmployeeName}</span>
              </div>
              {selectedIncident.involvedEmployeeName && (
                <div className="flex justify-between text-muted">
                  <span>Staf Terkait:</span>
                  <span className="font-bold text-ink">{selectedIncident.involvedEmployeeName}</span>
                </div>
              )}
              <div className="pt-2 border-t border-line">
                <span className="font-bold text-ink block mb-0.5">Kronologi:</span>
                <p className="text-muted italic">"{selectedIncident.chronology}"</p>
              </div>
            </div>

            {currentUser?.role === 'OWNER' ? (
              <form onSubmit={handleResolveSubmit} className="space-y-4">
                <Select
                  label="Keputusan Owner"
                  value={decision}
                  onChange={(e) => setDecision(e.target.value as any)}
                >
                  <option value="BUSINESS_LOSS">Kerugian Usaha Murni (Beban Bisnis 100%)</option>
                  <option value="SHARED_RESPONSIBILITY">Tanggung Jawab Bersama (Subsidi Usaha + Kontribusi Staf)</option>
                  <option value="INDIVIDUAL_RESPONSIBILITY">Tanggung Jawab Individu (Kelalaian Berat Terbukti)</option>
                </Select>

                {decision !== 'BUSINESS_LOSS' && (
                  <div>
                    <Input
                      label="Persentase Beban Staf (% Dari Nilai)"
                      type="number"
                      min="1"
                      max="100"
                      value={liabilityPercent}
                      onChange={(e) => setLiabilityPercent(Number(e.target.value))}
                      helperText={`Estimasi beban staf: ${formatIDR(
                        (selectedIncident.estimatedLossValue * liabilityPercent) / 100
                      )} (Tidak boleh melebihi batas legal).`}
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-ink mb-1.5">Catatan Kebijakan Owner</label>
                  <textarea
                    rows={2}
                    required
                    placeholder="Alasan keputusan, kesepakatan tertulis, atau langkah pencegahan SOP..."
                    value={ownerNotes}
                    onChange={(e) => setOwnerNotes(e.target.value)}
                    className="w-full bg-canvas text-ink text-xs sm:text-sm font-medium rounded-xl border border-line/90 p-3 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent placeholder:text-muted"
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setSelectedIncident(null)}
                    className="flex-1 min-h-[44px]"
                  >
                    Batal
                  </Button>
                  <Button
                    type="submit"
                    variant="success"
                    className="flex-1 min-h-[44px]"
                  >
                    Simpan Keputusan
                  </Button>
                </div>
              </form>
            ) : (
              <div className="text-center pt-2 space-y-3">
                <p className="text-xs text-muted">Hanya Owner yang dapat memberikan keputusan insiden.</p>
                <Button
                  variant="outline"
                  onClick={() => setSelectedIncident(null)}
                  className="w-full min-h-[44px]"
                >
                  Tutup
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
