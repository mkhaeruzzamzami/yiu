import { Router, type Response } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../../middleware/auth';
import { roundRupiah } from '../../../shared/money';
import {
  saleCorrectionSchema,
  saleRefundCompleteSchema,
  saleRefundSchema,
  saleVoidSchema,
  validateZodInput
} from '../../validation/schemas';
import {
  completeSaleRefundInRepo,
  correctSaleInRepo,
  forTenant,
  getSaleDetailForScope,
  listSalesForScope,
  refundSaleInRepo,
  voidSaleInRepo
} from '../../repositories/transactionRepository';
import {
  getTransactionRequestId,
  handleTransactionRouteError,
  validateTransactionReason,
  verifyOwnerPasswordAuthorization
} from '../../services/transactionService';

const router = Router();

router.get('/sales', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const result = await listSalesForScope(
      forTenant(user.tenantId),
      user,
      req.query as Record<string, string | undefined>
    );
    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.status(result.status).json(result.data);
  } catch (err: unknown) {
    return handleTransactionRouteError(
      res,
      err,
      'Gagal memuat riwayat penjualan',
      '[GET /api/transactions/sales error]'
    );
  }
});

router.get('/sales/:id', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const result = await getSaleDetailForScope(
      forTenant(user.tenantId),
      user,
      String(req.params.id || '')
    );
    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.status(result.status).json(result.data);
  } catch (err: unknown) {
    return handleTransactionRouteError(
      res,
      err,
      'Gagal memuat detail penjualan',
      '[GET /api/transactions/sales/:id error]'
    );
  }
});

router.patch(
  '/sales/:id/correct',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const id = String(req.params.id || '');

      if (user.role !== 'OWNER') {
        return res.status(403).json({
          error:
            'Akses ditolak. Hanya Owner bisnis yang berwenang melakukan koreksi, void, atau refund transaksi.'
        });
      }

      const zodCheck = validateZodInput(saleCorrectionSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }

      const {
        ownerPassword,
        reason,
        expectedVersion,
        idempotencyKey,
        items: editedItemsRaw,
        discountAmount: editedDiscountRaw,
        paymentMethod: editedPaymentMethod,
        customerName: editedCustomerName,
        tableNumber: editedTableNumber,
        reconciliationNote
      } = zodCheck.data;

      const authCheck = await verifyOwnerPasswordAuthorization(req, ownerPassword);
      if (!authCheck.ok) {
        return res.status(authCheck.status || 403).json({ error: authCheck.error });
      }

      const reasonCheck = validateTransactionReason(reason);
      if (!reasonCheck.ok || !reasonCheck.value) {
        return res.status(400).json({ error: reasonCheck.error });
      }

      const requestId = getTransactionRequestId(req);
      const scopedIdemKey = idempotencyKey
        ? `${user.tenantId}:sale_correct:${id}:${String(idempotencyKey).trim()}`
        : null;

      const result = await correctSaleInRepo(
        forTenant(user.tenantId),
        {
          userId: user.userId,
          name: user.name,
          role: user.role,
          assignedOutletIds: user.assignedOutletIds
        },
        {
          saleId: id,
          reasonText: reasonCheck.value,
          expectedVersion,
          scopedIdemKey,
          requestId,
          editedItemsRaw,
          discountVal:
            editedDiscountRaw !== undefined ? roundRupiah(editedDiscountRaw) : undefined,
          editedPaymentMethod,
          editedCustomerName: editedCustomerName ?? undefined,
          editedTableNumber: editedTableNumber ?? undefined,
          reconciliationNote: reconciliationNote ?? undefined
        }
      );

      if (result.error) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.status(result.status).json(result.data);
    } catch (err: unknown) {
      return handleTransactionRouteError(
        res,
        err,
        'Gagal mengoreksi transaksi penjualan',
        '[PATCH /api/transactions/sales/:id/correct error]'
      );
    }
  }
);

router.post(
  '/sales/:id/void',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const id = String(req.params.id || '');

      if (user.role !== 'OWNER') {
        return res.status(403).json({
          error:
            'Akses ditolak. Hanya Owner bisnis yang berwenang melakukan koreksi, void, atau refund transaksi.'
        });
      }

      const zodCheck = validateZodInput(saleVoidSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }

      const {
        ownerPassword,
        reason,
        expectedVersion,
        idempotencyKey,
        restockIngredients = true
      } = zodCheck.data;

      const authCheck = await verifyOwnerPasswordAuthorization(req, ownerPassword);
      if (!authCheck.ok) {
        return res.status(authCheck.status || 403).json({ error: authCheck.error });
      }

      const reasonCheck = validateTransactionReason(reason);
      if (!reasonCheck.ok || !reasonCheck.value) {
        return res.status(400).json({ error: reasonCheck.error });
      }

      const requestId = getTransactionRequestId(req);
      const scopedIdemKey = idempotencyKey
        ? `${user.tenantId}:sale_void:${id}:${String(idempotencyKey).trim()}`
        : null;

      const result = await voidSaleInRepo(
        forTenant(user.tenantId),
        {
          userId: user.userId,
          name: user.name,
          role: user.role,
          assignedOutletIds: user.assignedOutletIds
        },
        {
          saleId: id,
          reasonText: reasonCheck.value,
          expectedVersion,
          scopedIdemKey,
          restockIngredients: Boolean(restockIngredients),
          requestId
        }
      );

      if (result.error) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.status(result.status).json(result.data);
    } catch (err: unknown) {
      return handleTransactionRouteError(
        res,
        err,
        'Gagal melakukan void transaksi penjualan',
        '[POST /api/transactions/sales/:id/void error]'
      );
    }
  }
);

router.post(
  '/sales/:id/refund',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const id = String(req.params.id || '');

      if (user.role !== 'OWNER') {
        return res.status(403).json({
          error:
            'Akses ditolak. Hanya Owner bisnis yang berwenang melakukan koreksi, void, atau refund transaksi.'
        });
      }

      const zodCheck = validateZodInput(saleRefundSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }

      const {
        ownerPassword,
        reason,
        amount,
        method = 'CASH',
        markCompleted = true,
        restockItems = false,
        returnedItems = [],
        expectedVersion,
        idempotencyKey
      } = zodCheck.data;

      const authCheck = await verifyOwnerPasswordAuthorization(req, ownerPassword);
      if (!authCheck.ok) {
        return res.status(authCheck.status || 403).json({ error: authCheck.error });
      }

      const reasonCheck = validateTransactionReason(reason);
      if (!reasonCheck.ok || !reasonCheck.value) {
        return res.status(400).json({ error: reasonCheck.error });
      }

      const requestId = getTransactionRequestId(req);
      const scopedIdemKey = idempotencyKey
        ? `${user.tenantId}:sale_refund:${id}:${String(idempotencyKey).trim()}`
        : null;

      const result = await refundSaleInRepo(
        forTenant(user.tenantId),
        {
          userId: user.userId,
          name: user.name,
          role: user.role,
          assignedOutletIds: user.assignedOutletIds
        },
        {
          saleId: id,
          reasonText: reasonCheck.value,
          refundAmt: roundRupiah(amount),
          method,
          markCompleted: Boolean(markCompleted),
          restockItems: Boolean(restockItems),
          returnedItems: Array.isArray(returnedItems) ? returnedItems : [],
          expectedVersion,
          scopedIdemKey,
          requestId
        }
      );

      if (result.error) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.status(result.status).json(result.data);
    } catch (err: unknown) {
      return handleTransactionRouteError(
        res,
        err,
        'Gagal memproses refund penjualan',
        '[POST /api/transactions/sales/:id/refund error]'
      );
    }
  }
);

router.post(
  '/sales/:id/refunds/:refundId/complete',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const id = String(req.params.id || '');
      const refundId = String(req.params.refundId || '');

      if (user.role !== 'OWNER') {
        return res.status(403).json({
          error:
            'Akses ditolak. Hanya Owner bisnis yang berwenang melakukan koreksi, void, atau refund transaksi.'
        });
      }

      const zodCheck = validateZodInput(saleRefundCompleteSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }

      const {
        ownerPassword,
        reason = 'Konfirmasi dana refund telah dikembalikan ke pelanggan'
      } = zodCheck.data;

      const authCheck = await verifyOwnerPasswordAuthorization(req, ownerPassword);
      if (!authCheck.ok) {
        return res.status(authCheck.status || 403).json({ error: authCheck.error });
      }

      const result = await completeSaleRefundInRepo(
        forTenant(user.tenantId),
        {
          userId: user.userId,
          name: user.name,
          role: user.role,
          assignedOutletIds: user.assignedOutletIds
        },
        {
          saleId: id,
          refundId,
          reason,
          requestId: getTransactionRequestId(req)
        }
      );

      if (result.error) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.status(result.status).json(result.data);
    } catch (err: unknown) {
      return handleTransactionRouteError(
        res,
        err,
        'Gagal menyelesaikan status refund',
        '[POST /api/transactions/sales/:id/refunds/:refundId/complete error]'
      );
    }
  }
);

export default router;
