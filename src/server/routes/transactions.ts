import { Router } from 'express';
import salesRoutes from './transactions/salesRoutes';
import purchaseRoutes from './transactions/purchaseRoutes';
import auditRoutes from './transactions/auditRoutes';
import {
  resetOwnerPasswordRateLimit,
  resetOwnerPasswordRateLimitForTesting
} from '../services/transactionService';

export { resetOwnerPasswordRateLimit, resetOwnerPasswordRateLimitForTesting };

const router = Router();

router.use(salesRoutes);
router.use(purchaseRoutes);
router.use(auditRoutes);

export default router;
