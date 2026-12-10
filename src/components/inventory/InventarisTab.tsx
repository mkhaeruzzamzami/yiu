import React, { useMemo, useState } from 'react';
import { repo } from '../../services/store';
import type {
  AssetCategory,
  AssetCondition,
  AssetMovementType,
  InventoryAsset
} from '../../types';
import { formatIDR, formatDateTime } from '../../utils/formatters';
import { Button, Input, Select, Badge, Modal, EmptyState, ExportMenu } from '../common';
import {
  Boxes,
  History,
  Plus,
  Search,
  X,
  Wrench,
  AlertTriangle,
  CheckCircle2,
  ArrowDownLeft,
  ArrowUpRight,
  DollarSign,
  Edit3
} from 'lucide-react';

const CONDITION_LABEL: Record<AssetCondition, string> = {
  BAIK: 'Baik',
  PERLU_SERVIS: 'Perlu Servis',
  RUSAK: 'Rusak',
  HILANG: 'Hilang'
};

const MOVEMENT_LABEL: Record<AssetMovementType, string> = {
  MASUK: 'Barang Masuk',
  KELUAR: 'Barang Keluar',
  RUSAK: 'Rusak / Servis',
  HILANG: 'Hilang',
  PENYESUAIAN: 'Perbaikan / Penyesuaian'
};

export const InventarisTab: React.FC = () => {
  const currentUser = repo.getCurrentUser();
  const currentOutlet = repo.getCurrentOutlet();
  const assets = repo.getInventoryAssets(currentOutlet?.id);
  const movements = repo.getInventoryAssetMovements(currentOutlet?.id);

  const isOwnerOrAdmin = currentUser?.role === 'OWNER' || currentUser?.role === 'ADMIN';

  const [activeSubTab, setActiveSubTab] = useState<'ASSETS' | 'MOVEMENTS'>('ASSETS');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | AssetCategory>('ALL');
  const [conditionFilter, setConditionFilter] = useState<'ALL' | AssetCondition>('ALL');
  const [movementTypeFilter, setMovementTypeFilter] = useState<'ALL' | AssetMovementType>('ALL');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Modal: Add New Asset
  const [showAddAssetModal, setShowAddAssetModal] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<AssetCategory>('');
  const [newUnit, setNewUnit] = useState('unit');
  const [newQuantity, setNewQuantity] = useState('1');
  const [newCondition, setNewCondition] = useState<AssetCondition>('BAIK');
  const [newUnitValue, setNewUnitValue] = useState('0');
  const [newLocation, setNewLocation] = useState('');
  const [newNotes, setNewNotes] = useState('');

  // Modal: Record Asset Movement (Masuk / Keluar / Rusak / Hilang / Perbaikan)
  const [movementTarget, setMovementTarget] = useState<InventoryAsset | null>(null);
  const [mvtType, setMvtType] = useState<AssetMovementType>('MASUK');
  const [mvtQty, setMvtQty] = useState('1');
  const [mvtConditionAfter, setMvtConditionAfter] = useState<AssetCondition>('BAIK');
  const [mvtReason, setMvtReason] = useState('');
  const [mvtError, setMvtError] = useState<string | null>(null);

  // Modal: Edit Asset Details & Condition Breakdown
  const [editTarget, setEditTarget] = useState<InventoryAsset | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState<AssetCategory>('');
  const [editUnit, setEditUnit] = useState('unit');
  const [editUnitValue, setEditUnitValue] = useState('0');
  const [editLocation, setEditLocation] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editGoodQty, setEditGoodQty] = useState('0');
  const [editServiceQty, setEditServiceQty] = useState('0');
  const [editDamagedQty, setEditDamagedQty] = useState('0');
  const [editLostQty, setEditLostQty] = useState('0');

  const availableAssetCategories = useMemo(() => {
    const merged: string[] = [];
    const seen = new Set<string>();
    for (const a of assets) {
      const cat = typeof a.category === 'string' ? a.category.trim() : '';
      if (cat && !seen.has(cat.toLowerCase())) {
        seen.add(cat.toLowerCase());
        merged.push(cat);
      }
    }
    return merged;
  }, [assets]);

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      const matchSearch =
        !q ||
        a.name.toLowerCase().includes(q) ||
        a.assetCode.toLowerCase().includes(q) ||
        (a.location || '').toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q);
      const matchCat = categoryFilter === 'ALL' || a.category === categoryFilter;
      const matchCond =
        conditionFilter === 'ALL' ||
        a.condition === conditionFilter ||
        (conditionFilter === 'BAIK' && a.goodQuantity > 0) ||
        (conditionFilter === 'PERLU_SERVIS' && a.serviceNeededQuantity > 0) ||
        (conditionFilter === 'RUSAK' && a.damagedQuantity > 0) ||
        (conditionFilter === 'HILANG' && a.lostQuantity > 0);
      return matchSearch && matchCat && matchCond;
    });
  }, [assets, search, categoryFilter, conditionFilter]);

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return movements.filter((m) => {
      const matchType = movementTypeFilter === 'ALL' || m.type === movementTypeFilter;
      const matchSearch =
        !q ||
        m.assetName.toLowerCase().includes(q) ||
        m.assetCode.toLowerCase().includes(q) ||
        m.reason.toLowerCase().includes(q) ||
        m.performedBy.toLowerCase().includes(q);
      return matchType && matchSearch;
    });
  }, [movements, search, movementTypeFilter]);

  // Analytics KPIs
  const totalActiveUnits = assets.reduce((sum, a) => sum + a.quantity, 0);
  const totalGoodUnits = assets.reduce((sum, a) => sum + a.goodQuantity, 0);
  const totalServiceUnits = assets.reduce((sum, a) => sum + a.serviceNeededQuantity, 0);
  const totalDamagedAndLostUnits = assets.reduce(
    (sum, a) => sum + a.damagedQuantity + a.lostQuantity,
    0
  );
  const totalValuation = assets.reduce((sum, a) => sum + a.quantity * a.unitValue, 0);

  const openMovementModal = (asset: InventoryAsset, initialType: AssetMovementType) => {
    setMovementTarget(asset);
    setMvtType(initialType);
    setMvtQty('1');
    setMvtConditionAfter(
      initialType === 'RUSAK'
        ? 'RUSAK'
        : initialType === 'HILANG'
        ? 'HILANG'
        : initialType === 'PENYESUAIAN'
        ? 'BAIK'
        : 'BAIK'
    );
    setMvtReason('');
    setMvtError(null);
  };

  const openEditModal = (asset: InventoryAsset) => {
    setEditTarget(asset);
    setEditCode(asset.assetCode);
    setEditName(asset.name);
    setEditCategory(asset.category);
    setEditUnit(asset.unit);
    setEditUnitValue(String(asset.unitValue));
    setEditLocation(asset.location || '');
    setEditNotes(asset.notes || '');
    setEditGoodQty(String(asset.goodQuantity));
    setEditServiceQty(String(asset.serviceNeededQuantity));
    setEditDamagedQty(String(asset.damagedQuantity));
    setEditLostQty(String(asset.lostQuantity));
  };

  const handleAddAssetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    const cleanCategory = newCategory.trim();
    if (!cleanCategory) {
      setErrorBanner('Kategori aset wajib diisi. Ketik kategori sendiri atau pilih salah satu saran kategori.');
      return;
    }
    try {
      repo.addInventoryAsset({
        outletId: currentOutlet?.id,
        assetCode: newCode.trim() || undefined,
        name: newName.trim(),
        category: cleanCategory,
        unit: newUnit.trim() || 'unit',
        quantity: Math.max(0, Number(newQuantity) || 0),
        condition: newCondition,
        unitValue: Math.max(0, Number(newUnitValue) || 0),
        location: newLocation.trim() || undefined,
        notes: newNotes.trim() || undefined
      });
      setShowAddAssetModal(false);
      setNewCode('');
      setNewName('');
      setNewCategory('');
      setNewUnit('unit');
      setNewQuantity('1');
      setNewCondition('BAIK');
      setNewUnitValue('0');
      setNewLocation('');
      setNewNotes('');
    } catch (err: any) {
      setErrorBanner(err?.message || 'Gagal menambah aset inventaris.');
    }
  };

  const handleMovementSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!movementTarget) return;
    setMvtError(null);
    try {
      repo.recordAssetMovement({
        assetId: movementTarget.id,
        type: mvtType,
        quantity: Number(mvtQty) || 0,
        conditionAfter: mvtConditionAfter,
        reason: mvtReason.trim() || `${MOVEMENT_LABEL[mvtType]} aset ${movementTarget.name}`
      });
      setMovementTarget(null);
    } catch (err: any) {
      setMvtError(err?.message || 'Gagal mencatat pergerakan aset.');
    }
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setErrorBanner(null);
    const cleanEditCategory = editCategory.trim();
    if (!cleanEditCategory) {
      setErrorBanner('Kategori aset tidak boleh kosong.');
      return;
    }
    try {
      repo.updateInventoryAsset(editTarget.id, {
        assetCode: editCode.trim() || editTarget.assetCode,
        name: editName.trim() || editTarget.name,
        category: cleanEditCategory,
        unit: editUnit.trim() || 'unit',
        unitValue: Math.max(0, Number(editUnitValue) || 0),
        location: editLocation.trim() || undefined,
        notes: editNotes.trim() || undefined,
        goodQuantity: Math.max(0, Number(editGoodQty) || 0),
        serviceNeededQuantity: Math.max(0, Number(editServiceQty) || 0),
        damagedQuantity: Math.max(0, Number(editDamagedQty) || 0),
        lostQuantity: Math.max(0, Number(editLostQty) || 0)
      });
      setEditTarget(null);
    } catch (err: any) {
      setErrorBanner(err?.message || 'Gagal memperbarui aset inventaris.');
    }
  };

  const renderConditionBadge = (condition: AssetCondition) => {
    if (condition === 'BAIK') {
      return <Badge variant="success" size="sm">Baik</Badge>;
    }
    if (condition === 'PERLU_SERVIS') {
      return <Badge variant="warning" size="sm">Perlu Servis</Badge>;
    }
    if (condition === 'RUSAK') {
      return <Badge variant="danger" size="sm">Rusak</Badge>;
    }
    return <Badge variant="primary" size="sm">Hilang</Badge>;
  };

  const renderMovementBadge = (type: AssetMovementType) => {
    if (type === 'MASUK') return <Badge variant="success" size="sm">Masuk</Badge>;
    if (type === 'KELUAR') return <Badge variant="info" size="sm">Keluar</Badge>;
    if (type === 'RUSAK') return <Badge variant="warning" size="sm">Rusak</Badge>;
    if (type === 'HILANG') return <Badge variant="danger" size="sm">Hilang</Badge>;
    return <Badge variant="neutral" size="sm">Penyesuaian</Badge>;
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 bg-surface p-4 sm:p-5 rounded-2xl sm:rounded-3xl shadow-xs border border-line/80">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-ink">
            Inventaris Aset & Perlengkapan Operasional Bisnis
          </h2>
          <p className="text-xs text-brand mt-0.5 leading-relaxed max-w-2xl">
            Pantau kondisi, jumlah unit, dan mutasi perlengkapan operasional outlet.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Sub-tab Segmented Control */}
          <div className="flex p-1 bg-canvas rounded-2xl border border-line/80 text-xs font-bold overflow-x-auto scrollbar-none">
            <button
              type="button"
              onClick={() => setActiveSubTab('ASSETS')}
              className={`px-3 sm:px-3.5 py-1.5 rounded-xl transition cursor-pointer min-h-[36px] whitespace-nowrap ${
                activeSubTab === 'ASSETS'
                  ? 'bg-panel text-on-panel shadow-xs'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Daftar Aset ({assets.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('MOVEMENTS')}
              className={`px-3 sm:px-3.5 py-1.5 rounded-xl transition cursor-pointer min-h-[36px] whitespace-nowrap ${
                activeSubTab === 'MOVEMENTS'
                  ? 'bg-panel text-on-panel shadow-xs'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Riwayat Aset ({movements.length})
            </button>
          </div>

          {/* Multi-Format Export (PDF, Excel, CSV, JSON) */}
          <ExportMenu
            compact
            label={activeSubTab === 'ASSETS' ? 'Export Inventaris' : 'Export Riwayat Aset'}
            options={() => {
              const tenantName = repo.getCurrentTenant()?.name;
              if (activeSubTab === 'ASSETS') {
                return {
                  filename: `inventaris-aset-${currentOutlet?.code || 'outlet'}`,
                  title: 'Daftar Inventaris Aset & Perlengkapan Operasional Bisnis',
                  subtitle: 'Rekap kondisi barang (Baik / Servis / Rusak / Hilang) & valuasi aset',
                  tenantName,
                  outletName: currentOutlet?.name,
                  generatedBy: currentUser?.name,
                  summaryItems: [
                    { label: 'Total Jenis Aset', value: `${assets.length} Jenis` },
                    { label: 'Total Unit Aktif', value: `${totalActiveUnits} Unit` },
                    { label: 'Rusak & Hilang', value: `${totalDamagedAndLostUnits} Unit` },
                    { label: 'Total Valuasi Aset', value: formatIDR(totalValuation) }
                  ],
                  columns: [
                    { header: 'Kode', key: 'assetCode', width: 0.9 },
                    { header: 'Nama Aset / Perlengkapan', key: 'name', width: 1.8 },
                    { header: 'Kategori', key: 'category', width: 1.2 },
                    { header: 'Lokasi', key: 'location', width: 1 },
                    { header: 'Aktif', key: 'activeText', width: 0.8, align: 'right' },
                    { header: 'Baik', key: 'goodQty', width: 0.6, align: 'center' },
                    { header: 'Servis', key: 'serviceQty', width: 0.6, align: 'center' },
                    { header: 'Rusak', key: 'damagedQty', width: 0.6, align: 'center' },
                    { header: 'Hilang', key: 'lostQty', width: 0.6, align: 'center' },
                    { header: 'Kondisi Utama', key: 'conditionLabel', width: 0.9, align: 'center' },
                    { header: 'Total Nilai', key: 'totalValue', width: 1.2, align: 'right', isCurrency: true }
                  ],
                  rows: filteredAssets.map((a) => ({
                    assetCode: a.assetCode,
                    name: a.name,
                    category: a.category,
                    location: a.location || '-',
                    activeText: `${a.quantity} ${a.unit}`,
                    goodQty: String(a.goodQuantity),
                    serviceQty: String(a.serviceNeededQuantity),
                    damagedQty: String(a.damagedQuantity),
                    lostQty: String(a.lostQuantity),
                    conditionLabel: CONDITION_LABEL[a.condition],
                    totalValue: formatIDR(a.quantity * a.unitValue)
                  }))
                };
              }
              return {
                filename: `riwayat-aset-inventaris-${currentOutlet?.code || 'outlet'}`,
                title: 'Riwayat Pergerakan Aset Inventaris (Masuk / Keluar / Rusak / Hilang)',
                tenantName,
                outletName: currentOutlet?.name,
                generatedBy: currentUser?.name,
                summaryItems: [
                  { label: 'Total Catatan Pergerakan', value: `${filteredMovements.length} Transaksi` }
                ],
                columns: [
                  { header: 'Waktu', key: 'timestamp', width: 1.3 },
                  { header: 'Kode', key: 'assetCode', width: 0.8 },
                  { header: 'Nama Aset', key: 'assetName', width: 1.5 },
                  { header: 'Tipe', key: 'typeLabel', width: 1 },
                  { header: 'Jumlah', key: 'qty', width: 0.7, align: 'center' },
                  { header: 'Stok Sebelum -> Sesudah', key: 'stockDelta', width: 1.1, align: 'center' },
                  { header: 'Kondisi Akhir', key: 'conditionAfter', width: 1 },
                  { header: 'Petugas', key: 'performedBy', width: 1.1 },
                  { header: 'Keterangan', key: 'reason', width: 1.8 }
                ],
                rows: filteredMovements.map((m) => ({
                  timestamp: formatDateTime(m.timestamp),
                  assetCode: m.assetCode,
                  assetName: m.assetName,
                  typeLabel: MOVEMENT_LABEL[m.type],
                  qty: String(m.quantity),
                  stockDelta: `${m.previousQuantity} -> ${m.resultingQuantity}`,
                  conditionAfter: CONDITION_LABEL[m.conditionAfter] || m.conditionAfter,
                  performedBy: m.performedBy,
                  reason: m.reason || '-'
                }))
              };
            }}
          />

          {isOwnerOrAdmin && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => setShowAddAssetModal(true)}
              leftIcon={<Plus className="w-3.5 h-3.5 text-accent-ink" />}
            >
              Tambah Aset / Perlengkapan
            </Button>
          )}
        </div>
      </div>

      {errorBanner && (
        <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-red-700 hover:text-red-900 font-bold cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        <div className="p-3.5 sm:p-4 rounded-2xl bg-surface border border-line/80 shadow-xs flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-[10px] sm:text-[11px] font-bold text-muted uppercase tracking-wider leading-tight line-clamp-2">
              Total Aset Aktif
            </span>
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-canvas border border-line/80 text-brand flex items-center justify-center shrink-0">
              <Boxes className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-base sm:text-xl xl:text-2xl font-black text-ink tabular-nums leading-tight break-words">
              {totalActiveUnits.toLocaleString('id-ID')} Unit
            </div>
            <div className="text-[11px] text-muted mt-0.5 tabular-nums truncate">
              {assets.length} jenis perlengkapan
            </div>
          </div>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-surface border border-line/80 shadow-xs flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-[10px] sm:text-[11px] font-bold text-muted uppercase tracking-wider leading-tight line-clamp-2">
              Kondisi Baik / Servis
            </span>
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-ok/10 text-ok-ink flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-base sm:text-xl xl:text-2xl font-black text-ok-ink tabular-nums leading-tight break-words">
              {totalGoodUnits.toLocaleString('id-ID')} Baik
            </div>
            <div className="text-[11px] text-amber-700 font-semibold mt-0.5 tabular-nums truncate">
              {totalServiceUnits} unit perlu servis
            </div>
          </div>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-surface border border-line/80 shadow-xs flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-[10px] sm:text-[11px] font-bold text-muted uppercase tracking-wider leading-tight line-clamp-2">
              Unit Rusak & Hilang
            </span>
            <div
              className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center shrink-0 ${
                totalDamagedAndLostUnits > 0
                  ? 'bg-danger/10 text-danger-ink'
                  : 'bg-canvas text-muted'
              }`}
            >
              <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div className="min-w-0">
            <div
              className={`text-base sm:text-xl xl:text-2xl font-black tabular-nums leading-tight break-words ${
                totalDamagedAndLostUnits > 0 ? 'text-danger-ink' : 'text-ok-ink'
              }`}
            >
              {totalDamagedAndLostUnits} Unit
            </div>
            <div className="text-[11px] text-muted mt-0.5 truncate">Terpantau di log audit</div>
          </div>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-surface border border-line/80 shadow-xs flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-[10px] sm:text-[11px] font-bold text-muted uppercase tracking-wider leading-tight line-clamp-2">
              Valuasi Aset Outlet
            </span>
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-accent/15 text-ink flex items-center justify-center shrink-0">
              <DollarSign className="w-4 h-4 sm:w-5 sm:h-5 text-accent-ink" />
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-base sm:text-xl xl:text-2xl font-black text-brand tabular-nums leading-tight break-words">
              {formatIDR(totalValuation)}
            </div>
            <div className="text-[11px] text-muted mt-0.5 truncate">Nilai aset aktif</div>
          </div>
        </div>
      </div>

      {/* SUB-TAB 1: DAFTAR ASET & KONDISI */}
      {activeSubTab === 'ASSETS' && (
        <div className="bg-surface rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-xs border border-line/80 space-y-4">
          {/* Search & Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-line">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="flex items-center gap-2 max-w-xs w-full bg-canvas px-3.5 py-2 rounded-xl border border-line/90 focus-within:ring-2 focus-within:ring-accent min-h-[40px]">
                <Search className="w-4 h-4 text-muted shrink-0" />
                <input
                  type="text"
                  placeholder="Cari mesin espresso, grinder, kursi, lokasi..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full bg-transparent text-xs font-medium text-ink focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="p-1 text-muted hover:text-muted cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as any)}
                className="px-3 py-2 rounded-xl border border-line bg-canvas text-xs font-bold text-ink min-h-[40px] focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <option value="ALL">Semua Kategori</option>
                {availableAssetCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                value={conditionFilter}
                onChange={(e) => setConditionFilter(e.target.value as any)}
                className="px-3 py-2 rounded-xl border border-line bg-canvas text-xs font-bold text-ink min-h-[40px] focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <option value="ALL">Semua Kondisi</option>
                <option value="BAIK">Kondisi Baik</option>
                <option value="PERLU_SERVIS">Perlu Servis</option>
                <option value="RUSAK">Rusak</option>
                <option value="HILANG">Hilang</option>
              </select>
            </div>

            <div className="text-xs text-muted font-medium shrink-0">
              Menampilkan <span className="font-bold text-ink">{filteredAssets.length}</span> aset
            </div>
          </div>

          {filteredAssets.length === 0 ? (
            <EmptyState
              icon={<Boxes className="w-6 h-6 text-accent-ink" />}
              title="Belum ada data aset inventaris"
              description="Daftarkan mesin operasional, perangkat kasir, elektronik, perlengkapan kerja, hingga furnitur untuk memantau kondisi dan riwayat keluar-masuknya."
              action={
                isOwnerOrAdmin && (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => setShowAddAssetModal(true)}
                    leftIcon={<Plus className="w-4 h-4 text-accent-ink" />}
                  >
                    Tambah Aset Pertama
                  </Button>
                )
              }
            />
          ) : (
            <>
              {/* DESKTOP TABLE */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-canvas text-muted font-bold uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="p-3.5 rounded-l-xl">Kode & Nama Aset</th>
                      <th className="p-3.5">Kategori / Lokasi</th>
                      <th className="p-3.5">Aktif</th>
                      <th className="p-3.5">Rincian Kondisi</th>
                      <th className="p-3.5">Status</th>
                      <th className="p-3.5">Valuasi</th>
                      <th className="p-3.5 rounded-r-xl text-right">Pergerakan & Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {filteredAssets.map((asset) => (
                      <tr key={asset.id} className="hover:bg-canvas/50 transition-colors">
                        <td className="p-3.5">
                          <div className="font-mono text-[10px] font-bold text-brand">
                            {asset.assetCode}
                          </div>
                          <div className="font-extrabold text-sm text-ink">{asset.name}</div>
                          {asset.notes && (
                            <div className="text-[11px] text-muted mt-0.5 line-clamp-1">
                              {asset.notes}
                            </div>
                          )}
                        </td>
                        <td className="p-3.5">
                          <div className="font-semibold text-ink">{asset.category}</div>
                          <div className="text-[11px] text-muted">
                            {asset.location || 'Area Bar / Outlet'}
                          </div>
                        </td>
                        <td className="p-3.5 tabular-nums">
                          <span className="font-black text-sm text-ink">{asset.quantity}</span>{' '}
                          <span className="text-muted font-medium">{asset.unit}</span>
                        </td>
                        <td className="p-3.5 text-[11px] tabular-nums space-y-0.5">
                          <div className="text-ok-ink font-bold">
                            Baik: {asset.goodQuantity} · Servis: {asset.serviceNeededQuantity}
                          </div>
                          <div
                            className={`font-semibold ${
                              asset.damagedQuantity + asset.lostQuantity > 0
                                ? 'text-danger-ink'
                                : 'text-muted'
                            }`}
                          >
                            Rusak: {asset.damagedQuantity} · Hilang: {asset.lostQuantity}
                          </div>
                        </td>
                        <td className="p-3.5">{renderConditionBadge(asset.condition)}</td>
                        <td className="p-3.5 tabular-nums">
                          <div className="font-bold text-brand">
                            {formatIDR(asset.quantity * asset.unitValue)}
                          </div>
                          <div className="text-[10px] text-muted">
                            @{formatIDR(asset.unitValue)}/{asset.unit}
                          </div>
                        </td>
                        <td className="p-3.5 text-right">
                          {isOwnerOrAdmin ? (
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              <Button
                                variant="success"
                                size="sm"
                                onClick={() => openMovementModal(asset, 'MASUK')}
                                leftIcon={<ArrowDownLeft className="w-3 h-3" />}
                              >
                                Masuk
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => openMovementModal(asset, 'KELUAR')}
                                leftIcon={<ArrowUpRight className="w-3 h-3" />}
                              >
                                Keluar
                              </Button>
                              <Button
                                variant="danger"
                                size="sm"
                                onClick={() => openMovementModal(asset, 'RUSAK')}
                              >
                                Rusak/Hilang
                              </Button>
                              <button
                                type="button"
                                onClick={() => openEditModal(asset)}
                                className="p-2 rounded-lg border border-line bg-surface hover:bg-canvas text-muted hover:text-ink transition cursor-pointer"
                                title="Edit detail & perbaikan kondisi aset"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-muted">Hanya Lihat</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* MOBILE ASSET CARDS (< 768px) */}
              <div className="block md:hidden space-y-3">
                {filteredAssets.map((asset) => (
                  <div
                    key={asset.id}
                    className="p-3.5 sm:p-4 rounded-2xl bg-canvas border border-line/80 shadow-xs space-y-3 min-w-0 overflow-hidden"
                  >
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <span className="font-mono text-[10px] font-bold text-brand block truncate">
                          {asset.assetCode} · {asset.category}
                        </span>
                        <h4 className="font-extrabold text-sm text-ink leading-snug break-words">
                          {asset.name}
                        </h4>
                        <span className="text-[11px] text-muted block truncate">
                          Lokasi: {asset.location || 'Area Outlet'}
                        </span>
                      </div>
                      <div className="shrink-0">{renderConditionBadge(asset.condition)}</div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-surface border border-line/60 text-xs tabular-nums">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-muted uppercase block">
                          Persediaan Aktif
                        </span>
                        <span className="font-black text-base text-ink break-words">
                          {asset.quantity} {asset.unit}
                        </span>
                        <div className="text-[10px] text-muted leading-snug mt-0.5">
                          Baik {asset.goodQuantity} · Servis {asset.serviceNeededQuantity} · Rusak{' '}
                          {asset.damagedQuantity} · Hilang {asset.lostQuantity}
                        </div>
                      </div>
                      <div className="text-right min-w-0">
                        <span className="text-[10px] font-bold text-muted uppercase block">
                          Valuasi Total
                        </span>
                        <span className="font-black text-sm text-brand break-words block">
                          {formatIDR(asset.quantity * asset.unitValue)}
                        </span>
                        <div className="text-[10px] text-muted truncate">
                          @{formatIDR(asset.unitValue)}
                        </div>
                      </div>
                    </div>

                    {isOwnerOrAdmin && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <Button
                          variant="success"
                          size="md"
                          onClick={() => openMovementModal(asset, 'MASUK')}
                          leftIcon={<ArrowDownLeft className="w-3.5 h-3.5" />}
                        >
                          Masuk
                        </Button>
                        <Button
                          variant="outline"
                          size="md"
                          onClick={() => openMovementModal(asset, 'KELUAR')}
                          leftIcon={<ArrowUpRight className="w-3.5 h-3.5" />}
                        >
                          Keluar
                        </Button>
                        <Button
                          variant="danger"
                          size="md"
                          onClick={() => openMovementModal(asset, 'RUSAK')}
                        >
                          Rusak / Hilang
                        </Button>
                        <Button
                          variant="secondary"
                          size="md"
                          onClick={() => openEditModal(asset)}
                          leftIcon={<Wrench className="w-3.5 h-3.5 text-brand" />}
                        >
                          Edit & Audit
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* SUB-TAB 2: RIWAYAT MASUK, KELUAR, RUSAK & HILANG */}
      {activeSubTab === 'MOVEMENTS' && (
        <div className="bg-surface rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-xs border border-line/80 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-line">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 w-full sm:w-64 bg-canvas px-3.5 py-2 rounded-xl border border-line/90 focus-within:ring-2 focus-within:ring-accent min-h-[40px]">
                <Search className="w-4 h-4 text-muted shrink-0" />
                <input
                  type="text"
                  placeholder="Cari nama aset, kode, alasan..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full bg-transparent text-xs font-medium text-ink focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-1">
                {(['ALL', 'MASUK', 'KELUAR', 'RUSAK', 'HILANG', 'PENYESUAIAN'] as const).map(
                  (tp) => (
                    <button
                      key={tp}
                      type="button"
                      onClick={() => setMovementTypeFilter(tp)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        movementTypeFilter === tp
                          ? 'bg-panel text-on-panel'
                          : 'bg-canvas text-muted hover:bg-subtle'
                      }`}
                    >
                      {tp === 'ALL' ? 'Semua' : MOVEMENT_LABEL[tp]}
                    </button>
                  )
                )}
              </div>
            </div>

            <span className="text-xs text-muted font-medium shrink-0">
              {filteredMovements.length} catatan riwayat
            </span>
          </div>

          {filteredMovements.length === 0 ? (
            <EmptyState
              icon={<History className="w-6 h-6 text-accent-ink" />}
              title="Belum ada riwayat pergerakan aset"
              description="Setiap barang masuk, barang keluar/mutasi, laporan rusak, atau kehilangan akan tercatat otomatis di sini."
            />
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-canvas text-muted font-bold uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="p-3.5 rounded-l-xl">Waktu</th>
                      <th className="p-3.5">Aset Inventaris</th>
                      <th className="p-3.5">Tipe Pergerakan</th>
                      <th className="p-3.5">Jumlah</th>
                      <th className="p-3.5">Persediaan</th>
                      <th className="p-3.5">Kondisi Akhir</th>
                      <th className="p-3.5">Alasan / Kronologi</th>
                      <th className="p-3.5 rounded-r-xl">Petugas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {filteredMovements.map((m) => (
                      <tr key={m.id} className="hover:bg-canvas/40 transition-colors">
                        <td className="p-3.5 font-mono text-[11px] text-muted tabular-nums">
                          {formatDateTime(m.timestamp)}
                        </td>
                        <td className="p-3.5">
                          <span className="font-mono text-[10px] font-bold text-brand block">
                            {m.assetCode}
                          </span>
                          <span className="font-bold text-ink">{m.assetName}</span>
                        </td>
                        <td className="p-3.5">{renderMovementBadge(m.type)}</td>
                        <td className="p-3.5 font-black text-ink tabular-nums">
                          {m.quantity}
                        </td>
                        <td className="p-3.5 font-mono text-[11px] text-muted tabular-nums">
                          {m.previousQuantity} -&gt; <strong>{m.resultingQuantity}</strong>
                        </td>
                        <td className="p-3.5">{renderConditionBadge(m.conditionAfter)}</td>
                        <td className="p-3.5 text-muted">{m.reason}</td>
                        <td className="p-3.5 text-muted font-semibold">{m.performedBy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="block md:hidden space-y-2.5">
                {filteredMovements.map((m) => (
                  <div
                    key={m.id}
                    className="p-3.5 rounded-2xl bg-canvas border border-line/80 shadow-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-extrabold text-ink">
                        {m.assetName} ({m.assetCode})
                      </span>
                      {renderMovementBadge(m.type)}
                    </div>
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="font-mono text-[11px] text-muted">
                        {formatDateTime(m.timestamp)}
                      </span>
                      <span className="font-black text-ink">
                        {m.quantity} unit ({m.previousQuantity} -&gt; {m.resultingQuantity})
                      </span>
                    </div>
                    <div className="text-[11px] text-muted pt-1.5 border-t border-line/60 flex justify-between gap-2">
                      <span>{m.reason}</span>
                      <span className="font-semibold text-muted shrink-0">{m.performedBy}</span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* MODAL 1: TAMBAH ASET BARU */}
      <Modal
        isOpen={showAddAssetModal}
        onClose={() => setShowAddAssetModal(false)}
        title="Tambah Aset & Perlengkapan Baru"
        subtitle="Catat inventaris mesin, peralatan operasional, elektronik kasir, atau furnitur outlet"
        maxWidth="md"
      >
        <form onSubmit={handleAddAssetSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Kode Aset (Opsional)"
              placeholder="AST-001"
              value={newCode}
              onChange={(e) => setNewCode(e.target.value.toUpperCase())}
              className="font-mono font-bold"
            />
            <div className="sm:col-span-2">
              <Input
                label="Nama Aset / Perlengkapan"
                required
                placeholder="Contoh: Tablet Kasir POS / Mesin Operasional Utama"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Input
                label="Kategori Aset"
                required
                list={availableAssetCategories.length > 0 ? 'asset-category-suggestions-add' : undefined}
                maxLength={80}
                placeholder="Ketik kategori aset, misal: Mesin Kopi, Elektronik..."
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
              />
              {availableAssetCategories.length > 0 && (
                <datalist id="asset-category-suggestions-add">
                  {availableAssetCategories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              )}
            </div>

            <Select
              label="Kondisi Awal Barang"
              value={newCondition}
              onChange={(e) => setNewCondition(e.target.value as AssetCondition)}
            >
              <option value="BAIK">Baik / Layak Pakai</option>
              <option value="PERLU_SERVIS">Perlu Servis / Kalibrasi</option>
              <option value="RUSAK">Rusak</option>
            </Select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Jumlah Awal"
              type="text"
              inputMode="numeric"
              required
              value={newQuantity}
              onChange={(e) => setNewQuantity(e.target.value.replace(/[^0-9]/g, ''))}
              className="font-bold tabular-nums"
            />
            <Input
              label="Satuan"
              required
              placeholder="unit / pcs / set"
              value={newUnit}
              onChange={(e) => setNewUnit(e.target.value)}
            />
            <Input
              label="Estimasi Nilai / Unit (Rp)"
              type="text"
              inputMode="numeric"
              value={newUnitValue}
              onChange={(e) => setNewUnitValue(e.target.value.replace(/[^0-9]/g, ''))}
              className="font-bold tabular-nums"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Lokasi Penempatan"
              placeholder="Contoh: Bar Depan, Dapur, Gudang"
              value={newLocation}
              onChange={(e) => setNewLocation(e.target.value)}
            />
            <Input
              label="Catatan / No. Seri (Opsional)"
              placeholder="Contoh: Garansi s/d Des 2027"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
            />
          </div>

          <div className="flex gap-2.5 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowAddAssetModal(false)}
              className="flex-1"
            >
              Batal
            </Button>
            <Button type="submit" variant="primary" className="flex-1">
              Simpan Aset Inventaris
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL 2: CATAT PERGERAKAN ASET (MASUK / KELUAR / RUSAK / HILANG / PENYESUAIAN) */}
      <Modal
        isOpen={!!movementTarget}
        onClose={() => setMovementTarget(null)}
        title={movementTarget ? `Mutasi Aset: ${movementTarget.name}` : 'Mutasi Aset'}
        subtitle={
          movementTarget
            ? `${movementTarget.assetCode} · Persediaan aktif: ${movementTarget.quantity} ${movementTarget.unit} (Baik: ${movementTarget.goodQuantity}, Servis: ${movementTarget.serviceNeededQuantity}, Rusak: ${movementTarget.damagedQuantity}, Hilang: ${movementTarget.lostQuantity})`
            : ''
        }
        maxWidth="sm"
      >
        {movementTarget && (
          <form onSubmit={handleMovementSubmit} className="space-y-4">
            {mvtError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-800">
                {mvtError}
              </div>
            )}

            <Select
              label="Jenis Pergerakan / Kejadian"
              value={mvtType}
              onChange={(e) => {
                const nextType = e.target.value as AssetMovementType;
                setMvtType(nextType);
                if (nextType === 'RUSAK') setMvtConditionAfter('RUSAK');
                else if (nextType === 'HILANG') setMvtConditionAfter('HILANG');
                else setMvtConditionAfter('BAIK');
              }}
            >
              <option value="MASUK">Barang Masuk (Tambah Unit Baru)</option>
              <option value="KELUAR">Barang Keluar (Mutasi / Dipakai Luar)</option>
              <option value="RUSAK">Barang Rusak / Perlu Servis</option>
              <option value="HILANG">Barang Hilang</option>
              <option value="PENYESUAIAN">Perbaikan Selesai (Kembali Baik)</option>
            </Select>

            {(mvtType === 'MASUK' || mvtType === 'RUSAK' || mvtType === 'PENYESUAIAN') && (
              <Select
                label="Kondisi Unit Setelah Kejadian"
                value={mvtConditionAfter}
                onChange={(e) => setMvtConditionAfter(e.target.value as AssetCondition)}
              >
                {mvtType === 'RUSAK' ? (
                  <>
                    <option value="PERLU_SERVIS">Perlu Servis (Masih Bisa Diperbaiki)</option>
                    <option value="RUSAK">Rusak Berat / Tidak Layak Pakai</option>
                  </>
                ) : (
                  <>
                    <option value="BAIK">Baik</option>
                    <option value="PERLU_SERVIS">Perlu Servis</option>
                    {mvtType === 'MASUK' && <option value="RUSAK">Rusak</option>}
                  </>
                )}
              </Select>
            )}

            <Input
              label={`Jumlah (${movementTarget.unit})`}
              type="text"
              inputMode="numeric"
              required
              value={mvtQty}
              onChange={(e) => setMvtQty(e.target.value.replace(/[^0-9]/g, ''))}
              className="font-black text-base tabular-nums"
              autoFocus
            />

            <Input
              label="Alasan / Keterangan Kejadian"
              required
              placeholder="Contoh: Pengadaan baru, dipindah ke cabang B, atau terjatuh saat closing"
              value={mvtReason}
              onChange={(e) => setMvtReason(e.target.value)}
            />

            <div className="flex gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setMovementTarget(null)}
                className="flex-1"
              >
                Batal
              </Button>
              <Button
                type="submit"
                variant={mvtType === 'HILANG' || mvtType === 'RUSAK' ? 'danger' : 'primary'}
                className="flex-1"
              >
                Simpan Pergerakan
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL 3: EDIT DETAIL & AUDIT KONDISI ASET */}
      <Modal
        isOpen={!!editTarget}
        onClose={() => setEditTarget(null)}
        title={editTarget ? `Edit & Audit Aset: ${editTarget.name}` : 'Edit Aset'}
        subtitle="Perbarui identitas aset, lokasi, valuasi, serta hasil audit fisik per kondisi"
        maxWidth="md"
      >
        {editTarget && (
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                label="Kode Aset"
                required
                value={editCode}
                onChange={(e) => setEditCode(e.target.value.toUpperCase())}
                className="font-mono font-bold"
              />
              <div className="sm:col-span-2">
                <Input
                  label="Nama Aset"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </div>
            </div>

            <div>
              <Input
                label="Kategori Aset"
                required
                list={availableAssetCategories.length > 0 ? 'asset-category-suggestions-edit' : undefined}
                maxLength={80}
                placeholder="Ketik kategori aset, misal: Mesin Kopi, Elektronik..."
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
              />
              {availableAssetCategories.length > 0 && (
                <datalist id="asset-category-suggestions-edit">
                  {availableAssetCategories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Satuan"
                required
                value={editUnit}
                onChange={(e) => setEditUnit(e.target.value)}
              />
              <Input
                label="Nilai / Unit (Rp)"
                type="text"
                inputMode="numeric"
                value={editUnitValue}
                onChange={(e) => setEditUnitValue(e.target.value.replace(/[^0-9]/g, ''))}
                className="font-bold tabular-nums"
              />
            </div>

            <div className="p-3.5 rounded-2xl bg-canvas border border-line space-y-2.5">
              <div className="text-[11px] font-black uppercase tracking-wider text-brand">
                Audit Jumlah Fisik per Kondisi ({editUnit})
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <Input
                  label="Baik"
                  type="text"
                  inputMode="numeric"
                  value={editGoodQty}
                  onChange={(e) => setEditGoodQty(e.target.value.replace(/[^0-9]/g, ''))}
                  className="font-bold tabular-nums text-center"
                />
                <Input
                  label="Perlu Servis"
                  type="text"
                  inputMode="numeric"
                  value={editServiceQty}
                  onChange={(e) => setEditServiceQty(e.target.value.replace(/[^0-9]/g, ''))}
                  className="font-bold tabular-nums text-center"
                />
                <Input
                  label="Rusak"
                  type="text"
                  inputMode="numeric"
                  value={editDamagedQty}
                  onChange={(e) => setEditDamagedQty(e.target.value.replace(/[^0-9]/g, ''))}
                  className="font-bold tabular-nums text-center"
                />
                <Input
                  label="Hilang"
                  type="text"
                  inputMode="numeric"
                  value={editLostQty}
                  onChange={(e) => setEditLostQty(e.target.value.replace(/[^0-9]/g, ''))}
                  className="font-bold tabular-nums text-center"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Lokasi Penempatan"
                value={editLocation}
                onChange={(e) => setEditLocation(e.target.value)}
              />
              <Input
                label="Catatan Aset"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
              />
            </div>

            <div className="flex gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditTarget(null)}
                className="flex-1"
              >
                Batal
              </Button>
              <Button type="submit" variant="primary" className="flex-1">
                Simpan Perubahan Aset
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
