import type { Ingredient, Product, StockMovement } from '../../types';
import { offlineDB } from '../../db/indexedDB';
import { cloudApi } from '../cloudApi';
import { calculateLineTotalRupiah, roundRupiah } from '../../shared/money';
import { STORAGE_KEYS, hasIndexedDB, writeStorage } from './storage';
import type { StoreContext } from './types';

export function getProducts(ctx: StoreContext, _outletId?: string): Product[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  return ctx.state.products.filter((p) => p.tenantId === user.tenantId);
}

export function addProduct(
  ctx: StoreContext,
  product: Omit<Product, 'id' | 'tenantId' | 'createdAt'>
): Product {
  const user = ctx.getCurrentUser();
  if (!user) throw new Error('Unauthenticated');
  if (user.role === 'KARYAWAN') throw new Error('Karyawan tidak memiliki izin menambah produk.');

  const newProd: Product = {
    ...product,
    basePrice: roundRupiah(product.basePrice),
    id: 'prd_' + Math.random().toString(36).substring(2, 9),
    tenantId: user.tenantId,
    createdAt: new Date().toISOString()
  };

  ctx.state.products.push(newProd);
  writeStorage(STORAGE_KEYS.PRODUCTS, ctx.state.products);
  if (hasIndexedDB()) {
    offlineDB.cachedProducts.put(newProd).catch(console.error);
  }

  cloudApi
    .createProduct({
      outletId: newProd.outletId,
      name: newProd.name,
      category: newProd.category,
      basePrice: newProd.basePrice,
      description: newProd.description,
      variants: newProd.variants,
      modifiers: newProd.modifiers,
      recipe: newProd.recipe
    })
    .then((res) => {
      if (res.success && res.product) {
        const idx = ctx.state.products.findIndex((p) => p.id === newProd.id);
        if (idx >= 0) {
          ctx.state.products[idx] = res.product;
          writeStorage(STORAGE_KEYS.PRODUCTS, ctx.state.products);
          if (hasIndexedDB()) {
            offlineDB.cachedProducts.put(res.product).catch(console.error);
          }
          ctx.notify();
        }
      }
    })
    .catch((err) => console.warn('[Cloud addProduct Warn]', err));

  ctx.logAudit(user.tenantId, 'ADD_PRODUCT', 'INVENTORY', user.name, `Menambah produk: ${newProd.name}.`);
  ctx.notify();
  return newProd;
}

export function updateProduct(ctx: StoreContext, id: string, updates: Partial<Product>): void {
  const user = ctx.getCurrentUser();
  if (!user || user.role === 'KARYAWAN') throw new Error('Tidak memiliki izin.');

  const index = ctx.state.products.findIndex((p) => p.id === id && p.tenantId === user.tenantId);
  const existing = index >= 0 ? ctx.state.products[index] : undefined;
  if (!existing) throw new Error('Produk tidak ditemukan');

  const updated: Product = {
    ...existing,
    ...updates,
    basePrice: updates.basePrice !== undefined ? roundRupiah(updates.basePrice) : existing.basePrice
  };
  ctx.state.products[index] = updated;
  writeStorage(STORAGE_KEYS.PRODUCTS, ctx.state.products);
  if (hasIndexedDB()) {
    offlineDB.cachedProducts.put(updated).catch(console.error);
  }

  cloudApi.updateProduct(id, updates).catch((err) => console.warn('[Cloud updateProduct Warn]', err));
  ctx.logAudit(user.tenantId, 'UPDATE_PRODUCT', 'INVENTORY', user.name, `Mengubah produk: ${updated.name}.`);
  ctx.notify();
}

export function deleteProduct(ctx: StoreContext, id: string): void {
  const user = ctx.getCurrentUser();
  if (!user || user.role === 'KARYAWAN') throw new Error('Tidak memiliki izin.');

  const index = ctx.state.products.findIndex((p) => p.id === id && p.tenantId === user.tenantId);
  const existing = index >= 0 ? ctx.state.products[index] : undefined;
  if (existing) {
    existing.isAvailable = false;
    writeStorage(STORAGE_KEYS.PRODUCTS, ctx.state.products);
    if (hasIndexedDB()) {
      offlineDB.cachedProducts.put(existing).catch(console.error);
    }
  }

  cloudApi.deleteProduct(id).catch((err) => console.warn('[Cloud deleteProduct Warn]', err));
  ctx.notify();
}

export function getIngredients(ctx: StoreContext, _outletId?: string): Ingredient[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  return ctx.state.ingredients.filter((i) => i.tenantId === user.tenantId);
}

export function recalculateRecipesUsingIngredient(
  ctx: StoreContext,
  ingredientId: string,
  newCostPerUnit: number
): void {
  let productsChanged = false;
  for (const prod of ctx.state.products) {
    if (!prod.recipe?.items?.length) continue;
    let hit = false;
    const nextItems = prod.recipe.items.map((item) => {
      if (item.ingredientId === ingredientId) {
        hit = true;
        return { ...item, cost: calculateLineTotalRupiah(newCostPerUnit, item.amount) };
      }
      return item;
    });
    if (hit) {
      prod.recipe = {
        ...prod.recipe,
        items: nextItems,
        totalHPP: nextItems.reduce((sum, it) => sum + roundRupiah(it.cost), 0),
        updatedAt: new Date().toISOString()
      };
      productsChanged = true;
      cloudApi.updateProduct(prod.id, { recipe: prod.recipe }).catch(() => {});
    }
  }
  if (productsChanged) {
    writeStorage(STORAGE_KEYS.PRODUCTS, ctx.state.products);
  }
}

export function addIngredient(
  ctx: StoreContext,
  data: Omit<Ingredient, 'id' | 'tenantId'>
): Ingredient {
  const user = ctx.getCurrentUser();
  if (!user || user.role === 'KARYAWAN') throw new Error('Tidak berwenang.');

  const isPrep = data.ingredientType === 'prep';
  const newIng: Ingredient = {
    ...data,
    ingredientType: isPrep ? 'prep' : 'raw',
    prepYieldQty: isPrep ? data.prepYieldQty : undefined,
    prepRecipe: isPrep ? data.prepRecipe : undefined,
    id: 'ing_' + Math.random().toString(36).substring(2, 9),
    tenantId: user.tenantId
  };

  ctx.state.ingredients.push(newIng);
  writeStorage(STORAGE_KEYS.INGREDIENTS, ctx.state.ingredients);
  if (hasIndexedDB()) {
    offlineDB.cachedIngredients.put(newIng).catch(console.error);
  }

  cloudApi
    .createIngredient({
      outletId: newIng.outletId,
      name: newIng.name,
      category: newIng.category,
      unit: newIng.unit,
      costPerUnit: newIng.costPerUnit,
      currentStock: newIng.currentStock,
      minimumStock: newIng.minimumStock,
      supplierName: newIng.supplierName,
      ingredientType: newIng.ingredientType,
      prepYieldQty: newIng.prepYieldQty,
      prepRecipe: newIng.prepRecipe
    })
    .then((res) => {
      if (res.success && res.ingredient) {
        const idx = ctx.state.ingredients.findIndex((i) => i.id === newIng.id);
        if (idx >= 0) {
          if (hasIndexedDB() && res.ingredient.id !== newIng.id) {
            offlineDB.cachedIngredients.delete(newIng.id).catch(console.error);
          }
          ctx.state.ingredients[idx] = res.ingredient;
          writeStorage(STORAGE_KEYS.INGREDIENTS, ctx.state.ingredients);
          if (hasIndexedDB()) {
            offlineDB.cachedIngredients.put(res.ingredient).catch(console.error);
          }
          ctx.notify();
        }
      }
    })
    .catch((err) => console.warn('[Cloud addIngredient Warn]', err));

  if (newIng.currentStock > 0 && newIng.ingredientType !== 'prep') {
    ctx.recordStockMovement({
      ingredientId: newIng.id,
      ingredientName: newIng.name,
      type: 'RESTOCK',
      quantityDelta: newIng.currentStock,
      unit: newIng.unit,
      reason: 'Stok Awal Inventaris'
    });
  }

  ctx.logAudit(user.tenantId, 'ADD_INGREDIENT', 'INVENTORY', user.name, `Menambah bahan baku: ${newIng.name}.`);
  ctx.notify();
  return newIng;
}

export function restockIngredient(
  ctx: StoreContext,
  ingredientId: string,
  amount: number,
  supplier?: string,
  notes?: string,
  newCostPerUnit?: number,
  movementType: 'RESTOCK' | 'PURCHASE' = 'PURCHASE'
): void {
  const user = ctx.getCurrentUser();
  if (!user) throw new Error('Unauthenticated');
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Jumlah pembelian / restock harus lebih dari 0.');
  }

  const ing = ctx.state.ingredients.find((i) => i.id === ingredientId && i.tenantId === user.tenantId);
  if (!ing) throw new Error('Bahan baku tidak ditemukan');

  ing.currentStock = Number((ing.currentStock + amount).toFixed(6));
  ing.lastRestockedAt = new Date().toISOString();
  if (supplier && supplier.trim()) ing.supplierName = supplier.trim();

  if (newCostPerUnit !== undefined && Number.isFinite(newCostPerUnit) && newCostPerUnit >= 0) {
    ing.costPerUnit = newCostPerUnit;
    recalculateRecipesUsingIngredient(ctx, ing.id, ing.costPerUnit);
    cloudApi.updateIngredient(ing.id, { costPerUnit: newCostPerUnit, supplierName: ing.supplierName }).catch(() => {});
  }

  writeStorage(STORAGE_KEYS.INGREDIENTS, ctx.state.ingredients);
  if (hasIndexedDB()) {
    offlineDB.cachedIngredients.put(ing).catch(console.error);
  }

  ctx.recordStockMovement(
    {
      ingredientId: ing.id,
      ingredientName: ing.name,
      outletId: ing.outletId,
      type: movementType,
      quantityDelta: amount,
      unit: ing.unit,
      reason: notes?.trim() || `Pembelian bahan dari ${supplier?.trim() || ing.supplierName || 'Supplier'}`
    },
    true
  );

  ctx.logAudit(
    user.tenantId,
    'RESTOCK',
    'INVENTORY',
    user.name,
    `${movementType === 'PURCHASE' ? 'Pembelian' : 'Restock'} ${amount} ${ing.unit} ${ing.name}`
  );
  ctx.notify();
}

export function useIngredient(
  ctx: StoreContext,
  ingredientId: string,
  amount: number,
  type: 'USAGE' | 'WASTE' = 'USAGE',
  reason: string
): void {
  const user = ctx.getCurrentUser();
  if (!user) throw new Error('Unauthenticated');
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Jumlah penggunaan bahan harus lebih besar dari 0.');
  }

  const ing = ctx.state.ingredients.find((i) => i.id === ingredientId && i.tenantId === user.tenantId);
  if (!ing) throw new Error('Bahan baku tidak ditemukan');
  if (amount > ing.currentStock) {
    throw new Error(`Jumlah melebihi stok tersedia (${ing.currentStock} ${ing.unit}).`);
  }

  ing.currentStock = Number(Math.max(0, ing.currentStock - amount).toFixed(6));
  writeStorage(STORAGE_KEYS.INGREDIENTS, ctx.state.ingredients);
  if (hasIndexedDB()) {
    offlineDB.cachedIngredients.put(ing).catch(console.error);
  }

  ctx.recordStockMovement(
    {
      ingredientId: ing.id,
      ingredientName: ing.name,
      outletId: ing.outletId,
      type,
      quantityDelta: -amount,
      unit: ing.unit,
      reason: reason?.trim() || (type === 'USAGE' ? 'Pemakaian Operasional Bar' : 'Bahan Rusak / Terbuang')
    },
    true
  );

  ctx.logAudit(
    user.tenantId,
    type === 'USAGE' ? 'INGREDIENT_USAGE' : 'INGREDIENT_WASTE',
    'INVENTORY',
    user.name,
    `Penggunaan/keluar ${amount} ${ing.unit} ${ing.name}: ${reason || '-'}`
  );
  ctx.notify();
}

export function updateIngredient(
  ctx: StoreContext,
  ingredientId: string,
  updates: Partial<
    Pick<
      Ingredient,
      | 'name'
      | 'category'
      | 'unit'
      | 'costPerUnit'
      | 'minimumStock'
      | 'supplierName'
      | 'ingredientType'
      | 'prepYieldQty'
      | 'prepRecipe'
    >
  >
): Ingredient {
  const user = ctx.getCurrentUser();
  if (!user || user.role === 'KARYAWAN') throw new Error('Tidak memiliki izin mengubah bahan baku.');

  const idx = ctx.state.ingredients.findIndex((i) => i.id === ingredientId && i.tenantId === user.tenantId);
  const prev = idx >= 0 ? ctx.state.ingredients[idx] : undefined;
  if (!prev) throw new Error('Bahan baku tidak ditemukan');

  const next: Ingredient = {
    ...prev,
    ...updates,
    name: updates.name !== undefined ? updates.name.trim() || prev.name : prev.name,
    minimumStock: updates.minimumStock !== undefined ? Math.max(0, Number(updates.minimumStock)) : prev.minimumStock,
    costPerUnit: updates.costPerUnit !== undefined ? Math.max(0, Number(updates.costPerUnit)) : prev.costPerUnit
  };
  ctx.state.ingredients[idx] = next;
  writeStorage(STORAGE_KEYS.INGREDIENTS, ctx.state.ingredients);

  if (hasIndexedDB()) {
    offlineDB.cachedIngredients.put(next).catch(console.error);
  }
  if (next.costPerUnit !== prev.costPerUnit) {
    recalculateRecipesUsingIngredient(ctx, next.id, next.costPerUnit);
  }

  cloudApi
    .updateIngredient(ingredientId, updates)
    .then((res) => {
      if (res.success && res.ingredient) {
        const currentIdx = ctx.state.ingredients.findIndex(
          (i) => i.id === ingredientId && i.tenantId === user.tenantId
        );
        const existingCurr = currentIdx >= 0 ? ctx.state.ingredients[currentIdx] : undefined;
        if (currentIdx >= 0 && existingCurr) {
          const prevCost = existingCurr.costPerUnit;
          ctx.state.ingredients[currentIdx] = res.ingredient;
          writeStorage(STORAGE_KEYS.INGREDIENTS, ctx.state.ingredients);
          if (hasIndexedDB()) {
            offlineDB.cachedIngredients.put(res.ingredient).catch(console.error);
          }
          if (res.ingredient.costPerUnit !== prevCost) {
            recalculateRecipesUsingIngredient(ctx, res.ingredient.id, res.ingredient.costPerUnit);
          }
          ctx.notify();
        }
      }
    })
    .catch((err) => console.warn('[Cloud updateIngredient Warn]', err));

  ctx.logAudit(
    user.tenantId,
    'UPDATE_INGREDIENT',
    'INVENTORY',
    user.name,
    `Memperbarui parameter bahan baku ${next.name} (Min. Stok: ${next.minimumStock} ${next.unit}).`
  );
  ctx.notify();
  return next;
}

export async function producePrepIngredient(
  ctx: StoreContext,
  ingredientId: string,
  payload: {
    batchMultiplier: number;
    actualYieldQty: number;
    notes?: string;
    idempotencyKey: string;
  }
): Promise<{
  success: boolean;
  duplicate?: boolean;
  message?: string;
  ingredient?: Ingredient;
  currentStock?: number;
  costPerUnit?: number;
  batchCost?: number;
  referenceId?: string;
}> {
  const user = ctx.getCurrentUser();
  if (!user) throw new Error('Unauthenticated');

  const res = await cloudApi.producePrepIngredient(ingredientId, payload);
  if (!res.success) {
    throw new Error(res.error || 'Gagal mencatat produksi batch.');
  }

  if (res.ingredient) {
    const idx = ctx.state.ingredients.findIndex(
      (i) => i.id === ingredientId && i.tenantId === user.tenantId
    );
    const existingIng = idx >= 0 ? ctx.state.ingredients[idx] : undefined;
    if (idx >= 0 && existingIng) {
      const prevCost = existingIng.costPerUnit;
      ctx.state.ingredients[idx] = res.ingredient;
      if (res.ingredient.costPerUnit !== prevCost) {
        recalculateRecipesUsingIngredient(ctx, res.ingredient.id, res.ingredient.costPerUnit);
      }
    }
  }

  // Pull latest state from server so deducted raw ingredients, prep stock/HPP, and movements are authoritative
  await ctx.syncWithCloud({ minIntervalMs: 0 });

  if (res.ingredient) {
    const idx = ctx.state.ingredients.findIndex(
      (i) => i.id === ingredientId && i.tenantId === user.tenantId
    );
    if (idx >= 0) {
      ctx.state.ingredients[idx] = res.ingredient;
    }
  }
  writeStorage(STORAGE_KEYS.INGREDIENTS, ctx.state.ingredients);
  if (hasIndexedDB() && res.ingredient) {
    offlineDB.cachedIngredients.put(res.ingredient).catch(console.error);
  }

  ctx.logAudit(
    user.tenantId,
    'PRODUCE_PREP_BATCH',
    'INVENTORY',
    user.name,
    `Produksi batch ${res.ingredient?.name || ingredientId}: ${payload.batchMultiplier}x batch (Yield: ${payload.actualYieldQty} ${res.ingredient?.unit || ''}).`
  );
  ctx.notify();
  return res;
}

export async function deleteIngredient(ctx: StoreContext, ingredientId: string): Promise<void> {
  const user = ctx.getCurrentUser();
  if (!user || user.role === 'KARYAWAN') {
    throw new Error('Tidak memiliki izin menghapus bahan baku.');
  }

  const idx = ctx.state.ingredients.findIndex(
    (i) => i.id === ingredientId && i.tenantId === user.tenantId
  );
  const target = idx >= 0 ? ctx.state.ingredients[idx] : undefined;
  if (!target) {
    throw new Error('Bahan baku tidak ditemukan.');
  }

  const apiRes = await cloudApi.deleteIngredient(ingredientId);
  if (!apiRes.success) {
    throw new Error(apiRes.error || 'Gagal menghapus bahan baku di server.');
  }

  ctx.state.ingredients = ctx.state.ingredients.filter(
    (i) => !(i.id === ingredientId && i.tenantId === user.tenantId)
  );
  writeStorage(STORAGE_KEYS.INGREDIENTS, ctx.state.ingredients);
  if (hasIndexedDB()) {
    offlineDB.cachedIngredients.delete(ingredientId).catch(console.error);
  }

  // Remove deleted ingredient from local product recipes & recalculate HPP
  let productsChanged = false;
  for (const prod of ctx.state.products) {
    if (prod.tenantId !== user.tenantId || !prod.recipe?.items?.length) continue;
    const nextItems = prod.recipe.items.filter((item) => item.ingredientId !== ingredientId);
    if (nextItems.length !== prod.recipe.items.length) {
      prod.recipe = {
        ...prod.recipe,
        items: nextItems,
        totalHPP: nextItems.reduce((sum, it) => sum + roundRupiah(it.cost), 0),
        updatedAt: new Date().toISOString()
      };
      productsChanged = true;
      if (hasIndexedDB()) {
        offlineDB.cachedProducts.put(prod).catch(console.error);
      }
    }
  }
  if (productsChanged) {
    writeStorage(STORAGE_KEYS.PRODUCTS, ctx.state.products);
  }

  // Clean local stock movements referencing the deleted ingredient
  ctx.state.movements = ctx.state.movements.filter(
    (m) => !(m.ingredientId === ingredientId && m.tenantId === user.tenantId)
  );
  writeStorage(STORAGE_KEYS.MOVEMENTS, ctx.state.movements);

  ctx.logAudit(
    user.tenantId,
    'DELETE_INGREDIENT',
    'INVENTORY',
    user.name,
    `Menghapus bahan baku: ${target.name} (Stok terakhir: ${target.currentStock} ${target.unit}).`
  );
  ctx.notify();
}

export function adjustStock(
  ctx: StoreContext,
  ingredientId: string,
  actualStock: number,
  reason: string
): void {
  const user = ctx.getCurrentUser();
  if (!user) throw new Error('Unauthenticated');

  const ing = ctx.state.ingredients.find((i) => i.id === ingredientId && i.tenantId === user.tenantId);
  if (!ing) throw new Error('Bahan baku tidak ditemukan');

  const delta = actualStock - ing.currentStock;
  ing.currentStock = actualStock;

  writeStorage(STORAGE_KEYS.INGREDIENTS, ctx.state.ingredients);
  if (hasIndexedDB()) {
    offlineDB.cachedIngredients.put(ing).catch(console.error);
  }

  ctx.recordStockMovement(
    {
      ingredientId: ing.id,
      ingredientName: ing.name,
      outletId: ing.outletId,
      type: delta >= 0 ? 'ADJUSTMENT' : 'WASTE',
      quantityDelta: delta,
      unit: ing.unit,
      reason: `Stock Opname: ${reason}`
    },
    true
  );

  ctx.logAudit(user.tenantId, 'STOCK_ADJUSTMENT', 'INVENTORY', user.name, `Opname ${ing.name}: selisih ${delta} ${ing.unit}`);
  ctx.notify();
}

export function recordStockMovement(
  ctx: StoreContext,
  data: {
    ingredientId: string;
    ingredientName: string;
    outletId?: string;
    type: 'RESTOCK' | 'PURCHASE' | 'USAGE' | 'POS_SALE' | 'ADJUSTMENT' | 'WASTE' | 'INCIDENT';
    quantityDelta: number;
    unit: Ingredient['unit'];
    reason: string;
  },
  enqueueOutbox: boolean = false
): void {
  const user = ctx.getCurrentUser();
  if (!user) return;

  const movement: StockMovement = {
    id: 'mvt_' + Math.random().toString(36).substring(2, 9),
    tenantId: user.tenantId,
    outletId: data.outletId || ctx.state.currentOutletId || ctx.getCurrentOutlet()?.id || '',
    ingredientId: data.ingredientId,
    ingredientName: data.ingredientName,
    type: data.type,
    quantityDelta: data.quantityDelta,
    unit: data.unit,
    reason: data.reason,
    performedBy: user.name,
    timestamp: new Date().toISOString()
  };

  ctx.state.movements.unshift(movement);
  writeStorage(STORAGE_KEYS.MOVEMENTS, ctx.state.movements);

  if (enqueueOutbox && movement.quantityDelta !== 0) {
    ctx.enqueueOutboxItem({
      id: 'obx_' + movement.id,
      tenantId: user.tenantId,
      type: 'STOCK_MOVEMENT',
      payload: {
        ...movement,
        idempotencyKey: 'idem_mvt_' + movement.id
      },
      status: 'PENDING',
      retryCount: 0,
      createdAt: new Date().toISOString()
    });
  }
}

export function getStockMovements(ctx: StoreContext): StockMovement[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  return ctx.state.movements.filter((m) => m.tenantId === user.tenantId);
}
