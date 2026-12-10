import { and, desc, eq, inArray, or } from 'drizzle-orm';
import type { Ingredient, PrepRecipeItem, StockMovement, UnitType } from '../../types';
import * as schema from '../db/schema';
import { selectForUpdate, withLocks } from '../utils/concurrency';
import { isStrictPositiveNumber, normalizeUnit } from '../utils/financial';
import {
  isRestrictedToOutlets,
  resolveAllowedOutlets,
  verifyOutletAccessInTx,
  withTenantTransaction,
  type DbTransaction,
  type TenantScope
} from './tenantScope';

function roundCost2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function roundQty3(value: number): number {
  return Number(Number(value).toFixed(3));
}

export function formatIngredientRow(row: any): Ingredient {
  const ingredientType: Ingredient['ingredientType'] =
    row.ingredientType === 'prep' ? 'prep' : 'raw';
  return {
    id: row.id,
    tenantId: row.tenantId,
    outletId: row.outletId,
    name: row.name,
    category: row.category as Ingredient['category'],
    unit: row.unit as Ingredient['unit'],
    costPerUnit: Number(row.costPerUnit),
    currentStock: Number(row.currentStock),
    minimumStock: Number(row.minimumStock),
    supplierName: row.supplierName || undefined,
    lastRestockedAt: row.lastRestockedAt
      ? row.lastRestockedAt instanceof Date
        ? row.lastRestockedAt.toISOString()
        : String(row.lastRestockedAt)
      : undefined,
    ingredientType,
    prepYieldQty:
      row.prepYieldQty !== null && row.prepYieldQty !== undefined
        ? Number(row.prepYieldQty)
        : undefined,
    prepRecipe: Array.isArray(row.prepRecipe)
      ? (row.prepRecipe as PrepRecipeItem[])
      : undefined
  };
}

async function validateAndBuildPrepRecipeInTx(
  tx: DbTransaction,
  scope: TenantScope,
  outletId: string,
  rawRecipeItems: Array<{
    ingredientId: string;
    ingredientName?: string;
    amount: number;
    unit?: string;
  }>,
  selfIngredientId?: string
): Promise<{
  valid: boolean;
  status?: number;
  error?: string;
  prepRecipe?: PrepRecipeItem[];
  batchCost?: number;
}> {
  if (!Array.isArray(rawRecipeItems) || rawRecipeItems.length === 0) {
    return {
      valid: false,
      status: 400,
      error: 'Bahan olahan (prep) wajib memiliki daftar resep penyusun (prepRecipe) yang tidak kosong.'
    };
  }

  const authoritativeItems: PrepRecipeItem[] = [];
  let totalBatchCost = 0;

  for (const item of rawRecipeItems) {
    if (!item || typeof item.ingredientId !== 'string' || !item.ingredientId.trim()) {
      return {
        valid: false,
        status: 400,
        error: 'ID bahan baku penyusun pada resep prep wajib diisi.'
      };
    }

    const constituentId = item.ingredientId.trim();
    if (selfIngredientId && constituentId === selfIngredientId) {
      return {
        valid: false,
        status: 400,
        error: 'Bahan olahan (prep) tidak boleh menggunakan dirinya sendiri sebagai bahan penyusun.'
      };
    }

    if (!isStrictPositiveNumber(item.amount)) {
      return {
        valid: false,
        status: 400,
        error: 'Takaran bahan penyusun pada resep prep harus lebih besar dari 0.'
      };
    }

    const [storedRaw] = await tx
      .select()
      .from(schema.ingredients)
      .where(
        and(
          eq(schema.ingredients.id, constituentId),
          eq(schema.ingredients.tenantId, scope.tenantId)
        )
      )
      .limit(1);

    if (!storedRaw || storedRaw.outletId !== outletId) {
      return {
        valid: false,
        status: 400,
        error: 'Bahan penyusun pada resep prep harus terdaftar pada tenant dan outlet yang sama.'
      };
    }

    const storedType = storedRaw.ingredientType === 'prep' ? 'prep' : 'raw';
    if (storedType !== 'raw') {
      return {
        valid: false,
        status: 400,
        error:
          'Tidak diizinkan menggunakan bahan olahan (prep) di dalam resep bahan olahan (prep) lain. Semua bahan penyusun wajib bertipe bahan mentah (raw).'
      };
    }

    let resolvedUnit: UnitType = storedRaw.unit as UnitType;
    if (item.unit !== undefined && String(item.unit).trim() !== '') {
      const unitCheck = normalizeUnit(item.unit);
      if (!unitCheck.valid || !unitCheck.unit) {
        return { valid: false, status: 400, error: unitCheck.error };
      }
      resolvedUnit = unitCheck.unit;
    }

    const amountNum = Number(item.amount);
    const rawCostPerUnit = Number(storedRaw.costPerUnit);
    totalBatchCost += amountNum * rawCostPerUnit;

    authoritativeItems.push({
      ingredientId: storedRaw.id,
      ingredientName: storedRaw.name || item.ingredientName?.trim() || 'Bahan',
      amount: amountNum,
      unit: resolvedUnit
    });
  }

  return {
    valid: true,
    prepRecipe: authoritativeItems,
    batchCost: totalBatchCost
  };
}

export async function listIngredientsForScope(
  scope: TenantScope,
  user: { role: string; assignedOutletIds?: string[] },
  requestedOutletId?: string
): Promise<{ status: number; error?: string; ingredients?: Ingredient[] }> {
  return withTenantTransaction(scope, async (tx) => {
    const conditions: any[] = [eq(schema.ingredients.tenantId, scope.tenantId)];

    if (requestedOutletId) {
      const check = await verifyOutletAccessInTx(tx, scope, user, requestedOutletId);
      if (!check.valid) {
        return { status: check.status || 403, error: check.error };
      }
      conditions.push(eq(schema.ingredients.outletId, requestedOutletId));
    } else if (isRestrictedToOutlets(user.role)) {
      const allowedOutlets = resolveAllowedOutlets(user);
      if (allowedOutlets.length === 0) {
        return { status: 200, ingredients: [] };
      }
      conditions.push(inArray(schema.ingredients.outletId, allowedOutlets));
    }

    const dbIngredients = await tx
      .select()
      .from(schema.ingredients)
      .where(and(...conditions));

    return {
      status: 200,
      ingredients: dbIngredients.map(formatIngredientRow)
    };
  });
}

export async function createIngredientInRepo(
  scope: TenantScope,
  user: { name: string; role: string; assignedOutletIds?: string[] },
  params: {
    outletId: string;
    name: string;
    category: Ingredient['category'];
    unit: Ingredient['unit'];
    costPerUnit?: number;
    currentStock: number;
    minimumStock: number;
    supplierName?: string;
    ingredientType?: 'raw' | 'prep';
    prepYieldQty?: number | null;
    prepRecipe?: Array<{
      ingredientId: string;
      ingredientName?: string;
      amount: number;
      unit?: string;
    }> | null;
  }
): Promise<{ status: number; error?: string; ingredient?: Ingredient }> {
  const ingredientId = 'ing_' + Math.random().toString(36).substring(2, 9);
  const lastRestockedAt = params.currentStock > 0 ? new Date() : null;
  const ingredientType: 'raw' | 'prep' = params.ingredientType === 'prep' ? 'prep' : 'raw';

  return withTenantTransaction(scope, async (tx) => {
    const outletCheck = await verifyOutletAccessInTx(tx, scope, user, params.outletId);
    if (!outletCheck.valid) {
      return { status: outletCheck.status || 403, error: outletCheck.error };
    }

    let finalCostPerUnit = Number(params.costPerUnit ?? 0);
    let finalPrepYieldQty: string | null = null;
    let finalPrepRecipe: PrepRecipeItem[] | null = null;

    if (ingredientType === 'prep') {
      const yieldNum = Number(params.prepYieldQty);
      if (!isStrictPositiveNumber(yieldNum)) {
        return {
          status: 400,
          error: 'Bahan olahan (prep) wajib memiliki prepYieldQty lebih besar dari 0.'
        };
      }
      if (!Array.isArray(params.prepRecipe) || params.prepRecipe.length === 0) {
        return {
          status: 400,
          error: 'Bahan olahan (prep) wajib memiliki daftar resep penyusun (prepRecipe) yang tidak kosong.'
        };
      }

      const recipeCheck = await validateAndBuildPrepRecipeInTx(
        tx,
        scope,
        params.outletId,
        params.prepRecipe
      );
      if (!recipeCheck.valid || !recipeCheck.prepRecipe) {
        return { status: recipeCheck.status || 400, error: recipeCheck.error };
      }

      finalCostPerUnit = roundCost2((recipeCheck.batchCost ?? 0) / yieldNum);
      finalPrepYieldQty = String(roundQty3(yieldNum));
      finalPrepRecipe = recipeCheck.prepRecipe;
    }

    const [inserted] = await tx
      .insert(schema.ingredients)
      .values({
        id: ingredientId,
        tenantId: scope.tenantId,
        outletId: params.outletId,
        name: params.name.trim(),
        category: params.category.trim(),
        unit: params.unit,
        costPerUnit: String(finalCostPerUnit),
        currentStock: String(params.currentStock),
        minimumStock: String(params.minimumStock),
        supplierName: params.supplierName?.trim() || null,
        lastRestockedAt,
        ingredientType,
        prepYieldQty: finalPrepYieldQty,
        prepRecipe: finalPrepRecipe
      })
      .returning();

    if (params.currentStock > 0) {
      await tx.insert(schema.stockMovements).values({
        id: 'mvt_' + Math.random().toString(36).substring(2, 9),
        tenantId: scope.tenantId,
        outletId: params.outletId,
        ingredientId,
        ingredientName: params.name.trim(),
        type: 'PURCHASE',
        quantityChange: String(params.currentStock),
        resultingStock: String(params.currentStock),
        reason: 'Stok Awal Inventaris',
        performedBy: user.name
      });
    }

    return {
      status: 201,
      ingredient: formatIngredientRow(inserted)
    };
  });
}

export async function restockIngredientInRepo(
  scope: TenantScope,
  user: { name: string; role: string; assignedOutletIds?: string[] },
  params: {
    ingredientId: string;
    amount: number;
    supplier?: string;
    notes?: string;
    newCostPerUnit?: number;
  }
): Promise<{ status: number; error?: string; currentStock?: number }> {
  const restockQty = Number(params.amount);

  return withTenantTransaction(scope, async (tx) => {
    const ing = await selectForUpdate(
      tx,
      schema.ingredients,
      and(
        eq(schema.ingredients.id, params.ingredientId),
        eq(schema.ingredients.tenantId, scope.tenantId)
      )
    );

    if (!ing) {
      return { status: 404, error: 'Bahan baku tidak ditemukan atau bukan milik bisnis Anda.' };
    }

    const outletCheck = await verifyOutletAccessInTx(tx, scope, user, ing.outletId);
    if (!outletCheck.valid) {
      return { status: outletCheck.status || 403, error: outletCheck.error || 'Akses outlet ditolak.' };
    }

    const prevStock = Number(ing.currentStock);
    const newStock = Number((prevStock + restockQty).toFixed(6));

    await tx
      .update(schema.ingredients)
      .set({
        currentStock: String(newStock),
        lastRestockedAt: new Date(),
        supplierName: params.supplier?.trim() || ing.supplierName,
        ...(params.newCostPerUnit !== undefined
          ? { costPerUnit: String(Number(params.newCostPerUnit)) }
          : {})
      })
      .where(
        and(
          eq(schema.ingredients.id, params.ingredientId),
          eq(schema.ingredients.tenantId, scope.tenantId)
        )
      );

    await tx.insert(schema.stockMovements).values({
      id: 'mvt_' + Math.random().toString(36).substring(2, 9),
      tenantId: scope.tenantId,
      outletId: ing.outletId,
      ingredientId: ing.id,
      ingredientName: ing.name,
      type: 'PURCHASE',
      quantityChange: String(restockQty),
      resultingStock: String(newStock),
      reason: params.notes?.trim() || `Restock dari ${params.supplier || 'Supplier'}`,
      performedBy: user.name
    });

    return { status: 200, currentStock: newStock };
  });
}

export async function adjustIngredientInRepo(
  scope: TenantScope,
  user: { name: string; role: string; assignedOutletIds?: string[] },
  params: {
    ingredientId: string;
    actualStock: number;
    reason?: string;
  }
): Promise<{ status: number; error?: string; currentStock?: number }> {
  const targetStock = Number(Number(params.actualStock).toFixed(6));

  return withTenantTransaction(scope, async (tx) => {
    const ing = await selectForUpdate(
      tx,
      schema.ingredients,
      and(
        eq(schema.ingredients.id, params.ingredientId),
        eq(schema.ingredients.tenantId, scope.tenantId)
      )
    );

    if (!ing) {
      return { status: 404, error: 'Bahan baku tidak ditemukan atau bukan milik bisnis Anda.' };
    }

    const outletCheck = await verifyOutletAccessInTx(tx, scope, user, ing.outletId);
    if (!outletCheck.valid) {
      return { status: outletCheck.status || 403, error: outletCheck.error || 'Akses outlet ditolak.' };
    }

    const prevStock = Number(ing.currentStock);
    const delta = Number((targetStock - prevStock).toFixed(6));

    await tx
      .update(schema.ingredients)
      .set({ currentStock: String(targetStock) })
      .where(
        and(
          eq(schema.ingredients.id, params.ingredientId),
          eq(schema.ingredients.tenantId, scope.tenantId)
        )
      );

    await tx.insert(schema.stockMovements).values({
      id: 'mvt_' + Math.random().toString(36).substring(2, 9),
      tenantId: scope.tenantId,
      outletId: ing.outletId,
      ingredientId: ing.id,
      ingredientName: ing.name,
      type: delta >= 0 ? 'ADJUSTMENT' : 'WASTE',
      quantityChange: String(delta),
      resultingStock: String(targetStock),
      reason: params.reason?.trim() || 'Penyesuaian Fisik Opname',
      performedBy: user.name
    });

    return { status: 200, currentStock: targetStock };
  });
}

export async function updateIngredientInRepo(
  scope: TenantScope,
  user: { role: string; assignedOutletIds?: string[] },
  params: {
    ingredientId: string;
    name?: string;
    category?: string;
    unit?: string;
    costPerUnit?: number;
    minimumStock?: number;
    supplierName?: string | null;
    ingredientType?: 'raw' | 'prep';
    prepYieldQty?: number | null;
    prepRecipe?: Array<{
      ingredientId: string;
      ingredientName?: string;
      amount: number;
      unit?: string;
    }> | null;
  }
): Promise<{ status: number; error?: string; ingredient?: Ingredient }> {
  return withTenantTransaction(scope, async (tx) => {
    const ing = await selectForUpdate(
      tx,
      schema.ingredients,
      and(
        eq(schema.ingredients.id, params.ingredientId),
        eq(schema.ingredients.tenantId, scope.tenantId)
      )
    );

    if (!ing) {
      return { status: 404, error: 'Bahan baku tidak ditemukan atau bukan milik bisnis Anda.' };
    }

    const outletCheck = await verifyOutletAccessInTx(tx, scope, user, ing.outletId);
    if (!outletCheck.valid) {
      return { status: outletCheck.status || 403, error: outletCheck.error || 'Akses outlet ditolak.' };
    }

    const updatePayload: Record<string, any> = {};
    if (typeof params.name === 'string' && params.name.trim()) updatePayload.name = params.name.trim();
    if (typeof params.category === 'string' && params.category.trim()) {
      updatePayload.category = params.category.trim();
    }
    if (typeof params.unit === 'string' && params.unit.trim()) {
      const unitCheck = normalizeUnit(params.unit);
      if (!unitCheck.valid || !unitCheck.unit) {
        return { status: 400, error: unitCheck.error };
      }
      updatePayload.unit = unitCheck.unit;
    }
    if (params.costPerUnit !== undefined) updatePayload.costPerUnit = String(Number(params.costPerUnit));
    if (params.minimumStock !== undefined) {
      updatePayload.minimumStock = String(Number(params.minimumStock));
    }
    if (params.supplierName !== undefined) {
      updatePayload.supplierName = params.supplierName ? String(params.supplierName).trim() : null;
    }

    const currentType: 'raw' | 'prep' = ing.ingredientType === 'prep' ? 'prep' : 'raw';
    const targetType: 'raw' | 'prep' = params.ingredientType ?? currentType;

    if (
      targetType === 'prep' &&
      (params.ingredientType === 'prep' ||
        params.prepYieldQty !== undefined ||
        params.prepRecipe !== undefined)
    ) {
      if (currentType === 'raw') {
        const tenantIngredients = await tx
          .select({
            id: schema.ingredients.id,
            name: schema.ingredients.name,
            prepRecipe: schema.ingredients.prepRecipe
          })
          .from(schema.ingredients)
          .where(eq(schema.ingredients.tenantId, scope.tenantId));

        const usedInOtherPrep = tenantIngredients.find((candidate) => {
          if (candidate.id === ing.id || !Array.isArray(candidate.prepRecipe)) return false;
          return candidate.prepRecipe.some((item: any) => item?.ingredientId === ing.id);
        });

        if (usedInOtherPrep) {
          return {
            status: 400,
            error: `Bahan mentah ini tidak dapat diubah menjadi prep karena sedang digunakan pada resep bahan olahan "${usedInOtherPrep.name}".`
          };
        }
      }

      const effectiveYieldQty =
        params.prepYieldQty !== undefined && params.prepYieldQty !== null
          ? Number(params.prepYieldQty)
          : ing.prepYieldQty !== null && ing.prepYieldQty !== undefined
            ? Number(ing.prepYieldQty)
            : 0;

      if (!isStrictPositiveNumber(effectiveYieldQty)) {
        return {
          status: 400,
          error: 'Bahan olahan (prep) wajib memiliki prepYieldQty lebih besar dari 0.'
        };
      }

      const effectiveRecipeInput =
        params.prepRecipe !== undefined && params.prepRecipe !== null
          ? params.prepRecipe
          : Array.isArray(ing.prepRecipe)
            ? (ing.prepRecipe as Array<{
                ingredientId: string;
                ingredientName?: string;
                amount: number;
                unit?: string;
              }>)
            : [];

      const recipeCheck = await validateAndBuildPrepRecipeInTx(
        tx,
        scope,
        ing.outletId,
        effectiveRecipeInput,
        ing.id
      );
      if (!recipeCheck.valid || !recipeCheck.prepRecipe) {
        return { status: recipeCheck.status || 400, error: recipeCheck.error };
      }

      const estimatedCostPerUnit = roundCost2((recipeCheck.batchCost ?? 0) / effectiveYieldQty);
      updatePayload.ingredientType = 'prep';
      updatePayload.prepYieldQty = String(roundQty3(effectiveYieldQty));
      updatePayload.prepRecipe = recipeCheck.prepRecipe;
      updatePayload.costPerUnit = String(estimatedCostPerUnit);
    } else if (params.ingredientType === 'raw') {
      updatePayload.ingredientType = 'raw';
      updatePayload.prepYieldQty = null;
      updatePayload.prepRecipe = null;
    }

    let updatedRow = ing;
    if (Object.keys(updatePayload).length > 0) {
      const [saved] = await tx
        .update(schema.ingredients)
        .set(updatePayload)
        .where(
          and(
            eq(schema.ingredients.id, params.ingredientId),
            eq(schema.ingredients.tenantId, scope.tenantId)
          )
        )
        .returning();
      if (saved) updatedRow = saved;
    }

    return { status: 200, ingredient: formatIngredientRow(updatedRow) };
  });
}

export async function producePrepIngredientInRepo(
  scope: TenantScope,
  user: { name: string; role: string; assignedOutletIds?: string[] },
  params: {
    ingredientId: string;
    batchMultiplier: number;
    actualYieldQty: number;
    notes?: string;
    scopedIdemKey?: string | null;
    rawIdemKey?: string | null;
  }
): Promise<{
  status: number;
  error?: string;
  duplicate?: boolean;
  ingredient?: Ingredient;
  currentStock?: number;
  costPerUnit?: number;
  batchCost?: number;
  referenceId?: string;
}> {
  const batchMultiplier = Number(params.batchMultiplier);
  const actualYieldQty = roundQty3(Number(params.actualYieldQty));

  if (!isStrictPositiveNumber(batchMultiplier) || !isStrictPositiveNumber(actualYieldQty)) {
    return {
      status: 400,
      error: 'batchMultiplier dan actualYieldQty wajib berupa angka positif lebih besar dari 0.'
    };
  }

  return withLocks(
    [`ing_produce:${scope.tenantId}`, `ing:${scope.tenantId}:${params.ingredientId}`],
    async () => {
      return withTenantTransaction(scope, async (tx) => {
        const prepIng = await selectForUpdate(
          tx,
          schema.ingredients,
          and(
            eq(schema.ingredients.id, params.ingredientId),
            eq(schema.ingredients.tenantId, scope.tenantId)
          )
        );

        if (!prepIng) {
          return { status: 404, error: 'Bahan olahan (prep) tidak ditemukan atau bukan milik bisnis Anda.' };
        }

        const outletCheck = await verifyOutletAccessInTx(tx, scope, user, prepIng.outletId);
        if (!outletCheck.valid) {
          return {
            status: outletCheck.status || 403,
            error: outletCheck.error || 'Akses outlet ditolak.'
          };
        }

        if (prepIng.ingredientType !== 'prep') {
          return {
            status: 400,
            error: 'Hanya bahan baku bertipe bahan olahan (prep) yang dapat diproduksi batch.'
          };
        }

        if (params.scopedIdemKey) {
          const idemWhere = params.rawIdemKey
            ? and(
                eq(schema.processedIdempotencyKeys.tenantId, scope.tenantId),
                or(
                  eq(schema.processedIdempotencyKeys.key, params.scopedIdemKey),
                  eq(schema.processedIdempotencyKeys.key, params.rawIdemKey)
                )
              )
            : and(
                eq(schema.processedIdempotencyKeys.tenantId, scope.tenantId),
                eq(schema.processedIdempotencyKeys.key, params.scopedIdemKey)
              );

          const [existingIdem] = await tx
            .select({ key: schema.processedIdempotencyKeys.key })
            .from(schema.processedIdempotencyKeys)
            .where(idemWhere)
            .limit(1);

          if (existingIdem) {
            return {
              status: 200,
              duplicate: true,
              ingredient: formatIngredientRow(prepIng),
              currentStock: Number(prepIng.currentStock),
              costPerUnit: Number(prepIng.costPerUnit)
            };
          }
        }

        const prepRecipe = Array.isArray(prepIng.prepRecipe)
          ? (prepIng.prepRecipe as PrepRecipeItem[])
          : [];
        if (prepRecipe.length === 0) {
          return {
            status: 400,
            error: 'Bahan olahan (prep) ini belum memiliki resep penyusun (prepRecipe) yang valid.'
          };
        }

        // Aggregate required raw amounts per constituent ingredientId
        const requiredByRawId = new Map<string, number>();
        for (const item of prepRecipe) {
          const rawId = String(item?.ingredientId || '').trim();
          const itemAmount = Number(item?.amount);
          if (!rawId || !isStrictPositiveNumber(itemAmount)) {
            return {
              status: 400,
              error: 'Resep bahan olahan (prepRecipe) memiliki entri bahan penyusun yang tidak valid.'
            };
          }
          const requiredForEntry = roundQty3(itemAmount * batchMultiplier);
          requiredByRawId.set(
            rawId,
            roundQty3((requiredByRawId.get(rawId) || 0) + requiredForEntry)
          );
        }

        // Lock all raw constituent rows in canonical sorted ID order within the same transaction
        const sortedRawIds = Array.from(requiredByRawId.keys()).sort();
        const lockedRawMap = new Map<string, typeof schema.ingredients.$inferSelect>();

        for (const rawId of sortedRawIds) {
          const lockedRaw = await selectForUpdate<typeof schema.ingredients.$inferSelect>(
            tx,
            schema.ingredients,
            and(
              eq(schema.ingredients.id, rawId),
              eq(schema.ingredients.tenantId, scope.tenantId)
            )
          );

          if (!lockedRaw || lockedRaw.outletId !== prepIng.outletId) {
            return {
              status: 400,
              error: `Bahan penyusun (${rawId}) tidak ditemukan pada outlet yang sama.`
            };
          }

          if ((lockedRaw.ingredientType || 'raw') !== 'raw') {
            return {
              status: 400,
              error: `Bahan penyusun "${lockedRaw.name}" bukan merupakan bahan mentah (raw).`
            };
          }

          const requiredQty = requiredByRawId.get(rawId)!;
          const availableStock = Number(lockedRaw.currentStock);
          if (availableStock + 1e-9 < requiredQty) {
            return {
              status: 400,
              error: `Stok bahan mentah "${lockedRaw.name}" tidak mencukupi (tersedia: ${availableStock} ${lockedRaw.unit}, dibutuhkan: ${requiredQty} ${lockedRaw.unit}).`
            };
          }

          lockedRawMap.set(rawId, lockedRaw);
        }

        // Compute total batch cost and weighted-average HPP
        let biayaBatch = 0;
        for (const rawId of sortedRawIds) {
          const lockedRaw = lockedRawMap.get(rawId)!;
          const requiredQty = requiredByRawId.get(rawId)!;
          biayaBatch += requiredQty * Number(lockedRaw.costPerUnit);
        }

        const stokLama = Math.max(0, Number(prepIng.currentStock));
        const costLama = Number(prepIng.costPerUnit);
        const newPrepStock = roundQty3(stokLama + actualYieldQty);
        const newPrepCostPerUnit = roundCost2(
          (stokLama * costLama + biayaBatch) / (stokLama + actualYieldQty)
        );

        const batchReferenceId =
          'prep_batch_' +
          Date.now().toString(36) +
          '_' +
          Math.random().toString(36).substring(2, 8);
        const now = new Date();
        const customNoteSuffix = params.notes?.trim() ? ` (${params.notes.trim()})` : '';

        // Deduct raw constituent stocks and record USAGE stock movements with shared batchReferenceId
        for (const rawId of sortedRawIds) {
          const lockedRaw = lockedRawMap.get(rawId)!;
          const requiredQty = requiredByRawId.get(rawId)!;
          const prevRawStock = Number(lockedRaw.currentStock);
          const nextRawStock = roundQty3(Math.max(0, prevRawStock - requiredQty));

          await tx
            .update(schema.ingredients)
            .set({ currentStock: String(nextRawStock) })
            .where(
              and(
                eq(schema.ingredients.id, lockedRaw.id),
                eq(schema.ingredients.tenantId, scope.tenantId)
              )
            );

          await tx.insert(schema.stockMovements).values({
            id: 'mvt_' + Math.random().toString(36).substring(2, 9),
            tenantId: scope.tenantId,
            outletId: lockedRaw.outletId,
            ingredientId: lockedRaw.id,
            ingredientName: lockedRaw.name,
            type: 'USAGE',
            quantityChange: String(-requiredQty),
            resultingStock: String(nextRawStock),
            reason: `Pemakaian bahan mentah untuk produksi batch ${prepIng.name}${customNoteSuffix}`,
            referenceId: batchReferenceId,
            performedBy: user.name,
            timestamp: now
          });
        }

        // Increase prep ingredient stock, update weighted-average costPerUnit, and record PURCHASE movement
        const [updatedPrep] = await tx
          .update(schema.ingredients)
          .set({
            currentStock: String(newPrepStock),
            costPerUnit: String(newPrepCostPerUnit),
            lastRestockedAt: now
          })
          .where(
            and(
              eq(schema.ingredients.id, prepIng.id),
              eq(schema.ingredients.tenantId, scope.tenantId)
            )
          )
          .returning();

        await tx.insert(schema.stockMovements).values({
          id: 'mvt_' + Math.random().toString(36).substring(2, 9),
          tenantId: scope.tenantId,
          outletId: prepIng.outletId,
          ingredientId: prepIng.id,
          ingredientName: prepIng.name,
          type: 'PURCHASE',
          quantityChange: String(actualYieldQty),
          resultingStock: String(newPrepStock),
          reason: `Hasil produksi batch ${prepIng.name} (${batchMultiplier}x batch)${customNoteSuffix}`,
          referenceId: batchReferenceId,
          performedBy: user.name,
          timestamp: now
        });

        if (params.scopedIdemKey) {
          await tx.insert(schema.processedIdempotencyKeys).values({
            key: params.scopedIdemKey,
            tenantId: scope.tenantId,
            operationType: 'PREP_PRODUCE'
          });
        }

        return {
          status: 200,
          duplicate: false,
          ingredient: formatIngredientRow(updatedPrep || prepIng),
          currentStock: newPrepStock,
          costPerUnit: newPrepCostPerUnit,
          batchCost: roundCost2(biayaBatch),
          referenceId: batchReferenceId
        };
      });
    }
  );
}

export async function deleteIngredientInRepo(
  scope: TenantScope,
  user: { name: string; role: string; assignedOutletIds?: string[] },
  ingredientId: string
): Promise<{ status: number; error?: string; deletedIngredientName?: string; updatedRecipesCount?: number }> {
  if (user.role !== 'OWNER' && user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
    return { status: 403, error: 'Anda tidak memiliki izin untuk menghapus bahan baku.' };
  }

  return withTenantTransaction(scope, async (tx) => {
    const ing = await selectForUpdate(
      tx,
      schema.ingredients,
      and(
        eq(schema.ingredients.id, ingredientId),
        eq(schema.ingredients.tenantId, scope.tenantId)
      )
    );

    if (!ing) {
      return { status: 404, error: 'Bahan baku tidak ditemukan atau bukan milik bisnis Anda.' };
    }

    const outletCheck = await verifyOutletAccessInTx(tx, scope, user, ing.outletId);
    if (!outletCheck.valid) {
      return { status: outletCheck.status || 403, error: outletCheck.error || 'Akses outlet ditolak.' };
    }

    // Protect historical procurement records (purchase_items has ON DELETE RESTRICT)
    const [linkedPurchaseItem] = await tx
      .select({ id: schema.purchaseItems.id })
      .from(schema.purchaseItems)
      .where(
        and(
          eq(schema.purchaseItems.tenantId, scope.tenantId),
          eq(schema.purchaseItems.ingredientId, ingredientId)
        )
      )
      .limit(1);

    if (linkedPurchaseItem) {
      return {
        status: 409,
        error:
          'Bahan baku tidak dapat dihapus karena sudah tercatat pada riwayat transaksi pembelian. Anda dapat mengubah stoknya menjadi 0 jika tidak lagi digunakan.'
      };
    }

    // Reject deletion (HTTP 409) if this raw ingredient is used inside any prep ingredient's prepRecipe
    const tenantIngredients = await tx
      .select({
        id: schema.ingredients.id,
        name: schema.ingredients.name,
        prepRecipe: schema.ingredients.prepRecipe
      })
      .from(schema.ingredients)
      .where(eq(schema.ingredients.tenantId, scope.tenantId));

    const referencingPrep = tenantIngredients.find((candidate) => {
      if (candidate.id === ingredientId || !Array.isArray(candidate.prepRecipe)) return false;
      return candidate.prepRecipe.some((item: any) => item?.ingredientId === ingredientId);
    });

    if (referencingPrep) {
      return {
        status: 409,
        error: `Bahan baku tidak dapat dihapus karena masih digunakan pada resep bahan olahan (prep) "${referencingPrep.name}".`
      };
    }

    // Remove deleted ingredient from any product recipes in this tenant and recalculate HPP
    const tenantProducts = await tx
      .select({
        id: schema.products.id,
        recipe: schema.products.recipe
      })
      .from(schema.products)
      .where(eq(schema.products.tenantId, scope.tenantId));

    let updatedRecipesCount = 0;
    for (const prod of tenantProducts) {
      const recipe = prod.recipe as { items?: Array<{ ingredientId?: string; cost?: number }>; totalHPP?: number; updatedAt?: string } | null;
      if (!recipe || !Array.isArray(recipe.items)) continue;
      const filteredItems = recipe.items.filter((item) => item?.ingredientId !== ingredientId);
      if (filteredItems.length === recipe.items.length) continue;

      const nextTotalHPP = filteredItems.reduce((sum, item) => sum + Math.round(Number(item?.cost || 0)), 0);
      await tx
        .update(schema.products)
        .set({
          recipe: {
            ...recipe,
            items: filteredItems,
            totalHPP: nextTotalHPP,
            updatedAt: new Date().toISOString()
          }
        })
        .where(
          and(
            eq(schema.products.id, prod.id),
            eq(schema.products.tenantId, scope.tenantId)
          )
        );
      updatedRecipesCount += 1;
    }

    // Delete dependent stock movements for this ingredient within tenant scope (FK ON DELETE RESTRICT)
    await tx
      .delete(schema.stockMovements)
      .where(
        and(
          eq(schema.stockMovements.tenantId, scope.tenantId),
          eq(schema.stockMovements.ingredientId, ingredientId)
        )
      );

    // Delete the ingredient itself
    await tx
      .delete(schema.ingredients)
      .where(
        and(
          eq(schema.ingredients.id, ingredientId),
          eq(schema.ingredients.tenantId, scope.tenantId)
        )
      );

    // Audit trail
    await tx.insert(schema.auditLogs).values({
      id: 'aud_' + Math.random().toString(36).substring(2, 9),
      tenantId: scope.tenantId,
      action: 'DELETE_INGREDIENT',
      category: 'INVENTORY',
      performedBy: user.name,
      details: `Menghapus bahan baku "${ing.name}" (Stok terakhir: ${Number(ing.currentStock)} ${ing.unit}${
        updatedRecipesCount > 0 ? `, dilepas dari ${updatedRecipesCount} resep menu` : ''
      }).`
    });

    return {
      status: 200,
      deletedIngredientName: ing.name,
      updatedRecipesCount
    };
  });
}

export async function listStockMovementsForScope(
  scope: TenantScope,
  user: { role: string; assignedOutletIds?: string[] },
  requestedOutletId?: string
): Promise<{ status: number; error?: string; movements?: StockMovement[] }> {
  return withTenantTransaction(scope, async (tx) => {
    const movementConditions: any[] = [eq(schema.stockMovements.tenantId, scope.tenantId)];

    if (requestedOutletId) {
      const check = await verifyOutletAccessInTx(tx, scope, user, requestedOutletId);
      if (!check.valid) {
        return { status: check.status || 403, error: check.error };
      }
      movementConditions.push(eq(schema.stockMovements.outletId, requestedOutletId));
    } else if (isRestrictedToOutlets(user.role)) {
      const allowedOutlets = resolveAllowedOutlets(user);
      if (allowedOutlets.length === 0) {
        return { status: 200, movements: [] };
      }
      movementConditions.push(inArray(schema.stockMovements.outletId, allowedOutlets));
    }

    const [dbMovements, dbIngredients] = await Promise.all([
      tx
        .select()
        .from(schema.stockMovements)
        .where(and(...movementConditions))
        .orderBy(desc(schema.stockMovements.timestamp))
        .limit(100),
      tx
        .select({ id: schema.ingredients.id, unit: schema.ingredients.unit })
        .from(schema.ingredients)
        .where(eq(schema.ingredients.tenantId, scope.tenantId))
    ]);

    const unitMap = new Map(dbIngredients.map((i: any) => [i.id, i.unit]));

    const formatted: StockMovement[] = dbMovements.map((m: any) => ({
      id: m.id,
      tenantId: m.tenantId,
      outletId: m.outletId,
      ingredientId: m.ingredientId,
      ingredientName: m.ingredientName,
      type: m.type as StockMovement['type'],
      quantityDelta: Number(m.quantityChange),
      unit: (unitMap.get(m.ingredientId) || 'g') as StockMovement['unit'],
      reason: m.reason,
      referenceId: m.referenceId || undefined,
      performedBy: m.performedBy,
      timestamp: m.timestamp instanceof Date ? m.timestamp.toISOString() : String(m.timestamp)
    }));

    return { status: 200, movements: formatted };
  });
}
