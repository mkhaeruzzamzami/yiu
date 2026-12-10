import { Router, type Response } from 'express';
import {
  authenticateToken,
  requireRole,
  type AuthenticatedRequest
} from '../../middleware/auth';
import { roundRupiah } from '../../../shared/money';
import {
  purchaseCancelSchema,
  purchaseCorrectionSchema,
  purchaseCreateSchema,
  purchasePaymentCreateSchema,
  purchaseReceiveSchema,
  validateZodInput
} from '../../validation/schemas';
import {
  cancelPurchaseInRepo,
  correctPurchaseInRepo,
  createPurchaseInRepo,
  forTenant,
  getPurchaseDetailForScope,
  listPurchasesForScope,
  receivePurchaseInRepo,
  recordPurchasePaymentInRepo
} from '../../repositories/transactionRepository';
import {
  getTransactionRequestId,
  handleTransactionRouteError,
  validateTransactionReason,
  verifyOwnerPasswordAuthorization
} from '../../services/transactionService';

const router = Router();

router.get(
  '/purchases',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN', 'SUPER_ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const result = await listPurchasesForScope(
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
        'Gagal memuat riwayat pembelian bahan baku',
        '[GET /api/transactions/purchases error]'
      );
    }
  }
);

router.post(
  '/purchases',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const zodCheck = validateZodInput(purchaseCreateSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }

      const {
        outletId,
        supplierName,
        supplierInvoiceNumber,
        purchaseDate,
        items: itemsRaw,
        discountAmount = 0,
        taxAmount = 0,
        initialPaidAmount = 0,
        paymentMethod = 'TRANSFER',
        paymentReference,
        notes,
        idempotencyKey
      } = zodCheck.data;

      const effectiveOutletId = outletId || user.assignedOutletIds?.[0];
      if (!effectiveOutletId) {
        return res.status(400).json({ error: 'Outlet penerima wajib dipilih.' });
      }

      const requestId = getTransactionRequestId(req);
      const scopedIdemKey = idempotencyKey
        ? `${user.tenantId}:purchase_create:${String(idempotencyKey).trim()}`
        : null;

      const result = await createPurchaseInRepo(
        forTenant(user.tenantId),
        {
          userId: user.userId,
          name: user.name,
          role: user.role,
          assignedOutletIds: user.assignedOutletIds
        },
        {
          effectiveOutletId,
          supplierName,
          supplierInvoiceNumber: supplierInvoiceNumber ?? undefined,
          purchaseDate,
          itemsRaw,
          discountAmount: roundRupiah(discountAmount),
          taxAmount: roundRupiah(taxAmount),
          initPaid: roundRupiah(initialPaidAmount),
          paymentMethod,
          paymentReference: paymentReference ?? undefined,
          notes: notes ?? undefined,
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
        'Gagal mencatat transaksi pembelian bahan baku',
        '[POST /api/transactions/purchases error]'
      );
    }
  }
);

router.get(
  '/purchases/:id',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN', 'SUPER_ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const result = await getPurchaseDetailForScope(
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
        'Gagal memuat detail pembelian',
        '[GET /api/transactions/purchases/:id error]'
      );
    }
  }
);

router.post(
  '/purchases/:id/receive',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const id = String(req.params.id || '');
      const zodCheck = validateZodInput(purchaseReceiveSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }
      const { items: receiveEntries, notes, idempotencyKey } = zodCheck.data;

      const scopedIdemKey = idempotencyKey
        ? `${user.tenantId}:purchase_receive:${id}:${String(idempotencyKey).trim()}`
        : null;

      const result = await receivePurchaseInRepo(
        forTenant(user.tenantId),
        {
          userId: user.userId,
          name: user.name,
          role: user.role,
          assignedOutletIds: user.assignedOutletIds
        },
        {
          purchaseId: id,
          receiveEntries,
          notes: notes ?? undefined,
          scopedIdemKey,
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
        'Gagal mencatat penerimaan barang pembelian',
        '[POST /api/transactions/purchases/:id/receive error]'
      );
    }
  }
);

router.post(
  '/purchases/:id/payments',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const id = String(req.params.id || '');
      const zodCheck = validateZodInput(purchasePaymentCreateSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }
      const {
        amount,
        paymentMethod = 'TRANSFER',
        paymentDate,
        reference,
        notes,
        idempotencyKey
      } = zodCheck.data;

      const scopedIdemKey = idempotencyKey
        ? `${user.tenantId}:purchase_payment:${id}:${String(idempotencyKey).trim()}`
        : null;

      const result = await recordPurchasePaymentInRepo(
        forTenant(user.tenantId),
        {
          userId: user.userId,
          name: user.name,
          role: user.role,
          assignedOutletIds: user.assignedOutletIds
        },
        {
          purchaseId: id,
          payAmt: roundRupiah(amount),
          paymentMethod,
          paymentDate,
          reference: reference ?? undefined,
          notes: notes ?? undefined,
          scopedIdemKey,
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
        'Gagal mencatat pembayaran supplier',
        '[POST /api/transactions/purchases/:id/payments error]'
      );
    }
  }
);

router.patch(
  '/purchases/:id/correct',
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

      const zodCheck = validateZodInput(purchaseCorrectionSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }

      const {
        ownerPassword,
        reason,
        expectedVersion,
        idempotencyKey,
        supplierName,
        supplierInvoiceNumber,
        discountAmount,
        taxAmount,
        notes,
        items: editedItemsRaw
      } = zodCheck.data;

      const authCheck = await verifyOwnerPasswordAuthorization(req, ownerPassword);
      if (!authCheck.ok) {
        return res.status(authCheck.status || 403).json({ error: authCheck.error });
      }

      const reasonCheck = validateTransactionReason(reason);
      if (!reasonCheck.ok || !reasonCheck.value) {
        return res.status(400).json({ error: reasonCheck.error });
      }

      const scopedIdemKey = idempotencyKey
        ? `${user.tenantId}:purchase_correct:${id}:${String(idempotencyKey).trim()}`
        : null;

      const result = await correctPurchaseInRepo(
        forTenant(user.tenantId),
        {
          userId: user.userId,
          name: user.name,
          role: user.role,
          assignedOutletIds: user.assignedOutletIds
        },
        {
          purchaseId: id,
          reasonText: reasonCheck.value,
          expectedVersion,
          scopedIdemKey,
          supplierName,
          supplierInvoiceNumber: supplierInvoiceNumber ?? undefined,
          discountAmount: discountAmount !== undefined ? roundRupiah(discountAmount) : undefined,
          taxAmount: taxAmount !== undefined ? roundRupiah(taxAmount) : undefined,
          notes: notes ?? undefined,
          editedItemsRaw,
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
        'Gagal mengoreksi transaksi pembelian',
        '[PATCH /api/transactions/purchases/:id/correct error]'
      );
    }
  }
);

router.post(
  '/purchases/:id/cancel',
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

      const zodCheck = validateZodInput(purchaseCancelSchema, req.body);
      if (!zodCheck.valid) {
        return res.status(400).json({ error: zodCheck.error });
      }

      const {
        ownerPassword,
        reason,
        mode = 'CANCEL',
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

      const scopedIdemKey = idempotencyKey
        ? `${user.tenantId}:purchase_cancel:${id}:${String(idempotencyKey).trim()}`
        : null;

      const result = await cancelPurchaseInRepo(
        forTenant(user.tenantId),
        {
          userId: user.userId,
          name: user.name,
          role: user.role,
          assignedOutletIds: user.assignedOutletIds
        },
        {
          purchaseId: id,
          reasonText: reasonCheck.value,
          mode: mode === 'RETURN' ? 'RETURN' : 'CANCEL',
          expectedVersion,
          scopedIdemKey,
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
        'Gagal membatalkan pembelian bahan baku',
        '[POST /api/transactions/purchases/:id/cancel error]'
      );
    }
  }
);

export default router;
