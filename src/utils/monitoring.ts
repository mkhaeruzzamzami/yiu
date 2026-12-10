import * as Sentry from '@sentry/react';

export interface PosMonitoringUserContext {
  userId?: string | null;
  userName?: string | null;
  userRole?: string | null;
  tenantId?: string | null;
  tenantName?: string | null;
  outletId?: string | null;
  outletName?: string | null;
}

export interface PosErrorReportOptions {
  category?: string;
  severity?: 'fatal' | 'error' | 'warning' | 'info';
  componentStack?: string;
  pendingOutboxCount?: number;
  metadata?: Record<string, unknown>;
}

interface QueuedErrorPayload {
  clientEventId: string;
  name: string;
  message: string;
  stack?: string;
  componentStack?: string;
  category: string;
  severity: 'fatal' | 'error' | 'warning' | 'info';
  context: PosMonitoringUserContext & {
    route: string;
    online: boolean;
    appVersion: string;
    pendingOutboxCount?: number;
  };
  metadata?: Record<string, unknown>;
  timestamp: string;
}

const ERROR_OUTBOX_STORAGE_KEY = 'khaeflow_error_telemetry_outbox';
const MAX_QUEUED_ERRORS = 20;
const SENSITIVE_FIELD_REGEX =
  /^(password|passwordhash|ownerpassword|currentpassword|newpassword|pin|pinhash|operationalpin|storepin|token|accesstoken|refreshtoken|authorization|cookie|cookies|secret|jwt|api_key|phone|ownerphone|customerphone|contactphone|phonenumber|whatsapp|nohp|telepon)$/i;

let currentContext: PosMonitoringUserContext = {};
let frontendMonitoringInitialized = false;
let sentryDsnConfigured = false;
let isFlushingQueue = false;

/**
 * Scrubs sensitive tokens, passwords, PINs, and contact phone numbers from client error payloads before sending.
 */
export function sanitizeClientErrorData<T>(value: T, depth = 0): T {
  if (depth > 5 || value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return value
      .replace(/Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi, 'Bearer [REDACTED_JWT]')
      .replace(/\beyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\b/g, '[REDACTED_JWT]')
      .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, 'postgres://[REDACTED]')
      .replace(/(?<!\w)(?:\+62|62|0)8[1-9][0-9\- ]{6,13}(?!\w)/g, '[REDACTED_PHONE]') as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeClientErrorData(item, depth + 1)) as unknown as T;
  }
  if (typeof value === 'object') {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_FIELD_REGEX.test(k)) {
        cleaned[k] = '[REDACTED]';
      } else {
        cleaned[k] = sanitizeClientErrorData(v, depth + 1);
      }
    }
    return cleaned as T;
  }
  return value;
}

function generateClientEventId(): string {
  const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `POS-${Date.now().toString(36).toUpperCase()}-${rand}`;
}

function getAppVersion(): string {
  try {
    return (import.meta as any).env?.VITE_APP_VERSION || 'khaeflow-pos@1.0.0';
  } catch {
    return 'khaeflow-pos@1.0.0';
  }
}

function getQueuedErrors(): QueuedErrorPayload[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(ERROR_OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveQueuedErrors(items: QueuedErrorPayload[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const trimmed = items.slice(-MAX_QUEUED_ERRORS);
    window.localStorage.setItem(ERROR_OUTBOX_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

async function sendPayloadToBackendRelay(payload: QueuedErrorPayload): Promise<string | null> {
  try {
    const res = await fetch('/api/monitoring/client-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.eventId || payload.clientEventId;
  } catch {
    return null;
  }
}

/**
 * Flushes any offline-queued POS error reports when the cashier device regains internet connectivity.
 */
export async function flushOfflineErrorQueue(): Promise<void> {
  if (isFlushingQueue || typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }
  const queue = getQueuedErrors();
  if (queue.length === 0) return;

  isFlushingQueue = true;
  try {
    const remaining: QueuedErrorPayload[] = [];
    for (const item of queue) {
      const sentId = await sendPayloadToBackendRelay(item);
      if (!sentId) {
        remaining.push(item);
      }
    }
    saveQueuedErrors(remaining);
  } finally {
    isFlushingQueue = false;
  }
}

/**
 * Initializes frontend real-time error monitoring:
 * 1. Configures @sentry/react when VITE_SENTRY_DSN is set.
 * 2. Attaches global window error & unhandledrejection listeners for cashier devices.
 * 3. Attaches online recovery listener to flush offline error queue.
 */
export function initFrontendMonitoring(): void {
  if (frontendMonitoringInitialized || typeof window === 'undefined') {
    return;
  }
  frontendMonitoringInitialized = true;

  const dsn = (import.meta as any).env?.VITE_SENTRY_DSN;
  const environment = (import.meta as any).env?.MODE || 'development';

  if (dsn && typeof dsn === 'string' && dsn.startsWith('http')) {
    try {
      Sentry.init({
        dsn,
        environment,
        release: getAppVersion(),
        tracesSampleRate: environment === 'production' ? 0.2 : 1.0,
        beforeSend(event) {
          if (event.user) {
            event.user = event.user.id ? { id: String(event.user.id) } : undefined;
          }
          if (event.extra) {
            event.extra = sanitizeClientErrorData(event.extra);
          }
          if (event.contexts) {
            event.contexts = sanitizeClientErrorData(event.contexts);
          }
          if (event.request?.headers) {
            event.request.headers = sanitizeClientErrorData(event.request.headers);
          }
          if (event.request?.data) {
            event.request.data = sanitizeClientErrorData(event.request.data);
          }
          if (Array.isArray(event.breadcrumbs)) {
            event.breadcrumbs = event.breadcrumbs.map((b) => sanitizeClientErrorData(b));
          }
          if (event.exception?.values) {
            event.exception.values = event.exception.values.map((ex) => ({
              ...ex,
              value: typeof ex.value === 'string' ? sanitizeClientErrorData(ex.value) : ex.value
            }));
          }
          return event;
        }
      });
      sentryDsnConfigured = true;
    } catch {
      sentryDsnConfigured = false;
    }
  }

    // Global uncaught runtime error listener on cashier device
  window.addEventListener('error', (event) => {
    const err = event.error || new Error(event.message || 'Uncaught window error');
    if (isIgnorableClientError(err, event.filename)) {
      return;
    }
    capturePosError(err, {
      category: 'window_uncaught_error',
      severity: 'error',
      metadata: {
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno
      }
    });
  });

  // Global unhandled Promise rejection listener
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason instanceof Error
      ? event.reason
      : new Error(typeof event.reason === 'string' ? event.reason : 'Unhandled promise rejection');
    if (isIgnorableClientError(reason)) {
      return;
    }
    capturePosError(reason, {
      category: 'unhandled_promise_rejection',
      severity: 'error'
    });
  });

  // Flush queued offline errors when cashier device comes back online
  window.addEventListener('online', () => {
    void flushOfflineErrorQueue();
  });

  // Attempt initial flush on boot if online
  if (navigator.onLine) {
    void flushOfflineErrorQueue();
  }
}

/**
 * Identifies benign development/browser noise (such as disabled Vite HMR WebSocket closures
 * or ResizeObserver loop notifications) that should not be reported as POS cashier errors.
 */
export function isIgnorableClientError(error: unknown, filename?: string): boolean {
  const message =
    error instanceof Error
      ? error.message || ''
      : typeof error === 'string'
        ? error
        : '';
  const stack = error instanceof Error ? error.stack || '' : '';
  const combined = `${message}\n${stack}\n${filename || ''}`.toLowerCase();

  if (
    combined.includes('websocket closed without opened') ||
    combined.includes('failed to connect to websocket') ||
    combined.includes('/@vite/client') ||
    combined.includes('vite/dist/client') ||
    combined.includes('resizeobserver loop limit exceeded') ||
    combined.includes('resizeobserver loop completed with undelivered notifications')
  ) {
    return true;
  }

  return false;
}

/**
 * Updates the active cashier/tenant/outlet context attached to all subsequent error reports.
 */
export function setMonitoringUserContext(context: PosMonitoringUserContext | null): void {
  if (!context) {
    currentContext = {};
    if (sentryDsnConfigured) {
      Sentry.setUser(null);
      Sentry.setTags({
        tenant_id: undefined,
        outlet_id: undefined,
        user_role: undefined
      });
    }
    return;
  }

  currentContext = {
    ...currentContext,
    ...context
  };

  if (sentryDsnConfigured) {
    if (currentContext.userId) {
      Sentry.setUser({
        id: currentContext.userId,
        username: currentContext.userName || undefined
      });
    }
    if (currentContext.tenantId) Sentry.setTag('tenant_id', currentContext.tenantId);
    if (currentContext.outletId) Sentry.setTag('outlet_id', currentContext.outletId);
    if (currentContext.userRole) Sentry.setTag('user_role', currentContext.userRole);
  }
}

/**
 * Captures an error from the POS frontend, reports it to @sentry/react (if configured)
 * AND relays it to the backend `/api/monitoring/client-error` endpoint (with offline queue fallback).
 */
export function capturePosError(
  error: unknown,
  options: PosErrorReportOptions = {}
): string {
  const clientEventId = generateClientEventId();
  if (isIgnorableClientError(error, typeof options.metadata?.filename === 'string' ? options.metadata.filename : undefined)) {
    return clientEventId;
  }
  const normalizedError =
    error instanceof Error
      ? error
      : new Error(typeof error === 'string' ? error : JSON.stringify(sanitizeClientErrorData(error)));

  const safeMetadata = options.metadata ? sanitizeClientErrorData(options.metadata) : undefined;

  if (sentryDsnConfigured) {
    try {
      Sentry.withScope((scope) => {
        scope.setTag('category', options.category || 'pos_client_error');
        scope.setTag('client_event_id', clientEventId);
        if (currentContext.tenantId) scope.setTag('tenant_id', currentContext.tenantId);
        if (currentContext.outletId) scope.setTag('outlet_id', currentContext.outletId);
        if (currentContext.userRole) scope.setTag('user_role', currentContext.userRole);
        if (options.severity) scope.setLevel(options.severity);
        if (options.componentStack) scope.setExtra('componentStack', options.componentStack);
        if (safeMetadata) scope.setExtras(safeMetadata);
        Sentry.captureException(normalizedError);
      });
    } catch {
      // Ignore client Sentry SDK errors
    }
  }

  const payload: QueuedErrorPayload = {
    clientEventId,
    name: normalizedError.name || 'Error',
    message: sanitizeClientErrorData(normalizedError.message || 'Unknown POS error'),
    stack: normalizedError.stack ? sanitizeClientErrorData(normalizedError.stack) : undefined,
    componentStack: options.componentStack,
    category: options.category || 'pos_client_error',
    severity: options.severity || 'error',
    context: {
      ...currentContext,
      route: typeof window !== 'undefined' ? window.location.pathname : '/',
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
      appVersion: getAppVersion(),
      pendingOutboxCount: options.pendingOutboxCount
    },
    metadata: safeMetadata,
    timestamp: new Date().toISOString()
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const queue = getQueuedErrors();
    queue.push(payload);
    saveQueuedErrors(queue);
    return clientEventId;
  }

  void sendPayloadToBackendRelay(payload).then((sentId) => {
    if (!sentId) {
      const queue = getQueuedErrors();
      queue.push(payload);
      saveQueuedErrors(queue);
    }
  });

  return clientEventId;
}
