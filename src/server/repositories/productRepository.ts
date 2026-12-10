import { and, eq, inArray } from 'drizzle-orm';
import type { Product, Recipe, RecipeItem } from '../../types';
import * as schema from '../db/schema';
import {
  convertUnitAmount,
  isStrictFiniteNumber,
  isStrictNonNegativeNumber,
  isStrictPositiveNumber,
  normalizeUnit
} from '../utils/financial';
import { selectForUpdate } from '../utils/concurrency';
import {
  isRestrictedToOutlets,
  resolveAllowedOutlets,
  verifyOutletAccessInTx,
  withTenantTransaction,
  type DbTransaction,
  type TenantScope
} from './tenantScope';

export function formatProductRow(row: any): Product {
  return {
    id: row.id,
    tenantId: row.tenantId,
    outletId: row.outletId,
    name: row.name,
    category: row.category as Product['category'],
    basePrice: Number(row.basePrice),
    description: row.description || undefined,
    variants: (row.variants as any) || [],
    modifiers: (row.modifiers as any) || [],
    recipe: (row.recipe as any) || undefined,
    isAvailable: row.isAvailable,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt)
  };
}

export async function verifyRecipeIngredientsInTx(
  tx: DbTransaction,
  scope: TenantScope,
  user: { role: string; assignedOutletIds?: string[] },
  recipeItems: any[]
): Promise<{
  valid: boolean;
  status?: number;
  error?: string;
  authoritativeItems?: RecipeItem[];
  totalHPP?: number;
}> {
  if (!Array.isArray(recipeItems)) {
    return { valid: false, status: 400, error: 'Daftar bahan baku resep (items) harus berupa array.' };
  }

  const authoritativeItems: RecipeItem[] = [];
  let totalHPP = 0;

  for (const it of recipeItems) {
    if (!it || !it.ingredientId || typeof it.ingredientId !== 'string' || !it.ingredientId.trim()) {
      return {
        valid: false,
        status: 400,
        error: 'ID bahan baku pada resep wajib diisi dengan format yang valid.'
      };
    }

    if (!isStrictPositiveNumber(it.amount)) {
      return {
        valid: false,
        status: 400,
        error: 'Takaran bahan baku pada resep harus berupa angka finite positif lebih besar dari 0.'
      };
    }

    if (it.unit !== undefined) {
      const unitCheck = normalizeUnit(it.unit);
      if (!unitCheck.valid) {
        return { valid: false, status: 400, error: unitCheck.error };
      }
    }

    const [storedIng] = await tx
      .select({
        id: schema.ingredients.id,
        tenantId: schema.ingredients.tenantId,
        outletId: schema.ingredients.outletId,
        name: schema.ingredients.name,
        unit: schema.ingredients.unit,
        costPerUnit: schema.ingredients.costPerUnit
      })
      .from(schema.ingredients)
      .where(
        and(
          eq(schema.ingredients.id, it.ingredientId),
          eq(schema.ingredients.tenantId, scope.tenantId)
        )
      )
      .limit(1);

    if (!storedIng) {
      return {
        valid: false,
        status: 403,
        error: 'Bahan baku resep tidak ditemukan di database atau bukan milik bisnis Anda.'
      };
    }

    if (user.role === 'ADMIN') {
      const allowedOutlets = resolveAllowedOutlets(user);
      if (!allowedOutlets.includes(storedIng.outletId)) {
        return {
          valid: false,
          status: 403,
          error: 'Akses ditolak: Bahan baku resep berasal dari outlet di luar cakupan akses Anda.'
        };
      }
    }

    const storedUnitRaw = storedIng.unit !== undefined ? storedIng.unit : it.unit || 'g';
    const requestedUnitRaw = it.unit !== undefined ? it.unit : storedUnitRaw;

    const conv = convertUnitAmount(it.amount, requestedUnitRaw, storedUnitRaw, true);
    if (!conv.valid || conv.convertedAmount === undefined || !conv.fromUnit) {
      return {
        valid: false,
        status: 400,
        error: conv.error || 'Satuan bahan baku resep tidak kompatibel dengan satuan inventaris.'
      };
    }

    const storedCostPerUnit = storedIng.costPerUnit !== undefined ? Number(storedIng.costPerUnit) : 0;
    if (!Number.isFinite(storedCostPerUnit) || storedCostPerUnit < 0) {
      return {
        valid: false,
        status: 400,
        error: 'Biaya per satuan bahan baku tersimpan tidak valid.'
      };
    }

    const itemCost = Math.round(conv.convertedAmount * storedCostPerUnit);
    totalHPP += itemCost;

    authoritativeItems.push({
      ingredientId: storedIng.id,
      ingredientName: storedIng.name || it.ingredientName || 'Bahan',
      amount: it.amount,
      unit: conv.fromUnit,
      cost: itemCost
    });
  }

  return {
    valid: true,
    authoritativeItems,
    totalHPP: Math.round(totalHPP)
  };
}

export function validateVariantsAndModifiers(
  basePrice: number,
  variants: unknown,
  modifiers: unknown
): { valid: boolean; error?: string } {
  const roundedBasePrice = Math.round(basePrice);
  if (variants !== undefined) {
    if (!Array.isArray(variants)) {
      return { valid: false, error: 'Format variants harus berupa array.' };
    }
    for (const v of variants) {
      if (!v || typeof v !== 'object') {
        return { valid: false, error: 'Item variant tidak valid.' };
      }
      if (typeof (v as any).name !== 'string' || !(v as any).name.trim()) {
        return { valid: false, error: 'Setiap varian wajib memiliki nama yang valid.' };
      }
      const priceAdj = (v as any).priceAdjustment ?? 0;
      const hppAdj = (v as any).hppAdjustment ?? 0;
      if (!isStrictFiniteNumber(priceAdj) || roundedBasePrice + Math.round(priceAdj) < 0) {
        return {
          valid: false,
          error: 'Penyesuaian harga varian tidak valid atau menghasilkan harga negatif.'
        };
      }
      if (!isStrictNonNegativeNumber(hppAdj)) {
        return {
          valid: false,
          error: 'Penyesuaian HPP varian harus berupa angka finite non-negatif.'
        };
      }
      (v as any).priceAdjustment = Math.round(priceAdj);
      (v as any).hppAdjustment = Math.round(hppAdj);
    }
  }

  if (modifiers !== undefined) {
    if (!Array.isArray(modifiers)) {
      return { valid: false, error: 'Format modifiers harus berupa array.' };
    }
    for (const m of modifiers) {
      if (!m || typeof m !== 'object') {
        return { valid: false, error: 'Item modifier tidak valid.' };
      }
      if (typeof (m as any).name !== 'string' || !(m as any).name.trim()) {
        return { valid: false, error: 'Setiap modifier/topping wajib memiliki nama yang valid.' };
      }
      const modPrice = (m as any).price ?? 0;
      if (!isStrictNonNegativeNumber(modPrice)) {
        return {
          valid: false,
          error: 'Harga modifier/topping harus berupa angka finite non-negatif.'
        };
      }
      (m as any).price = Math.round(modPrice);
    }
  }

  return { valid: true };
}

export async function listProductsForScope(
  scope: TenantScope,
  user: { role: string; assignedOutletIds?: string[] },
  requestedOutletId?: string
): Promise<{ status: number; error?: string; products?: Product[] }> {
  return withTenantTransaction(scope, async (tx) => {
    const conditions: any[] = [eq(schema.products.tenantId, scope.tenantId)];

    if (requestedOutletId) {
      const check = await verifyOutletAccessInTx(tx, scope, user, requestedOutletId);
      if (!check.valid) {
        return { status: check.status || 403, error: check.error };
      }
      conditions.push(eq(schema.products.outletId, requestedOutletId));
    } else if (isRestrictedToOutlets(user.role)) {
      const allowedOutlets = resolveAllowedOutlets(user);
      if (allowedOutlets.length === 0) {
        return { status: 200, products: [] };
      }
      conditions.push(inArray(schema.products.outletId, allowedOutlets));
    }

    const dbProducts = await tx
      .select()
      .from(schema.products)
      .where(and(...conditions));

    return {
      status: 200,
      products: dbProducts.map(formatProductRow)
    };
  });
}

export async function createProductInRepo(
  scope: TenantScope,
  user: { name: string; role: string; assignedOutletIds?: string[] },
  params: {
    outletId?: string;
    name: string;
    category: string;
    basePrice: number;
    description?: string;
    variants: any[];
    modifiers: any[];
    recipe?: any;
    isAvailable: boolean;
  }
): Promise<{ status: number; error?: string; product?: Product }> {
  return withTenantTransaction(scope, async (tx) => {
    const targetOutletId = params.outletId || user.assignedOutletIds?.[0];
    if (!targetOutletId) {
      return { status: 400, error: 'Outlet ID wajib ditentukan.' };
    }

    const outletCheck = await verifyOutletAccessInTx(tx, scope, user, targetOutletId);
    if (!outletCheck.valid || !outletCheck.effectiveOutletId) {
      return { status: outletCheck.status || 403, error: outletCheck.error };
    }
    const effectiveOutletId = outletCheck.effectiveOutletId;

    const productId = 'prd_' + Math.random().toString(36).substring(2, 9);
    let calculatedRecipe: Recipe | undefined = undefined;

    if (params.recipe !== undefined && params.recipe !== null) {
      if (typeof params.recipe !== 'object' || !Array.isArray(params.recipe.items)) {
        return { status: 400, error: 'Format resep tidak valid: wajib menyertakan array items.' };
      }

      const ingCheck = await verifyRecipeIngredientsInTx(tx, scope, user, params.recipe.items);
      if (!ingCheck.valid) {
        return { status: ingCheck.status || 403, error: ingCheck.error };
      }

      calculatedRecipe = {
        id: params.recipe.id || 'rcp_' + Math.random().toString(36).substring(2, 9),
        productId,
        items: ingCheck.authoritativeItems || [],
        totalHPP: ingCheck.totalHPP ?? 0,
        updatedAt: new Date().toISOString()
      };
    }

    const roundedPrice = Math.round(params.basePrice);
    const [inserted] = await tx
      .insert(schema.products)
      .values({
        id: productId,
        tenantId: scope.tenantId,
        outletId: effectiveOutletId,
        name: params.name.trim(),
        category: params.category,
        basePrice: String(roundedPrice),
        description: params.description?.trim() || null,
        variants: Array.isArray(params.variants) ? params.variants : [],
        modifiers: Array.isArray(params.modifiers) ? params.modifiers : [],
        recipe: calculatedRecipe ?? null,
        isAvailable: Boolean(params.isAvailable)
      })
      .returning();

    await tx.insert(schema.auditLogs).values({
      id: 'log_' + Math.random().toString(36).substring(2, 9),
      tenantId: scope.tenantId,
      action: 'CREATE_PRODUCT',
      category: 'INVENTORY',
      performedBy: user.name,
      details: `Membuat produk baru: ${params.name.trim()} (${params.category}) seharga Rp ${roundedPrice.toLocaleString('id-ID')}`
    });

    return {
      status: 201,
      product: formatProductRow(inserted)
    };
  });
}

export async function updateProductInRepo(
  scope: TenantScope,
  user: { role: string; assignedOutletIds?: string[] },
  productId: string,
  rawUpdates: Record<string, any>
): Promise<{ status: number; error?: string; product?: Product }> {
  return withTenantTransaction(scope, async (tx) => {
    const existingProduct = await selectForUpdate(
      tx,
      schema.products,
      and(eq(schema.products.id, productId), eq(schema.products.tenantId, scope.tenantId))
    );

    if (!existingProduct) {
      return { status: 404, error: 'Produk tidak ditemukan atau bukan milik bisnis Anda.' };
    }

    const effectiveBasePrice =
      rawUpdates.basePrice !== undefined
        ? rawUpdates.basePrice
        : Number(existingProduct.basePrice);

    const vmCheck = validateVariantsAndModifiers(
      effectiveBasePrice,
      rawUpdates.variants,
      rawUpdates.modifiers
    );
    if (!vmCheck.valid) {
      return { status: 400, error: vmCheck.error };
    }

    const existingOutletCheck = await verifyOutletAccessInTx(
      tx,
      scope,
      user,
      existingProduct.outletId
    );
    if (!existingOutletCheck.valid) {
      return { status: existingOutletCheck.status || 403, error: existingOutletCheck.error };
    }

    if (rawUpdates.outletId && rawUpdates.outletId !== existingProduct.outletId) {
      const targetOutletCheck = await verifyOutletAccessInTx(
        tx,
        scope,
        user,
        rawUpdates.outletId
      );
      if (!targetOutletCheck.valid) {
        return { status: targetOutletCheck.status || 403, error: targetOutletCheck.error };
      }
    }

    const dbValues: Record<string, any> = {};
    if (rawUpdates.name !== undefined) dbValues.name = String(rawUpdates.name).trim();
    if (rawUpdates.category !== undefined) dbValues.category = rawUpdates.category;
    if (rawUpdates.basePrice !== undefined) {
      dbValues.basePrice = String(Math.round(rawUpdates.basePrice));
    }
    if (rawUpdates.description !== undefined) {
      dbValues.description = rawUpdates.description?.trim() || null;
    }
    if (rawUpdates.variants !== undefined) dbValues.variants = rawUpdates.variants;
    if (rawUpdates.modifiers !== undefined) dbValues.modifiers = rawUpdates.modifiers;
    if (rawUpdates.isAvailable !== undefined) {
      dbValues.isAvailable = Boolean(rawUpdates.isAvailable);
    }
    if (rawUpdates.outletId !== undefined) dbValues.outletId = rawUpdates.outletId;

    if (rawUpdates.recipe !== undefined && rawUpdates.recipe !== null) {
      if (typeof rawUpdates.recipe !== 'object' || !Array.isArray(rawUpdates.recipe.items)) {
        return { status: 400, error: 'Format resep tidak valid: wajib menyertakan array items.' };
      }

      const ingCheck = await verifyRecipeIngredientsInTx(tx, scope, user, rawUpdates.recipe.items);
      if (!ingCheck.valid) {
        return { status: ingCheck.status || 403, error: ingCheck.error };
      }

      dbValues.recipe = {
        id:
          rawUpdates.recipe.id ||
          existingProduct.recipe?.id ||
          'rcp_' + Math.random().toString(36).substring(2, 9),
        productId,
        items: ingCheck.authoritativeItems || [],
        totalHPP: ingCheck.totalHPP ?? 0,
        updatedAt: new Date().toISOString()
      };
    } else if (rawUpdates.recipe === null) {
      dbValues.recipe = null;
    }

    if (Object.keys(dbValues).length === 0) {
      return { status: 200, product: formatProductRow(existingProduct) };
    }

    const [updated] = await tx
      .update(schema.products)
      .set(dbValues)
      .where(and(eq(schema.products.id, productId), eq(schema.products.tenantId, scope.tenantId)))
      .returning();

    return {
      status: 200,
      product: formatProductRow(updated || existingProduct)
    };
  });
}

export async function softDeleteProductInRepo(
  scope: TenantScope,
  user: { role: string; assignedOutletIds?: string[] },
  productId: string
): Promise<{ status: number; error?: string }> {
  return withTenantTransaction(scope, async (tx) => {
    const existingProduct = await selectForUpdate(
      tx,
      schema.products,
      and(eq(schema.products.id, productId), eq(schema.products.tenantId, scope.tenantId))
    );

    if (!existingProduct) {
      return { status: 404, error: 'Produk tidak ditemukan atau bukan milik bisnis Anda.' };
    }

    const outletCheck = await verifyOutletAccessInTx(tx, scope, user, existingProduct.outletId);
    if (!outletCheck.valid) {
      return { status: outletCheck.status || 403, error: outletCheck.error };
    }

    await tx
      .update(schema.products)
      .set({ isAvailable: false })
      .where(and(eq(schema.products.id, productId), eq(schema.products.tenantId, scope.tenantId)));

    return { status: 200 };
  });
}
