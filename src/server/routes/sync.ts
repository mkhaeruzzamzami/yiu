import { Router, Response } from 'express';
import { isDatabaseUnavailableError } from '../db';
import { authenticateToken, type AuthenticatedRequest } from '../middleware/auth';
import { sanitizeDbErrorMessage } from '../utils/concurrency';
import { processSyncBatchService, pullTenantStateService } from '../services/syncService';

const router = Router();

// POST /api/sync - Process client offline/outbox items atomically with strict idempotency & pre-validation
router.post('/', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await processSyncBatchService(req.user!, req.body);
    return res.status(result.status).json(result.body);
  } catch (err: unknown) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({
        success: false,
        error: err.message,
        code: 'DATABASE_UNAVAILABLE'
      });
    }
    const syncErr = err as { status?: number; syncedIds?: string[]; failedItemId?: string };
    const syncedIds = Array.isArray(syncErr?.syncedIds) ? syncErr.syncedIds : [];
    const failedItemId = syncErr?.failedItemId;
    console.error('Sync error:', sanitizeDbErrorMessage(err, 'Sync failure'));
    const httpStatus = syncErr?.status === 400 || syncErr?.status === 409 ? syncErr.status : 500;
    return res.status(httpStatus).json({
      success: false,
      syncedIds,
      failedItemId,
      error: sanitizeDbErrorMessage(err, 'Gagal melakukan sinkronisasi ke server')
    });
  }
});

// GET /api/sync/pull - Pull complete tenant business state from PostgreSQL to client device
router.get('/pull', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const requestedTenantId =
      typeof req.query.tenantId === 'string' ? req.query.tenantId.trim() : undefined;
    const requestedOutletId =
      typeof req.query.outletId === 'string' ? req.query.outletId.trim() : undefined;

    const result = await pullTenantStateService(req.user!, {
      requestedTenantId,
      requestedOutletId
    });
    return res.status(result.status).json(result.body);
  } catch (err: unknown) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({
        error: err.message,
        code: 'DATABASE_UNAVAILABLE'
      });
    }
    console.error('[GET /api/sync/pull error]', err);
    return res.status(500).json({ error: sanitizeDbErrorMessage(err, 'Gagal menarik data cloud') });
  }
});

export default router;
