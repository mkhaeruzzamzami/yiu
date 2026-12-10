import type {
  Tenant,
  Outlet,
  User,
  Product,
  Ingredient,
  Order,
  CashShift,
  ShiftSchedule,
  ShiftNotification,
  Attendance,
  SalaryPolicy,
  PayrollRun,
  LossIncident,
  StockMovement,
  AuditLog,
  OutboxItem,
  CustomerDisplayDevice,
  CFDState,
  InventoryAsset,
  InventoryAssetMovement
} from '../../types';

export interface StoreState {
  tenants: Tenant[];
  users: User[];
  outlets: Outlet[];
  products: Product[];
  ingredients: Ingredient[];
  orders: Order[];
  shifts: CashShift[];
  shiftSchedules: ShiftSchedule[];
  shiftNotifications: ShiftNotification[];
  attendances: Attendance[];
  salaryPolicies: SalaryPolicy[];
  payrollRuns: PayrollRun[];
  incidents: LossIncident[];
  movements: StockMovement[];
  auditLogs: AuditLog[];
  outboxQueue: OutboxItem[];
  cfdDevices: CustomerDisplayDevice[];
  cfdStates: Record<string, CFDState>;
  inventoryAssets: InventoryAsset[];
  inventoryAssetMovements: InventoryAssetMovement[];
  currentUserId: string | null;
  currentOutletId: string | null;
  isSyncing: boolean;
  syncStatus: 'IDLE' | 'SYNCING' | 'SUCCESS' | 'ERROR';
  lastSyncError: string | null;
  lastSyncedAt: string | null;
  pendingOutboxCount: number;
  cfdChannel: BroadcastChannel | null;
}

export interface StoreContext {
  state: StoreState;
  notify: () => void;
  logAudit: (
    tenantId: string,
    action: string,
    category: AuditLog['category'],
    performedBy: string,
    details: string
  ) => void;
  enqueueOutboxItem: (item: OutboxItem, autoSync?: boolean) => void;
  rehydratePendingOutboxToLocalState: (tenantId: string) => void;
  refreshPendingOutboxCount: () => Promise<number>;
  purgeNonTenantIndexedDBCache: (activeTenantId?: string) => Promise<void>;
  syncOutbox: () => Promise<{ success: boolean; syncedIds: string[]; error?: string }>;
  syncWithCloud: (options?: { minIntervalMs?: number }) => Promise<{ success: boolean; error?: string }>;
  getCurrentUser: () => User | null;
  getCurrentTenant: () => Tenant | null;
  getCurrentOutlet: () => Outlet | null;
  setCurrentOutlet: (outletId: string) => void;
  getOutlets: (tenantId?: string) => Outlet[];
  getUsers: (tenantId?: string, outletId?: string) => User[];
  recordStockMovement: (
    data: {
      ingredientId: string;
      ingredientName: string;
      outletId?: string;
      type: 'RESTOCK' | 'PURCHASE' | 'USAGE' | 'POS_SALE' | 'ADJUSTMENT' | 'WASTE' | 'INCIDENT';
      quantityDelta: number;
      unit: Ingredient['unit'];
      reason: string;
    },
    enqueueOutbox?: boolean
  ) => void;
}
