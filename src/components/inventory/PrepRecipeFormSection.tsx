import React from 'react';
import { AlertCircle, Calculator, FlaskConical, Info, Layers, Plus, Trash2 } from 'lucide-react';
import type { Ingredient, IngredientType, PrepRecipeItem } from '../../types';

export interface PrepRecipeDraftRow {
  ingredientId: string;
  amount: string;
}

export interface PrepRecipePreviewResult {
  totalBatchCost: number;
  estimatedCostPerUnit: number;
  validRowCount: number;
}

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function round3(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function formatIdrDecimal(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return value.toLocaleString('id-ID', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2
  });
}

export function computePrepRecipePreview(
  rows: PrepRecipeDraftRow[],
  rawIngredients: Ingredient[],
  prepYieldQtyStr: string
): PrepRecipePreviewResult {
  const rawMap = new Map<string, Ingredient>();
  for (const raw of rawIngredients) {
    rawMap.set(raw.id, raw);
  }

  let totalBatchCost = 0;
  let validRowCount = 0;

  for (const row of rows) {
    const raw = rawMap.get(row.ingredientId);
    const amount = Number(row.amount);
    if (!raw || !Number.isFinite(amount) || amount <= 0) continue;
    totalBatchCost += amount * Number(raw.costPerUnit || 0);
    validRowCount += 1;
  }

  const yieldQty = Number(prepYieldQtyStr);
  const roundedBatchCost = round2(totalBatchCost);
  const estimatedCostPerUnit =
    Number.isFinite(yieldQty) && yieldQty > 0 ? round2(totalBatchCost / yieldQty) : 0;

  return {
    totalBatchCost: roundedBatchCost,
    estimatedCostPerUnit,
    validRowCount
  };
}

export function validateAndBuildPrepRecipePayload(
  rows: PrepRecipeDraftRow[],
  rawIngredients: Ingredient[],
  prepYieldQtyStr: string
): {
  valid: boolean;
  error?: string;
  prepYieldQty?: number;
  prepRecipe?: PrepRecipeItem[];
  estimatedCostPerUnit?: number;
} {
  const yieldQty = Number(prepYieldQtyStr);
  if (!Number.isFinite(yieldQty) || yieldQty <= 0) {
    return {
      valid: false,
      error: 'Hasil Jadi Bersih / Yield wajib diisi lebih dari 0.'
    };
  }

  if (!rows.length) {
    return {
      valid: false,
      error: 'Komposisi Resep Batch wajib memiliki minimal 1 bahan penyusun.'
    };
  }

  const rawMap = new Map<string, Ingredient>();
  for (const raw of rawIngredients) {
    if ((raw.ingredientType ?? 'raw') === 'raw') {
      rawMap.set(raw.id, raw);
    }
  }

  const seenIds = new Set<string>();
  const builtRecipe: PrepRecipeItem[] = [];
  let totalBatchCost = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const ingId = row.ingredientId.trim();
    if (!ingId) {
      return {
        valid: false,
        error: `Baris komposisi #${i + 1}: Pilih bahan mentah terlebih dahulu.`
      };
    }
    if (seenIds.has(ingId)) {
      return {
        valid: false,
        error: 'Tidak boleh memilih bahan mentah yang sama lebih dari satu kali dalam resep batch.'
      };
    }
    seenIds.add(ingId);

    const raw = rawMap.get(ingId);
    if (!raw) {
      return {
        valid: false,
        error: `Baris komposisi #${i + 1}: Bahan penyusun tidak ditemukan atau bukan Bahan Mentah di outlet aktif.`
      };
    }

    const amount = Number(row.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return {
        valid: false,
        error: `Baris komposisi #${i + 1} (${raw.name}): Jumlah bahan wajib lebih besar dari 0.`
      };
    }

    const cleanAmount = round3(amount);
    totalBatchCost += cleanAmount * Number(raw.costPerUnit || 0);
    builtRecipe.push({
      ingredientId: raw.id,
      ingredientName: raw.name,
      amount: cleanAmount,
      unit: raw.unit
    });
  }

  const cleanYield = round3(yieldQty);
  const estimatedCostPerUnit = round2(totalBatchCost / cleanYield);

  return {
    valid: true,
    prepYieldQty: cleanYield,
    prepRecipe: builtRecipe,
    estimatedCostPerUnit
  };
}

interface IngredientTypeToggleProps {
  value: IngredientType;
  onChange: (next: IngredientType) => void;
  disabled?: boolean;
  lockReason?: string | null;
}

export const IngredientTypeToggle: React.FC<IngredientTypeToggleProps> = ({
  value,
  onChange,
  disabled = false,
  lockReason
}) => {
  return (
    <div className="space-y-1.5">
      <label className="text-[11px] uppercase tracking-wider text-muted font-bold block">
        Tipe Bahan Inventori
      </label>
      <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-canvas border border-line">
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && onChange('raw')}
          className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-bold transition-all ${
            value === 'raw'
              ? 'bg-panel-2 text-white shadow-sm'
              : 'text-muted hover:text-ink'
          } ${disabled ? 'opacity-60 cursor-not-allowed' : ''}`}
        >
          <Layers className="w-3.5 h-3.5" />
          Bahan Mentah
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && onChange('prep')}
          className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-bold transition-all ${
            value === 'prep'
              ? 'bg-warn text-white shadow-sm'
              : 'text-muted hover:text-ink'
          } ${disabled ? 'opacity-60 cursor-not-allowed' : ''}`}
        >
          <FlaskConical className="w-3.5 h-3.5" />
          Bahan Olahan / Batch
        </button>
      </div>
      {disabled && lockReason && (
        <p className="text-[11px] text-muted flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5 text-warn shrink-0" />
          <span>{lockReason}</span>
        </p>
      )}
    </div>
  );
};

interface PrepRecipeFormSectionProps {
  rows: PrepRecipeDraftRow[];
  onChangeRows: (nextRows: PrepRecipeDraftRow[]) => void;
  prepYieldQty: string;
  onChangePrepYieldQty: (nextYield: string) => void;
  prepUnit: Ingredient['unit'];
  availableRawIngredients: Ingredient[];
  isEditMode?: boolean;
}

export const PrepRecipeFormSection: React.FC<PrepRecipeFormSectionProps> = ({
  rows,
  onChangeRows,
  prepYieldQty,
  onChangePrepYieldQty,
  prepUnit,
  availableRawIngredients,
  isEditMode = false
}) => {
  const selectedIds = new Set(rows.map((r) => r.ingredientId).filter(Boolean));
  const preview = computePrepRecipePreview(rows, availableRawIngredients, prepYieldQty);

  const handleAddRow = () => {
    const firstUnselected = availableRawIngredients.find((ing) => !selectedIds.has(ing.id));
    onChangeRows([
      ...rows,
      {
        ingredientId: firstUnselected ? firstUnselected.id : '',
        amount: ''
      }
    ]);
  };

  const handleRemoveRow = (index: number) => {
    if (rows.length <= 1) {
      onChangeRows([{ ingredientId: '', amount: '' }]);
      return;
    }
    onChangeRows(rows.filter((_, idx) => idx !== index));
  };

  const handleRowIngredientChange = (index: number, ingredientId: string) => {
    const next = rows.map((row, idx) => (idx === index ? { ...row, ingredientId } : row));
    onChangeRows(next);
  };

  const handleRowAmountChange = (index: number, amount: string) => {
    const next = rows.map((row, idx) => (idx === index ? { ...row, amount } : row));
    onChangeRows(next);
  };

  return (
    <div className="space-y-4 rounded-xl bg-canvas/80 border border-line p-3.5">
      {isEditMode && (
        <div className="flex items-start gap-2 rounded-lg bg-accent/15 border border-accent/40 px-3 py-2 text-[11px] text-warn">
          <Info className="w-3.5 h-3.5 text-warn shrink-0 mt-0.5" />
          <span>
            Perubahan resep hanya berlaku untuk batch berikutnya, tidak mengubah stok yang sudah ada.
          </span>
        </div>
      )}

      {/* Komposisi Resep Batch */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <label className="text-xs font-bold text-ink flex items-center gap-1.5">
              <FlaskConical className="w-3.5 h-3.5 text-warn" />
              Komposisi Resep 1 Batch
            </label>
            <p className="text-[11px] text-muted">
              Pilih bahan mentah dari outlet aktif untuk menyusun 1 batch bahan olahan.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddRow}
            disabled={availableRawIngredients.length === 0 || rows.length >= availableRawIngredients.length}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface border border-line hover:border-warn text-warn text-xs font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Baris
          </button>
        </div>

        {availableRawIngredients.length === 0 ? (
          <div className="rounded-lg bg-danger/10 border border-danger-ink/25 p-3 text-xs text-danger-ink flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Belum ada Bahan Mentah di outlet aktif. Tambahkan bahan mentah terlebih dahulu sebelum membuat Bahan Olahan / Batch.
            </span>
          </div>
        ) : (
          <div className="space-y-2">
            {rows.map((row, idx) => {
              const selectedRaw = availableRawIngredients.find((ing) => ing.id === row.ingredientId);
              const rowAmountNum = Number(row.amount);
              const rowSubtotal =
                selectedRaw && Number.isFinite(rowAmountNum) && rowAmountNum > 0
                  ? round2(rowAmountNum * Number(selectedRaw.costPerUnit || 0))
                  : 0;

              return (
                <div
                  key={idx}
                  className="bg-surface border border-line rounded-xl p-2.5 space-y-1.5"
                >
                  <div className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-7">
                      <select
                        value={row.ingredientId}
                        onChange={(e) => handleRowIngredientChange(idx, e.target.value)}
                        className="w-full bg-canvas border border-line rounded-lg px-2.5 py-2 text-xs text-ink font-medium focus:outline-none focus:border-warn"
                      >
                        <option value="">-- Pilih Bahan Mentah --</option>
                        {availableRawIngredients.map((raw) => {
                          const isTakenByOtherRow =
                            raw.id !== row.ingredientId && selectedIds.has(raw.id);
                          return (
                            <option
                              key={raw.id}
                              value={raw.id}
                              disabled={isTakenByOtherRow}
                            >
                              {raw.name} ({raw.unit}) — Rp {formatIdrDecimal(raw.costPerUnit)}/{raw.unit}
                              {isTakenByOtherRow ? ' [Sudah dipilih]' : ''}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div className="col-span-4">
                      <div className="relative flex items-center">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          placeholder="Jumlah"
                          value={row.amount}
                          onChange={(e) => handleRowAmountChange(idx, e.target.value)}
                          className="w-full bg-canvas border border-line rounded-lg pl-2.5 pr-11 py-2 text-xs font-mono text-ink focus:outline-none focus:border-warn"
                        />
                        <span className="absolute right-2 text-[10px] font-bold uppercase text-muted pointer-events-none">
                          {selectedRaw?.unit || '-'}
                        </span>
                      </div>
                    </div>

                    <div className="col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(idx)}
                        title="Hapus baris"
                        className="p-1.5 rounded-lg text-muted hover:text-danger-ink hover:bg-danger/10 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {selectedRaw && (
                    <div className="flex items-center justify-between text-[10px] text-muted px-1">
                      <span>
                        Stok tersedia: <strong className="font-mono text-ink">{selectedRaw.currentStock.toLocaleString('id-ID')} {selectedRaw.unit}</strong>
                      </span>
                      <span>
                        Subtotal: <strong className="font-mono text-ink">Rp {formatIdrDecimal(rowSubtotal)}</strong>
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Hasil Jadi Bersih / Yield */}
      <div className="space-y-1">
        <label className="text-[11px] uppercase tracking-wider text-muted font-bold block">
          Hasil Jadi Bersih / Yield per 1 Batch ({prepUnit})
        </label>
        <div className="relative flex items-center">
          <input
            type="number"
            min="0"
            step="any"
            placeholder="Contoh: 850"
            value={prepYieldQty}
            onChange={(e) => onChangePrepYieldQty(e.target.value)}
            className="w-full bg-surface border border-line rounded-xl pl-3.5 pr-14 py-2.5 text-sm font-mono text-ink focus:outline-none focus:border-warn"
          />
          <span className="absolute right-3.5 text-xs font-bold uppercase text-muted pointer-events-none">
            {prepUnit}
          </span>
        </div>
        <p className="text-[11px] text-muted leading-relaxed">
          Berat/volume bersih setelah disaring atau menyusut (ampas tidak dihitung).
        </p>
      </div>

      {/* Preview Read-Only Total Modal & Estimasi HPP */}
      <div className="rounded-xl bg-surface border border-line p-3 space-y-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-warn">
          <Calculator className="w-3.5 h-3.5" />
          <span>Preview Kalkulasi HPP Standar Resep</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-lg bg-canvas border border-line/70 p-2.5">
            <span className="text-[10px] uppercase tracking-wider text-muted font-bold block">
              Total Modal 1 Batch
            </span>
            <span className="text-sm font-bold font-mono text-ink">
              Rp {formatIdrDecimal(preview.totalBatchCost)}
            </span>
          </div>
          <div className="rounded-lg bg-warn/10 border border-warn/25 p-2.5">
            <span className="text-[10px] uppercase tracking-wider text-warn font-bold block">
              Estimasi HPP / {prepUnit}
            </span>
            <span className="text-sm font-bold font-mono text-warn">
              Rp {formatIdrDecimal(preview.estimatedCostPerUnit)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
