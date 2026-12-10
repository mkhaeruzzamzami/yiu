import { Router } from 'express';
import sessionRoutes from './auth/sessionRoutes';
import employeeRoutes from './auth/employeeRoutes';
import subscriptionRouter, {
  getTierConfig,
  enforceTrialExpirationToFree,
  calculateSubscriptionPricing
} from './subscription';

export {
  BCRYPT_COST,
  COMMON_WEAK_PASSWORDS,
  validateStrongPassword,
  getBcryptCostFromHash,
  hashOperationalPin,
  getProgressivePinLockoutMs,
  resetVerifyPinRateLimit
} from '../services/authService';

export { getTierConfig, enforceTrialExpirationToFree, calculateSubscriptionPricing };

const router = Router();
router.use('/', sessionRoutes);
router.use('/', employeeRoutes);
router.use('/subscription', subscriptionRouter);

export default router;
