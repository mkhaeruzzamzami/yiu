import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  FlaskConical,
  Loader2,
  RotateCcw,
  WifiOff,
  X
} from 'lucide-react';
import type { Ingredient } from '../../types';
import { repo } from '../../services/store';
import { formatIdrDecimal, round2, round3 } from './PrepRecipeFormSection';

interface ProducePrepModalProps {
  isOpen: boolean;
  ingredient: Ingredient | null;
  allIngredients: Ingredient[];
  isOnline: boolean;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

function generateProduceIdempotencyKey(ingredientId: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
  return `prep_produce_${ingredientId}_${rand}`;
}

export const ProducePrepModal: React.FC<ProducePrepModalProps> = ({
  isOpen,
  ingredient,
  allIngredients,
  isOnline,
  onClose,
  onSuccess
}) => {
  const [batchMultiplierStr, setBatchMultiplierStr] = useState<string>('1');
  const [actualYieldQtyStr, setActualYieldQtyStr] = useState<string>('');
  const [yieldTouchedManually, setYieldTouchedManually] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && ingredient) {
      const baseYield = Number(ingredient.prepYieldQty || 0);
      setBatchMultiplierStr('1');
      setActualYieldQtyStr(baseYield > 0 ? String(round3(baseYield)) : '');
      setYieldTouchedManually(false);
      setNotes('');
      setServerError(null);
      setIsSubmitting(false);
      setIdempotencyKey(generateProduceIdempotencyKey(ingredient.id));
    }
  }, [isOpen, ingredient?.id]);

  const rawById = useMemo(() => {
    const map = new Map<string, Ingredient>();
    for (const item of allIngredients) {
      map.set(item.id, item);
    }
    return map;
  }, [allIngredients]);

  if (!isOpen || !ingredient) return null;

  const baseYield = Number(ingredient.prepYieldQty || 0);
  const batchMultiplier = Number(batchMultiplierStr);
  const isMultiplierValid = Number.isFinite(batchMultiplier) && batchMultiplier > 0;
  const expectedYieldQty = isMultiplierValid && baseYield > 0 ? round3(baseYield * batchMultiplier) : 0;

  const actualYieldQty = Number(actualYieldQtyStr);
  const isActualYieldValid = Number.isFinite(actualYieldQty) && actualYieldQty > 0;

  const handleMultiplierChange = (nextVal: string) => {
    setBatchMultiplierStr(nextVal);
    setServerError(null);
    if (ingredient) {
      setIdempotencyKey(generateProduceIdempotencyKey(ingredient.id));
    }
    const num = Number(nextVal);
    if (!yieldTouchedManually && Number.isFinite(num) && num > 0 && baseYield > 0) {
      setActualYieldQtyStr(String(round3(baseYield * num)));
    }
  };

  const handleActualYieldChange = (nextVal: string) => {
    setActualYieldQtyStr(nextVal);
    setYieldTouchedManually(true);
    setServerError(null);
    if (ingredient) {
      setIdempotencyKey(generateProduceIdempotencyKey(ingredient.id));
    }
  };

  const handleResetYieldToStandard = () => {
    if (expectedYieldQty > 0) {
      setActualYieldQtyStr(String(expectedYieldQty));
      setYieldTouchedManually(false);
      setServerError(null);
      setIdempotencyKey(generateProduceIdempotencyKey(ingredient.id));
    }
  };

  const recipeItems = Array.isArray(ingredient.prepRecipe) ? ingredient.prepRecipe : [];

  const breakdownRows = recipeItems.map((item) => {
    const raw = rawById.get(item.ingredientId);
    const currentStock = raw ? Number(raw.currentStock || 0) : 0;
    const costPerUnit = raw ? Number(raw.costPerUnit || 0) : 0;
    const requiredQty = isMultiplierValid ? round3(Number(item.amount || 0) * batchMultiplier) : 0;
    const remainingStock = round3(currentStock - requiredQty);
    const lineCost = round2(requiredQty * costPerUnit);
    const isShort = !raw || remainingStock < 0;

    return {
      ingredientId: item.ingredientId,
      name: raw?.name || item.ingredientName || item.ingredientId,
      unit: raw?.unit || item.unit || '',
      currentStock,
      requiredQty,
      remainingStock,
      lineCost,
      isShort,
      missingRaw: !raw
    };
  });

  const hasShortage = breakdownRows.some((r) => r.isShort);
  const totalBatchCost = round2(breakdownRows.reduce((acc, r) => acc + r.lineCost, 0));
  const batchHppPerUnit =
    isActualYieldValid && actualYieldQty > 0 ? round2(totalBatchCost / actualYieldQty) : 0;

  const oldStock = Math.max(0, Number(ingredient.currentStock || 0));
  const oldCost = Math.max(0, Number(ingredient.costPerUnit || 0));
  const projectedNewStock = isActualYieldValid ? round3(oldStock + actualYieldQty) : oldStock;
  const projectedWeightedHpp =
    isActualYieldValid && projectedNewStock > 0
      ? round2((oldStock * oldCost + totalBatchCost) / projectedNewStock)
      : batchHppPerUnit;

  const canSubmit =
    isOnline &&
    !isSubmitting &&
    recipeItems.length > 0 &&
    isMultiplierValid &&
    isActualYieldValid &&
    !hasShortage &&
    notes.length <= 500;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setServerError('Produksi batch hanya bisa dicatat saat online agar stok tidak konflik.');
      return;
    }
    if (!isMultiplierValid) {
      setServerError('Jumlah Batch wajib berupa angka lebih dari 0.');
      return;
    }
    if (!isActualYieldValid) {
      setServerError('Hasil Bersih Riil (timbangan) wajib berupa angka lebih dari 0.');
      return;
    }
    if (hasShortage) {
      setServerError('Stok bahan mentah tidak mencukupi untuk jumlah batch ini.');
      return;
    }

    setIsSubmitting(true);
    setServerError(null);

    const activeKey = idempotencyKey || generateProduceIdempotencyKey(ingredient.id);
    if (!idempotencyKey) {
      setIdempotencyKey(activeKey);
    }

    try {
      const res = await repo.producePrepIngredient(ingredient.id, {
        batchMultiplier: round3(batchMultiplier),
        actualYieldQty: round3(actualYieldQty),
        notes: notes.trim() || undefined,
        idempotencyKey: activeKey
      });
      if (onSuccess) {
        onSuccess(
          res.message ||
            `Produksi ${ingredient.name} (+${round3(actualYieldQty)} ${ingredient.unit}) berhasil dicatat.`
        );
      }
      onClose();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal mencatat produksi batch. Silakan coba lagi.';
      setServerError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-panel-2/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-surface border border-line rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="p-5 border-b border-line flex justify-between items-center bg-canvas">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-warn/10 border border-warn/25 flex items-center justify-center text-warn">
              <FlaskConical className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-ink text-base">Catat Produksi Batch</h3>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-warn/15 text-warn border border-warn/30">
                  Batch / Olahan
                </span>
              </div>
              <p className="text-xs text-muted font-medium">
                {ingredient.name} • Stok saat ini:{' '}
                <strong className="font-mono text-ink">
                  {oldStock.toLocaleString('id-ID')} {ingredient.unit}
                </strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="text-muted hover:text-ink p-1 rounded-lg transition-colors disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {!isOnline && (
            <div className="rounded-xl bg-danger/10 border border-danger-ink/30 p-3.5 flex items-start gap-2.5 text-xs text-danger-ink">
              <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="font-semibold">
                Produksi batch hanya bisa dicatat saat online agar stok tidak konflik.
              </div>
            </div>
          )}

          {serverError && (
            <div className="rounded-xl bg-danger/10 border border-danger-ink/30 p-3.5 flex items-start gap-2.5 text-xs text-danger-ink">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="font-medium leading-relaxed">{serverError}</div>
            </div>
          )}

          {/* Input Jumlah Batch & Hasil Bersih Riil */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="text-[11px] uppercase tracking-wider text-muted font-bold mb-1 block">
                Jumlah Batch (Multiplier)
              </label>
              <input
                type="number"
                min="0.001"
                step="any"
                required
                disabled={isSubmitting || !isOnline}
                value={batchMultiplierStr}
                onChange={(e) => handleMultiplierChange(e.target.value)}
                placeholder="1"
                className="w-full bg-canvas border border-line rounded-xl px-3.5 py-2.5 text-sm font-mono text-ink focus:outline-none focus:border-warn disabled:opacity-60"
              />
              <p className="text-[11px] text-muted mt-1">
                Standar 1 batch menghasilkan{' '}
                <strong className="font-mono text-ink">
                  {baseYield.toLocaleString('id-ID')} {ingredient.unit}
                </strong>
                .
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] uppercase tracking-wider text-muted font-bold block">
                  Hasil Bersih Riil ({ingredient.unit})
                </label>
                {yieldTouchedManually && expectedYieldQty > 0 && (
                  <button
                    type="button"
                    onClick={handleResetYieldToStandard}
                    className="text-[10px] font-bold text-warn hover:underline inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset ({expectedYieldQty})
                  </button>
                )}
              </div>
              <div className="relative flex items-center">
                <input
                  type="number"
                  min="0.001"
                  step="any"
                  required
                  disabled={isSubmitting || !isOnline}
                  value={actualYieldQtyStr}
                  onChange={(e) => handleActualYieldChange(e.target.value)}
                  placeholder={expectedYieldQty > 0 ? String(expectedYieldQty) : 'Hasil timbangan'}
                  className="w-full bg-canvas border border-line rounded-xl pl-3.5 pr-14 py-2.5 text-sm font-mono text-ink focus:outline-none focus:border-warn disabled:opacity-60"
                />
                <span className="absolute right-3.5 text-xs font-bold uppercase text-muted pointer-events-none">
                  {ingredient.unit}
                </span>
              </div>
              <p className="text-[11px] text-muted mt-1">
                Sesuaikan dengan hasil timbangan/ukur bersih aktual.
              </p>
            </div>
          </div>

          {/* Preview Pemotongan Stok Bahan Mentah */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[11px] uppercase tracking-wider text-muted font-bold">
                Preview Pemotongan Stok Bahan Mentah
              </label>
              {hasShortage ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-danger-ink">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Stok Bahan Mentah Kurang
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-ok-ink">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Stok Mencukupi
                </span>
              )}
            </div>

            <div className="rounded-xl border border-line overflow-hidden bg-canvas/60">
              <div className="grid grid-cols-12 gap-2 px-3 py-2 bg-canvas border-b border-line text-[10px] font-bold uppercase tracking-wider text-muted">
                <div className="col-span-5">Bahan Mentah</div>
                <div className="col-span-2 text-right">Stok Kini</div>
                <div className="col-span-2 text-right">Terpakai</div>
                <div className="col-span-3 text-right">Sisa Stok</div>
              </div>
              <div className="divide-y divide-line/60">
                {breakdownRows.map((row) => (
                  <div
                    key={row.ingredientId}
                    className={`grid grid-cols-12 gap-2 px-3 py-2.5 items-center text-xs ${
                      row.isShort ? 'bg-danger/10 text-danger-ink' : 'bg-surface text-ink'
                    }`}
                  >
                    <div className="col-span-5 font-semibold truncate">
                      {row.name}
                      {row.isShort && (
                        <span className="block text-[10px] font-bold text-danger-ink">
                          {row.missingRaw ? 'Bahan tidak ditemukan' : 'Stok tidak cukup'}
                        </span>
                      )}
                    </div>
                    <div className="col-span-2 text-right font-mono text-[11px]">
                      {row.currentStock.toLocaleString('id-ID')} {row.unit}
                    </div>
                    <div className="col-span-2 text-right font-mono text-[11px] font-bold text-warn">
                      -{row.requiredQty.toLocaleString('id-ID')} {row.unit}
                    </div>
                    <div
                      className={`col-span-3 text-right font-mono text-[11px] font-bold ${
                        row.isShort ? 'text-danger-ink' : 'text-ok-ink'
                      }`}
                    >
                      {row.remainingStock.toLocaleString('id-ID')} {row.unit}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Preview HPP Batch Ini */}
          <div className="rounded-xl bg-canvas border border-line p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-warn">
              <Calculator className="w-3.5 h-3.5" />
              <span>Preview Biaya & HPP Produksi Batch Ini</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div className="rounded-lg bg-surface border border-line p-2.5">
                <span className="text-[10px] uppercase tracking-wider text-muted font-bold block">
                  Total Biaya Bahan
                </span>
                <span className="text-xs sm:text-sm font-bold font-mono text-ink">
                  Rp {formatIdrDecimal(totalBatchCost)}
                </span>
              </div>

              <div className="rounded-lg bg-warn/10 border border-warn/25 p-2.5">
                <span className="text-[10px] uppercase tracking-wider text-warn font-bold block">
                  HPP Batch Ini / {ingredient.unit}
                </span>
                <span className="text-xs sm:text-sm font-bold font-mono text-warn">
                  Rp {formatIdrDecimal(batchHppPerUnit)}
                </span>
              </div>

              <div className="col-span-2 sm:col-span-1 rounded-lg bg-surface border border-line p-2.5">
                <span className="text-[10px] uppercase tracking-wider text-muted font-bold block">
                  Estimasi HPP Rata-rata Baru
                </span>
                <span className="text-xs sm:text-sm font-bold font-mono text-ink">
                  Rp {formatIdrDecimal(projectedWeightedHpp)}
                </span>
              </div>
            </div>
          </div>

          {/* Catatan Opsional */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] uppercase tracking-wider text-muted font-bold">
                Catatan Produksi (Opsional)
              </label>
              <span className="text-[10px] text-muted font-mono">{notes.length}/500</span>
            </div>
            <input
              type="text"
              maxLength={500}
              disabled={isSubmitting || !isOnline}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Batch pagi barista shift 1"
              className="w-full bg-canvas border border-line rounded-xl px-3.5 py-2.5 text-xs text-ink focus:outline-none focus:border-warn disabled:opacity-60"
            />
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-line">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl border border-line text-xs font-bold text-muted hover:text-ink hover:bg-canvas transition-colors disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-warn hover:bg-warn text-white text-xs font-bold shadow-md transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Menyimpan Produksi...
                </>
              ) : (
                <>
                  <FlaskConical className="w-4 h-4" />
                  Simpan Produksi Batch
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
