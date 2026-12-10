import React, { useState, useMemo } from 'react';
import { repo } from '../../services/store';
import type { Product, RecipeItem } from '../../types';
import { formatIDR } from '../../utils/formatters';
import { Button, Input, Modal } from '../common';
import {
  Plus,
  Trash2,
  Search,
  AlertCircle,
  Calculator,
  PackageCheck,
  TrendingUp,
  Layers
} from 'lucide-react';

export interface AddProductModalProps {
  onClose: () => void;
  onSuccess?: () => void;
}

function parseManualNumber(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  const parsed = parseFloat(cleaned);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export const AddProductModal: React.FC<AddProductModalProps> = ({ onClose, onSuccess }) => {
  const currentOutlet = repo.getCurrentOutlet();
  const ingredients = repo.getIngredients();
  const existingProducts = repo.getProducts();

  const existingCategories = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const p of existingProducts) {
      const c = (p.category || '').trim();
      if (c && !seen.has(c.toLowerCase())) {
        seen.add(c.toLowerCase());
        list.push(c);
      }
    }
    return list;
  }, [existingProducts]);

  // Section 1: Informasi Dasar Menu
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('');
  const [basePriceStr, setBasePriceStr] = useState<string>('24000');
  const [description, setDescription] = useState('');

  // Section 2: Varian Ukuran
  const [hasLargeVariant, setHasLargeVariant] = useState(true);
  const [largeExtraPriceStr, setLargeExtraPriceStr] = useState<string>('4000');

  // Section 3: Pencarian & Komposisi Bahan Resep HPP
  const [ingredientSearch, setIngredientSearch] = useState('');
  const [selectedIngredientId, setSelectedIngredientId] = useState(ingredients[0]?.id || '');
  const [ingredientAmountStr, setIngredientAmountStr] = useState<string>('18');
  const [recipeItems, setRecipeItems] = useState<RecipeItem[]>([]);

  // Validation & Submission States
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [recipeError, setRecipeError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const basePrice = Math.round(parseManualNumber(basePriceStr));
  const largeExtraPrice = Math.round(parseManualNumber(largeExtraPriceStr));
  const ingredientAmount = parseManualNumber(ingredientAmountStr);

  // Filtered ingredients for easy search
  const filteredIngredients = useMemo(() => {
    const q = ingredientSearch.trim().toLowerCase();
    if (!q) return ingredients;
    return ingredients.filter(
      (ing) =>
        ing.name.toLowerCase().includes(q) ||
        ing.category.toLowerCase().includes(q) ||
        ing.unit.toLowerCase().includes(q)
    );
  }, [ingredients, ingredientSearch]);

  // Ensure selectedIngredientId stays valid when filtering
  const effectiveSelectedIngredientId = useMemo(() => {
    if (filteredIngredients.some((i) => i.id === selectedIngredientId)) {
      return selectedIngredientId;
    }
    return filteredIngredients[0]?.id || '';
  }, [filteredIngredients, selectedIngredientId]);

  const selectedIngredientObj = useMemo(
    () => ingredients.find((i) => i.id === effectiveSelectedIngredientId),
    [ingredients, effectiveSelectedIngredientId]
  );

  const previewItemCost = selectedIngredientObj && ingredientAmount > 0
    ? Math.round(selectedIngredientObj.costPerUnit * ingredientAmount)
    : 0;

  const handleAddRecipeItem = () => {
    setRecipeError(null);
    if (!effectiveSelectedIngredientId) {
      setRecipeError('Silakan pilih bahan baku terlebih dahulu.');
      return;
    }
    const ing = ingredients.find((i) => i.id === effectiveSelectedIngredientId);
    if (!ing) {
      setRecipeError('Bahan baku yang dipilih tidak ditemukan di gudang.');
      return;
    }
    if (!ingredientAmount || ingredientAmount <= 0) {
      setRecipeError('Takaran bahan harus lebih besar dari 0.');
      return;
    }

    const existingIndex = recipeItems.findIndex((r) => r.ingredientId === ing.id);
    if (existingIndex > -1) {
      const updated = [...recipeItems];
      const existingItem = updated[existingIndex];
      if (existingItem) {
        const nextAmount = Number((existingItem.amount + ingredientAmount).toFixed(2));
        updated[existingIndex] = {
          ...existingItem,
          amount: nextAmount,
          cost: Math.round(nextAmount * ing.costPerUnit)
        };
      }
      setRecipeItems(updated);
    } else {
      const cost = Math.round(ing.costPerUnit * ingredientAmount);
      setRecipeItems([
        ...recipeItems,
        {
          ingredientId: ing.id,
          ingredientName: ing.name,
          amount: ingredientAmount,
          unit: ing.unit,
          cost
        }
      ]);
    }
  };

  const handleUpdateRecipeItemAmount = (index: number, rawAmount: string) => {
    const cleaned = rawAmount.replace(/[^0-9.]/g, '');
    const numAmount = cleaned ? parseFloat(cleaned) : 0;
    const item = recipeItems[index];
    if (!item) return;

    const ing = ingredients.find((i) => i.id === item.ingredientId);
    const unitCost = ing ? ing.costPerUnit : item.amount > 0 ? item.cost / item.amount : 0;

    const updated = [...recipeItems];
    updated[index] = {
      ...item,
      amount: Number.isNaN(numAmount) ? 0 : numAmount,
      cost: Math.round((Number.isNaN(numAmount) ? 0 : numAmount) * unitCost)
    };
    setRecipeItems(updated);
  };

  const handleRemoveRecipeItem = (index: number) => {
    setRecipeItems(recipeItems.filter((_, idx) => idx !== index));
  };

  // Business Formula Calculations (HPP & Estimasi Laba Kotor / Margin Kotor)
  const calculatedHPP = useMemo(
    () => recipeItems.reduce((sum, item) => sum + item.cost, 0),
    [recipeItems]
  );
  const estimatedGrossProfit = basePrice - calculatedHPP;
  const estimatedGrossMarginPct =
    basePrice > 0 ? Math.round((estimatedGrossProfit / basePrice) * 100) : 0;

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSubmitting) return;

    setErrorMessage(null);

    if (!currentOutlet) {
      setErrorMessage('Outlet aktif belum dipilih. Pastikan bisnis Anda memiliki outlet aktif.');
      return;
    }

    const cleanName = name.trim();
    if (!cleanName) {
      setErrorMessage('Nama minuman / makanan wajib diisi.');
      return;
    }

    const cleanCategory = category.trim();
    if (!cleanCategory) {
      setErrorMessage('Kategori menu wajib diisi.');
      return;
    }
    if (cleanCategory.length > 80) {
      setErrorMessage('Nama kategori menu maksimal 80 karakter.');
      return;
    }

    if (basePrice <= 0) {
      setErrorMessage('Harga jual dasar harus lebih besar dari Rp 0.');
      return;
    }

    const invalidRecipeRow = recipeItems.find((item) => !item.amount || item.amount <= 0);
    if (invalidRecipeRow) {
      setErrorMessage(
        `Takaran untuk bahan "${invalidRecipeRow.ingredientName}" harus lebih besar dari 0 atau hapus baris tersebut.`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const variants = hasLargeVariant
        ? [
            { id: 'v_reg', name: 'Regular', priceAdjustment: 0, hppAdjustment: 0 },
            { id: 'v_lrg', name: 'Large', priceAdjustment: largeExtraPrice, hppAdjustment: 1000 }
          ]
        : [];

      repo.addProduct({
        outletId: currentOutlet.id,
        name: cleanName,
        category: cleanCategory,
        basePrice,
        description: description.trim() || undefined,
        isAvailable: true,
        variants,
        modifiers: [
          { id: 'm_shot', name: 'Extra Shot Espresso', price: 5000 },
          { id: 'm_less_sugar', name: 'Less Sugar', price: 0 }
        ],
        recipe:
          recipeItems.length > 0
            ? {
                id: 'rcp_' + Math.random().toString(36).substring(2, 8),
                productId: '',
                items: recipeItems,
                totalHPP: calculatedHPP,
                updatedAt: new Date().toISOString()
              }
            : undefined
      });

      if (onSuccess) {
        onSuccess();
      }
      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Gagal menyimpan menu dan resep. Silakan coba lagi.');
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title="Tambah Menu & Resep HPP Baru"
      subtitle="Daftarkan menu baru, atur harga jual dasar, dan susun komposisi takaran bahan baku untuk kalkulasi HPP otomatis"
      maxWidth="xl"
      footer={
        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <div className="hidden sm:flex items-center gap-2 text-xs text-muted">
            <Calculator className="w-4 h-4 text-brand shrink-0" />
            <span>
              Total HPP: <strong className="text-ink tabular-nums">{formatIDR(calculatedHPP)}</strong>
              {' · '}
              Estimasi Laba Kotor:{' '}
              <strong
                className={`tabular-nums ${
                  estimatedGrossProfit >= 0 ? 'text-ok-ink' : 'text-danger-ink'
                }`}
              >
                {formatIDR(estimatedGrossProfit)} ({estimatedGrossMarginPct}%)
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isSubmitting}
              className="flex-1 sm:flex-initial min-w-[100px] min-h-[44px]"
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="primary"
              isLoading={isSubmitting}
              disabled={isSubmitting}
              onClick={() => handleSubmit()}
              className="flex-1 sm:flex-initial min-w-[170px] min-h-[44px]"
            >
              {isSubmitting ? 'Menyimpan...' : 'Simpan Menu & Resep'}
            </Button>
          </div>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5 pb-1">
        {/* Error Alert Banner (Preserves all user inputs) */}
        {errorMessage && (
          <div
            role="alert"
            className="p-3.5 rounded-2xl bg-danger/10 border border-danger-ink/30 text-danger-ink text-xs font-semibold flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex-1 leading-relaxed">{errorMessage}</div>
          </div>
        )}

        {/* SECTION 1: INFORMASI MENU & HARGA JUAL */}
        <div className="p-4 rounded-2xl bg-canvas/70 border border-line/80 space-y-3.5">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-brand">
            <Layers className="w-4 h-4 text-accent-ink" />
            <span>1. Informasi Menu & Harga Jual</span>
          </div>

          <Input
            label="Nama Minuman / Makanan"
            required
            placeholder="Contoh: Es Kopi Susu Gula Aren / Caramel Macchiato"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (errorMessage) setErrorMessage(null);
            }}
            autoFocus
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <Input
                label="Kategori Menu"
                required
                list={existingCategories.length > 0 ? 'khaeflow-menu-categories' : undefined}
                maxLength={80}
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="Ketik kategori menu, misal: Kopi Susu Series"
              />
              {existingCategories.length > 0 && (
                <datalist id="khaeflow-menu-categories">
                  {existingCategories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              )}
            </div>

            <Input
              label="Harga Jual Dasar (Rp)"
              type="text"
              inputMode="numeric"
              required
              value={basePriceStr}
              onChange={(e) => {
                setBasePriceStr(e.target.value.replace(/[^0-9]/g, ''));
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="Contoh: 24000"
              helperText={`Harga jual dasar per porsi: ${formatIDR(basePrice)}`}
              className="font-bold tabular-nums"
            />
          </div>

          <Input
            label="Deskripsi Singkat Menu (Opsional)"
            placeholder="Contoh: Perpaduan double shot espresso arabika dengan susu segar dan gula aren murni."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          {/* Varian Ukuran */}
          <div className="pt-2 border-t border-line/70">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="font-bold text-ink text-xs block">
                  Aktifkan Varian Ukuran (Regular & Large)
                </span>
                <span className="text-[11px] text-muted">
                  Otomatis menyediakan pilihan ukuran cup saat kasir memilih menu di POS
                </span>
              </div>
              <input
                type="checkbox"
                checked={hasLargeVariant}
                onChange={(e) => setHasLargeVariant(e.target.checked)}
                className="w-4 h-4 text-ink rounded cursor-pointer accent-strong shrink-0"
              />
            </div>

            {hasLargeVariant && (
              <div className="mt-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-surface border border-line/80 text-xs">
                <span className="text-muted font-medium">
                  Tambahan Harga Ukuran Large (Rp):
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={largeExtraPriceStr}
                    onChange={(e) => setLargeExtraPriceStr(e.target.value.replace(/[^0-9]/g, ''))}
                    className="w-full sm:w-36 px-3 py-1.5 rounded-xl border border-line bg-canvas font-bold tabular-nums text-ink focus:ring-2 focus:ring-accent focus:outline-none min-h-[38px]"
                    placeholder="4000"
                  />
                  <span className="text-[11px] font-bold text-brand whitespace-nowrap tabular-nums">
                    +{formatIDR(largeExtraPrice)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* SECTION 2: KOMPOSISI RESEP & KALKULASI HPP OTOMATIS */}
        <div className="p-4 rounded-2xl bg-canvas border border-line/90 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-ink">
              <Calculator className="w-4 h-4 text-accent-ink shrink-0" />
              <span>2. Komposisi Resep & Kalkulasi HPP</span>
            </div>
            <span className="text-[11px] font-semibold text-muted">
              {recipeItems.length} bahan dipilih
            </span>
          </div>

          {/* Ringkasan Harga Jual, Total HPP, dan Estimasi Laba Kotor (Margin Kotor) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl bg-surface border border-line/80 flex flex-col justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
                Harga Jual Dasar
              </span>
              <span className="text-sm sm:text-base font-black text-ink tabular-nums mt-0.5">
                {formatIDR(basePrice)}
              </span>
              <span className="text-[10px] text-muted mt-0.5">Per porsi regular</span>
            </div>

            <div className="p-3 rounded-xl bg-surface border border-line/80 flex flex-col justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
                Total HPP Resep
              </span>
              <span className="text-sm sm:text-base font-black text-brand tabular-nums mt-0.5">
                {formatIDR(calculatedHPP)}
              </span>
              <span className="text-[10px] text-muted mt-0.5">
                Akumulasi biaya {recipeItems.length} bahan
              </span>
            </div>

            <div
              className={`p-3 rounded-xl border flex flex-col justify-between ${
                estimatedGrossProfit >= 0
                  ? 'bg-ok/5 border-ok-ink/25'
                  : 'bg-danger/5 border-danger-ink/25'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
                  Estimasi Laba Kotor
                </span>
                <TrendingUp
                  className={`w-3.5 h-3.5 shrink-0 ${
                    estimatedGrossProfit >= 0 ? 'text-ok-ink' : 'text-danger-ink'
                  }`}
                />
              </div>
              <span
                className={`text-sm sm:text-base font-black tabular-nums mt-0.5 ${
                  estimatedGrossProfit >= 0 ? 'text-ok-ink' : 'text-danger-ink'
                }`}
              >
                {formatIDR(estimatedGrossProfit)}
              </span>
              <span
                className={`text-[10px] font-bold tabular-nums mt-0.5 ${
                  estimatedGrossProfit >= 0 ? 'text-ok-ink' : 'text-danger-ink'
                }`}
              >
                Margin Kotor: {estimatedGrossMarginPct}% (sebelum biaya operasional)
              </span>
            </div>
          </div>

          {/* Pemilihan & Penambahan Bahan Baku */}
          {ingredients.length === 0 ? (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed">
              Belum ada bahan baku yang terdaftar di gudang bisnis Anda. Anda tetap dapat menyimpan menu ini sekarang, lalu mengatur takaran resep setelah menambahkan stok di sub-tab <strong>Bahan Baku</strong>.
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-surface border border-line/90 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="text-xs font-extrabold text-ink flex items-center gap-1.5">
                  <PackageCheck className="w-3.5 h-3.5 text-brand" />
                  <span>Pilih & Tambahkan Bahan Baku ke Resep</span>
                </label>

                {ingredients.length > 3 && (
                  <div className="relative w-full sm:w-56">
                    <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={ingredientSearch}
                      onChange={(e) => setIngredientSearch(e.target.value)}
                      placeholder="Cari nama bahan..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-line bg-canvas text-xs font-medium text-ink focus:ring-2 focus:ring-accent focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {filteredIngredients.length === 0 ? (
                <div className="p-3 rounded-xl bg-subtle border border-dashed border-line text-center text-xs text-muted">
                  Tidak ada bahan baku yang cocok dengan pencarian "{ingredientSearch}".
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  {/* Dropdown Bahan Baku */}
                  <div className="sm:col-span-6">
                    <label className="block text-[11px] font-bold text-muted mb-1">
                      Bahan Baku Gudang
                    </label>
                    <select
                      value={effectiveSelectedIngredientId}
                      onChange={(e) => {
                        setSelectedIngredientId(e.target.value);
                        if (recipeError) setRecipeError(null);
                      }}
                      className="w-full px-3 py-2.5 rounded-xl border border-line bg-canvas text-xs font-bold text-ink focus:ring-2 focus:ring-accent focus:outline-none min-h-[42px]"
                    >
                      {filteredIngredients.map((ing) => (
                        <option key={ing.id} value={ing.id}>
                          {ing.name} — {formatIDR(ing.costPerUnit)}/{ing.unit} (Stok: {ing.currentStock} {ing.unit})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Input Takaran & Satuan */}
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-bold text-muted mb-1">
                      Takaran ({selectedIngredientObj?.unit || 'unit'})
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={ingredientAmountStr}
                        onChange={(e) => {
                          setIngredientAmountStr(e.target.value.replace(/[^0-9.]/g, ''));
                          if (recipeError) setRecipeError(null);
                        }}
                        className="w-full pl-3 pr-10 py-2.5 rounded-xl border border-line bg-canvas text-xs font-bold tabular-nums text-ink focus:ring-2 focus:ring-accent focus:outline-none min-h-[42px]"
                        placeholder="18"
                      />
                      <span className="absolute right-3 text-[11px] font-extrabold text-brand pointer-events-none">
                        {selectedIngredientObj?.unit || ''}
                      </span>
                    </div>
                  </div>

                  {/* Tombol Tambah Bahan */}
                  <div className="sm:col-span-3">
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      onClick={handleAddRecipeItem}
                      leftIcon={<Plus className="w-3.5 h-3.5" />}
                      className="w-full min-h-[42px] whitespace-nowrap"
                    >
                      Tambah Bahan
                    </Button>
                  </div>
                </div>
              )}

              {/* Preview HPP Bahan yang sedang dipilih */}
              {selectedIngredientObj && ingredientAmount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-muted">
                  <span>
                    Estimasi biaya takaran:{' '}
                    <strong className="text-ink tabular-nums">
                      {ingredientAmount} {selectedIngredientObj.unit} × {formatIDR(selectedIngredientObj.costPerUnit)}/{selectedIngredientObj.unit}
                    </strong>
                  </span>
                  <span className="font-bold text-brand tabular-nums">
                    = {formatIDR(previewItemCost)}
                  </span>
                </div>
              )}

              {recipeError && (
                <div className="text-xs font-semibold text-danger-ink flex items-center gap-1.5 pt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{recipeError}</span>
                </div>
              )}
            </div>
          )}

          {/* Daftar Baris Bahan Resep */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted">
                Daftar Takaran Bahan per Porsi ({recipeItems.length})
              </span>
              {recipeItems.length > 0 && (
                <span className="text-[11px] font-bold text-brand tabular-nums">
                  Subtotal HPP: {formatIDR(calculatedHPP)}
                </span>
              )}
            </div>

            {recipeItems.length === 0 ? (
              <div className="p-5 rounded-xl bg-surface/80 border border-dashed border-line text-center text-xs text-muted">
                Belum ada bahan baku yang ditambahkan ke resep menu ini. Pilih bahan baku dan klik <strong>Tambah Bahan</strong> di atas.
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                {recipeItems.map((item, idx) => {
                  const ingRef = ingredients.find((i) => i.id === item.ingredientId);
                  const unitCost = ingRef ? ingRef.costPerUnit : item.amount > 0 ? Math.round(item.cost / item.amount) : 0;
                  return (
                    <div
                      key={item.ingredientId || idx}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-surface border border-line/90 shadow-2xs text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-ink truncate">{item.ingredientName}</div>
                        <div className="text-[11px] text-muted tabular-nums">
                          Harga satuan: {formatIDR(unitCost)} / {item.unit}
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                        {/* Input edit takaran langsung di baris resep */}
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Takaran ${item.ingredientName}`}
                            value={String(item.amount)}
                            onChange={(e) => handleUpdateRecipeItemAmount(idx, e.target.value)}
                            className="w-20 px-2.5 py-1.5 rounded-lg border border-line bg-canvas text-xs font-bold tabular-nums text-right text-ink focus:ring-2 focus:ring-accent focus:outline-none min-h-[34px]"
                          />
                          <span className="text-xs font-bold text-muted w-7">
                            {item.unit}
                          </span>
                        </div>

                        {/* HPP per bahan */}
                        <div className="min-w-[85px] text-right">
                          <span className="font-black text-brand tabular-nums block">
                            {formatIDR(item.cost)}
                          </span>
                          <span className="text-[10px] text-muted block">HPP Bahan</span>
                        </div>

                        {/* Tombol Hapus Baris Bahan */}
                        <button
                          type="button"
                          onClick={() => handleRemoveRecipeItem(idx)}
                          className="w-8 h-8 rounded-lg text-danger-ink hover:bg-danger/10 flex items-center justify-center transition cursor-pointer shrink-0"
                          title={`Hapus ${item.ingredientName}`}
                          aria-label={`Hapus ${item.ingredientName}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </form>
    </Modal>
  );
};
