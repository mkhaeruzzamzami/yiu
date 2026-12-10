export {
  FORBIDDEN_SECRET_VALUES,
  isForbiddenSecretValue,
  isProductionEnvironment,
  getJwtSecret,
  type AuthenticatedUser,
  type AuthenticatedRequest,
  ACCESS_TOKEN_EXPIRES_IN,
  REFRESH_TOKEN_TTL_MS,
  REFRESH_TOKEN_COOKIE_NAME,
  generateToken,
  hashRefreshToken,
  setRefreshTokenCookie,
  setAuthCookie,
  clearAuthCookie,
  extractRefreshTokenFromRequest,
  type CachedAuthUserRecord,
  invalidateUserAuthCache,
  resolveAuthoritativeUser,
  type RefreshTokenRecord,
  issueRefreshTokenSession,
  revokeRefreshTokenFamily,
  revokeAllUserRefreshTokens,
  incrementUserTokenVersion,
  rotateRefreshTokenSession
} from '../services/tokenService';

export {
  authenticateToken,
  requireRole,
  requireTenant,
  verifyOutletAccess
} from './authGuards';

export {
  type SanitizeTeamOptions,
  sanitizeUserForCaller,
  sanitizeTeamUsersForCaller
} from '../services/userSanitizer';

export {
  loginRateLimiter,
  resetLoginRateLimit,
  getTrustedClientIp,
  getProgressiveLoginBackoffMs,
  verifyCaptchaHookToken
} from './rateLimiter';
