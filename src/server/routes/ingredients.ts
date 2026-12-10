import { Router, Response } from 'express';
import { isDatabaseUnavailableError } from '../db';
import { authenticateToken, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import {
  listIngredientsForScope,
  createIngredientInRepo,
  restockIngredientInRepo,
  adjustIngredientInRepo,
  updateIngredientInRepo,
  producePrepIngredientInRepo,
  deleteIngredientInRepo,
  listStockMovementsForScope
} from '../repositories/ingredientRepository';
import { forTenant } from '../repositories/tenantScope';
import { normalizeUnit } from '../utils/financial';
import { withLocks, sanitizeDbErrorMessage } from '../utils/concurrency';
import {
  ingredientCreateSchema,
  ingredientRestockSchema,
  ingredientAdjustSchema,
  ingredientUpdateSchema,
  ingredientProduceSchema,
  validateZodInput
} from '../validation/schemas';
import type { Ingredient } from '../../types';

const router = Router();

// GET /api/ingredients - Fetch raw ingredients for authenticated user's tenant
router.get('/', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const requestedOutletId = req.query.outletId as string | undefined;

    const result = await listIngredientsForScope(
      forTenant(user.tenantId),
      user,
      requestedOutletId
    );
    if (result.status >= 400) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ ingredients: result.ingredients || [] });
  } catch (err: any) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    console.error('[GET /api/ingredients error]', err);
    return res.status(500).json({ error: 'Gagal memuat bahan baku dari database.' });
  }
});

// POST /api/ingredients - Create new raw or prep ingredient
router.post(
  '/',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const zodCheck = validateZodInput(ingredientCreateSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }

      const {
        outletId,
        name,
        category = 'Kopi',
        unit = 'g',
        costPerUnit,
        currentStock = 0,
        minimumStock = 100,
        supplierName,
        ingredientType = 'raw',
        prepYieldQty,
        prepRecipe
      } = zodCheck.data;

      const unitCheck = normalizeUnit(unit);
      if (!unitCheck.valid || !unitCheck.unit) {
        return res.status(400).json({ error: unitCheck.error });
      }

      const effectiveOutletId = outletId || user.assignedOutletIds?.[0];
      if (!effectiveOutletId) {
        return res.status(400).json({ error: 'Outlet ID wajib ditentukan.' });
      }

      const result = await createIngredientInRepo(forTenant(user.tenantId), user, {
        outletId: effectiveOutletId,
        name,
        category: category as Ingredient['category'],
        unit: unitCheck.unit,
        costPerUnit,
        currentStock,
        minimumStock,
        supplierName: supplierName ?? undefined,
        ingredientType,
        prepYieldQty: prepYieldQty ?? undefined,
        prepRecipe: prepRecipe ?? undefined
      });

      if (result.status >= 400) {
        return res.status(result.status).json({ error: result.error });
      }

      return res.status(201).json({
        success: true,
        message: 'Bahan baku berhasil disimpan di database cloud.',
        ingredient: result.ingredient
      });
    } catch (err: any) {
      if (isDatabaseUnavailableError(err)) {
        return res.status(503).json({ error: err.message, code: err.code });
      }
      console.error('[POST /api/ingredients error]', err);
      return res.status(500).json({ error: sanitizeDbErrorMessage(err, 'Gagal menambahkan bahan baku') });
    }
  }
);

// POST /api/ingredients/:id/restock - Restock an ingredient with audited stock movement
router.post(
  '/:id/restock',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN', 'KARYAWAN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const id = String(req.params.id || '');
      const zodCheck = validateZodInput(ingredientRestockSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }
      const { amount, supplier, notes, newCostPerUnit } = zodCheck.data;

      return await withLocks([`ing:${user.tenantId}:${id}`], async () => {
        const result = await restockIngredientInRepo(forTenant(user.tenantId), user, {
          ingredientId: id,
          amount,
          supplier: supplier ?? undefined,
          notes: notes ?? undefined,
          newCostPerUnit
        });

        if (result.status >= 400) {
          return res.status(result.status).json({ error: result.error });
        }

        return res.json({
          success: true,
          message: `Berhasil menambahkan ${Number(amount)} unit ke stok bahan baku.`,
          currentStock: result.currentStock
        });
      });
    } catch (err: any) {
      if (isDatabaseUnavailableError(err)) {
        return res.status(503).json({ error: err.message, code: err.code });
      }
      console.error('[POST /api/ingredients/:id/restock error]', err);
      return res.status(500).json({ error: sanitizeDbErrorMessage(err, 'Gagal melakukan restock') });
    }
  }
);

// POST /api/ingredients/:id/produce - Produce a batch of a prep ingredient by deducting raw constituents atomically
router.post(
  '/:id/produce',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN', 'KARYAWAN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const id = String(req.params.id || '').trim();
      if (!id) {
        return res.status(400).json({ error: 'ID bahan olahan (prep) wajib disertakan.' });
      }

      const zodCheck = validateZodInput(ingredientProduceSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }

      const { batchMultiplier, actualYieldQty, notes, idempotencyKey } = zodCheck.data;
      const headerIdemKey =
        (req.headers['x-idempotency-key'] as string | undefined) ||
        (req.headers['idempotency-key'] as string | undefined);
      const rawIdemKey = String(headerIdemKey || idempotencyKey || '').trim() || null;
      const scopedIdemKey = rawIdemKey
        ? `${user.tenantId}:prep_produce:${id}:${rawIdemKey}`
        : null;

      const result = await producePrepIngredientInRepo(forTenant(user.tenantId), user, {
        ingredientId: id,
        batchMultiplier,
        actualYieldQty,
        notes: notes ?? undefined,
        scopedIdemKey,
        rawIdemKey
      });

      if (result.status >= 400) {
        return res.status(result.status).json({ error: result.error });
      }

      return res.json({
        success: true,
        duplicate: Boolean(result.duplicate),
        message: result.duplicate
          ? 'Permintaan produksi batch sudah pernah diproses (idempotent).'
          : `Berhasil memproduksi batch bahan olahan (+${Number(actualYieldQty)} unit).`,
        ingredient: result.ingredient,
        currentStock: result.currentStock,
        costPerUnit: result.costPerUnit,
        batchCost: result.batchCost,
        referenceId: result.referenceId
      });
    } catch (err: any) {
      if (isDatabaseUnavailableError(err)) {
        return res.status(503).json({ error: err.message, code: err.code });
      }
      console.error('[POST /api/ingredients/:id/produce error]', err);
      return res
        .status(500)
        .json({ error: sanitizeDbErrorMessage(err, 'Gagal memproduksi batch bahan olahan') });
    }
  }
);

// POST /api/ingredients/:id/adjust - Stock opname adjustment with audit
router.post(
  '/:id/adjust',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const id = String(req.params.id || '');
      const zodCheck = validateZodInput(ingredientAdjustSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }
      const { actualStock, reason } = zodCheck.data;

      return await withLocks([`ing:${user.tenantId}:${id}`], async () => {
        const result = await adjustIngredientInRepo(forTenant(user.tenantId), user, {
          ingredientId: id,
          actualStock,
          reason: reason ?? undefined
        });

        if (result.status >= 400) {
          return res.status(result.status).json({ error: result.error });
        }

        return res.json({
          success: true,
          message: 'Stok opname berhasil dicatat ke cloud database.',
          currentStock: result.currentStock
        });
      });
    } catch (err: any) {
      if (isDatabaseUnavailableError(err)) {
        return res.status(503).json({ error: err.message, code: err.code });
      }
      console.error('[POST /api/ingredients/:id/adjust error]', err);
      return res.status(500).json({ error: sanitizeDbErrorMessage(err, 'Gagal mencatat penyesuaian stok') });
    }
  }
);

// PATCH /api/ingredients/:id - Update minimumStock, costPerUnit, supplierName, name, category, prepYieldQty, prepRecipe
router.patch(
  '/:id',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const id = String(req.params.id || '');
      const zodCheck = validateZodInput(ingredientUpdateSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }
      const {
        name,
        category,
        unit,
        costPerUnit,
        minimumStock,
        supplierName,
        ingredientType,
        prepYieldQty,
        prepRecipe
      } = zodCheck.data;

      const result = await updateIngredientInRepo(forTenant(user.tenantId), user, {
        ingredientId: id,
        name,
        category,
        unit,
        costPerUnit,
        minimumStock,
        supplierName,
        ingredientType,
        prepYieldQty,
        prepRecipe
      });

      if (result.status >= 400) {
        return res.status(result.status).json({ error: result.error });
      }

      return res.json({
        success: true,
        message: 'Pengaturan bahan baku berhasil diperbarui.',
        ingredient: result.ingredient
      });
    } catch (err: any) {
      if (isDatabaseUnavailableError(err)) {
        return res.status(503).json({ error: err.message, code: err.code });
      }
      console.error('[PATCH /api/ingredients/:id error]', err);
      return res.status(500).json({ error: sanitizeDbErrorMessage(err, 'Gagal memperbarui bahan baku') });
    }
  }
);

const handleDeleteIngredient = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const id = String(req.params.id || '').trim();
    if (!id) {
      return res.status(400).json({ error: 'ID bahan baku wajib disertakan.' });
    }

    return await withLocks([`ing:${user.tenantId}:${id}`], async () => {
      const result = await deleteIngredientInRepo(forTenant(user.tenantId), user, id);
      if (result.status >= 400) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json({
        success: true,
        message: `Bahan baku "${result.deletedIngredientName}" berhasil dihapus.`,
        updatedRecipesCount: result.updatedRecipesCount || 0
      });
    });
  } catch (err: any) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    console.error('[DELETE /api/ingredients/:id error]', err);
    return res.status(500).json({ error: sanitizeDbErrorMessage(err, 'Gagal menghapus bahan baku') });
  }
};

// DELETE /api/ingredients/:id & POST /api/ingredients/:id/delete - Delete ingredient (Owner/Admin only)
router.delete(
  '/:id',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN', 'SUPER_ADMIN']),
  handleDeleteIngredient
);

router.post(
  '/:id/delete',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN', 'SUPER_ADMIN']),
  handleDeleteIngredient
);

// GET /api/ingredients/movements - Fetch stock movement audit trail
router.get('/movements', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const requestedOutletId = req.query.outletId as string | undefined;

    const result = await listStockMovementsForScope(
      forTenant(user.tenantId),
      user,
      requestedOutletId
    );
    if (result.status >= 400) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ movements: result.movements || [] });
  } catch (err: any) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    console.error('[GET /api/ingredients/movements error]', err);
    return res.status(500).json({ error: 'Gagal memuat jejak audit mutasi stok.' });
  }
});

export default router;
