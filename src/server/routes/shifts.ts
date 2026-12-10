import { Router, Response } from 'express';
import { isDatabaseUnavailableError } from '../db';
import { authenticateToken, type AuthenticatedRequest } from '../middleware/auth';
import {
  getActiveShiftForUser,
  openCashShift,
  closeCashShift
} from '../repositories/shiftRepository';
import { forTenant } from '../repositories/tenantScope';
import { withLocks, sanitizeDbErrorMessage } from '../utils/concurrency';
import {
  shiftOpenSchema,
  shiftCloseSchema,
  validateZodInput
} from '../validation/schemas';

const router = Router();

// GET /api/shifts/active - Get current active shift for employee in outlet
router.get('/active', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const requestedOutletId = req.query.outletId as string | undefined;

    const result = await getActiveShiftForUser(
      forTenant(user.tenantId),
      user,
      requestedOutletId
    );
    if (result.status >= 400) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ shift: result.shift ?? null });
  } catch (err: any) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    console.error('[GET /api/shifts/active error]', err);
    return res.status(500).json({ error: 'Gagal memuat status shift kasir.' });
  }
});

// POST /api/shifts/open - Open new cashier shift atomically without duplicate OPEN shifts
router.post('/open', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const zodCheck = validateZodInput(shiftOpenSchema, req.body);
    if (!zodCheck.valid) {
      return res.status(400).json({ error: zodCheck.error });
    }
    const { id: requestedShiftId, outletId, openingCash = 0 } = zodCheck.data;

    const effectiveOutletId = outletId || user.assignedOutletIds?.[0];
    if (!effectiveOutletId) {
      return res.status(400).json({ error: 'Outlet ID wajib ditentukan.' });
    }

    const clientShiftId =
      typeof requestedShiftId === 'string' && requestedShiftId.trim()
        ? requestedShiftId.trim()
        : undefined;

    return await withLocks(
      [`shift_open:${user.tenantId}:${effectiveOutletId}:${user.userId}`],
      async () => {
        const result = await openCashShift(forTenant(user.tenantId), user, {
          clientShiftId,
          effectiveOutletId,
          openingCash
        });

        if (result.status >= 400) {
          return res.status(result.status).json({ error: result.error });
        }

        return res.status(result.status).json({
          success: true,
          message: result.message || 'Shift kasir berhasil dibuka di cloud.',
          shift: result.shift
        });
      }
    );
  } catch (err: any) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    console.error('[POST /api/shifts/open error]', err);
    return res.status(500).json({ error: sanitizeDbErrorMessage(err, 'Gagal membuka shift kasir') });
  }
});

// POST /api/shifts/close - Close active cashier shift atomically with row lock on expectedCash
router.post('/close', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const zodCheck = validateZodInput(shiftCloseSchema, req.body);
    if (!zodCheck.valid) {
      return res.status(400).json({ error: zodCheck.error });
    }
    const { shiftId, actualCash, closingNotes, paymentMethodBreakdown, nonCashVerified } =
      zodCheck.data;

    return await withLocks([`shift:${user.tenantId}:${shiftId}`], async () => {
      const result = await closeCashShift(forTenant(user.tenantId), user, {
        shiftId,
        actualCash,
        closingNotes: closingNotes ?? undefined,
        paymentMethodBreakdown,
        nonCashVerified
      });

      if (result.status >= 400) {
        return res.status(result.status).json({ error: result.error });
      }

      return res.json({
        success: true,
        message: 'Shift kasir berhasil ditutup.',
        variance: result.variance
      });
    });
  } catch (err: any) {
    if (isDatabaseUnavailableError(err)) {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    console.error('[POST /api/shifts/close error]', err);
    return res.status(500).json({ error: sanitizeDbErrorMessage(err, 'Gagal menutup shift kasir') });
  }
});

export default router;
