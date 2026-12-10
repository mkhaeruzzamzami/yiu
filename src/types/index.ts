// Domain Models & Types for KHAEFLOW SaaS Platform

export type UserRole = 'OWNER' | 'ADMIN' | 'KARYAWAN' | 'SUPER_ADMIN';

export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string;
  avatarUrl?: string;
  role: UserRole;
  tenantId: string;
  assignedOutletIds: string[]; // Outlets this user has access to
  passwordHash?: string; // Securely hashed via bcrypt (never exposed to client)
  operationalPin?: string; // Optional 4-digit PIN for rapid cashier screen lock during active shift (only returned to self)
  hasOperationalPin?: boolean; // Safe boolean indicator for management UI without exposing raw PIN
  pinCode?: string; // Deprecated legacy field for non-destructive migration
  isActive: boolean;
  createdAt: string;
}

export interface AuthSession {
  token: string;
  user: Omit<User, 'passwordHash'>;
  tenant: Tenant;
  outlets: Outlet[];
}


export type SubscriptionTier = 'FREE_TRIAL' | 'STARTER' | 'BUSINESS' | 'ENTERPRISE';
export type SubscriptionStatus = 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED';
export type SubscriptionBillingCycle = 'MONTHLY' | 'ANNUAL';

export interface SubscriptionInvoice {
  id: string;
  invoiceNumber: string;
  tenantId: string;
  tier: SubscriptionTier;
  billingMonths: number;
  billingCycle?: SubscriptionBillingCycle;
  baseAmount: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  paymentMethod: string;
  status: 'PAID' | 'PENDING' | 'FAILED';
  paidAt: string;
  periodStart: string;
  periodEnd: string;
}

export interface Subscription {
  id: string;
  tier: SubscriptionTier;
  status: SubscriptionStatus;
  maxOutlets: number;
  maxEmployees: number;
  maxProducts?: number | null;
  reportHistoryDays?: number | null;
  expiresAt: string;
  startedAt: string;
  trialUsedAt?: string | null;
  pricePerMonth: number;
  annualPricePerMonth?: number;
  lastPaymentMethod?: string;
  lastInvoiceNumber?: string;
}

export type ReceiptLogoSource = 'MONOGRAM' | 'IMAGE_UPLOAD' | 'IMAGE_URL';
export type ReceiptLogoSize = 'sm' | 'md' | 'lg';
export type ReceiptLogoTone = 'monochrome' | 'original';

export interface ReceiptSettings {
  businessTitle?: string;
  tagline?: string;
  addressOverride?: string;
  phoneOverride?: string;
  showLogoBadge: boolean;
  logoSource?: ReceiptLogoSource;
  logoMonogram?: string;
  logoImageDataUrl?: string; // Khusus Logo Struk (Thermal & PDF)
  logoImageUrl?: string; // Khusus URL Logo Struk
  outletLogoDataUrl?: string; // Khusus Logo Outlet (Header Aplikasi, Pilih Outlet, Layar Pelanggan CFD)
  logoSize?: ReceiptLogoSize;
  logoTone?: ReceiptLogoTone;
  headerNote?: string;
  footerMessage: string;
  socialMedia?: string;
  wifiInfo?: string;
  showOutletInfo: boolean;
  showCashierName: boolean;
  showOrderTypeAndTable: boolean;
  showCustomerName: boolean;
  showItemVariant: boolean;
  showItemModifiers: boolean;
  showItemNotes: boolean;
  showTaxAndServiceBreakdown: boolean;
  showPaymentDetails: boolean;
  showPoweredBy: boolean;
}

export interface Outlet {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  timezone: string; // Default: 'Asia/Jakarta'
  taxPercentage: number; // e.g. 10 for PB1 or 11 for PPN
  serviceChargePercentage: number;
  isTaxEnabled: boolean;
  isServiceChargeEnabled: boolean;
  receiptFooterMessage: string;
  receiptSettings?: ReceiptSettings;
  logoImageDataUrl?: string | null;
  qrisImageDataUrl?: string | null;
  qrisImageSha256?: string | null;
  createdAt: string;
}

export interface QrisHashMismatchWarning {
  outletId: string;
  outletName: string;
  previousHash: string;
  serverHash: string;
  detectedAt: string;
}

export interface Tenant {
  id: string;
  name: string; // Business/Brand Name e.g. "Kopi Kenangan Senja"
  ownerId: string;
  subscription: Subscription;
  createdAt: string;
  currency: string; // 'IDR'
}

// POS & Catalog Models
export type UnitType =
  | 'mg'
  | 'g'
  | 'ons'
  | 'kg'
  | 'ml'
  | 'cl'
  | 'l'
  | 'galon'
  | 'mm'
  | 'cm'
  | 'm'
  | 'km'
  | 'inch'
  | 'shot'
  | 'pump'
  | 'scoop'
  | 'sdt'
  | 'sdm'
  | 'porsi'
  | 'slice'
  | 'butir'
  | 'lembar'
  | 'pcs'
  | 'cup'
  | 'sachet'
  | 'pack'
  | 'bag'
  | 'botol'
  | 'kaleng'
  | 'box'
  | 'karton'
  | 'tray'
  | 'roll'
  | 'lusin';

export type IngredientType = 'raw' | 'prep';

export interface PrepRecipeItem {
  ingredientId: string;
  ingredientName: string;
  amount: number;
  unit: UnitType;
}

export interface Ingredient {
  id: string;
  tenantId: string;
  outletId: string;
  name: string;
  category: string;
  unit: UnitType;
  costPerUnit: number; // IDR per unit (e.g., 250 IDR per gram)
  currentStock: number;
  minimumStock: number;
  supplierName?: string;
  lastRestockedAt?: string;
  ingredientType?: IngredientType;
  prepYieldQty?: number;
  prepRecipe?: PrepRecipeItem[];
}

export interface RecipeItem {
  ingredientId: string;
  ingredientName: string;
  amount: number; // In the ingredient's unit
  unit: UnitType;
  cost: number; // Calculated cost snapshot
}

export interface Recipe {
  id: string;
  productId: string;
  variantId?: string;
  items: RecipeItem[];
  totalHPP: number; // Total Cost of Goods Sold
  updatedAt: string;
}

export interface ProductVariant {
  id: string;
  name: string; // e.g. 'Regular', 'Large', 'Hot', 'Iced'
  priceAdjustment: number; // Extra IDR
  hppAdjustment: number;
}

export interface ProductModifier {
  id: string;
  name: string; // e.g. 'Extra Espresso Shot', 'Oat Milk Sub', 'Less Sugar'
  price: number;
  recipeItem?: RecipeItem; // Optional ingredient deduction
}

export interface Product {
  id: string;
  tenantId: string;
  outletId: string;
  name: string;
  category: string;
  basePrice: number;
  imageUrl?: string;
  description?: string;
  variants: ProductVariant[];
  modifiers: ProductModifier[];
  recipe?: Recipe;
  isAvailable: boolean;
  createdAt: string;
}

// Order & Cashier Models
export type OrderType = 'DINE_IN' | 'TAKE_AWAY';
export type PaymentMethod = 'CASH' | 'QRIS' | 'TRANSFER' | 'CARD';
export type PaymentStatus = 'PENDING' | 'PAID' | 'REFUNDED' | 'VOID';

export interface OrderItem {
  id: string;
  productId: string;
  productName: string;
  basePrice: number;
  unitPrice?: number;
  variant?: ProductVariant;
  selectedModifiers: ProductModifier[];
  quantity: number;
  notes?: string;
  itemTotal: number;
  itemHPP: number; // Snapshot of HPP at transaction time
}

export type SaleTransactionStatus =
  | 'COMPLETED'
  | 'NEEDS_REVIEW'
  | 'EDITED'
  | 'VOIDED'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED';

export interface OrderSyncFlags {
  sequenceGap?: boolean;
  expectedSequence?: number;
  receivedSequence?: number;
  timeDriftSeconds?: number;
  timeDriftFlagged?: boolean;
  quarantined?: boolean;
  quarantineReason?: string;
}

export interface Order {
  id: string;
  tenantId: string;
  outletId: string;
  outletName?: string;
  employeeId: string;
  employeeName: string;
  shiftId: string;
  orderNumber: string; // e.g. 'KPR-20261016-0001'
  orderType: OrderType;
  tableNumber?: string;
  customerName?: string;
  items: OrderItem[];
  subtotal: number;
  discountType?: 'FIXED' | 'PERCENTAGE';
  discountValue?: number;
  discountAmount: number;
  taxAmount: number;
  serviceChargeAmount: number;
  totalAmount: number;
  totalHPP: number;
  netProfit: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  transactionStatus?: SaleTransactionStatus;
  refundedAmount?: number;
  version?: number;
  voidedAt?: string;
  voidedBy?: string;
  voidReason?: string;
  cashGiven?: number;
  cashChange?: number;
  paymentReference?: string;
  idempotencyKey?: string;
  deviceId?: string;
  deviceSequence?: number;
  receivedAt?: string;
  syncFlags?: OrderSyncFlags;
  isOfflineCreated?: boolean;
  createdAt: string;
  updatedAt?: string;
  syncedAt?: string;
}

// Shifts & Cash Reconciliation
export type ShiftStatus = 'OPEN' | 'CLOSED';

export interface ShiftPaymentMethodBreakdown {
  CASH: number;
  QRIS: number;
  TRANSFER: number;
  CARD: number;
}

export interface CashShift {
  id: string;
  tenantId: string;
  outletId: string;
  employeeId: string;
  employeeName: string;
  startTime: string;
  endTime?: string;
  status: ShiftStatus;
  openingCash: number; // Modal awal
  expectedCash: number; // Opening + Cash sales - Cash refunds/expenses
  actualCash?: number; // Counted cash at close
  cashVariance?: number; // actual - expected
  cashSalesTotal: number;
  nonCashSalesTotal: number;
  paymentMethodBreakdown?: ShiftPaymentMethodBreakdown;
  nonCashVerified?: boolean;
  nonCashVerifiedBy?: string;
  nonCashVerifiedAt?: string;
  totalOrdersCount: number;
  closingNotes?: string;
  openedByAdminId?: string;
  openedByAdminName?: string;
  assignedWage?: number; // Upah yang ditentukan untuk shift ini
}

export interface ShiftSchedule {
  id: string;
  tenantId: string;
  outletId: string;
  outletName?: string;
  employeeId: string;
  employeeName: string;
  date: string; // YYYY-MM-DD
  shiftName: string; // e.g. "Shift Pagi (07:00 - 15:00)"
  startTime: string; // "07:00"
  endTime: string; // "15:00"
  shiftWage: number; // Upah shift (ditetapkan oleh Owner/Admin)
  mealAllowance: number; // Uang makan
  transportAllowance: number; // Uang transport
  totalEstimatedWage: number; // Total upah yang akan diterima
  status: 'SCHEDULED' | 'CONFIRMED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  createdByRole: 'OWNER' | 'ADMIN';
  createdByName: string;
  createdAt: string;
  notes?: string;
}

export interface ShiftNotification {
  id: string;
  tenantId: string;
  recipientEmployeeId: string;
  title: string;
  message: string;
  scheduleId?: string;
  shiftWageDetails?: {
    shiftName: string;
    date: string;
    outletName: string;
    totalWage: number;
    breakdown: string;
  };
  isRead: boolean;
  createdAt: string;
}

// Attendance
export interface Attendance {
  id: string;
  tenantId: string;
  outletId: string;
  employeeId: string;
  employeeName: string;
  date: string; // YYYY-MM-DD
  clockIn: string; // ISO
  clockOut?: string; // ISO
  totalHoursWorked?: number;
  status: 'PRESENT' | 'LATE' | 'EXCUSED' | 'ABSENT';
  notes?: string;
}

// Payroll Models
export interface SalaryPolicy {
  id: string;
  tenantId: string;
  employeeId: string;
  baseSalary: number; // Monthly base or basic shift rate
  type: 'MONTHLY' | 'PER_SHIFT' | 'HOURLY';
  dailyMealAllowance: number;
  transportAllowance: number;
  overtimeHourlyRate: number;
}

export interface PayrollRun {
  id: string;
  tenantId: string;
  periodStart: string;
  periodEnd: string;
  employeeId: string;
  employeeName: string;
  baseSalary: number;
  totalShiftsWorked: number;
  overtimePay: number;
  allowances: number;
  legalDeductions: number; // e.g. approved verified damage or advance
  netSalary: number;
  isApprovedByOwner: boolean;
  approvedAt?: string;
  paymentStatus: 'DRAFT' | 'APPROVED' | 'PAID';
  generatedAt: string;
}

// Loss & Damage Incident
export type IncidentType = 'BROKEN' | 'DAMAGED' | 'EXPIRED' | 'SPOILED' | 'LOST' | 'INVENTORY_SHORTAGE';
export type IncidentStatus = 'REPORTED' | 'INVESTIGATING' | 'OWNER_REVIEW' | 'RESOLVED';
export type LiabilityDecision = 'BUSINESS_LOSS' | 'SHARED_RESPONSIBILITY' | 'INDIVIDUAL_RESPONSIBILITY';

export interface LossIncident {
  id: string;
  tenantId: string;
  outletId: string;
  reportedByEmployeeId: string;
  reportedByEmployeeName: string;
  itemName: string;
  quantity: number;
  unit: string;
  estimatedLossValue: number;
  type: IncidentType;
  chronology: string;
  evidencePhotoUrl?: string;
  involvedEmployeeName?: string;
  employeeClarification?: string;
  status: IncidentStatus;
  liabilityDecision?: LiabilityDecision;
  liabilityPercentage?: number; // e.g. default 0% or custom percentage
  ownerResolutionNotes?: string;
  resolvedAt?: string;
  reportedAt: string;
}

// Stock Movement History (Raw Materials / Bahan Baku)
export interface StockMovement {
  id: string;
  tenantId: string;
  outletId: string;
  ingredientId: string;
  ingredientName: string;
  type: 'RESTOCK' | 'PURCHASE' | 'USAGE' | 'POS_SALE' | 'ADJUSTMENT' | 'WASTE' | 'INCIDENT';
  quantityDelta: number; // Positive or negative
  unit: UnitType;
  reason: string;
  referenceId?: string;
  performedBy: string;
  timestamp: string;
}

// Operational Assets & Equipment Inventory (Inventaris Perlengkapan Coffee Shop)
export type AssetCondition = 'BAIK' | 'PERLU_SERVIS' | 'RUSAK' | 'HILANG';
export type AssetCategory = string;
export type AssetMovementType = 'MASUK' | 'KELUAR' | 'RUSAK' | 'HILANG' | 'PENYESUAIAN';

export interface InventoryAsset {
  id: string;
  tenantId: string;
  outletId: string;
  assetCode: string;
  name: string;
  category: AssetCategory;
  unit: string; // e.g. 'unit', 'pcs', 'set'
  quantity: number; // Total active units present at outlet (good + serviceNeeded + damaged)
  goodQuantity: number;
  serviceNeededQuantity: number;
  damagedQuantity: number;
  lostQuantity: number;
  condition: AssetCondition;
  unitValue: number; // Estimated value per unit (IDR)
  location?: string;
  notes?: string;
  lastUpdatedAt: string;
  createdAt: string;
}

export interface InventoryAssetMovement {
  id: string;
  tenantId: string;
  outletId: string;
  assetId: string;
  assetCode: string;
  assetName: string;
  type: AssetMovementType;
  quantity: number;
  previousQuantity: number;
  resultingQuantity: number;
  conditionAfter: AssetCondition;
  reason: string;
  performedBy: string;
  timestamp: string;
}

// Audit Log
export interface AuditLog {
  id: string;
  tenantId: string;
  action: string;
  category: 'AUTH' | 'POS' | 'INVENTORY' | 'SHIFT' | 'PAYROLL' | 'INCIDENT' | 'SETTING';
  performedBy: string;
  details: string;
  timestamp: string;
}

// Offline Sync Queue
export type OutboxOperationType =
  | 'ORDER'
  | 'SHIFT'
  | 'SHIFT_START'
  | 'SHIFT_END'
  | 'STOCK_MOVEMENT'
  | 'INVENTORY_ASSET'
  | 'INVENTORY_ASSET_MOVEMENT'
  | 'ATTENDANCE'
  | 'INCIDENT'
  | 'OUTLET'
  | 'SALARY_POLICY'
  | 'PAYROLL_RUN'
  | 'SHIFT_SCHEDULE'
  | 'SHIFT_NOTIFICATION';

export interface OutboxItem {
  id: string;
  tenantId: string;
  type: OutboxOperationType;
  payload: any;
  status: 'PENDING' | 'SYNCED' | 'FAILED';
  retryCount: number;
  createdAt: string;
  errorMessage?: string;
}

// Customer Facing Display (CFD) Models
export interface CustomerDisplayDevice {
  id: string;
  tenantId: string;
  outletId: string;
  cashierDeviceId: string;
  token: string; // Cryptographically random, revocable token
  pairingCode: string; // 6-digit one-time code for instant tablet setup
  pairingCodeExpiresAt: string;
  name: string; // e.g., "Monitor Meja Kasir 1"
  status: 'ACTIVE' | 'REVOKED' | 'PAIRING';
  lastPingAt: string;
  createdAt: string;
}

export interface CFDItem {
  name: string;
  variantName?: string;
  modifiers: string[];
  quantity: number;
  price: number;
  total: number;
  notes?: string;
}

export interface CFDState {
  displayToken: string;
  tenantId: string;
  outletId: string;
  tenantName: string;
  outletName: string;
  outletLogoDataUrl?: string | null;
  welcomeMessage: string;
  cashierName?: string;
  orderStatus: 'IDLE' | 'BUILDING' | 'PAYING' | 'SUCCESS' | 'CANCELLED';
  orderType?: 'DINE_IN' | 'TAKE_AWAY';
  tableNumber?: string;
  customerName?: string;
  items: CFDItem[];
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  serviceChargeAmount: number;
  totalAmount: number;
  paymentMethod?: string;
  qrisPayload?: string;
  cashGiven?: number;
  cashChange?: number;
  updatedAt: string;
}

// =========================================================================
// Transaction History, Supplier Purchases, Refunds & Immutable Audit Trail
// =========================================================================

export type PurchasePaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID';
export type PurchaseReceivingStatus = 'PENDING' | 'PARTIALLY_RECEIVED' | 'RECEIVED';
export type PurchaseTransactionStatus = 'ACTIVE' | 'EDITED' | 'CANCELLED' | 'RETURNED';

export type TransactionAuditActivityType =
  | 'CREATE'
  | 'EDIT'
  | 'VOID'
  | 'REFUND'
  | 'ADJUSTMENT'
  | 'PAYMENT'
  | 'STOCK_ADJUSTMENT';

export interface SalePaymentRecord {
  id: string;
  tenantId: string;
  orderId: string;
  outletId: string;
  amount: number;
  method: string;
  status: string;
  reference?: string;
  createdAt: string;
}

export interface SalesRefund {
  id: string;
  tenantId: string;
  outletId: string;
  orderId: string;
  amount: number;
  method: PaymentMethod;
  status: 'PENDING' | 'COMPLETED';
  reason: string;
  restockItems: boolean;
  restockedItems?: Array<{ productId: string; productName: string; quantity: number }>;
  processedById: string;
  processedByName: string;
  completedAt?: string;
  createdAt: string;
}

export interface PurchaseItem {
  id: string;
  tenantId: string;
  purchaseId: string;
  ingredientId: string;
  ingredientName: string;
  quantity: number;
  receivedQuantity: number;
  unit: UnitType;
  unitPrice: number;
  discountAmount: number;
  subtotal: number;
  totalAmount?: number;
  notes?: string;
  createdAt?: string;
}

export interface PurchasePayment {
  id: string;
  tenantId: string;
  outletId: string;
  purchaseId: string;
  amount: number;
  paymentMethod: string;
  paymentDate: string;
  reference?: string;
  notes?: string;
  status: 'COMPLETED' | 'ADJUSTMENT';
  recordedById: string;
  recordedByName: string;
  createdAt: string;
}

export interface Purchase {
  id: string;
  tenantId: string;
  outletId: string;
  outletName?: string;
  purchaseNumber: string;
  supplierInvoiceNumber?: string;
  supplierName: string;
  purchaseDate: string;
  items: PurchaseItem[];
  payments?: PurchasePayment[];
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  remainingDebt: number;
  paymentMethod: string;
  paymentStatus: PurchasePaymentStatus;
  receivingStatus: PurchaseReceivingStatus;
  transactionStatus: PurchaseTransactionStatus;
  notes?: string;
  version: number;
  createdById: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionAuditTrail {
  id: string;
  tenantId: string;
  outletId: string;
  outletName?: string;
  transactionId: string;
  transactionType: 'SALE' | 'PURCHASE';
  transactionNumber?: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  activityType: TransactionAuditActivityType;
  beforeData?: Record<string, any> | null;
  afterData?: Record<string, any> | null;
  reason?: string;
  requestId: string;
  createdAt: string;
}


