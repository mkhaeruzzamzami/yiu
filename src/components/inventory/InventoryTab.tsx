import React, { useEffect, useMemo, useState } from 'react';
import { repo } from '../../services/store';
import type { Ingredient, IngredientType, Product, Recipe, RecipeItem, StockMovement, UnitType } from '../../types';
import { INGREDIENT_UNIT_GROUPS } from '../../shared/units';
import { formatIDR, formatDateTime } from '../../utils/formatters';
import { Button, Input, Select, Badge, Modal, EmptyState, ExportMenu } from '../common';
import { AddProductModal } from '../pos/AddProductModal';
import {
  IngredientTypeToggle,
  PrepRecipeDraftRow,
  PrepRecipeFormSection,
  formatIdrDecimal,
  validateAndBuildPrepRecipePayload
} from './PrepRecipeFormSection';
import { ProducePrepModal } from './ProducePrepModal';
import {
  Package,
  History,
  Plus,
  AlertTriangle,
  Search,
  X,
  Trash2,
  DollarSign,
  Sliders,
  Coffee,
  Edit3,
  ShoppingCart,
  Flame,
  Zap,
  FlaskConical
} from 'lucide-react';

const MOVEMENT_TYPE_LABEL: Record<StockMovement['type'], string> = {
  PURCHASE: 'Pembelian',
  RESTOCK: 'Restock',
  USAGE: 'Penggunaan',
  POS_SALE: 'Auto-Deduct POS',
  ADJUSTMENT: 'Opname Fisik',
  WASTE: 'Waste / Rusak',
  INCIDENT: 'Insiden'
};

export const InventoryTab: React.FC = () => {
  const currentUser = repo.getCurrentUser();
  const currentOutlet = repo.getCurrentOutlet();
  const ingredients = repo.getIngredients();
  const products = repo.getProducts();
  const stockMovements = repo.getStockMovements();

  const [activeSubTab, setActiveSubTab] = useState<'INGREDIENTS' | 'RECIPES' | 'MOVEMENTS'>('INGREDIENTS');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | Ingredient['category']>('ALL');
  const [stockStatusFilter, setStockStatusFilter] = useState<'ALL' | 'LOW_STOCK' | 'SAFE'>('ALL');
  const [movementTypeFilter, setMovementTypeFilter] = useState<'ALL' | StockMovement['type']>('ALL');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Modals
  const [showAddIngredient, setShowAddIngredient] = useState(false);
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [purchaseTarget, setPurchaseTarget] = useState<Ingredient | null>(null);
  const [usageTarget, setUsageTarget] = useState<Ingredient | null>(null);
  const [opnameTarget, setOpnameTarget] = useState<Ingredient | null>(null);
  const [editIngredientTarget, setEditIngredientTarget] = useState<Ingredient | null>(null);
  const [producePrepTarget, setProducePrepTarget] = useState<Ingredient | null>(null);
  const [deleteIngredientTarget, setDeleteIngredientTarget] = useState<Ingredient | null>(null);
  const [isDeletingIngredient, setIsDeletingIngredient] = useState(false);
  const [deleteIngredientError, setDeleteIngredientError] = useState<string | null>(null);
  const [editingRecipeProduct, setEditingRecipeProduct] = useState<Product | null>(null);

  // New Ingredient form
  const [newIngType, setNewIngType] = useState<IngredientType>('raw');
  const [newIngName, setNewIngName] = useState('');
  const [newIngCat, setNewIngCat] = useState<string>('');
  const [newIngUnit, setNewIngUnit] = useState<UnitType>('g');
  const [newIngCost, setNewIngCost] = useState<string>('200');
  const [newIngStock, setNewIngStock] = useState<string>('1000');
  const [newIngMinStock, setNewIngMinStock] = useState<string>('200');
  const [newIngSupplier, setNewIngSupplier] = useState('');
  const [newIngPrepYield, setNewIngPrepYield] = useState<string>('1000');
  const [newIngPrepRows, setNewIngPrepRows] = useState<PrepRecipeDraftRow[]>([
    { ingredientId: '', amount: '' }
  ]);
  const [addIngFormError, setAddIngFormError] = useState<string | null>(null);

  // Purchase / Pembelian form
  const [purchaseAmount, setPurchaseAmount] = useState<string>('1000');
  const [purchaseCostPerUnit, setPurchaseCostPerUnit] = useState<string>('');
  const [purchaseSupplier, setPurchaseSupplier] = useState('');
  const [purchaseNotes, setPurchaseNotes] = useState('');

  // Usage / Penggunaan form
  const [usageAmount, setUsageAmount] = useState<string>('50');
  const [usageType, setUsageType] = useState<'USAGE' | 'WASTE'>('USAGE');
  const [usageReason, setUsageReason] = useState('');
  const [usageError, setUsageError] = useState<string | null>(null);

  // Opname form
  const [opnameActual, setOpnameActual] = useState<number>(0);
  const [opnameReason, setOpnameReason] = useState('');

  // Edit Ingredient form
  const [editIngType, setEditIngType] = useState<IngredientType>('raw');
  const [editIngName, setEditIngName] = useState('');
  const [editIngCat, setEditIngCat] = useState<string>('');
  const [editIngCost, setEditIngCost] = useState('0');
  const [editIngMinStock, setEditIngMinStock] = useState('0');
  const [editIngSupplier, setEditIngSupplier] = useState('');
  const [editIngPrepYield, setEditIngPrepYield] = useState<string>('');
  const [editIngPrepRows, setEditIngPrepRows] = useState<PrepRecipeDraftRow[]>([
    { ingredientId: '', amount: '' }
  ]);
  const [editIngFormError, setEditIngFormError] = useState<string | null>(null);

  // Recipe Editor state
  const [editProdName, setEditProdName] = useState<string>('');
  const [editProdPrice, setEditProdPrice] = useState<string>('0');
  const [recipeItems, setRecipeItems] = useState<RecipeItem[]>([]);
  const [selectedIngredientId, setSelectedIngredientId] = useState<string>('');
  const [ingredientAmount, setIngredientAmount] = useState<string>('18');

  const isOwnerOrAdmin = currentUser?.role === 'OWNER' || currentUser?.role === 'ADMIN';
  const canProducePrep =
    currentUser?.role === 'OWNER' ||
    currentUser?.role === 'ADMIN' ||
    currentUser?.role === 'KARYAWAN';

  const activeOutletRawIngredients = useMemo(() => {
    return ingredients.filter(
      (ing) =>
        (!currentOutlet || ing.outletId === currentOutlet.id) &&
        (ing.ingredientType ?? 'raw') === 'raw'
    );
  }, [ingredients, currentOutlet?.id]);

  const rawUsedInPrepNamesMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const ing of ingredients) {
      if (ing.ingredientType === 'prep' && Array.isArray(ing.prepRecipe)) {
        for (const item of ing.prepRecipe) {
          if (!item?.ingredientId) continue;
          const existing = map.get(item.ingredientId) || [];
          if (!existing.includes(ing.name)) {
            existing.push(ing.name);
          }
          map.set(item.ingredientId, existing);
        }
      }
    }
    return map;
  }, [ingredients]);

  const availableIngredientCategories = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const ing of ingredients) {
      const cat = (ing.category || '').trim();
      if (cat && !seen.has(cat.toLowerCase())) {
        seen.add(cat.toLowerCase());
        list.push(cat);
      }
    }
    return list;
  }, [ingredients]);

  const handleAddIngredient = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentOutlet) return;
    setErrorBanner(null);
    setAddIngFormError(null);
    const cleanName = newIngName.trim();
    const cleanCategory = newIngCat.trim();
    if (!cleanName) {
      setAddIngFormError('Nama bahan baku wajib diisi.');
      return;
    }
    if (!cleanCategory) {
      setAddIngFormError('Kategori bahan baku wajib diisi.');
      return;
    }
    if (cleanCategory.length > 80) {
      setAddIngFormError('Kategori bahan baku maksimal 80 karakter.');
      return;
    }

    if (newIngType === 'prep') {
      const check = validateAndBuildPrepRecipePayload(
        newIngPrepRows,
        activeOutletRawIngredients,
        newIngPrepYield
      );
      if (!check.valid || !check.prepRecipe || !check.prepYieldQty) {
        setAddIngFormError(check.error || 'Komposisi resep batch tidak valid.');
        return;
      }

      try {
        repo.addIngredient({
          outletId: currentOutlet.id,
          name: cleanName,
          category: cleanCategory,
          unit: newIngUnit,
          costPerUnit: check.estimatedCostPerUnit ?? 0,
          currentStock: Math.max(0, Number(newIngStock) || 0),
          minimumStock: Math.max(0, Number(newIngMinStock) || 0),
          supplierName: newIngSupplier.trim() || undefined,
          ingredientType: 'prep',
          prepYieldQty: check.prepYieldQty,
          prepRecipe: check.prepRecipe
        });
        setShowAddIngredient(false);
        setNewIngType('raw');
        setNewIngName('');
        setNewIngCat('');
        setNewIngSupplier('');
        setNewIngStock('0');
        setNewIngPrepYield('1000');
        setNewIngPrepRows([{ ingredientId: '', amount: '' }]);
      } catch (err: any) {
        setAddIngFormError(err?.message || 'Gagal menambah bahan olahan / batch.');
      }
      return;
    }

    try {
      repo.addIngredient({
        outletId: currentOutlet.id,
        name: cleanName,
        category: cleanCategory,
        unit: newIngUnit,
        costPerUnit: Math.max(0, Number(newIngCost) || 0),
        currentStock: Math.max(0, Number(newIngStock) || 0),
        minimumStock: Math.max(0, Number(newIngMinStock) || 0),
        supplierName: newIngSupplier.trim() || undefined,
        ingredientType: 'raw',
        prepYieldQty: undefined,
        prepRecipe: undefined
      });
      setShowAddIngredient(false);
      setNewIngName('');
      setNewIngCat('');
      setNewIngSupplier('');
    } catch (err: any) {
      setAddIngFormError(err?.message || 'Gagal menambah bahan baku.');
    }
  };

  const openDeleteIngredientModal = (ing: Ingredient) => {
    setDeleteIngredientError(null);
    setDeleteIngredientTarget(ing);
  };

  const handleConfirmDeleteIngredient = async () => {
    if (!deleteIngredientTarget) return;
    setIsDeletingIngredient(true);
    setDeleteIngredientError(null);
    try {
      await repo.deleteIngredient(deleteIngredientTarget.id);
      setDeleteIngredientTarget(null);
    } catch (err: any) {
      setDeleteIngredientError(err?.message || 'Gagal menghapus bahan baku.');
    } finally {
      setIsDeletingIngredient(false);
    }
  };

  const openPurchaseModal = (ing: Ingredient) => {
    setPurchaseTarget(ing);
    setPurchaseAmount('1000');
    setPurchaseCostPerUnit(String(ing.costPerUnit));
    setPurchaseSupplier(ing.supplierName || '');
    setPurchaseNotes('');
  };

  const handlePurchaseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchaseTarget) return;
    setErrorBanner(null);
    try {
      const parsedCost =
        purchaseCostPerUnit.trim() !== '' ? Math.max(0, Number(purchaseCostPerUnit) || 0) : undefined;
      repo.restockIngredient(
        purchaseTarget.id,
        Number(purchaseAmount),
        purchaseSupplier,
        purchaseNotes,
        parsedCost,
        'PURCHASE'
      );
      setPurchaseTarget(null);
      setPurchaseSupplier('');
      setPurchaseNotes('');
    } catch (err: any) {
      setErrorBanner(err?.message || 'Gagal mencatat pembelian bahan baku.');
    }
  };

  const openUsageModal = (ing: Ingredient) => {
    setUsageTarget(ing);
    setUsageAmount('50');
    setUsageType('USAGE');
    setUsageReason('');
    setUsageError(null);
  };

  const handleUsageSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!usageTarget) return;
    setUsageError(null);
    try {
      repo.useIngredient(
        usageTarget.id,
        Number(usageAmount),
        usageType,
        usageReason.trim() || (usageType === 'USAGE' ? 'Penggunaan operasional bar' : 'Bahan kedaluwarsa / rusak')
      );
      setUsageTarget(null);
      setUsageReason('');
    } catch (err: any) {
      setUsageError(err?.message || 'Gagal mencatat penggunaan bahan baku.');
    }
  };

  const handleOpnameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!opnameTarget) return;
    repo.adjustStock(opnameTarget.id, Number(opnameActual), opnameReason || 'Penyesuaian Fisik Opname');
    setOpnameTarget(null);
    setOpnameReason('');
  };

  const openEditIngredientModal = (ing: Ingredient) => {
    setEditIngredientTarget(ing);
    setEditIngType(ing.ingredientType === 'prep' ? 'prep' : 'raw');
    setEditIngName(ing.name);
    setEditIngCat(ing.category);
    setEditIngCost(String(ing.costPerUnit));
    setEditIngMinStock(String(ing.minimumStock));
    setEditIngSupplier(ing.supplierName || '');
    setEditIngPrepYield(
      ing.prepYieldQty !== undefined && ing.prepYieldQty !== null && ing.prepYieldQty > 0
        ? String(ing.prepYieldQty)
        : '1000'
    );
    setEditIngPrepRows(
      Array.isArray(ing.prepRecipe) && ing.prepRecipe.length > 0
        ? ing.prepRecipe.map((item) => ({
            ingredientId: item.ingredientId,
            amount: String(item.amount)
          }))
        : [{ ingredientId: '', amount: '' }]
    );
    setEditIngFormError(null);
  };

  const handleEditIngredientSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editIngredientTarget) return;
    setErrorBanner(null);
    setEditIngFormError(null);
    const cleanCategory = editIngCat.trim();
    if (!cleanCategory) {
      setEditIngFormError('Kategori bahan baku wajib diisi.');
      return;
    }
    if (cleanCategory.length > 80) {
      setEditIngFormError('Kategori bahan baku maksimal 80 karakter.');
      return;
    }

    if (editIngType === 'prep') {
      const candidateRaws = ingredients.filter(
        (ing) =>
          ing.outletId === editIngredientTarget.outletId &&
          ing.id !== editIngredientTarget.id &&
          (ing.ingredientType ?? 'raw') === 'raw'
      );
      const check = validateAndBuildPrepRecipePayload(
        editIngPrepRows,
        candidateRaws,
        editIngPrepYield
      );
      if (!check.valid || !check.prepRecipe || !check.prepYieldQty) {
        setEditIngFormError(check.error || 'Komposisi resep batch tidak valid.');
        return;
      }

      try {
        repo.updateIngredient(editIngredientTarget.id, {
          name: editIngName.trim() || editIngredientTarget.name,
          category: cleanCategory,
          costPerUnit: check.estimatedCostPerUnit ?? editIngredientTarget.costPerUnit,
          minimumStock: Math.max(0, Number(editIngMinStock) || 0),
          supplierName: editIngSupplier.trim() || undefined,
          ingredientType: 'prep',
          prepYieldQty: check.prepYieldQty,
          prepRecipe: check.prepRecipe
        });
        setEditIngredientTarget(null);
      } catch (err: any) {
        setEditIngFormError(err?.message || 'Gagal memperbarui bahan olahan / batch.');
      }
      return;
    }

    try {
      repo.updateIngredient(editIngredientTarget.id, {
        name: editIngName.trim() || editIngredientTarget.name,
        category: cleanCategory,
        costPerUnit: Math.max(0, Number(editIngCost) || 0),
        minimumStock: Math.max(0, Number(editIngMinStock) || 0),
        supplierName: editIngSupplier.trim() || undefined,
        ingredientType: 'raw',
        prepYieldQty: undefined,
        prepRecipe: undefined
      });
      setEditIngredientTarget(null);
    } catch (err: any) {
      setEditIngFormError(err?.message || 'Gagal memperbarui parameter bahan baku.');
    }
  };

  // Recipe Editing Handlers
  const handleOpenRecipeModal = (product: Product) => {
    setEditingRecipeProduct(product);
    setEditProdName(product.name);
    setEditProdPrice(String(product.basePrice));
    setRecipeItems(product.recipe ? [...product.recipe.items] : []);
    const firstIng = ingredients[0];
    if (firstIng) {
      setSelectedIngredientId(firstIng.id);
    }
    setIngredientAmount('18');
  };

  const handleAddRecipeItem = () => {
    const ing = ingredients.find((i) => i.id === selectedIngredientId);
    const amountNum = Number(ingredientAmount);
    if (!ing || !amountNum || amountNum <= 0) return;

    const cost = Math.round(ing.costPerUnit * amountNum);
    const existingIndex = recipeItems.findIndex((r) => r.ingredientId === ing.id);

    if (existingIndex > -1) {
      const updated = [...recipeItems];
      const existingItem = updated[existingIndex];
      if (existingItem) {
        const nextAmount = existingItem.amount + amountNum;
        updated[existingIndex] = {
          ...existingItem,
          amount: nextAmount,
          cost: Math.round(nextAmount * ing.costPerUnit)
        };
      }
      setRecipeItems(updated);
    } else {
      setRecipeItems([
        ...recipeItems,
        {
          ingredientId: ing.id,
          ingredientName: ing.name,
          amount: amountNum,
          unit: ing.unit,
          cost
        }
      ]);
    }
  };

  const handleRemoveRecipeItem = (index: number) => {
    setRecipeItems(recipeItems.filter((_, idx) => idx !== index));
  };

  const handleSaveRecipe = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecipeProduct) return;

    const calculatedTotalHPP = recipeItems.reduce((sum, item) => sum + item.cost, 0);
    const parsedPrice = Math.max(0, Number(editProdPrice) || editingRecipeProduct.basePrice);

    const updatedRecipe: Recipe = {
      id: editingRecipeProduct.recipe?.id || 'rcp_' + Math.random().toString(36).substring(2, 8),
      productId: editingRecipeProduct.id,
      items: recipeItems,
      totalHPP: calculatedTotalHPP,
      updatedAt: new Date().toISOString()
    };

    repo.updateProduct(editingRecipeProduct.id, {
      name: editProdName.trim() || editingRecipeProduct.name,
      basePrice: parsedPrice,
      recipe: recipeItems.length > 0 ? updatedRecipe : undefined
    });

    setEditingRecipeProduct(null);
  };

  // Filtered ingredients
  const filteredIngredients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ingredients.filter((i) => {
      const matchSearch =
        !q ||
        i.name.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        (i.supplierName || '').toLowerCase().includes(q);
      const matchCat = categoryFilter === 'ALL' || i.category === categoryFilter;
      const isLow = i.currentStock <= i.minimumStock;
      const matchStatus =
        stockStatusFilter === 'ALL' ||
        (stockStatusFilter === 'LOW_STOCK' && isLow) ||
        (stockStatusFilter === 'SAFE' && !isLow);
      return matchSearch && matchCat && matchStatus;
    });
  }, [ingredients, search, categoryFilter, stockStatusFilter]);

  // Filtered products for recipes
  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(
      (p) =>
        !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)
    );
  }, [products, search]);

  // Filtered movements
  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stockMovements.filter((m) => {
      const matchType = movementTypeFilter === 'ALL' || m.type === movementTypeFilter;
      const matchSearch =
        !q ||
        m.ingredientName.toLowerCase().includes(q) ||
        m.reason.toLowerCase().includes(q) ||
        m.performedBy.toLowerCase().includes(q);
      return matchType && matchSearch;
    });
  }, [stockMovements, search, movementTypeFilter]);

  // Inventory analytics metrics
  const lowStockIngredients = ingredients.filter((i) => i.currentStock <= i.minimumStock);
  const lowStockCount = lowStockIngredients.length;
  const productsWithRecipeCount = products.filter(
    (p) => p.recipe && p.recipe.items.length > 0
  ).length;
  const totalValuation = ingredients.reduce((sum, i) => sum + i.currentStock * i.costPerUnit, 0);

  // Live recipe HPP calculation for modal
  const modalBasePrice = Math.max(0, Number(editProdPrice) || 0);
  const modalCalculatedHPP = recipeItems.reduce((sum, item) => sum + item.cost, 0);
  const modalMarginRp = modalBasePrice - modalCalculatedHPP;
  const modalMarginPercent =
    modalBasePrice > 0 ? Math.round((modalMarginRp / modalBasePrice) * 100) : 0;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Header & Sub-tab switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 bg-surface p-4 sm:p-5 rounded-2xl sm:rounded-3xl shadow-xs border border-line/80">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-ink">
            Bahan Baku & Otomatisasi Resep POS
          </h2>
          <p className="text-xs text-brand mt-0.5 leading-relaxed max-w-2xl">
            Kelola stok bahan baku, batas minimum, dan pemotongan otomatis berbasis resep POS.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Sub-tab segmented switch */}
          <div className="flex p-1 bg-canvas rounded-2xl border border-line/80 text-xs font-bold overflow-x-auto scrollbar-none">
            <button
              type="button"
              onClick={() => setActiveSubTab('INGREDIENTS')}
              className={`px-3 sm:px-3.5 py-1.5 rounded-xl transition cursor-pointer min-h-[36px] whitespace-nowrap ${
                activeSubTab === 'INGREDIENTS'
                  ? 'bg-panel text-on-panel shadow-xs'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Stok Bahan ({ingredients.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('RECIPES')}
              className={`px-3 sm:px-3.5 py-1.5 rounded-xl transition cursor-pointer min-h-[36px] whitespace-nowrap ${
                activeSubTab === 'RECIPES'
                  ? 'bg-panel text-on-panel shadow-xs'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Resep & Auto-Deduct ({products.length})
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
              Riwayat Pembelian & Pakai ({stockMovements.length})
            </button>
          </div>

          <ExportMenu
            compact
            label={
              activeSubTab === 'INGREDIENTS'
                ? 'Export Bahan Baku'
                : activeSubTab === 'RECIPES'
                ? 'Export Resep & HPP'
                : 'Export Kartu Stok'
            }
            options={() => {
              const tenantName = repo.getCurrentTenant()?.name;
              if (activeSubTab === 'INGREDIENTS') {
                return {
                  filename: `laporan-stok-bahan-baku-${currentOutlet?.code || 'outlet'}`,
                  title: 'Laporan Stok Bahan Baku Real-Time, Stok Minimum & Valuasi',
                  subtitle: 'Digunakan untuk Stock Opname fisik & daftar pembelian ke Supplier',
                  tenantName,
                  outletName: currentOutlet?.name,
                  generatedBy: currentUser?.name,
                  summaryItems: [
                    { label: 'Total Item Bahan', value: `${ingredients.length} Item` },
                    { label: 'Dibawah Stok Minimum', value: `${lowStockCount} Item` },
                    { label: 'Valuasi Stok Gudang', value: formatIDR(totalValuation) }
                  ],
                  columns: [
                    { header: 'Nama Bahan Baku', key: 'name', width: 1.8 },
                    { header: 'Kategori', key: 'category', width: 1 },
                    { header: 'Stok Saat Ini', key: 'stockText', width: 1, align: 'right' },
                    { header: 'Min. Stok', key: 'minStockText', width: 1, align: 'right' },
                    { header: 'Status', key: 'status', width: 1, align: 'center' },
                    { header: 'Harga / Unit', key: 'costFormatted', width: 1.1, align: 'right', isCurrency: true },
                    { header: 'Nilai Aset Total', key: 'valuationFormatted', width: 1.3, align: 'right', isCurrency: true },
                    { header: 'Supplier', key: 'supplier', width: 1.3 }
                  ],
                  rows: filteredIngredients.map((ing) => ({
                    name: ing.name,
                    category: ing.category,
                    stockText: `${ing.currentStock} ${ing.unit}`,
                    minStockText: `${ing.minimumStock} ${ing.unit}`,
                    status: ing.currentStock <= ing.minimumStock ? 'MIN. STOK' : 'AMAN',
                    costFormatted: formatIDR(ing.costPerUnit),
                    valuationFormatted: formatIDR(ing.currentStock * ing.costPerUnit),
                    supplier: ing.supplierName || '-'
                  }))
                };
              }
              if (activeSubTab === 'RECIPES') {
                return {
                  filename: `katalog-resep-hpp-${currentOutlet?.code || 'outlet'}`,
                  title: 'Katalog Menu, Resep Auto-Deduct POS & Analisis Margin HPP',
                  tenantName,
                  outletName: currentOutlet?.name,
                  generatedBy: currentUser?.name,
                  summaryItems: [
                    { label: 'Total Menu Aktif', value: `${products.length} Menu` },
                    { label: 'Auto-Deduct POS Aktif', value: `${productsWithRecipeCount} Menu` }
                  ],
                  columns: [
                    { header: 'Nama Menu', key: 'name', width: 1.6 },
                    { header: 'Kategori', key: 'category', width: 1 },
                    { header: 'Harga Jual', key: 'priceFormatted', width: 1.1, align: 'right', isCurrency: true },
                    { header: 'Total HPP Resep', key: 'hppFormatted', width: 1.1, align: 'right', isCurrency: true },
                    { header: 'Laba / Porsi', key: 'profitFormatted', width: 1.1, align: 'right', isCurrency: true },
                    { header: 'Margin (%)', key: 'marginPct', width: 0.8, align: 'center' },
                    { header: 'Komposisi Auto-Deduct POS', key: 'recipeDetails', width: 2.5 }
                  ],
                  rows: filteredProducts.map((p) => {
                    const hpp = p.recipe?.totalHPP || 0;
                    const profit = p.basePrice - hpp;
                    const pct = p.basePrice > 0 ? Math.round((profit / p.basePrice) * 100) : 0;
                    return {
                      name: p.name,
                      category: p.category,
                      priceFormatted: formatIDR(p.basePrice),
                      hppFormatted: formatIDR(hpp),
                      profitFormatted: formatIDR(profit),
                      marginPct: `${pct}%`,
                      recipeDetails:
                        p.recipe && p.recipe.items.length > 0
                          ? p.recipe.items.map((it) => `${it.ingredientName} (${it.amount}${it.unit})`).join(', ')
                          : 'Belum diatur'
                    };
                  })
                };
              }
              return {
                filename: `kartu-mutasi-bahan-baku-${currentOutlet?.code || 'outlet'}`,
                title: 'Riwayat Kartu Stok Bahan Baku (Pembelian / Penggunaan / Auto-Deduct POS)',
                tenantName,
                outletName: currentOutlet?.name,
                generatedBy: currentUser?.name,
                summaryItems: [
                  { label: 'Total Aktivitas Mutasi', value: `${filteredMovements.length} Transaksi` }
                ],
                columns: [
                  { header: 'Waktu Mutasi', key: 'createdAt', width: 1.3 },
                  { header: 'Bahan Baku', key: 'ingredientName', width: 1.5 },
                  { header: 'Jenis Aktivitas', key: 'typeLabel', width: 1.1 },
                  { header: 'Perubahan Jumlah', key: 'quantityText', width: 1.1, align: 'right' },
                  { header: 'Petugas', key: 'performedBy', width: 1.2 },
                  { header: 'Keterangan / Alasan', key: 'reason', width: 2.2 }
                ],
                rows: filteredMovements.map((m) => ({
                  createdAt: formatDateTime(m.timestamp),
                  ingredientName: m.ingredientName,
                  typeLabel: MOVEMENT_TYPE_LABEL[m.type] || m.type,
                  quantityText: `${m.quantityDelta > 0 ? '+' : ''}${m.quantityDelta} ${m.unit}`,
                  performedBy: m.performedBy,
                  reason: m.reason || '-'
                }))
              };
            }}
          />

          {isOwnerOrAdmin && (
            <div className="flex items-center gap-2">
              {activeSubTab !== 'RECIPES' && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setShowAddIngredient(true)}
                  leftIcon={<Plus className="w-3.5 h-3.5 text-accent-ink" />}
                >
                  Bahan Baru
                </Button>
              )}
              <Button
                variant={activeSubTab === 'RECIPES' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setShowAddProduct(true)}
                leftIcon={<Plus className="w-3.5 h-3.5 text-accent-ink" />}
              >
                Tambah Menu & Resep
              </Button>
            </div>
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

      {successBanner && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{successBanner}</span>
          <button
            type="button"
            onClick={() => setSuccessBanner(null)}
            className="text-emerald-700 hover:text-emerald-900 font-bold cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {!isOnline && ingredients.some((i) => i.ingredientType === 'prep') && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
          <span>Produksi batch hanya bisa dicatat saat online agar stok tidak konflik.</span>
        </div>
      )}

      {/* Real-Time Low Stock Alert Banner */}
      {lowStockCount > 0 && (
        <div className="p-3.5 sm:p-4 rounded-2xl bg-danger/5 border border-danger-ink/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs">
            <AlertTriangle className="w-4 h-4 text-danger-ink shrink-0 mt-0.5" />
            <div>
              <span className="font-black text-danger-ink">
                Peringatan Stok Minimum Real-Time ({lowStockCount} bahan baku):
              </span>{' '}
              <span className="text-ink font-medium">
                {lowStockIngredients
                  .slice(0, 4)
                  .map((i) => `${i.name} (${i.currentStock}/${i.minimumStock} ${i.unit})`)
                  .join(' · ')}
                {lowStockCount > 4 ? ` +${lowStockCount - 4} lainnya` : ''}
              </span>
            </div>
          </div>
          <Button
            variant="danger"
            size="sm"
            onClick={() => {
              setActiveSubTab('INGREDIENTS');
              setStockStatusFilter('LOW_STOCK');
            }}
            className="shrink-0 whitespace-nowrap"
          >
            Tampilkan Stok Menipis
          </Button>
        </div>
      )}

      {/* 4 KPI Overview Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        <div className="p-3.5 sm:p-4 rounded-2xl bg-surface border border-line/80 shadow-xs flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-[10px] sm:text-[11px] font-bold text-muted uppercase tracking-wider leading-tight line-clamp-2">
              Total Bahan Baku
            </span>
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-canvas border border-line/80 text-brand flex items-center justify-center shrink-0">
              <Package className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div className="text-base sm:text-xl xl:text-2xl font-black text-ink tabular-nums leading-tight break-words">
            {ingredients.length} Item
          </div>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-surface border border-line/80 shadow-xs flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-[10px] sm:text-[11px] font-bold text-muted uppercase tracking-wider leading-tight line-clamp-2">
              Di Bawah Min. Stok
            </span>
            <div
              className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center shrink-0 ${
                lowStockCount > 0
                  ? 'bg-danger/10 text-danger-ink'
                  : 'bg-ok/10 text-ok-ink'
              }`}
            >
              <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div
            className={`text-base sm:text-xl xl:text-2xl font-black tabular-nums leading-tight break-words ${
              lowStockCount > 0 ? 'text-danger-ink' : 'text-ok-ink'
            }`}
          >
            {lowStockCount} Bahan
          </div>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-surface border border-line/80 shadow-xs flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-[10px] sm:text-[11px] font-bold text-muted uppercase tracking-wider leading-tight line-clamp-2">
              Resep Auto-Deduct POS
            </span>
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-ok/10 text-ok-ink flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </div>
          <div className="text-base sm:text-xl xl:text-2xl font-black text-ok-ink tabular-nums leading-tight break-words">
            {productsWithRecipeCount} / {products.length} Menu
          </div>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-surface border border-line/80 shadow-xs flex flex-col justify-between gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-[10px] sm:text-[11px] font-bold text-muted uppercase tracking-wider leading-tight line-clamp-2">
              Valuasi Stok Tersimpan
            </span>
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-accent/15 text-ink flex items-center justify-center shrink-0">
              <DollarSign className="w-4 h-4 sm:w-5 sm:h-5 text-accent-ink" />
            </div>
          </div>
          <div className="text-base sm:text-xl xl:text-2xl font-black text-brand tabular-nums leading-tight break-words">
            {formatIDR(totalValuation)}
          </div>
        </div>
      </div>

      {/* SUB-TAB 1: INGREDIENTS */}
      {activeSubTab === 'INGREDIENTS' && (
        <div className="bg-surface rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-xs border border-line/80 space-y-4">
          {/* Search & Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-line">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="flex items-center gap-2 max-w-xs w-full bg-canvas px-3.5 py-2 rounded-xl border border-line/90 focus-within:ring-2 focus-within:ring-accent min-h-[40px]">
                <Search className="w-4 h-4 text-muted shrink-0" />
                <input
                  type="text"
                  placeholder="Cari bahan baku kopi, susu, sirup..."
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
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-line bg-canvas text-xs font-bold text-ink min-h-[40px] focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <option value="ALL">Semua Kategori</option>
                {availableIngredientCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                value={stockStatusFilter}
                onChange={(e) => setStockStatusFilter(e.target.value as any)}
                className="px-3 py-2 rounded-xl border border-line bg-canvas text-xs font-bold text-ink min-h-[40px] focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <option value="ALL">Semua Status Stok</option>
                <option value="LOW_STOCK">Di Bawah Stok Minimum</option>
                <option value="SAFE">Stok Aman</option>
              </select>
            </div>

            <div className="text-xs text-muted font-medium shrink-0">
              Menampilkan <span className="font-bold text-ink">{filteredIngredients.length}</span> bahan baku
            </div>
          </div>

          {filteredIngredients.length === 0 ? (
            <EmptyState
              icon={<Package className="w-6 h-6 text-accent-ink" />}
              title="Belum ada bahan baku yang cocok"
              description="Tambahkan biji kopi, susu, sirup, bubuk matcha, atau gelas kemasan untuk mengaktifkan pemotongan stok otomatis saat kasir POS beroperasi."
              action={
                isOwnerOrAdmin && (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => setShowAddIngredient(true)}
                    leftIcon={<Plus className="w-4 h-4 text-accent-ink" />}
                  >
                    Tambah Bahan Baku
                  </Button>
                )
              }
            />
          ) : (
            <>
              {/* DESKTOP & TABLET TABLE */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-canvas text-muted font-bold uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="p-3.5 rounded-l-xl">Nama Bahan</th>
                      <th className="p-3.5">Kategori</th>
                      <th className="p-3.5">Harga Beli Satuan</th>
                      <th className="p-3.5">Stok Real-Time</th>
                      <th className="p-3.5">Min. Stok</th>
                      <th className="p-3.5">Supplier</th>
                      <th className="p-3.5 rounded-r-xl text-right">Aksi Bahan Baku</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {filteredIngredients.map((ing) => {
                      const isLowStock = ing.currentStock <= ing.minimumStock;
                      const isPrep = ing.ingredientType === 'prep';
                      const usedInPrepNames = !isPrep ? rawUsedInPrepNamesMap.get(ing.id) : undefined;
                      return (
                        <tr key={ing.id} className="hover:bg-canvas/50 transition-colors">
                          <td className="p-3.5 font-bold text-ink">
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span>{ing.name}</span>
                                {isPrep && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-warn/15 text-warn border border-warn/30">
                                    <FlaskConical className="w-3 h-3" />
                                    Batch / Olahan
                                  </span>
                                )}
                                {isLowStock ? (
                                  <Badge variant="danger" size="sm" dot>
                                    Min. Stok
                                  </Badge>
                                ) : (
                                  <Badge variant="success" size="sm">
                                    Aman
                                  </Badge>
                                )}
                              </div>
                              {usedInPrepNames && usedInPrepNames.length > 0 && (
                                <span
                                  className="text-[10px] font-semibold text-warn bg-accent/15 border border-accent/35 px-2 py-0.5 rounded-md w-fit"
                                  title={`Digunakan pada resep: ${usedInPrepNames.join(', ')}`}
                                >
                                  Dipakai di resep olahan ({usedInPrepNames.join(', ')})
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-3.5 text-muted">{ing.category}</td>
                          <td className="p-3.5 font-semibold text-brand tabular-nums">
                            {isPrep
                              ? `Rp ${formatIdrDecimal(ing.costPerUnit)} / ${ing.unit}`
                              : `${formatIDR(ing.costPerUnit)} / ${ing.unit}`}
                          </td>
                          <td className="p-3.5">
                            <span
                              className={`font-black text-sm tabular-nums ${
                                isLowStock ? 'text-danger-ink' : 'text-ink'
                              }`}
                            >
                              {ing.currentStock.toLocaleString('id-ID')}
                            </span>{' '}
                            <span className="text-muted font-medium">{ing.unit}</span>
                          </td>
                          <td className="p-3.5 text-muted tabular-nums">
                            {ing.minimumStock.toLocaleString('id-ID')} {ing.unit}
                          </td>
                          <td className="p-3.5 text-muted">
                            {isPrep
                              ? ing.prepYieldQty
                                ? `Yield Batch: ${Number(ing.prepYieldQty).toLocaleString('id-ID')} ${ing.unit}`
                                : 'Produksi Internal'
                              : ing.supplierName || '-'}
                          </td>
                          <td className="p-3.5 text-right">
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              {isPrep ? (
                                canProducePrep && (
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    disabled={!isOnline}
                                    title={
                                      !isOnline
                                        ? 'Produksi batch hanya bisa dicatat saat online agar stok tidak konflik.'
                                        : 'Catat produksi batch bahan olahan'
                                    }
                                    onClick={() => setProducePrepTarget(ing)}
                                    leftIcon={<FlaskConical className="w-3 h-3" />}
                                  >
                                    Catat Produksi
                                  </Button>
                                )
                              ) : (
                                <Button
                                  variant="success"
                                  size="sm"
                                  onClick={() => openPurchaseModal(ing)}
                                  leftIcon={<ShoppingCart className="w-3 h-3" />}
                                >
                                  Beli
                                </Button>
                              )}
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => openUsageModal(ing)}
                                leftIcon={<Flame className="w-3 h-3 text-brand" />}
                              >
                                Pakai
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setOpnameTarget(ing);
                                  setOpnameActual(ing.currentStock);
                                }}
                              >
                                Opname
                              </Button>
                              {isOwnerOrAdmin && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditIngredientModal(ing)}
                                    className="p-2 rounded-lg border border-line bg-surface hover:bg-canvas text-muted hover:text-ink transition cursor-pointer"
                                    title="Edit parameter bahan & resep batch"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openDeleteIngredientModal(ing)}
                                    className="p-2 rounded-lg border border-red-200/80 bg-surface hover:bg-red-50 text-danger-ink transition cursor-pointer"
                                    title="Hapus bahan baku"
                                    aria-label={`Hapus bahan baku ${ing.name}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* MOBILE INGREDIENT CARDS (< 768px) */}
              <div className="block md:hidden space-y-3">
                {filteredIngredients.map((ing) => {
                  const isLowStock = ing.currentStock <= ing.minimumStock;
                  const isPrep = ing.ingredientType === 'prep';
                  const usedInPrepNames = !isPrep ? rawUsedInPrepNamesMap.get(ing.id) : undefined;
                  return (
                    <div
                      key={ing.id}
                      className="p-3.5 sm:p-4 rounded-2xl bg-canvas border border-line/80 shadow-xs space-y-3 min-w-0 overflow-hidden"
                    >
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] font-bold text-muted uppercase tracking-wider truncate">
                              {ing.category}
                            </span>
                            {isPrep && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-warn/15 text-warn border border-warn/30">
                                <FlaskConical className="w-2.5 h-2.5" />
                                Batch / Olahan
                              </span>
                            )}
                          </div>
                          <h4 className="font-extrabold text-sm text-ink leading-snug break-words">
                            {ing.name}
                          </h4>
                          {usedInPrepNames && usedInPrepNames.length > 0 && (
                            <span className="inline-block text-[10px] font-semibold text-warn bg-accent/15 border border-accent/35 px-2 py-0.5 rounded-md">
                              Dipakai di resep olahan
                            </span>
                          )}
                          {isPrep && ing.prepYieldQty ? (
                            <span className="text-[11px] text-muted block truncate">
                              Standar Yield 1 Batch: {Number(ing.prepYieldQty).toLocaleString('id-ID')} {ing.unit}
                            </span>
                          ) : (
                            ing.supplierName && (
                              <span className="text-[11px] text-muted block truncate">
                                Supplier: {ing.supplierName}
                              </span>
                            )
                          )}
                        </div>
                        <div className="shrink-0">
                          {isLowStock ? (
                            <Badge variant="danger" size="sm" dot>
                              Stok Menipis
                            </Badge>
                          ) : (
                            <Badge variant="success" size="sm">
                              Aman
                            </Badge>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-surface border border-line/60 text-xs">
                        <div className="min-w-0">
                          <span className="text-muted text-[10px] uppercase font-bold block">
                            Stok Real-Time
                          </span>
                          <span
                            className={`font-black text-base tabular-nums break-words ${
                              isLowStock ? 'text-danger-ink' : 'text-ink'
                            }`}
                          >
                            {ing.currentStock.toLocaleString('id-ID')}
                          </span>{' '}
                          <span className="text-muted font-semibold">{ing.unit}</span>
                          <div className="text-[10px] text-muted mt-0.5 tabular-nums truncate">
                            Min: {ing.minimumStock.toLocaleString('id-ID')} {ing.unit}
                          </div>
                        </div>

                        <div className="min-w-0">
                          <span className="text-muted text-[10px] uppercase font-bold block">
                            {isPrep ? 'HPP Rata-Rata' : 'Biaya / Harga'}
                          </span>
                          <span className="font-bold text-brand tabular-nums text-sm break-words">
                            {isPrep ? `Rp ${formatIdrDecimal(ing.costPerUnit)}` : formatIDR(ing.costPerUnit)}
                          </span>
                          <span className="text-muted text-[11px]"> / {ing.unit}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        {isPrep ? (
                          canProducePrep && (
                            <Button
                              variant="primary"
                              size="md"
                              disabled={!isOnline}
                              title={
                                !isOnline
                                  ? 'Produksi batch hanya bisa dicatat saat online agar stok tidak konflik.'
                                  : 'Catat produksi batch bahan olahan'
                              }
                              onClick={() => setProducePrepTarget(ing)}
                              leftIcon={<FlaskConical className="w-3.5 h-3.5" />}
                            >
                              Catat Produksi
                            </Button>
                          )
                        ) : (
                          <Button
                            variant="success"
                            size="md"
                            onClick={() => openPurchaseModal(ing)}
                            leftIcon={<ShoppingCart className="w-3.5 h-3.5" />}
                          >
                            Pembelian
                          </Button>
                        )}
                        <Button
                          variant="secondary"
                          size="md"
                          onClick={() => openUsageModal(ing)}
                          leftIcon={<Flame className="w-3.5 h-3.5 text-brand" />}
                        >
                          Penggunaan
                        </Button>
                        <Button
                          variant="outline"
                          size="md"
                          onClick={() => {
                            setOpnameTarget(ing);
                            setOpnameActual(ing.currentStock);
                          }}
                        >
                          Opname
                        </Button>
                        {isOwnerOrAdmin && (
                          <>
                            <Button
                              variant="outline"
                              size="md"
                              onClick={() => openEditIngredientModal(ing)}
                              leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                            >
                              {isPrep ? 'Edit Resep Batch' : 'Edit Min. Stok'}
                            </Button>
                            <Button
                              variant="danger"
                              size="md"
                              onClick={() => openDeleteIngredientModal(ing)}
                              leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                              className="col-span-2"
                            >
                              Hapus Bahan Baku
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* SUB-TAB 2: RECIPES & AUTO-DEDUCT POS */}
      {activeSubTab === 'RECIPES' && (
        <div className="bg-surface rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-xs border border-line/80 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-line">
            <div>
              <h3 className="font-extrabold text-sm text-ink">
                Resep Takaran, HPP & Otomatisasi Pengurangan Stok POS
              </h3>
              <p className="text-xs text-muted max-w-2xl leading-relaxed mt-0.5">
                Setiap transaksi penjualan di kasir POS otomatis mengurangi stok bahan baku sesuai takaran gram/ml resep dan menghitung HPP serta laba kotor menu.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="flex items-center gap-2 max-w-xs w-full sm:w-64 bg-canvas px-3.5 py-2 rounded-xl border border-line/90 focus-within:ring-2 focus-within:ring-accent min-h-[40px]">
                <Search className="w-4 h-4 text-muted shrink-0" />
                <input
                  type="text"
                  placeholder="Cari resep menu..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full bg-transparent text-xs font-medium text-ink focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="p-1 text-muted hover:text-muted"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <EmptyState
              icon={<Coffee className="w-6 h-6 text-accent-ink" />}
              title="Belum ada menu atau resep terdaftar"
              description="Klik tombol '+ Tambah Menu & Resep' di kanan atas untuk membuat menu minuman/makanan dan menghubungkan takaran bahan baku untuk auto-deduct POS."
              action={
                isOwnerOrAdmin && ingredients.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <Button
                      variant="outline"
                      size="md"
                      onClick={() => {
                        setActiveSubTab('INGREDIENTS');
                        setShowAddIngredient(true);
                      }}
                      leftIcon={<Package className="w-4 h-4 text-brand" />}
                    >
                      Isi Bahan Baku Dulu
                    </Button>
                  </div>
                ) : undefined
              }
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
              {filteredProducts.map((prod) => {
                const hpp = prod.recipe?.totalHPP || 0;
                const marginRp = prod.basePrice - hpp;
                const marginPercent = prod.basePrice > 0 ? Math.round((marginRp / prod.basePrice) * 100) : 0;
                const hasAutoDeduct = !!(prod.recipe && prod.recipe.items.length > 0);

                return (
                  <div
                    key={prod.id}
                    className="p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-canvas border border-line/80 shadow-xs flex flex-col justify-between space-y-3 min-w-0 overflow-hidden"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center justify-between text-[10px] font-bold text-muted uppercase tracking-wider mb-1.5 gap-1.5">
                        <span className="truncate">{prod.category}</span>
                        <div className="flex flex-wrap items-center gap-1 shrink-0">
                          {hasAutoDeduct && (
                            <Badge variant="info" size="sm">
                              Auto-Deduct POS
                            </Badge>
                          )}
                          <Badge
                            variant={marginPercent >= 50 ? 'success' : marginPercent > 0 ? 'warning' : 'danger'}
                            size="sm"
                          >
                            Margin {marginPercent}%
                          </Badge>
                        </div>
                      </div>

                      <h3 className="font-extrabold text-sm sm:text-base text-ink break-words">{prod.name}</h3>
                      <div className="text-xs font-bold text-brand mt-1 tabular-nums">
                        Harga Jual: {formatIDR(prod.basePrice)}
                      </div>

                      {/* Recipe Ingredient Breakdown */}
                      <div className="mt-3 pt-3 border-t border-line/70 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-bold text-muted uppercase gap-2">
                          <span>Takaran Auto-Deduct</span>
                          <span className="shrink-0">Biaya Bahan</span>
                        </div>

                        {hasAutoDeduct ? (
                          <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                            {prod.recipe!.items.map((r, idx) => (
                              <div
                                key={idx}
                                className="flex justify-between gap-2 text-xs text-ink py-0.5 border-b border-line/40 min-w-0"
                              >
                                <span className="truncate">
                                  {r.amount} {r.unit} {r.ingredientName}
                                </span>
                                <span className="font-bold text-brand tabular-nums shrink-0">
                                  {formatIDR(r.cost)}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-800 font-medium">
                            Auto-deduct belum aktif. Klik "Kelola Resep & Harga" untuk menghubungkan bahan baku.
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-line/80 space-y-3">
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="text-[10px] text-muted font-semibold block">
                            Total HPP per Porsi:
                          </span>
                          <span className="font-black text-sm text-ink tabular-nums break-words">
                            {formatIDR(hpp)}
                          </span>
                        </div>
                        <div className="text-right min-w-0">
                          <span className="text-[10px] text-muted font-semibold block">
                            Laba Kotor Est.:
                          </span>
                          <span
                            className={`font-black text-sm tabular-nums ${
                              marginRp >= 0 ? 'text-ok-ink' : 'text-danger-ink'
                            }`}
                          >
                            {marginRp >= 0 ? `+${formatIDR(marginRp)}` : formatIDR(marginRp)}
                          </span>
                        </div>
                      </div>

                      {isOwnerOrAdmin && (
                        <div className="flex gap-2">
                          <Button
                            variant="secondary"
                            size="md"
                            onClick={() => handleOpenRecipeModal(prod)}
                            leftIcon={<Sliders className="w-3.5 h-3.5 text-accent-ink" />}
                            className="flex-1 text-xs"
                          >
                            Kelola Resep & Harga
                          </Button>
                          <button
                            type="button"
                            onClick={() => repo.deleteProduct(prod.id)}
                            className="px-3 py-2 rounded-xl border border-line bg-surface text-muted hover:text-danger-ink hover:border-danger-ink/30 hover:bg-danger/5 transition cursor-pointer"
                            title="Hapus menu ini"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: STOCK MOVEMENTS */}
      {activeSubTab === 'MOVEMENTS' && (
        <div className="bg-surface rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-xs border border-line/80 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-line">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 w-full sm:w-64 bg-canvas px-3.5 py-2 rounded-xl border border-line/90 focus-within:ring-2 focus-within:ring-accent min-h-[40px]">
                <Search className="w-4 h-4 text-muted shrink-0" />
                <input
                  type="text"
                  placeholder="Cari bahan, faktur, petugas..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full bg-transparent text-xs font-medium text-ink focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-1">
                {(['ALL', 'PURCHASE', 'RESTOCK', 'USAGE', 'POS_SALE', 'ADJUSTMENT', 'WASTE'] as const).map(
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
                      {tp === 'ALL' ? 'Semua' : MOVEMENT_TYPE_LABEL[tp]}
                    </button>
                  )
                )}
              </div>
            </div>

            <span className="text-xs text-muted font-medium shrink-0">
              Total {filteredMovements.length} Log
            </span>
          </div>

          {filteredMovements.length === 0 ? (
            <EmptyState
              icon={<History className="w-6 h-6 text-accent-ink" />}
              title="Belum ada riwayat mutasi bahan baku"
              description="Pembelian stok, penggunaan manual, pengurangan otomatis dari kasir POS, dan opname fisik akan tercatat di sini."
            />
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-canvas text-muted font-bold uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="p-3.5 rounded-l-xl">Waktu Mutasi</th>
                      <th className="p-3.5">Bahan Baku</th>
                      <th className="p-3.5">Jenis Aktivitas</th>
                      <th className="p-3.5">Perubahan Jumlah</th>
                      <th className="p-3.5">Keterangan / Alasan</th>
                      <th className="p-3.5 rounded-r-xl">Petugas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {filteredMovements.map((m) => {
                      const isPositive = m.quantityDelta > 0;
                      return (
                        <tr key={m.id} className="hover:bg-canvas/40 transition-colors">
                          <td className="p-3.5 text-muted font-mono text-[11px] tabular-nums">
                            {formatDateTime(m.timestamp)}
                          </td>
                          <td className="p-3.5 font-bold text-ink">{m.ingredientName}</td>
                          <td className="p-3.5">
                            <Badge
                              variant={
                                m.type === 'RESTOCK' || m.type === 'PURCHASE'
                                  ? 'success'
                                  : m.type === 'POS_SALE'
                                  ? 'primary'
                                  : m.type === 'WASTE' || m.type === 'INCIDENT'
                                  ? 'danger'
                                  : 'warning'
                              }
                              size="sm"
                            >
                              {MOVEMENT_TYPE_LABEL[m.type] || m.type}
                            </Badge>
                          </td>
                          <td className="p-3.5 font-black tabular-nums">
                            <span className={isPositive ? 'text-ok-ink' : 'text-danger-ink'}>
                              {isPositive ? '+' : ''}
                              {m.quantityDelta} {m.unit}
                            </span>
                          </td>
                          <td className="p-3.5 text-muted">{m.reason}</td>
                          <td className="p-3.5 text-muted font-semibold">{m.performedBy}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="block md:hidden space-y-2.5">
                {filteredMovements.map((m) => {
                  const isPositive = m.quantityDelta > 0;
                  return (
                    <div
                      key={m.id}
                      className="p-3.5 rounded-2xl bg-canvas border border-line/80 shadow-xs space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-extrabold text-ink">{m.ingredientName}</span>
                        <Badge
                          variant={
                            m.type === 'RESTOCK' || m.type === 'PURCHASE'
                              ? 'success'
                              : m.type === 'POS_SALE'
                              ? 'primary'
                              : m.type === 'WASTE' || m.type === 'INCIDENT'
                              ? 'danger'
                              : 'warning'
                          }
                          size="sm"
                        >
                          {MOVEMENT_TYPE_LABEL[m.type] || m.type}
                        </Badge>
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted text-[11px] font-mono tabular-nums">
                          {formatDateTime(m.timestamp)}
                        </span>
                        <span
                          className={`font-black text-sm tabular-nums ${
                            isPositive ? 'text-ok-ink' : 'text-danger-ink'
                          }`}
                        >
                          {isPositive ? '+' : ''}
                          {m.quantityDelta} {m.unit}
                        </span>
                      </div>

                      <div className="text-[11px] text-muted pt-1 border-t border-line/50 flex justify-between">
                        <span>{m.reason}</span>
                        <span className="text-muted font-semibold">Oleh: {m.performedBy}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* MODAL 1: ADD INGREDIENT */}
      <Modal
        isOpen={showAddIngredient}
        onClose={() => {
          setShowAddIngredient(false);
          setAddIngFormError(null);
        }}
        title="Tambah Bahan Baku Baru"
        subtitle="Daftarkan bahan mentah atau bahan olahan / batch untuk pemotongan stok otomatis POS dan perhitungan HPP"
        maxWidth="md"
      >
        <form onSubmit={handleAddIngredient} className="space-y-4">
          {addIngFormError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-800">
              {addIngFormError}
            </div>
          )}

          <IngredientTypeToggle
            value={newIngType}
            onChange={(nextType) => {
              setNewIngType(nextType);
              setAddIngFormError(null);
              if (nextType === 'prep') {
                setNewIngStock('0');
              } else if (newIngStock === '0') {
                setNewIngStock('1000');
              }
            }}
          />

          <Input
            label={newIngType === 'prep' ? 'Nama Bahan Olahan / Batch' : 'Nama Bahan Baku'}
            required
            placeholder={
              newIngType === 'prep'
                ? 'Contoh: Cold Brew Concentrate / Sirup Vanilla Housemade'
                : 'Contoh: Biji Kopi Robusta Dampit'
            }
            value={newIngName}
            onChange={(e) => setNewIngName(e.target.value)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Input
                label="Kategori Bahan"
                required
                maxLength={80}
                list="khaeflow-ingredient-categories-add"
                placeholder="Contoh: Kopi, Susu, Sirup, Batch Bar..."
                value={newIngCat}
                onChange={(e) => setNewIngCat(e.target.value)}
              />
              {availableIngredientCategories.length > 0 && (
                <datalist id="khaeflow-ingredient-categories-add">
                  {availableIngredientCategories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              )}
            </div>

            <Select
              label="Satuan Pengukuran"
              value={newIngUnit}
              onChange={(e) => setNewIngUnit(e.target.value as UnitType)}
            >
              {INGREDIENT_UNIT_GROUPS.map((group) => (
                <optgroup key={group.groupLabel} label={group.groupLabel}>
                  {group.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </div>

          {newIngType === 'raw' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={`Harga Beli per ${newIngUnit} (Rp)`}
                  type="text"
                  inputMode="numeric"
                  required
                  value={newIngCost}
                  onChange={(e) => setNewIngCost(e.target.value.replace(/[^0-9]/g, ''))}
                  className="font-bold tabular-nums"
                />

                <Input
                  label={`Stok Awal Fisik (${newIngUnit})`}
                  type="text"
                  inputMode="numeric"
                  required
                  value={newIngStock}
                  onChange={(e) => setNewIngStock(e.target.value.replace(/[^0-9]/g, ''))}
                  className="font-bold tabular-nums"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={`Batas Minimum Alert (${newIngUnit})`}
                  type="text"
                  inputMode="numeric"
                  required
                  value={newIngMinStock}
                  onChange={(e) => setNewIngMinStock(e.target.value.replace(/[^0-9]/g, ''))}
                  className="tabular-nums"
                />

                <Input
                  label="Nama Supplier / Vendor (Opsional)"
                  placeholder="Contoh: PT Sumber Kopi Makmur"
                  value={newIngSupplier}
                  onChange={(e) => setNewIngSupplier(e.target.value)}
                />
              </div>
            </>
          ) : (
            <>
              <PrepRecipeFormSection
                rows={newIngPrepRows}
                onChangeRows={setNewIngPrepRows}
                prepYieldQty={newIngPrepYield}
                onChangePrepYieldQty={setNewIngPrepYield}
                prepUnit={newIngUnit}
                availableRawIngredients={activeOutletRawIngredients}
                isEditMode={false}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={`Batas Minimum Alert (${newIngUnit})`}
                  type="text"
                  inputMode="numeric"
                  required
                  value={newIngMinStock}
                  onChange={(e) => setNewIngMinStock(e.target.value.replace(/[^0-9]/g, ''))}
                  className="tabular-nums"
                />

                <Input
                  label="Catatan / PIC Dapur (Opsional)"
                  placeholder="Contoh: Diproduksi di Bar Utama"
                  value={newIngSupplier}
                  onChange={(e) => setNewIngSupplier(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="flex gap-2.5 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setShowAddIngredient(false);
                setAddIngFormError(null);
              }}
              className="flex-1"
            >
              Batal
            </Button>
            <Button type="submit" variant="primary" className="flex-1">
              {newIngType === 'prep' ? 'Simpan Bahan Olahan' : 'Simpan Bahan Baku'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL 2: CATAT PEMBELIAN BAHAN BAKU */}
      <Modal
        isOpen={!!purchaseTarget}
        onClose={() => setPurchaseTarget(null)}
        title={purchaseTarget ? `Catat Pembelian: ${purchaseTarget.name}` : 'Catat Pembelian Bahan'}
        subtitle={`Stok saat ini: ${purchaseTarget?.currentStock.toLocaleString('id-ID')} ${purchaseTarget?.unit}`}
        maxWidth="sm"
      >
        {purchaseTarget && (
          <form onSubmit={handlePurchaseSubmit} className="space-y-4">
            <Input
              label={`Jumlah Pembelian Masuk (${purchaseTarget.unit})`}
              type="text"
              inputMode="decimal"
              required
              value={purchaseAmount}
              onChange={(e) => setPurchaseAmount(e.target.value.replace(/[^0-9.]/g, ''))}
              className="font-black text-lg tabular-nums"
              autoFocus
            />

            <Input
              label={`Update Harga Beli per ${purchaseTarget.unit} (Rp)`}
              type="text"
              inputMode="numeric"
              value={purchaseCostPerUnit}
              onChange={(e) => setPurchaseCostPerUnit(e.target.value.replace(/[^0-9]/g, ''))}
              className="font-bold tabular-nums"
            />

            <Input
              label="Supplier / Vendor Pembelian"
              placeholder={purchaseTarget.supplierName || 'Nama Supplier Pengirim'}
              value={purchaseSupplier}
              onChange={(e) => setPurchaseSupplier(e.target.value)}
            />

            <Input
              label="Nomor Nota / Faktur Pembelian"
              placeholder="Contoh: Nota PO-2026-X891"
              value={purchaseNotes}
              onChange={(e) => setPurchaseNotes(e.target.value)}
            />

            <div className="flex gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPurchaseTarget(null)}
                className="flex-1"
              >
                Batal
              </Button>
              <Button type="submit" variant="success" className="flex-1">
                Simpan Pembelian
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL 3: CATAT PENGGUNAAN / WASTE BAHAN */}
      <Modal
        isOpen={!!usageTarget}
        onClose={() => setUsageTarget(null)}
        title={usageTarget ? `Catat Penggunaan: ${usageTarget.name}` : 'Catat Penggunaan'}
        subtitle={`Stok tersedia: ${usageTarget?.currentStock.toLocaleString('id-ID')} ${usageTarget?.unit}`}
        maxWidth="sm"
      >
        {usageTarget && (
          <form onSubmit={handleUsageSubmit} className="space-y-4">
            {usageError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-800">
                {usageError}
              </div>
            )}

            <Select
              label="Jenis Pengurangan Stok"
              value={usageType}
              onChange={(e) => setUsageType(e.target.value as 'USAGE' | 'WASTE')}
            >
              <option value="USAGE">Penggunaan Operasional Bar / Dapur (R&D, Tester, Kalibrasi)</option>
              <option value="WASTE">Bahan Rusak / Tumpah / Kedaluwarsa (Waste)</option>
            </Select>

            <Input
              label={`Jumlah Keluar (${usageTarget.unit})`}
              type="text"
              inputMode="decimal"
              required
              value={usageAmount}
              onChange={(e) => setUsageAmount(e.target.value.replace(/[^0-9.]/g, ''))}
              className="font-black text-lg tabular-nums"
              autoFocus
            />

            <Input
              label="Keterangan / Alasan Penggunaan"
              required
              placeholder="Contoh: Dial-in grinder pagi atau susu basi"
              value={usageReason}
              onChange={(e) => setUsageReason(e.target.value)}
            />

            <div className="flex gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setUsageTarget(null)}
                className="flex-1"
              >
                Batal
              </Button>
              <Button
                type="submit"
                variant={usageType === 'WASTE' ? 'danger' : 'primary'}
                className="flex-1"
              >
                Catat Pengurangan Stok
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL 4: STOCK OPNAME */}
      <Modal
        isOpen={!!opnameTarget}
        onClose={() => setOpnameTarget(null)}
        title={opnameTarget ? `Stock Opname: ${opnameTarget.name}` : 'Stock Opname'}
        subtitle="Penyesuaian stok sistem dengan hasil timbang/hitung fisik di gudang"
        maxWidth="sm"
      >
        {opnameTarget && (
          <form onSubmit={handleOpnameSubmit} className="space-y-4">
            <div className="p-3.5 rounded-xl bg-canvas border border-line/80 flex justify-between items-center text-xs">
              <span className="text-muted font-medium">Stok Tercatat di Sistem:</span>
              <span className="font-black text-sm text-ink tabular-nums">
                {opnameTarget.currentStock.toLocaleString('id-ID')} {opnameTarget.unit}
              </span>
            </div>

            <Input
              label={`Jumlah Fisik Hasil Timbang/Hitung (${opnameTarget.unit})`}
              type="number"
              min="0"
              required
              value={opnameActual}
              onChange={(e) => setOpnameActual(Number(e.target.value))}
              className="font-black text-lg tabular-nums"
              autoFocus
            />

            <div className="flex justify-between items-center text-xs p-3 rounded-xl bg-subtle border border-line/70">
              <span className="font-medium text-muted">Selisih Fisik vs Sistem:</span>
              <span
                className={`font-black tabular-nums text-sm ${
                  opnameActual - opnameTarget.currentStock >= 0 ? 'text-ok-ink' : 'text-danger-ink'
                }`}
              >
                {opnameActual - opnameTarget.currentStock >= 0 ? '+' : ''}
                {opnameActual - opnameTarget.currentStock} {opnameTarget.unit}
              </span>
            </div>

            <Input
              label="Alasan Penyesuaian / Kronologi"
              required
              placeholder="Contoh: Penimbangan bulanan / selisih kalibrasi grinder"
              value={opnameReason}
              onChange={(e) => setOpnameReason(e.target.value)}
            />

            <div className="flex gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpnameTarget(null)}
                className="flex-1"
              >
                Batal
              </Button>
              <Button type="submit" variant="primary" className="flex-1">
                Simpan Opname
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL 5: EDIT PARAMETER BAHAN BAKU & STOK MINIMUM */}
      <Modal
        isOpen={!!editIngredientTarget}
        onClose={() => {
          setEditIngredientTarget(null);
          setEditIngFormError(null);
        }}
        title={editIngredientTarget ? `Edit Bahan: ${editIngredientTarget.name}` : 'Edit Bahan'}
        subtitle="Atur parameter bahan baku, komposisi resep batch, batas minimum stok, dan supplier"
        maxWidth="md"
      >
        {editIngredientTarget &&
          (() => {
            const hasStockOrHistory =
              editIngredientTarget.currentStock > 0 ||
              stockMovements.some((m) => m.ingredientId === editIngredientTarget.id);
            const usedInPreps = rawUsedInPrepNamesMap.get(editIngredientTarget.id) || [];
            const isTypeLocked = hasStockOrHistory || usedInPreps.length > 0;
            const typeLockReason =
              usedInPreps.length > 0
                ? `Tipe bahan dikunci karena bahan mentah ini dipakai pada resep olahan: ${usedInPreps.join(', ')}.`
                : hasStockOrHistory
                ? 'Tipe bahan tidak dapat diubah karena sudah memiliki saldo atau riwayat mutasi stok.'
                : null;
            const candidateRawIngredients = ingredients.filter(
              (ing) =>
                ing.outletId === editIngredientTarget.outletId &&
                ing.id !== editIngredientTarget.id &&
                (ing.ingredientType ?? 'raw') === 'raw'
            );

            return (
              <form onSubmit={handleEditIngredientSubmit} className="space-y-4">
                {editIngFormError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-800">
                    {editIngFormError}
                  </div>
                )}

                <IngredientTypeToggle
                  value={editIngType}
                  disabled={isTypeLocked}
                  lockReason={typeLockReason}
                  onChange={(nextType) => {
                    setEditIngType(nextType);
                    setEditIngFormError(null);
                  }}
                />

                <Input
                  label="Nama Bahan Baku"
                  required
                  value={editIngName}
                  onChange={(e) => setEditIngName(e.target.value)}
                />
                <div>
                  <Input
                    label="Kategori Bahan"
                    required
                    maxLength={80}
                    list="khaeflow-ingredient-categories-edit"
                    placeholder="Contoh: Kopi, Susu, Sirup, Batch Bar..."
                    value={editIngCat}
                    onChange={(e) => setEditIngCat(e.target.value)}
                  />
                  {availableIngredientCategories.length > 0 && (
                    <datalist id="khaeflow-ingredient-categories-edit">
                      {availableIngredientCategories.map((cat) => (
                        <option key={cat} value={cat} />
                      ))}
                    </datalist>
                  )}
                </div>

                {editIngType === 'raw' ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Input
                        label={`Harga / ${editIngredientTarget.unit} (Rp)`}
                        type="text"
                        inputMode="numeric"
                        required
                        value={editIngCost}
                        onChange={(e) => setEditIngCost(e.target.value.replace(/[^0-9]/g, ''))}
                        className="font-bold tabular-nums"
                      />
                      <Input
                        label={`Stok Minimum (${editIngredientTarget.unit})`}
                        type="text"
                        inputMode="numeric"
                        required
                        value={editIngMinStock}
                        onChange={(e) => setEditIngMinStock(e.target.value.replace(/[^0-9]/g, ''))}
                        className="font-bold tabular-nums"
                      />
                    </div>
                    <Input
                      label="Supplier Utama"
                      value={editIngSupplier}
                      onChange={(e) => setEditIngSupplier(e.target.value)}
                    />
                  </>
                ) : (
                  <>
                    <PrepRecipeFormSection
                      rows={editIngPrepRows}
                      onChangeRows={setEditIngPrepRows}
                      prepYieldQty={editIngPrepYield}
                      onChangePrepYieldQty={setEditIngPrepYield}
                      prepUnit={editIngredientTarget.unit}
                      availableRawIngredients={candidateRawIngredients}
                      isEditMode={true}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Input
                        label={`Stok Minimum (${editIngredientTarget.unit})`}
                        type="text"
                        inputMode="numeric"
                        required
                        value={editIngMinStock}
                        onChange={(e) => setEditIngMinStock(e.target.value.replace(/[^0-9]/g, ''))}
                        className="font-bold tabular-nums"
                      />
                      <Input
                        label="Catatan / PIC Dapur (Opsional)"
                        value={editIngSupplier}
                        onChange={(e) => setEditIngSupplier(e.target.value)}
                      />
                    </div>
                  </>
                )}

                <div className="flex gap-2.5 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setEditIngredientTarget(null);
                      setEditIngFormError(null);
                    }}
                    className="flex-1"
                  >
                    Batal
                  </Button>
                  <Button type="submit" variant="primary" className="flex-1">
                    Simpan Perubahan
                  </Button>
                </div>
              </form>
            );
          })()}
      </Modal>

      {/* MODAL 6: RECIPE & HPP MANAGEMENT */}
      <Modal
        isOpen={!!editingRecipeProduct}
        onClose={() => setEditingRecipeProduct(null)}
        title={editingRecipeProduct ? `Kelola Resep & Auto-Deduct: ${editingRecipeProduct.name}` : 'Kelola Resep'}
        subtitle="Sesuaikan nama menu, harga jual dasar, dan takaran bahan baku per porsi"
        maxWidth="lg"
      >
        {editingRecipeProduct && (
          <form onSubmit={handleSaveRecipe} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Nama Menu"
                required
                value={editProdName}
                onChange={(e) => setEditProdName(e.target.value)}
              />
              <Input
                label="Harga Jual Dasar (Rp)"
                type="text"
                inputMode="numeric"
                required
                value={editProdPrice}
                onChange={(e) => setEditProdPrice(e.target.value.replace(/[^0-9]/g, ''))}
                className="font-bold tabular-nums"
              />
            </div>

            {/* Live HPP & Margin Card */}
            <div className="p-3.5 sm:p-4 rounded-2xl bg-canvas border border-line/90 grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-2 text-center">
              <div className="min-w-0">
                <span className="text-[10px] text-muted font-bold uppercase block">Harga Jual</span>
                <span className="font-extrabold text-xs sm:text-sm text-ink tabular-nums break-words">
                  {formatIDR(modalBasePrice)}
                </span>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] text-muted font-bold uppercase block">Total HPP Bahan</span>
                <span className="font-black text-xs sm:text-sm text-brand tabular-nums break-words">
                  {formatIDR(modalCalculatedHPP)}
                </span>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] text-muted font-bold uppercase block">Estimasi Laba Kotor</span>
                <span
                  className={`font-black text-xs sm:text-sm tabular-nums break-words ${
                    modalMarginRp >= 0 ? 'text-ok-ink' : 'text-danger-ink'
                  }`}
                >
                  {modalMarginPercent}% ({formatIDR(modalMarginRp)})
                </span>
              </div>
            </div>

            {/* Ingredient Composition Builder */}
            <div className="space-y-3">
              <label className="block text-xs font-bold text-ink">
                Tambahkan Bahan Baku ke Komposisi (Otomatis terpotong saat kasir menjual):
              </label>

              {ingredients.length === 0 ? (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-800">
                  Belum ada bahan baku terdaftar. Tambahkan bahan baku terlebih dahulu di tab Stok Bahan.
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    value={selectedIngredientId}
                    onChange={(e) => setSelectedIngredientId(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl border border-line bg-surface text-xs font-medium focus:ring-2 focus:ring-accent focus:outline-none min-h-[42px]"
                  >
                    {ingredients.map((ing) => (
                      <option key={ing.id} value={ing.id}>
                        {ing.name} ({formatIDR(ing.costPerUnit)}/{ing.unit})
                      </option>
                    ))}
                  </select>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={ingredientAmount}
                      onChange={(e) => setIngredientAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                      className="w-24 px-3 py-2 rounded-xl border border-line bg-surface text-xs font-bold tabular-nums min-h-[42px]"
                      placeholder="Takaran"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      onClick={handleAddRecipeItem}
                      className="whitespace-nowrap min-h-[42px]"
                    >
                      + Tambah
                    </Button>
                  </div>
                </div>
              )}

              <div className="space-y-2 pt-1 max-h-48 overflow-y-auto">
                <span className="text-[11px] font-bold text-muted uppercase tracking-wider block">
                  Daftar Bahan Takaran Resep:
                </span>

                {recipeItems.length === 0 ? (
                  <div className="text-center py-6 text-muted text-xs border border-dashed rounded-xl">
                    Belum ada bahan dalam resep ini.
                  </div>
                ) : (
                  recipeItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-surface border border-line text-xs"
                    >
                      <span className="font-semibold text-ink">
                        {item.amount} {item.unit} {item.ingredientName}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="font-bold text-brand tabular-nums">
                          {formatIDR(item.cost)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveRecipeItem(idx)}
                          className="w-7 h-7 rounded-lg text-danger-ink hover:bg-danger/10 flex items-center justify-center transition cursor-pointer"
                          title="Hapus takaran"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="flex gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingRecipeProduct(null)}
                className="flex-1"
              >
                Batal
              </Button>
              <Button type="submit" variant="primary" className="flex-1">
                Simpan Resep & Auto-Deduct
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL 7: ADD NEW MENU & RECIPE */}
      {showAddProduct && <AddProductModal onClose={() => setShowAddProduct(false)} />}

      {/* MODAL 8: CONFIRM DELETE INGREDIENT */}
      <Modal
        isOpen={Boolean(deleteIngredientTarget)}
        onClose={() => {
          if (!isDeletingIngredient) {
            setDeleteIngredientTarget(null);
            setDeleteIngredientError(null);
          }
        }}
        title="Hapus Bahan Baku"
        maxWidth="sm"
      >
        {deleteIngredientTarget && (() => {
          const affectedProducts = products.filter((p) =>
            p.recipe?.items?.some((it) => it.ingredientId === deleteIngredientTarget.id)
          );
          return (
            <div className="space-y-4 text-xs">
              <div className="p-3.5 rounded-2xl bg-danger/5 border border-danger-ink/20 space-y-1.5">
                <div className="flex items-center gap-2 font-black text-danger-ink">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Konfirmasi Penghapusan Permanen</span>
                </div>
                <p className="text-ink leading-relaxed">
                  Anda akan menghapus bahan baku{' '}
                  <span className="font-black">{deleteIngredientTarget.name}</span> (stok saat ini:{' '}
                  <span className="font-bold tabular-nums">
                    {deleteIngredientTarget.currentStock.toLocaleString('id-ID')}{' '}
                    {deleteIngredientTarget.unit}
                  </span>
                  ). Riwayat mutasi stok bahan ini juga akan ikut dihapus.
                </p>
              </div>

              {affectedProducts.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
                  <p className="font-bold">
                    Terhubung ke {affectedProducts.length} resep menu:
                  </p>
                  <p className="text-[11px] leading-relaxed">
                    {affectedProducts.map((p) => p.name).join(', ')}. Bahan ini akan otomatis dilepas dari resep menu tersebut dan HPP akan dihitung ulang.
                  </p>
                </div>
              )}

              {(() => {
                const usedInPrepList = rawUsedInPrepNamesMap.get(deleteIngredientTarget.id) || [];
                if (usedInPrepList.length === 0) return null;
                return (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
                    <p className="font-bold">
                      Dipakai di resep bahan olahan ({usedInPrepList.length} item):
                    </p>
                    <p className="text-[11px] leading-relaxed">
                      {usedInPrepList.join(', ')}. Penghapusan bahan mentah yang masih dipakai di resep olahan akan ditolak oleh server.
                    </p>
                  </div>
                );
              })()}

              {deleteIngredientError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 font-semibold">
                  {deleteIngredientError}
                </div>
              )}

              <div className="flex gap-2.5 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setDeleteIngredientTarget(null);
                    setDeleteIngredientError(null);
                  }}
                  disabled={isDeletingIngredient}
                  className="flex-1"
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  onClick={handleConfirmDeleteIngredient}
                  disabled={isDeletingIngredient}
                  leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                  className="flex-1"
                >
                  {isDeletingIngredient ? 'Menghapus...' : 'Hapus Bahan'}
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* MODAL 9: PRODUCE PREP INGREDIENT BATCH */}
      <ProducePrepModal
        isOpen={Boolean(producePrepTarget)}
        ingredient={producePrepTarget}
        allIngredients={ingredients}
        isOnline={isOnline}
        onClose={() => setProducePrepTarget(null)}
        onSuccess={(msg) => {
          setSuccessBanner(msg);
          setTimeout(() => {
            setSuccessBanner((prev) => (prev === msg ? null : prev));
          }, 5000);
        }}
      />
    </div>
  );
};
