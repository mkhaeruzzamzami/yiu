import { pgTable, text, timestamp, integer, boolean, numeric, jsonb, index, uniqueIndex } from 'drizzle-orm/pg-core';

// 1. Tenants (Multi-tenant core root)
export const tenants = pgTable('tenants', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  ownerId: text('owner_id').notNull(),
  currency: text('currency').default('IDR').notNull(),
  subscriptionTier: text('subscription_tier').default('BUSINESS').notNull(),
  subscriptionStatus: text('subscription_status').default('TRIAL').notNull(),
  maxOutlets: integer('max_outlets').default(3).notNull(),
  maxEmployees: integer('max_employees').default(15).notNull(),
  subscriptionExpiresAt: timestamp('subscription_expires_at').notNull(),
  trialUsedAt: timestamp('trial_used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull()
});

// 2. Outlets
export const outlets = pgTable('outlets', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  code: text('code').notNull(),
  address: text('address').notNull(),
  phone: text('phone').notNull(),
  timezone: text('timezone').default('Asia/Jakarta').notNull(),
  taxPercentage: integer('tax_percentage').default(10).notNull(),
  serviceChargePercentage: integer('service_charge_percentage').default(0).notNull(),
  isTaxEnabled: boolean('is_tax_enabled').default(true).notNull(),
  isServiceChargeEnabled: boolean('is_service_charge_enabled').default(false).notNull(),
  receiptFooterMessage: text('receipt_footer_message').notNull(),
  receiptSettings: jsonb('receipt_settings'),
  qrisImageDataUrl: text('qris_image_data_url'),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_outlets_tenant_id').on(table.tenantId),
  uniqueIndex('idx_outlets_tenant_code').on(table.tenantId, table.code)
]);

// 3. Users (Owner, Admin, Karyawan, Super Admin)
export const users = pgTable('users', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  phone: text('phone'),
  role: text('role').notNull(), // 'OWNER' | 'ADMIN' | 'KARYAWAN' | 'SUPER_ADMIN'
  passwordHash: text('password_hash').notNull(),
  operationalPin: text('operational_pin'),
  assignedOutletIds: jsonb('assigned_outlet_ids').default([]).notNull(),
  tokenVersion: integer('token_version').default(1).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_users_tenant_id').on(table.tenantId),
  index('idx_users_email').on(table.email),
  index('idx_users_phone').on(table.phone)
]);

// 4. Ingredients & Inventory
export const ingredients = pgTable('ingredients', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  category: text('category').notNull(),
  unit: text('unit').notNull(),
  costPerUnit: numeric('cost_per_unit', { precision: 12, scale: 2 }).notNull(),
  currentStock: numeric('current_stock', { precision: 12, scale: 3 }).notNull(),
  minimumStock: numeric('minimum_stock', { precision: 12, scale: 3 }).notNull(),
  supplierName: text('supplier_name'),
  lastRestockedAt: timestamp('last_restocked_at'),
  ingredientType: text('ingredient_type').default('raw').notNull(), // 'raw' | 'prep'
  prepYieldQty: numeric('prep_yield_qty', { precision: 12, scale: 3 }),
  prepRecipe: jsonb('prep_recipe'),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_ingredients_tenant_outlet').on(table.tenantId, table.outletId)
]);

// 5. Products & Recipes
export const products = pgTable('products', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  category: text('category').notNull(),
  basePrice: numeric('base_price', { precision: 12, scale: 2 }).notNull(),
  description: text('description'),
  variants: jsonb('variants').default([]).notNull(),
  modifiers: jsonb('modifiers').default([]).notNull(),
  recipe: jsonb('recipe'),
  isAvailable: boolean('is_available').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_products_tenant_outlet').on(table.tenantId, table.outletId)
]);

// 6. Orders (Fiscal records with strict non-cascading delete)
export const orders = pgTable('orders', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  employeeId: text('employee_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  employeeName: text('employee_name').notNull(),
  shiftId: text('shift_id').notNull(),
  orderNumber: text('order_number').notNull(),
  orderType: text('order_type').notNull(), // 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY'
  tableNumber: text('table_number'),
  customerName: text('customer_name'),
  items: jsonb('items').notNull(),
  subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
  discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).default('0').notNull(),
  taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).default('0').notNull(),
  serviceChargeAmount: numeric('service_charge_amount', { precision: 12, scale: 2 }).default('0').notNull(),
  totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
  totalHPP: numeric('total_hpp', { precision: 12, scale: 2 }).notNull(),
  netProfit: numeric('net_profit', { precision: 12, scale: 2 }).notNull(),
  paymentMethod: text('payment_method').notNull(),
  paymentStatus: text('payment_status').notNull(), // 'PAID' | 'REFUNDED' | 'CANCELLED' | 'VOID'
  transactionStatus: text('transaction_status').default('COMPLETED').notNull(), // 'COMPLETED' | 'NEEDS_REVIEW' | 'EDITED' | 'VOIDED' | 'PARTIALLY_REFUNDED' | 'REFUNDED'
  refundedAmount: numeric('refunded_amount', { precision: 12, scale: 2 }).default('0').notNull(),
  version: integer('version').default(1).notNull(),
  voidedAt: timestamp('voided_at'),
  voidedBy: text('voided_by'),
  voidReason: text('void_reason'),
  cashGiven: numeric('cash_given', { precision: 12, scale: 2 }),
  cashChange: numeric('cash_change', { precision: 12, scale: 2 }),
  paymentReference: text('payment_reference'),
  idempotencyKey: text('idempotency_key').unique(),
  deviceId: text('device_id'),
  deviceSequence: integer('device_sequence'),
  receivedAt: timestamp('received_at'),
  syncFlags: jsonb('sync_flags'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
}, (table) => [
  index('idx_orders_tenant_created').on(table.tenantId, table.createdAt),
  index('idx_orders_outlet_created').on(table.outletId, table.createdAt),
  index('idx_orders_idempotency').on(table.idempotencyKey),
  index('idx_orders_tenant_number').on(table.tenantId, table.orderNumber),
  index('idx_orders_tenant_tx_status').on(table.tenantId, table.transactionStatus),
  index('idx_orders_tenant_device_seq').on(table.tenantId, table.deviceId, table.deviceSequence)
]);

// 7. Order Items (Normalized relational item breakdowns)
export const orderItems = pgTable('order_items', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  orderId: text('order_id').notNull().references(() => orders.id, { onDelete: 'restrict' }),
  productId: text('productId').notNull().references(() => products.id, { onDelete: 'restrict' }),
  productName: text('product_name').notNull(),
  variantName: text('variant_name'),
  quantity: integer('quantity').notNull(),
  unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
  subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
  hpp: numeric('hpp', { precision: 12, scale: 2 }).notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_order_items_order_id').on(table.orderId),
  index('idx_order_items_tenant_id').on(table.tenantId)
]);

// 8. Payments (Transaction payment entries)
export const payments = pgTable('payments', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  orderId: text('order_id').notNull().references(() => orders.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  method: text('method').notNull(), // 'CASH' | 'QRIS' | 'DEBIT' | 'TRANSFER'
  status: text('status').default('COMPLETED').notNull(),
  reference: text('reference'),
  idempotencyKey: text('idempotency_key').unique(),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_payments_order_id').on(table.orderId),
  index('idx_payments_tenant_id').on(table.tenantId)
]);

// 9. Cash Shifts (Cashier register reconciliation)
export const cashShifts = pgTable('cash_shifts', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  employeeId: text('employee_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  employeeName: text('employee_name').notNull(),
  startTime: timestamp('start_time').notNull(),
  endTime: timestamp('end_time'),
  status: text('status').notNull(), // 'OPEN' | 'CLOSED'
  openingCash: numeric('opening_cash', { precision: 12, scale: 2 }).notNull(),
  expectedCash: numeric('expected_cash', { precision: 12, scale: 2 }).notNull(),
  actualCash: numeric('actual_cash', { precision: 12, scale: 2 }),
  cashVariance: numeric('cash_variance', { precision: 12, scale: 2 }),
  cashSalesTotal: numeric('cash_sales_total', { precision: 12, scale: 2 }).default('0').notNull(),
  nonCashSalesTotal: numeric('non_cash_sales_total', { precision: 12, scale: 2 }).default('0').notNull(),
  totalOrdersCount: integer('total_orders_count').default(0).notNull(),
  closingNotes: text('closing_notes'),
  paymentMethodBreakdown: jsonb('payment_method_breakdown'),
  nonCashVerified: boolean('non_cash_verified').default(false).notNull(),
  nonCashVerifiedBy: text('non_cash_verified_by'),
  nonCashVerifiedAt: timestamp('non_cash_verified_at')
}, (table) => [
  index('idx_cash_shifts_tenant_outlet').on(table.tenantId, table.outletId),
  index('idx_cash_shifts_employee').on(table.employeeId)
]);

// 10. Stock Movements (Inventory audit trail)
export const stockMovements = pgTable('stock_movements', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  ingredientId: text('ingredient_id').notNull().references(() => ingredients.id, { onDelete: 'restrict' }),
  ingredientName: text('ingredient_name').notNull(),
  type: text('type').notNull(), // 'PURCHASE' | 'USAGE' | 'WASTE' | 'ADJUSTMENT' | 'POS_SALE' | 'OFFLINE_DISCREPANCY'
  quantityChange: numeric('quantity_change', { precision: 12, scale: 3 }).notNull(),
  resultingStock: numeric('resulting_stock', { precision: 12, scale: 3 }).notNull(),
  reason: text('reason').notNull(),
  referenceId: text('reference_id'),
  performedBy: text('performed_by').notNull(),
  consumedQuantity: numeric('consumed_quantity', { precision: 12, scale: 3 }),
  deductedQuantity: numeric('deducted_quantity', { precision: 12, scale: 3 }),
  discrepancyQuantity: numeric('discrepancy_quantity', { precision: 12, scale: 3 }).default('0'),
  timestamp: timestamp('timestamp').defaultNow().notNull()
}, (table) => [
  index('idx_stock_movements_ingredient').on(table.ingredientId),
  index('idx_stock_movements_tenant_time').on(table.tenantId, table.timestamp)
]);

// 11. Loss Incidents (Spillage, breakage, wastage)
export const lossIncidents = pgTable('loss_incidents', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  reportedBy: text('reported_by').notNull(),
  itemName: text('item_name').notNull(),
  type: text('type').notNull(), // 'BREAKAGE' | 'SPOILAGE' | 'THEFT' | 'OTHER'
  quantity: numeric('quantity', { precision: 12, scale: 3 }).notNull(),
  estimatedLossValue: numeric('estimated_loss_value', { precision: 12, scale: 2 }).notNull(),
  notes: text('notes'),
  status: text('status').default('PENDING').notNull(), // 'PENDING' | 'RESOLVED'
  liabilityDecision: text('liability_decision'), // 'BUSINESS_LOSS' | 'SHARED_RESPONSIBILITY' | 'INDIVIDUAL_RESPONSIBILITY'
  liabilityPercentage: integer('liability_percentage'),
  ownerResolutionNotes: text('owner_resolution_notes'),
  resolvedAt: timestamp('resolved_at'),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_loss_incidents_tenant_outlet').on(table.tenantId, table.outletId)
]);

// 12. Attendances (Staff attendance clock-in / clock-out)
export const attendances = pgTable('attendances', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  employeeId: text('employee_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  employeeName: text('employee_name').notNull(),
  date: text('date').notNull(), // YYYY-MM-DD
  clockIn: timestamp('clock_in').notNull(),
  clockOut: timestamp('clock_out'),
  totalHoursWorked: numeric('total_hours_worked', { precision: 5, scale: 2 }),
  status: text('status').default('PRESENT').notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_attendances_employee_date').on(table.employeeId, table.date),
  index('idx_attendances_tenant').on(table.tenantId)
]);

// 13. Customer Facing Display Devices
export const customerDisplayDevices = pgTable('customer_display_devices', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  cashierDeviceId: text('cashier_device_id').notNull(),
  token: text('token').notNull().unique(),
  pairingCode: text('pairing_code').notNull(),
  pairingCodeExpiresAt: timestamp('pairing_code_expires_at').notNull(),
  name: text('name').notNull(),
  status: text('status').default('ACTIVE').notNull(),
  lastPingAt: timestamp('last_ping_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_cfd_token').on(table.token),
  index('idx_cfd_tenant').on(table.tenantId)
]);

// 14. Audit Logs (System security and compliance log)
export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  action: text('action').notNull(),
  category: text('category').notNull(),
  performedBy: text('performed_by').notNull(),
  details: text('details').notNull(),
  timestamp: timestamp('timestamp').defaultNow().notNull()
}, (table) => [
  index('idx_audit_logs_tenant_time').on(table.tenantId, table.timestamp)
]);

// 15. Processed Idempotency Keys (Persistent distributed deduplication)
export const processedIdempotencyKeys = pgTable('processed_idempotency_keys', {
  key: text('key').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  operationType: text('operation_type').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_idempotency_tenant').on(table.tenantId)
]);

// 16. Salary Policies (Compensation settings per employee)
export const salaryPolicies = pgTable('salary_policies', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  employeeId: text('employee_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  baseSalary: numeric('base_salary', { precision: 12, scale: 2 }).notNull().default('0'),
  type: text('type').notNull().default('MONTHLY'),
  dailyMealAllowance: numeric('daily_meal_allowance', { precision: 12, scale: 2 }).notNull().default('0'),
  transportAllowance: numeric('transport_allowance', { precision: 12, scale: 2 }).notNull().default('0'),
  overtimeHourlyRate: numeric('overtime_hourly_rate', { precision: 12, scale: 2 }).notNull().default('0'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
}, (table) => [
  uniqueIndex('idx_salary_policies_tenant_employee').on(table.tenantId, table.employeeId),
  index('idx_salary_policies_tenant').on(table.tenantId),
  index('idx_salary_policies_employee').on(table.employeeId)
]);

// 17. Payroll Runs (Payroll execution & disbursement history)
export const payrollRuns = pgTable('payroll_runs', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  employeeId: text('employee_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  periodStart: text('period_start').notNull(),
  periodEnd: text('period_end').notNull(),
  employeeName: text('employee_name').notNull(),
  baseSalary: numeric('base_salary', { precision: 12, scale: 2 }).notNull().default('0'),
  totalShiftsWorked: integer('total_shifts_worked').notNull().default(0),
  overtimePay: numeric('overtime_pay', { precision: 12, scale: 2 }).notNull().default('0'),
  allowances: numeric('allowances', { precision: 12, scale: 2 }).notNull().default('0'),
  legalDeductions: numeric('legal_deductions', { precision: 12, scale: 2 }).notNull().default('0'),
  netSalary: numeric('net_salary', { precision: 12, scale: 2 }).notNull().default('0'),
  isApprovedByOwner: boolean('is_approved_by_owner').notNull().default(false),
  approvedAt: timestamp('approved_at'),
  paymentStatus: text('payment_status').notNull().default('DRAFT'),
  generatedAt: timestamp('generated_at').defaultNow().notNull()
}, (table) => [
  index('idx_payroll_runs_tenant_period').on(table.tenantId, table.periodStart, table.periodEnd),
  index('idx_payroll_runs_employee').on(table.employeeId),
  index('idx_payroll_runs_tenant_status').on(table.tenantId, table.paymentStatus)
]);

// 18. Shift Schedules (Planned workforce rosters)
export const shiftSchedules = pgTable('shift_schedules', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  outletName: text('outlet_name'),
  employeeId: text('employee_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  employeeName: text('employee_name').notNull(),
  date: text('date').notNull(),
  shiftName: text('shift_name').notNull(),
  startTime: text('start_time').notNull(),
  endTime: text('end_time').notNull(),
  shiftWage: numeric('shift_wage', { precision: 12, scale: 2 }).notNull().default('0'),
  mealAllowance: numeric('meal_allowance', { precision: 12, scale: 2 }).notNull().default('0'),
  transportAllowance: numeric('transport_allowance', { precision: 12, scale: 2 }).notNull().default('0'),
  totalEstimatedWage: numeric('total_estimated_wage', { precision: 12, scale: 2 }).notNull().default('0'),
  status: text('status').notNull().default('SCHEDULED'),
  createdByRole: text('created_by_role').notNull().default('OWNER'),
  createdByName: text('created_by_name').notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_shift_schedules_tenant_outlet_date').on(table.tenantId, table.outletId, table.date),
  index('idx_shift_schedules_employee_date').on(table.employeeId, table.date)
]);

// 19. Shift Notifications (Broadcasts & wage confirmations to employees)
export const shiftNotifications = pgTable('shift_notifications', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  recipientEmployeeId: text('recipient_employee_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  title: text('title').notNull(),
  message: text('message').notNull(),
  scheduleId: text('schedule_id'),
  shiftWageDetails: jsonb('shift_wage_details'),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_shift_notifications_tenant_recipient').on(table.tenantId, table.recipientEmployeeId, table.isRead)
]);

// 20. Inventory Assets (Operational coffee shop equipment & tools)
export const inventoryAssets = pgTable('inventory_assets', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  assetCode: text('asset_code').notNull(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  unit: text('unit').default('unit').notNull(),
  quantity: integer('quantity').default(0).notNull(),
  goodQuantity: integer('good_quantity').default(0).notNull(),
  serviceNeededQuantity: integer('service_needed_quantity').default(0).notNull(),
  damagedQuantity: integer('damaged_quantity').default(0).notNull(),
  lostQuantity: integer('lost_quantity').default(0).notNull(),
  condition: text('condition').default('BAIK').notNull(),
  unitValue: numeric('unit_value', { precision: 14, scale: 2 }).default('0').notNull(),
  location: text('location'),
  notes: text('notes'),
  lastUpdatedAt: timestamp('last_updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_inventory_assets_tenant_outlet').on(table.tenantId, table.outletId)
]);

// 21. Inventory Asset Movements (In, Out, Damaged, Lost, Adjustment history)
export const inventoryAssetMovements = pgTable('inventory_asset_movements', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  assetId: text('asset_id').notNull().references(() => inventoryAssets.id, { onDelete: 'restrict' }),
  assetCode: text('asset_code').notNull(),
  assetName: text('asset_name').notNull(),
  type: text('type').notNull(), // 'MASUK' | 'KELUAR' | 'RUSAK' | 'HILANG' | 'PENYESUAIAN'
  quantity: integer('quantity').notNull(),
  previousQuantity: integer('previous_quantity').notNull(),
  resultingQuantity: integer('resulting_quantity').notNull(),
  conditionAfter: text('condition_after').notNull(),
  reason: text('reason').notNull(),
  performedBy: text('performed_by').notNull(),
  timestamp: timestamp('timestamp').defaultNow().notNull()
}, (table) => [
  index('idx_asset_movements_asset').on(table.assetId),
  index('idx_asset_movements_tenant_time').on(table.tenantId, table.timestamp)
]);

// 22. Sales Refunds (Customer partial & full refund ledger)
export const salesRefunds = pgTable('sales_refunds', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  orderId: text('order_id').notNull().references(() => orders.id, { onDelete: 'restrict' }),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  method: text('method').notNull(), // 'CASH' | 'TRANSFER' | 'QRIS' | 'CARD'
  status: text('status').default('PENDING').notNull(), // 'PENDING' | 'COMPLETED'
  reason: text('reason').notNull(),
  restockItems: boolean('restock_items').default(false).notNull(),
  restockedItems: jsonb('restocked_items').default([]).notNull(),
  processedById: text('processed_by_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  processedByName: text('processed_by_name').notNull(),
  completedAt: timestamp('completed_at'),
  idempotencyKey: text('idempotency_key').unique(),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_sales_refunds_order').on(table.orderId),
  index('idx_sales_refunds_tenant_created').on(table.tenantId, table.createdAt)
]);

// 23. Purchases (Raw material supplier procurement header)
export const purchases = pgTable('purchases', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  purchaseNumber: text('purchase_number').notNull(),
  supplierInvoiceNumber: text('supplier_invoice_number'),
  supplierName: text('supplier_name').notNull(),
  purchaseDate: timestamp('purchase_date').defaultNow().notNull(),
  items: jsonb('items').default([]).notNull(),
  subtotal: numeric('subtotal', { precision: 14, scale: 2 }).notNull(),
  discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).default('0').notNull(),
  taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).default('0').notNull(),
  totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).notNull(),
  paidAmount: numeric('paid_amount', { precision: 14, scale: 2 }).default('0').notNull(),
  remainingDebt: numeric('remaining_debt', { precision: 14, scale: 2 }).notNull(),
  paymentMethod: text('payment_method').default('TRANSFER').notNull(),
  paymentStatus: text('payment_status').default('UNPAID').notNull(), // 'UNPAID' | 'PARTIAL' | 'PAID'
  receivingStatus: text('receiving_status').default('PENDING').notNull(), // 'PENDING' | 'PARTIALLY_RECEIVED' | 'RECEIVED'
  transactionStatus: text('transaction_status').default('ACTIVE').notNull(), // 'ACTIVE' | 'EDITED' | 'CANCELLED' | 'RETURNED'
  notes: text('notes'),
  version: integer('version').default(1).notNull(),
  createdById: text('created_by_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdByName: text('created_by_name').notNull(),
  idempotencyKey: text('idempotency_key').unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
}, (table) => [
  uniqueIndex('idx_purchases_tenant_number').on(table.tenantId, table.purchaseNumber),
  index('idx_purchases_tenant_date').on(table.tenantId, table.purchaseDate),
  index('idx_purchases_outlet_date').on(table.outletId, table.purchaseDate),
  index('idx_purchases_tenant_status').on(table.tenantId, table.paymentStatus, table.receivingStatus)
]);

// 24. Purchase Items (Normalized supplier purchase line items)
export const purchaseItems = pgTable('purchase_items', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  purchaseId: text('purchase_id').notNull().references(() => purchases.id, { onDelete: 'restrict' }),
  ingredientId: text('ingredient_id').notNull().references(() => ingredients.id, { onDelete: 'restrict' }),
  ingredientName: text('ingredient_name').notNull(),
  quantity: numeric('quantity', { precision: 12, scale: 3 }).notNull(),
  receivedQuantity: numeric('received_quantity', { precision: 12, scale: 3 }).default('0').notNull(),
  unit: text('unit').notNull(),
  unitPrice: numeric('unit_price', { precision: 14, scale: 2 }).notNull(),
  discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).default('0').notNull(),
  subtotal: numeric('subtotal', { precision: 14, scale: 2 }).notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_purchase_items_purchase').on(table.purchaseId),
  index('idx_purchase_items_tenant').on(table.tenantId),
  index('idx_purchase_items_ingredient').on(table.ingredientId)
]);

// 25. Purchase Payments (Immutable supplier payment history)
export const purchasePayments = pgTable('purchase_payments', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  purchaseId: text('purchase_id').notNull().references(() => purchases.id, { onDelete: 'restrict' }),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  paymentMethod: text('payment_method').notNull(),
  paymentDate: timestamp('payment_date').defaultNow().notNull(),
  reference: text('reference'),
  notes: text('notes'),
  status: text('status').default('COMPLETED').notNull(), // 'COMPLETED' | 'ADJUSTMENT'
  recordedById: text('recorded_by_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  recordedByName: text('recorded_by_name').notNull(),
  idempotencyKey: text('idempotency_key').unique(),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_purchase_payments_purchase').on(table.purchaseId),
  index('idx_purchase_payments_tenant_date').on(table.tenantId, table.paymentDate)
]);

// 26. Transaction Audit Trails (Immutable financial & inventory control audit log)
export const transactionAuditTrails = pgTable('transaction_audit_trails', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  outletId: text('outlet_id').notNull().references(() => outlets.id, { onDelete: 'restrict' }),
  transactionId: text('transaction_id').notNull(),
  transactionType: text('transaction_type').notNull(), // 'SALE' | 'PURCHASE'
  transactionNumber: text('transaction_number'),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  userName: text('user_name').notNull(),
  userRole: text('user_role').notNull(),
  activityType: text('activity_type').notNull(), // 'CREATE' | 'EDIT' | 'VOID' | 'REFUND' | 'ADJUSTMENT' | 'PAYMENT' | 'STOCK_ADJUSTMENT'
  beforeData: jsonb('before_data'),
  afterData: jsonb('after_data'),
  reason: text('reason'),
  requestId: text('request_id').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  index('idx_tx_audit_tenant_created').on(table.tenantId, table.createdAt),
  index('idx_tx_audit_tx_id').on(table.tenantId, table.transactionId),
  index('idx_tx_audit_activity').on(table.tenantId, table.activityType)
]);

// 27. SaaS Subscription Invoices (Persistent Midtrans & Plan Billing Ledger)
export const subscriptionInvoices = pgTable('subscription_invoices', {
  id: text('id').primaryKey(),
  invoiceNumber: text('invoice_number').notNull().unique(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  tier: text('tier').notNull(),
  billingMonths: integer('billing_months').default(1).notNull(),
  baseAmount: numeric('base_amount', { precision: 14, scale: 2 }).default('0').notNull(),
  discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).default('0').notNull(),
  taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).default('0').notNull(),
  totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).default('0').notNull(),
  paymentMethod: text('payment_method').notNull(),
  status: text('status').default('PENDING').notNull(), // 'PENDING' | 'PAID' | 'FAILED'
  midtransTransactionId: text('midtrans_transaction_id'),
  paidAt: timestamp('paid_at').defaultNow().notNull(),
  periodStart: timestamp('period_start').defaultNow().notNull(),
  periodEnd: timestamp('period_end').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
}, (table) => [
  index('idx_subscription_invoices_tenant').on(table.tenantId, table.createdAt),
  uniqueIndex('idx_subscription_invoices_number').on(table.invoiceNumber)
]);

// 28. Refresh Tokens (Rotating HttpOnly session tokens stored strictly as SHA-256 hash with family revocation)
export const refreshTokens = pgTable('refresh_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  familyId: text('family_id').notNull(),
  tokenVersion: integer('token_version').default(1).notNull(),
  replacedByTokenHash: text('replaced_by_token_hash'),
  revokedAt: timestamp('revoked_at'),
  revokeReason: text('revoke_reason'),
  expiresAt: timestamp('expires_at').notNull(),
  userAgent: text('user_agent'),
  ipAddress: text('ip_address'),
  createdAt: timestamp('created_at').defaultNow().notNull()
}, (table) => [
  uniqueIndex('idx_refresh_tokens_hash').on(table.tokenHash),
  index('idx_refresh_tokens_user').on(table.userId),
  index('idx_refresh_tokens_family').on(table.familyId)
]);

// 29. Persistent Rate Limit Buckets (Multi-Instance & Restart-Safe Rate Limiter Store)
export const rateLimitBuckets = pgTable('rate_limit_buckets', {
  key: text('key').primaryKey(),
  scope: text('scope').notNull(),
  count: integer('count').default(0).notNull(),
  windowStartedAt: timestamp('window_started_at').defaultNow().notNull(),
  resetAt: timestamp('reset_at').notNull(),
  lockedUntil: timestamp('locked_until'),
  lastAttemptAt: timestamp('last_attempt_at').defaultNow().notNull(),
  metadata: jsonb('metadata'),
  updatedAt: timestamp('updated_at').defaultNow().notNull()
}, (table) => [
  index('idx_rate_limit_buckets_scope').on(table.scope),
  index('idx_rate_limit_buckets_reset_at').on(table.resetAt)
]);

// 30. Permanently Suspended Emails (Persisted Super Admin Blacklist Across Restarts)
export const suspendedEmails = pgTable('suspended_emails', {
  email: text('email').primaryKey(),
  canonicalEmail: text('canonical_email').notNull(),
  role: text('role').notNull(),
  userName: text('user_name').notNull(),
  tenantId: text('tenant_id').notNull(),
  tenantName: text('tenant_name').notNull(),
  reason: text('reason').notNull(),
  suspendedAt: timestamp('suspended_at').defaultNow().notNull(),
  suspendedBy: text('suspended_by').notNull()
}, (table) => [
  index('idx_suspended_emails_canonical').on(table.canonicalEmail),
  index('idx_suspended_emails_tenant').on(table.tenantId)
]);


