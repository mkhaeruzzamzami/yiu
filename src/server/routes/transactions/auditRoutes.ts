import { Router, type Response } from 'express';
import {
  authenticateToken,
  requireRole,
  type AuthenticatedRequest
} from '../../middleware/auth';
import {
  forTenant,
  listAuditTrailsForScope,
  listPaymentsForScope
} from '../../repositories/transactionRepository';
import { handleTransactionRouteError } from '../../services/transactionService';

const router = Router();

router.get(
  '/payments',
  authenticateToken,
  requireRole(['OWNER', 'ADMIN', 'SUPER_ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const result = await listPaymentsForScope(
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
        'Gagal memuat riwayat pembayaran',
        '[GET /api/transactions/payments error]'
      );
    }
  }
);

router.get(
  '/audit-trails',
  authenticateToken,
  requireRole(['OWNER', 'SUPER_ADMIN']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.user!;
      const result = await listAuditTrailsForScope(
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
        'Gagal memuat Audit Trail',
        '[GET /api/transactions/audit-trails error]'
      );
    }
  }
);

// Explicitly block any attempt to modify or delete immutable audit trail records
router.all('/audit-trails/:id?', authenticateToken, (_req: AuthenticatedRequest, res: Response) => {
  return res.status(405).json({
    error: 'Audit Trail bersifat immutable dan tidak dapat diubah atau dihapus melalui aplikasi.'
  });
});

export default router;
