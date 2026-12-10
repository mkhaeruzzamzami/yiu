import express from 'express';
import helmet from 'helmet';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import authRoutes from './src/server/routes/auth';
import superAdminRoutes from './src/server/routes/superadmin';
import syncRoutes from './src/server/routes/sync';
import ingredientsRoutes from './src/server/routes/ingredients';
import productsRoutes from './src/server/routes/products';
import shiftsRoutes from './src/server/routes/shifts';
import monitoringRoutes from './src/server/routes/monitoring';
import transactionsRoutes from './src/server/routes/transactions';
import { verifyDatabaseConnectivity, ensureWorkforceTables, isNeonConfigured } from './src/server/db';
import {
  initServerMonitoring,
  captureServerException,
  flushServerMonitoring,
  isServerMonitoringEnabled,
  expressErrorMonitorMiddleware,
  sanitizePublicErrorMessage
} from './src/server/monitoring';
import { logger, logHttpRequest } from './src/server/utils/logger';
import {
  FORBIDDEN_SECRET_VALUES,
  isForbiddenSecretValue,
  isProductionEnvironment
} from './src/server/middleware/auth';
import { createPersistentRateLimiter, getTrustedClientIp } from './src/server/middleware/rateLimiter';

export { isProductionEnvironment };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Determine whether the server is running in a standalone Railway production deployment environment.
 */
export function isRailwayProduction(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    Boolean(env.RAILWAY_ENVIRONMENT || env.RAILWAY_PROJECT_ID || env.RAILWAY_SERVICE_ID) &&
    isProductionEnvironment(env)
  );
}

/**
 * Resolve explicit allowed CORS origins from APP_URL and CORS_ALLOWED_ORIGINS.
 * Never returns wildcard '*'.
 */
export function getAllowedCorsOrigins(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const allowed = new Set<string>();
  const addOrigin = (raw?: string) => {
    if (!raw) return;
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (!trimmed || trimmed === '*') continue;
      try {
        const parsed = new URL(trimmed);
        allowed.add(parsed.origin);
      } catch {
        // Ignore malformed URL entries
      }
    }
  };

  addOrigin(env.APP_URL);
  addOrigin(env.CORS_ALLOWED_ORIGINS);

  const isProd = isProductionEnvironment(env);
  if (!isProd) {
    allowed.add('http://localhost:3000');
    allowed.add('http://127.0.0.1:3000');
  }

  return allowed;
}

/**
 * Validate mandatory environment variables at startup.
 * - Treat environment as production UNLESS NODE_ENV is explicitly 'development' or 'test'.
 * - Always fail startup if JWT_SECRET is empty (except NODE_ENV=test when unset), < 32 chars, or matches an example/placeholder value.
 */
export function validateEnvironment(
  env: NodeJS.ProcessEnv = process.env,
  options: { enforceProduction?: boolean } = {}
) {
  const nodeEnv = String(env.NODE_ENV || '').trim().toLowerCase();
  const isProd = options.enforceProduction ?? isProductionEnvironment(env);
  const isTest = nodeEnv === 'test' && !isProd;
  const warnings: string[] = [];
  const fatalErrors: string[] = [];

  const jwtSecret = (env.JWT_SECRET || '').trim();
  if (!jwtSecret) {
    if (!isTest) {
      fatalErrors.push('JWT_SECRET is not set. Startup requires a strong JWT_SECRET (>= 32 random characters).');
    }
  } else if (jwtSecret.length < 32) {
    fatalErrors.push('JWT_SECRET must be at least 32 characters long.');
  } else if (isForbiddenSecretValue(jwtSecret)) {
    fatalErrors.push(
      'JWT_SECRET uses a forbidden placeholder/default value. Rotate with `openssl rand -base64 48`.'
    );
  }

  const bootstrapSecret = (env.SUPER_ADMIN_BOOTSTRAP_SECRET || '').trim();
  if (!bootstrapSecret) {
    const msg = 'SUPER_ADMIN_BOOTSTRAP_SECRET is not set.';
    if (isProd) fatalErrors.push(msg);
    else warnings.push(msg);
  } else if (bootstrapSecret.length < 16) {
    const msg = 'SUPER_ADMIN_BOOTSTRAP_SECRET must be at least 16 characters long.';
    if (isProd) fatalErrors.push(msg);
    else warnings.push(msg);
  } else if (
    FORBIDDEN_SECRET_VALUES.has(bootstrapSecret) ||
    isForbiddenSecretValue(bootstrapSecret)
  ) {
    const msg =
      'SUPER_ADMIN_BOOTSTRAP_SECRET uses a forbidden placeholder value. Rotate with `openssl rand -base64 32`.';
    if (isProd) fatalErrors.push(msg);
    else warnings.push(msg);
  }

  if (!isTest && !isNeonConfigured) {
    fatalErrors.push(
      'DATABASE_URL is not configured or invalid. PostgreSQL is the single source of truth (no in-memory fallback).'
    );
  }

  for (const w of warnings) {
    logger.warn({ warning: w }, '[Env Check Warning]');
  }

  if (fatalErrors.length > 0) {
    for (const err of fatalErrors) {
      logger.fatal({ error: err }, '[Env Check Fatal]');
    }
    throw new Error(`Invalid environment configuration: ${fatalErrors.join(' | ')}`);
  }

  return { valid: fatalErrors.length === 0, warnings, fatalErrors };
}

export function createApp(options?: { enableCspEnforce?: boolean }) {
  const app = express();
  const isProd = isProductionEnvironment();
  const isStrictRailwayProd = isRailwayProduction();
  const isTest = process.env.NODE_ENV === 'test';
  const cspReportOnly =
    options?.enableCspEnforce !== undefined
      ? !options.enableCspEnforce
      : process.env.CSP_REPORT_ONLY === 'true';

  // 1. Trust first reverse proxy hop (Railway / Cloudflare load balancer) & hide Express signature
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // 2. Request Correlation ID + Response Error Sanitizer
  // Attaches a unique `requestId` to every incoming request, sets `X-Request-Id` response header,
  // and ensures every error JSON response (>= 400) includes `requestId` and scrubs any stack/SQL/env leak.
  app.use((req, res, next) => {
    const incomingId = req.headers['x-request-id'];
    const rawId = typeof incomingId === 'string' && /^[A-Za-z0-9\-_]{6,64}$/.test(incomingId)
      ? incomingId
      : `req_${crypto.randomBytes(8).toString('hex')}`;
    (req as any).requestId = rawId;
    res.setHeader('X-Request-Id', rawId);

    const originalJson = res.json.bind(res);
    res.json = function patchedJson(body: any) {
      if (res.statusCode >= 400 && body && typeof body === 'object' && !Array.isArray(body)) {
        if (!body.requestId) {
          body.requestId = rawId;
        }
        if (typeof body.error === 'string') {
          body.error = sanitizePublicErrorMessage(body.error);
        }
        // Never allow raw stack traces or SQL strings to leave in HTTP error payloads
        if ('stack' in body) {
          delete body.stack;
        }
        if ('sql' in body) {
          delete body.sql;
        }
      }
      return originalJson(body);
    };

    const startedAt = Date.now();
    res.on('finish', () => {
      const reqPath = req.path || '';
      if (reqPath === '/health' || reqPath === '/api/health/live') {
        return;
      }
      const isApiRequest = reqPath === '/api' || reqPath.startsWith('/api/');
      if (!isApiRequest && res.statusCode < 500) {
        return;
      }
      logHttpRequest(req, res, Date.now() - startedAt, getTrustedClientIp(req));
    });

    next();
  });

  // 3. Security Headers via Helmet (Strict CSP for SPA: only Midtrans Snap, Sentry, and Google Fonts; HSTS enabled in production)
  const scriptSrcDirectives: string[] = [
    "'self'",
    'https://app.sandbox.midtrans.com',
    'https://app.midtrans.com',
    'https://api.sandbox.midtrans.com',
    'https://api.midtrans.com',
    'https://*.midtrans.com',
    'https://snap-assets.al-pc-id-b.cdn.gtflabs.io'
  ];
  // Vite dev HMR injects an inline preamble script in development mode only
  if (!isProd) {
    scriptSrcDirectives.push("'unsafe-inline'");
  }

  // On Railway production or test suite, enforce strict frame-ancestors 'self' + X-Frame-Options: SAMEORIGIN.
  // In AI Studio Cloud Run dev preview iframe (where NODE_ENV is development), allow embedding in the AI Studio preview host.
  const enforceStrictFrameOrigin = isProd || isTest || isStrictRailwayProd;
  const frameAncestorsDirective = enforceStrictFrameOrigin
    ? ["'self'"]
    : [
        "'self'",
        'https://aistudio.google.com',
        'https://*.google.com',
        'https://*.run.app'
      ];

  app.use(
    helmet({
      hsts:
        isProd || isTest
          ? {
              maxAge: 31536000,
              includeSubDomains: true,
              preload: true
            }
          : false,
      frameguard: enforceStrictFrameOrigin ? { action: 'sameorigin' } : false,
      noSniff: true,
      referrerPolicy: {
        policy: 'strict-origin-when-cross-origin'
      },
      crossOriginEmbedderPolicy: false,
      contentSecurityPolicy: {
        useDefaults: false,
        reportOnly: cspReportOnly,
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: frameAncestorsDirective,
          scriptSrc: scriptSrcDirectives,
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: [
            "'self'",
            'data:',
            'blob:',
            'https://app.sandbox.midtrans.com',
            'https://app.midtrans.com',
            'https://api.sandbox.midtrans.com',
            'https://api.midtrans.com',
            'https://*.midtrans.com',
            'https://snap-assets.al-pc-id-b.cdn.gtflabs.io'
          ],
          connectSrc: [
            "'self'",
            'https://app.sandbox.midtrans.com',
            'https://app.midtrans.com',
            'https://api.sandbox.midtrans.com',
            'https://api.midtrans.com',
            'https://*.midtrans.com',
            'https://snap-assets.al-pc-id-b.cdn.gtflabs.io',
            'https://*.ingest.sentry.io',
            'https://*.sentry.io'
          ],
          frameSrc: [
            "'self'",
            'https://app.sandbox.midtrans.com',
            'https://app.midtrans.com',
            'https://api.sandbox.midtrans.com',
            'https://api.midtrans.com',
            'https://*.midtrans.com'
          ],
          workerSrc: ["'self'", 'blob:'],
          manifestSrc: ["'self'"],
          formAction: [
            "'self'",
            'https://app.sandbox.midtrans.com',
            'https://app.midtrans.com'
          ],
          reportUri: ['/api/csp-report']
        }
      }
    })
  );

  // 4. Explicit Permissions-Policy header (restrict unused sensors while keeping thermal printer Bluetooth/USB/Serial intact)
  app.use((_req, res, next) => {
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(self), usb=(self), bluetooth=(self), serial=(self)'
    );
    next();
  });

  // 5. Explicit CORS Origin Allowlist (derived from APP_URL / CORS_ALLOWED_ORIGINS, never wildcard '*')
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    res.setHeader('Vary', 'Origin');

    // Same-origin / server-to-server requests without Origin header proceed normally
    if (!origin) {
      return next();
    }

    const allowedOrigins = getAllowedCorsOrigins(process.env);
    const requestHost = req.headers.host;
    const isSameHostOrigin =
      Boolean(requestHost) &&
      (origin === `https://${requestHost}` || origin === `http://${requestHost}`);

    if (allowedOrigins.has(origin) || isSameHostOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Request-Id, X-Captcha-Token, X-Bootstrap-Secret'
      );
      res.setHeader('Access-Control-Max-Age', '600');

      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
      return next();
    }

    logger.warn(
      {
        requestId: (req as any).requestId,
        origin,
        ip: getTrustedClientIp(req),
        path: req.originalUrl
      },
      '[CORS Rejected] Origin not in APP_URL allowlist'
    );

    return res.status(403).json({
      error: 'Akses lintas domain (CORS) ditolak untuk origin ini.',
      code: 'CORS_ORIGIN_FORBIDDEN'
    });
  });

  // 6. Body size limits:
  // - Default 100kb across all endpoints
  // - Elevated per-route ONLY where required:
  //   * /api/sync (5mb for offline POS batch sync & receipt logo data URLs)
  //   * /api/auth/outlets (2mb for QRIS / receipt logo upload)
  app.use('/api/sync', express.json({ limit: '5mb' }));
  app.use('/api/auth/outlets', express.json({ limit: '2mb' }));
  app.use(
    express.json({
      limit: '100kb',
      type: ['application/json', 'application/csp-report', 'application/reports+json']
    })
  );
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  // 7. CSP Violation Reporting Endpoint
  app.post('/api/csp-report', (req, res) => {
    logger.warn({ cspReport: req.body, requestId: (req as any).requestId }, 'CSP Violation Report');
    res.status(204).end();
  });

  // 8. Health & Readiness probes (before DB-backed rate limiters so /api/health always returns accurate 503 DEGRADED status)
  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'OK',
      app: 'KHAEFLOW POS',
      timestamp: new Date().toISOString()
    });
  });

  app.get('/api/health/live', (_req, res) => {
    res.status(200).json({
      status: 'UP',
      app: 'KHAEFLOW POS',
      timestamp: new Date().toISOString()
    });
  });

  // Public API Health Check (fail-closed across all environments, sanitized — never exposes internal DB details)
  app.get('/api/health', async (_req, res) => {
    const dbHealth = await verifyDatabaseConnectivity();
    const isHealthy = dbHealth.healthy;
    if (!dbHealth.healthy) {
      logger.warn({ dbHealth }, 'Database health check failed');
    }
    res.status(isHealthy ? 200 : 503).json({
      status: isHealthy ? 'OK' : 'DEGRADED',
      app: 'KHAEFLOW POS SaaS Architecture',
      timestamp: new Date().toISOString()
    });
  });

  // 9. Persistent HTTP Rate Limiting (PostgreSQL-only — survives restarts & multi-instance)
  const globalApiLimiter = createPersistentRateLimiter({
    scope: 'global_api',
    windowMs: 60 * 1000,
    max: 300,
    testMax: 5000,
    message: 'Terlalu banyak permintaan dari IP ini. Silakan coba lagi dalam 1 menit.'
  });

  const registerOwnerLimiter = createPersistentRateLimiter({
    scope: 'register_owner',
    windowMs: 15 * 60 * 1000,
    max: 10,
    testMax: 500,
    message: 'Batas pendaftaran akun terlampaui dari IP ini. Silakan tunggu 15 menit.'
  });

  const bootstrapLimiter = createPersistentRateLimiter({
    scope: 'superadmin_bootstrap',
    windowMs: 15 * 60 * 1000,
    max: 10,
    testMax: 500,
    message: 'Batas percobaan bootstrap Super Admin terlampaui. Silakan tunggu 15 menit.'
  });

  const webhookRateLimiter = createPersistentRateLimiter({
    scope: 'midtrans_webhook',
    windowMs: 60 * 1000,
    max: 180,
    testMax: 1000,
    message: 'Rate limit webhook Midtrans terlampaui.'
  });

  const syncRateLimiter = createPersistentRateLimiter({
    scope: 'sync_endpoint',
    windowMs: 60 * 1000,
    max: 120,
    testMax: 1000,
    message: 'Terlalu banyak permintaan sinkronisasi. Silakan coba lagi sebentar.'
  });

  app.use('/api', globalApiLimiter);
  app.use('/api/auth/register-owner', registerOwnerLimiter);
  app.use('/api/superadmin/bootstrap', bootstrapLimiter);
  app.use('/api/auth/subscription/webhook/midtrans', webhookRateLimiter);
  app.use('/api/auth/subscription/midtrans/webhook', webhookRateLimiter);
  app.use('/api/sync', syncRateLimiter);

  // 11. API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/superadmin', superAdminRoutes);
  app.use('/api/sync', syncRoutes);
  app.use('/api/ingredients', ingredientsRoutes);
  app.use('/api/products', productsRoutes);
  app.use('/api/shifts', shiftsRoutes);
  app.use('/api/monitoring', monitoringRoutes);
  app.use('/api/transactions', transactionsRoutes);

  // 12. Centralized API error handler
  app.use(expressErrorMonitorMiddleware);

  return { app };
}

async function startServer() {
  initServerMonitoring();
  validateEnvironment();

  // Safely derive development mode so Vite dev middleware never activates in production
  const isProd = isProductionEnvironment();
  const isDev = !isProd;
  const { app } = createApp();
  const PORT = Number(process.env.PORT) || 3000;

  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    // When running compiled `node dist/server.js`, __dirname is already `/dist`.
    // When running `tsx server.ts` from project root, static files are in `path.join(__dirname, 'dist')`.
    const candidateDistPaths = [
      path.resolve(process.cwd(), 'dist'),
      path.join(__dirname, 'dist'),
      __dirname
    ];
    const distPath =
      candidateDistPaths.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ||
      path.resolve(process.cwd(), 'dist');

    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.webmanifest') ||
            filePath.endsWith('index.html')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        }
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  process.on('unhandledRejection', (reason) => {
    logger.error({ reason }, 'Unhandled Rejection');
    captureServerException(reason, { source: 'unhandledRejection' });
  });

  process.on('uncaughtException', async (err) => {
    logger.fatal({ err }, 'Uncaught Exception — flushing telemetry and exiting');
    captureServerException(err, { source: 'uncaughtException' });
    await flushServerMonitoring(2000);
    process.exit(1);
  });

  app.listen(PORT, '0.0.0.0', () => {
    logger.info(
      {
        port: PORT,
        mode: isDev ? 'Development' : 'Production',
        sentryEnabled: isServerMonitoringEnabled()
      },
      'KHAEFLOW POS SaaS Server started'
    );

    if (isProd) {
      // Production NEVER executes runtime CREATE TABLE / CREATE INDEX DDL.
      // Official Drizzle migrations run pre-start via `npm run db:migrate:prod` with PostgreSQL advisory lock.
      verifyDatabaseConnectivity({ enforceRoleSecurity: true })
        .then((health) => {
          if (!health.healthy) {
            logger.fatal(
              {
                missingTables: health.missingTables,
                roleSecurity: health.roleSecurity,
                message: health.message
              },
              'Production startup database & RLS role verification failed — server cannot serve traffic with unsafe DB role or missing schema'
            );
            if (health.roleSecurity && !health.roleSecurity.safe) {
              process.exit(1);
            }
          } else {
            logger.info(
              {
                verifiedTablesCount: health.verifiedTablesCount,
                dbRole: health.roleSecurity?.roleName,
                latencyMs: health.latencyMs
              },
              'Production startup read-only schema & non-BYPASSRLS role verification passed'
            );
          }
        })
        .catch((err) => {
          logger.error({ err }, 'Production startup schema verification error');
          captureServerException(err, { source: 'startupVerifyDatabaseConnectivity' });
        });
    } else {
      ensureWorkforceTables().catch((err) => {
        logger.error({ err }, 'Background schema check error');
        captureServerException(err, { source: 'ensureWorkforceTables' });
      });
    }
  });
}

if (process.env.NODE_ENV !== 'test') {
  startServer().catch((err) => {
    logger.fatal({ err }, 'Failed to start server');
    captureServerException(err, { source: 'startServer' });
    process.exit(1);
  });
}
