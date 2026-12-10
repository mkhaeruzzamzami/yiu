import { Router, Response } from 'express';
import { isDatabaseUnavailableError } from '../db';
import {
  authenticateToken,
  requireRole,
  type AuthenticatedRequest,
  type AuthenticatedUser
} from '../middleware/auth';
import {
  listProductsForScope,
  createProductInRepo,
  updateProductInRepo,
  softDeleteProductInRepo,
  validateVariantsAndModifiers,
  verifyRecipeIngredientsInTx
} from '../repositories/productRepository';
import { forTenant, withTenantTransaction } from '../repositories/tenantScope';
import { sanitizeDbErrorMessage } from '../utils/concurrency';
import {
  productCreateSchema,
  productUpdateSchema,
  validateZodInput
} from '../validation/schemas';
import type { RecipeItem } from '../../types';

const router = Router();

export async function verifyRecipeIngredientsOwnership(
  user: AuthenticatedUser,
  _effectiveOutletId: string | undefined,
  recipeItems: any[],
  activeDb?: any
): Promise<{
  valid: boolean;
  status?: number;
  error?: string;
  authoritativeItems?: RecipeItem[];
  totalHPP?: number;
}> {
  const scope = forTenant(user.tenantId);
  if (activeDb && typeof activeDb.select === 'function' && typeof activeDb.transaction !== 'function') {
    return verifyRecipeIngredientsInTx(activeDb, scope, user, recipeItems);
  }
  return withTenantTransaction(scope, async (tx) =>
    verifyRecipeIngredientsInTx(tx, scope, user, recipeItems)
  );
}

// GET /api/products - Retrieve products for authenticated user's tenant
router.get('/', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const requestedOutletId = req.query.outletId as string | undefined;

    const result = await listProductsForScope(
      forTenant(user.tenantId),
      user,
      requestedOutletId
    );
    if (result.status >= 400) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ products: result.products || [] });
  } catch (err: any) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    console.error('[GET /api/products error]', err);
    return res.status(500).json({ error: 'Gagal memuat daftar produk dari server.' });
  }
});

// GET /api/products/categories - List distinct dynamic product categories defined by the tenant
router.get('/categories', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const requestedOutletId = req.query.outletId as string | undefined;
    const result = await listProductsForScope(
      forTenant(user.tenantId),
      user,
      requestedOutletId
    );
    const dynamicCategories: string[] = [];
    const seen = new Set<string>();

    if (result.status < 400 && Array.isArray(result.products)) {
      for (const prod of result.products) {
        const cat = typeof prod.category === 'string' ? prod.category.trim() : '';
        if (cat && !seen.has(cat.toLowerCase())) {
          seen.add(cat.toLowerCase());
          dynamicCategories.push(cat);
        }
      }
    }

    return res.json({ categories: dynamicCategories });
  } catch {
    return res.json({ categories: [] });
  }
});

// POST /api/products - Create a new product with recipe and HPP calculation (Owner & Admin only)
router.post(
  '/',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const rawBody = req.body || {};

      if (rawBody.tenantId && rawBody.tenantId !== user.tenantId) {
        return res.status(403).json({
          error: 'Pelanggaran isolasi tenant: Tidak dapat membuat menu untuk bisnis lain.'
        });
      }

      const zodCheck = validateZodInput(productCreateSchema, rawBody);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }

      const {
        outletId,
        name,
        category,
        basePrice,
        description,
        variants = [],
        modifiers = [],
        recipe,
        isAvailable = true
      } = zodCheck.data;

      const vmCheck = validateVariantsAndModifiers(basePrice, variants, modifiers);
      if (!vmCheck.valid) {
        return res.status(400).json({ error: vmCheck.error });
      }

      const result = await createProductInRepo(forTenant(user.tenantId), user, {
        outletId,
        name,
        category,
        basePrice,
        description: description ?? undefined,
        variants,
        modifiers,
        recipe,
        isAvailable
      });

      if (result.status >= 400) {
        return res.status(result.status).json({ error: result.error });
      }

      return res.status(201).json({
        success: true,
        message: 'Produk berhasil ditambahkan ke database.',
        product: result.product
      });
    } catch (err: any) {
      if (isDatabaseUnavailableError(err)) {
        return res.status(503).json({ error: err.message, code: err.code });
      }
      console.error('[POST /api/products error]', err);
      return res.status(500).json({ error: sanitizeDbErrorMessage(err, 'Gagal menambahkan produk') });
    }
  }
);

// POST /api/products/:id/update - Update product & recipe (strictly scoped to user.tenantId & outlet access)
router.post(
  '/:id/update',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const { id } = req.params;
      const rawBody = req.body || {};

      if (rawBody.tenantId && rawBody.tenantId !== user.tenantId) {
        return res.status(403).json({
          error: 'Pelanggaran isolasi tenant: Tidak dapat memindahkan produk ke bisnis lain.'
        });
      }

      const zodCheck = validateZodInput(productUpdateSchema, rawBody);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }

      const rawUpdates: Record<string, any> = { ...zodCheck.data };
      delete rawUpdates.tenantId;
      delete rawUpdates.id;

      const result = await updateProductInRepo(
        forTenant(user.tenantId),
        user,
        String(id || ''),
        rawUpdates
      );
      if (result.status >= 400) {
        return res.status(result.status).json({ error: result.error });
      }

      return res.json({
        success: true,
        message: 'Produk berhasil diperbarui.',
        product: result.product
      });
    } catch (err: any) {
      if (isDatabaseUnavailableError(err)) {
        return res.status(503).json({ error: err.message, code: err.code });
      }
      console.error('[PUT /api/products error]', err);
      return res.status(500).json({ error: sanitizeDbErrorMessage(err, 'Gagal memperbarui produk') });
    }
  }
);

// POST /api/products/:id/delete - Deactivate or remove product (strictly scoped to user.tenantId & outlet access)
router.post(
  '/:id/delete',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const id = String(req.params.id || '');

      const result = await softDeleteProductInRepo(forTenant(user.tenantId), user, id);
      if (result.status >= 400) {
        return res.status(result.status).json({ error: result.error });
      }

      return res.json({ success: true, message: 'Produk berhasil dinonaktifkan.' });
    } catch (err: any) {
      if (isDatabaseUnavailableError(err)) {
        return res.status(503).json({ error: err.message, code: err.code });
      }
      console.error('[DELETE /api/products error]', err);
      return res.status(500).json({ error: sanitizeDbErrorMessage(err, 'Gagal menghapus produk') });
    }
  }
);

export default router;
