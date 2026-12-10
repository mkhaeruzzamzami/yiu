import dotenv from 'dotenv';
dotenv.config();

import { pool, sqlClient, db, DatabaseUnavailableError } from './index';

export interface ResetSqlRunner {
  query: (text: string, values?: any[]) => Promise<{ rows: any[] }>;
  release?: () => void;
}

export async function resetDatabaseExceptSuperAdmin(customClient?: ResetSqlRunner): Promise<{
  success: boolean;
  preservedSuperAdmin: { id: string; name: string; email: string };
  deletedCounts: Record<string, number>;
}> {
  let client: ResetSqlRunner | null = customClient || null;
  let shouldRelease = false;

  if (!client && pool) {
    client = (await pool.connect()) as unknown as ResetSqlRunner;
    shouldRelease = true;
  }

  if (!client && !pool) {
    const activeClient = (db as any)?.$client;
    if (activeClient && typeof activeClient.query === 'function') {
      client = activeClient as ResetSqlRunner;
    }
  }

  if (!client && !sqlClient) {
    throw new DatabaseUnavailableError(
      'DATABASE_URL belum dikonfigurasi. Tidak dapat terhubung ke PostgreSQL.'
    );
  }

  const execQuery = async (sqlText: string, params: any[] = []): Promise<any[]> => {
    if (client) {
      const res = await client.query(sqlText, params);
      return res?.rows || [];
    }
    throw new Error('Koneksi transaksi PostgreSQL (pool/client) tidak tersedia untuk operasi reset atomik.');
  };

  console.log('[DB RESET] Memulai proses reset database atomik (pengecualian: SUPER_ADMIN)...');

  try {
    await execQuery('BEGIN');
    // Bypass Layer-2 RLS & authorize audit purge strictly inside this atomic Super Admin reset transaction
    await execQuery(
      `SELECT set_config('app.bypass_rls', 'on', true), set_config('app.tenant_id', '', true), set_config('app.allow_audit_purge', 'on', true);`
    );

    // 1. Acquire row lock on SUPER_ADMIN accounts to preserve platform root access
    const superAdmins = await execQuery(
      `SELECT id, name, email, role, tenant_id FROM users WHERE role = 'SUPER_ADMIN' FOR UPDATE;`
    );

    if (superAdmins.length === 0) {
      throw new Error(
        'Tidak ditemukan akun SUPER_ADMIN di database. Pembatalan reset untuk mencegah database terkunci tanpa admin.'
      );
    }

    const primarySuperAdmin = superAdmins[0];
    const platformTenantId = primarySuperAdmin.tenant_id || 'tnt_platform_master';
    const deletedCounts: Record<string, number> = {};

    // 2. Delete all dependent operational & financial child tables in strict FK order
    deletedCounts.transactionAuditTrails = (await execQuery(`DELETE FROM transaction_audit_trails RETURNING id;`)).length;
    deletedCounts.salesRefunds = (await execQuery(`DELETE FROM sales_refunds RETURNING id;`)).length;
    deletedCounts.purchasePayments = (await execQuery(`DELETE FROM purchase_payments RETURNING id;`)).length;
    deletedCounts.purchaseItems = (await execQuery(`DELETE FROM purchase_items RETURNING id;`)).length;
    deletedCounts.purchases = (await execQuery(`DELETE FROM purchases RETURNING id;`)).length;
    deletedCounts.payments = (await execQuery(`DELETE FROM payments RETURNING id;`)).length;
    deletedCounts.orderItems = (await execQuery(`DELETE FROM order_items RETURNING id;`)).length;
    deletedCounts.stockMovements = (await execQuery(`DELETE FROM stock_movements RETURNING id;`)).length;
    deletedCounts.inventoryAssetMovements = (await execQuery(`DELETE FROM inventory_asset_movements RETURNING id;`)).length;
    deletedCounts.inventoryAssets = (await execQuery(`DELETE FROM inventory_assets RETURNING id;`)).length;
    deletedCounts.lossIncidents = (await execQuery(`DELETE FROM loss_incidents RETURNING id;`)).length;
    deletedCounts.orders = (await execQuery(`DELETE FROM orders RETURNING id;`)).length;
    deletedCounts.products = (await execQuery(`DELETE FROM products RETURNING id;`)).length;
    deletedCounts.ingredients = (await execQuery(`DELETE FROM ingredients RETURNING id;`)).length;
    deletedCounts.cashShifts = (await execQuery(`DELETE FROM cash_shifts RETURNING id;`)).length;
    deletedCounts.attendances = (await execQuery(`DELETE FROM attendances RETURNING id;`)).length;
    deletedCounts.shiftNotifications = (await execQuery(`DELETE FROM shift_notifications RETURNING id;`)).length;
    deletedCounts.shiftSchedules = (await execQuery(`DELETE FROM shift_schedules RETURNING id;`)).length;
    deletedCounts.payrollRuns = (await execQuery(`DELETE FROM payroll_runs RETURNING id;`)).length;
    deletedCounts.salaryPolicies = (await execQuery(`DELETE FROM salary_policies RETURNING id;`)).length;
    deletedCounts.customerDisplayDevices = (await execQuery(`DELETE FROM customer_display_devices RETURNING id;`)).length;
    deletedCounts.subscriptionInvoices = (await execQuery(`DELETE FROM subscription_invoices RETURNING id;`)).length;
    deletedCounts.refreshTokens = (
      await execQuery(`DELETE FROM refresh_tokens WHERE tenant_id != $1 RETURNING id;`, [platformTenantId])
    ).length;
    deletedCounts.rateLimitBuckets = (await execQuery(`DELETE FROM rate_limit_buckets RETURNING key;`)).length;
    deletedCounts.suspendedEmails = (await execQuery(`DELETE FROM suspended_emails RETURNING email;`)).length;
    deletedCounts.processedIdempotencyKeys = (
      await execQuery(`DELETE FROM processed_idempotency_keys WHERE tenant_id != $1 RETURNING key;`, [
        platformTenantId
      ])
    ).length;
    deletedCounts.auditLogs = (
      await execQuery(`DELETE FROM audit_logs WHERE tenant_id != $1 RETURNING id;`, [platformTenantId])
    ).length;

    // 3. Delete tenant outlets
    deletedCounts.outlets = (await execQuery(`DELETE FROM outlets RETURNING id;`)).length;

    // 4. Delete non-SUPER_ADMIN users
    deletedCounts.users = (
      await execQuery(`DELETE FROM users WHERE role != 'SUPER_ADMIN' RETURNING id;`)
    ).length;

    // 5. Delete business tenants except platform master tenant
    deletedCounts.tenants = (
      await execQuery(`DELETE FROM tenants WHERE id != $1 AND owner_id != $2 RETURNING id;`, [
        platformTenantId,
        primarySuperAdmin.id
      ])
    ).length;

    // 6. Record system audit log
    const resetLogId = 'log_' + Math.random().toString(36).substring(2, 9);
    await execQuery(
      `INSERT INTO audit_logs (id, tenant_id, action, category, performed_by, details, timestamp)
       VALUES ($1, $2, 'SYSTEM_DATABASE_RESET', 'SECURITY', $3, $4, NOW());`,
      [
        resetLogId,
        platformTenantId,
        primarySuperAdmin.name,
        `Reset database menyeluruh berhasil dilakukan secara atomik. Akun SUPER_ADMIN ${primarySuperAdmin.email} dipertahankan.`
      ]
    );

    await execQuery('COMMIT');

    return {
      success: true,
      preservedSuperAdmin: {
        id: primarySuperAdmin.id,
        name: primarySuperAdmin.name,
        email: primarySuperAdmin.email
      },
      deletedCounts
    };
  } catch (err) {
    try {
      await execQuery('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[DB RESET ROLLBACK ERROR]', rollbackErr);
    }
    throw err;
  } finally {
    if (shouldRelease && client && typeof client.release === 'function') {
      client.release();
    }
  }
}

if (process.argv[1]?.endsWith('reset.ts') || process.argv[1]?.includes('reset')) {
  resetDatabaseExceptSuperAdmin()
    .then((result) => {
      console.log('\n================ HASIL RESET DATABASE ================');
      console.log(`Akun Super Admin Tetap Aktif : ${result.preservedSuperAdmin.name} (${result.preservedSuperAdmin.email})`);
      console.log('Jumlah Data yang Dibersihkan :');
      for (const [k, v] of Object.entries(result.deletedCounts)) {
        console.log(` - ${k}: ${v} data`);
      }
      console.log('======================================================\n');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[DB RESET ERROR]', err);
      process.exit(1);
    });
}
