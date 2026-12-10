import type {
  AssetCategory,
  AssetCondition,
  AssetMovementType,
  Attendance,
  AuditLog,
  CashShift,
  CFDState,
  CustomerDisplayDevice,
  Ingredient,
  InventoryAsset,
  InventoryAssetMovement,
  LossIncident,
  Order,
  OutboxItem,
  Outlet,
  PayrollRun,
  Product,
  ReceiptSettings,
  SalaryPolicy,
  ShiftNotification,
  ShiftPaymentMethodBreakdown,
  ShiftSchedule,
  StockMovement,
  Tenant,
  User
} from '../types';
import {
  STORAGE_KEYS,
  purgeStaleTestFixtures,
  readStorage,
  sanitizeStoredUsers,
  writeStorage
} from './store/storage';
import type { StoreContext, StoreState } from './store/types';
import {
  enqueueOutboxItem as enqueueOutboxItemAction,
  getOutboxItems as getOutboxItemsAction,
  purgeNonTenantIndexedDBCache as purgeNonTenantIndexedDBCacheAction,
  refreshPendingOutboxCount as refreshPendingOutboxCountAction,
  rehydratePendingOutboxToLocalState as rehydratePendingOutboxToLocalStateAction
} from './store/outboxQueue';
import {
  syncOutbox as syncOutboxAction,
  syncWithCloud as syncWithCloudAction
} from './store/cloudSync';
import {
  checkMidtransSubscriptionStatus as checkMidtransSubscriptionStatusAction,
  checkoutSubscriptionPlan,
  getAllTenants as getAllTenantsAction,
  getCurrentOutlet as getCurrentOutletAction,
  getCurrentTenant as getCurrentTenantAction,
  getCurrentUser as getCurrentUserAction,
  getUnsyncedOutboxCount as getUnsyncedOutboxCountAction,
  loginUser,
  logoutUser,
  provisionOfflinePin as provisionOfflinePinAction,
  registerBusinessAccount,
  removeTenantLocalCache as removeTenantLocalCacheAction,
  setCurrentOutlet as setCurrentOutletAction,
  switchTenant as switchTenantAction,
  unlockCashierWithPin as unlockCashierWithPinAction,
  updateOwnProfile as updateOwnProfileAction,
  changeOwnPassword as changeOwnPasswordAction
} from './store/authSession';
import { authApi } from './authApi';
import {
  addEmployee as addEmployeeAction,
  addOutlet as addOutletAction,
  fetchEmployeesFromServer as fetchEmployeesFromServerAction,
  getOutlets as getOutletsAction,
  getReceiptSettings as getReceiptSettingsAction,
  getUsers as getUsersAction,
  saveReceiptSettings as saveReceiptSettingsAction,
  updateEmployee as updateEmployeeAction,
  updateOutletLogo as updateOutletLogoAction,
  updateOutletQris as updateOutletQrisAction
} from './store/outletEmployeeActions';
import {
  addIngredient as addIngredientAction,
  addProduct as addProductAction,
  adjustStock as adjustStockAction,
  deleteIngredient as deleteIngredientAction,
  deleteProduct as deleteProductAction,
  getIngredients as getIngredientsAction,
  getProducts as getProductsAction,
  getStockMovements as getStockMovementsAction,
  producePrepIngredient as producePrepIngredientAction,
  recordStockMovement as recordStockMovementAction,
  restockIngredient as restockIngredientAction,
  updateIngredient as updateIngredientAction,
  updateProduct as updateProductAction,
  useIngredient as useIngredientAction
} from './store/catalogActions';
import { loadStandardCoffeeShopStarterPack as loadStarterPackAction } from './store/starterPack';
import {
  addInventoryAsset as addInventoryAssetAction,
  getInventoryAssetMovements as getInventoryAssetMovementsAction,
  getInventoryAssets as getInventoryAssetsAction,
  recordAssetMovement as recordAssetMovementAction,
  updateInventoryAsset as updateInventoryAssetAction
} from './store/assetActions';
import {
  checkoutOrder as checkoutOrderAction,
  closeShift as closeShiftAction,
  getActiveShift as getActiveShiftAction,
  getAllActiveShiftsInOutlet as getAllActiveShiftsInOutletAction,
  getOrders as getOrdersAction,
  getShiftPaymentBreakdown as getShiftPaymentBreakdownAction,
  getShifts as getShiftsAction,
  openShift as openShiftAction
} from './store/posShiftActions';
import {
  clockIn as clockInAction,
  clockOut as clockOutAction,
  getAttendances as getAttendancesAction,
  getIncidents as getIncidentsAction,
  getTodayAttendance as getTodayAttendanceAction,
  reportIncident as reportIncidentAction,
  resolveIncident as resolveIncidentAction
} from './store/attendanceIncidentActions';
import {
  approvePayrollRun as approvePayrollRunAction,
  confirmShiftSchedule as confirmShiftScheduleAction,
  createShiftSchedule as createShiftScheduleAction,
  deleteShiftSchedule as deleteShiftScheduleAction,
  generatePayroll as generatePayrollAction,
  getMyShiftSchedules as getMyShiftSchedulesAction,
  getNotifications as getNotificationsAction,
  getPayrollRuns as getPayrollRunsAction,
  getSalaryPolicies as getSalaryPoliciesAction,
  getShiftSchedules as getShiftSchedulesAction,
  getUnreadNotificationsCount as getUnreadNotificationsCountAction,
  markAllNotificationsAsRead as markAllNotificationsAsReadAction,
  markNotificationAsRead as markNotificationAsReadAction,
  updateSalaryPolicy as updateSalaryPolicyAction
} from './store/payrollScheduleActions';
import {
  broadcastCFDState as broadcastCFDStateAction,
  createCFDDevice as createCFDDeviceAction,
  getActiveCashierDeviceToken as getActiveCashierDeviceTokenAction,
  getAuditLogs as getAuditLogsAction,
  getCFDDevices as getCFDDevicesAction,
  getCFDStateByToken as getCFDStateByTokenAction,
  logAudit as logAuditAction,
  pairCFDDevice as pairCFDDeviceAction,
  revokeCFDDevice as revokeCFDDeviceAction
} from './store/cfdAuditActions';

export class KhaeflowRepository {
  private readonly state: StoreState = {
    tenants: readStorage<Tenant[]>(STORAGE_KEYS.TENANTS, []),
    users: readStorage<User[]>(STORAGE_KEYS.USERS, []),
    outlets: readStorage<Outlet[]>(STORAGE_KEYS.OUTLETS, []),
    products: readStorage<Product[]>(STORAGE_KEYS.PRODUCTS, []),
    ingredients: readStorage<Ingredient[]>(STORAGE_KEYS.INGREDIENTS, []),
    orders: readStorage<Order[]>(STORAGE_KEYS.ORDERS, []),
    shifts: readStorage<CashShift[]>(STORAGE_KEYS.SHIFTS, []),
    shiftSchedules: readStorage<ShiftSchedule[]>(STORAGE_KEYS.SHIFT_SCHEDULES, []),
    shiftNotifications: readStorage<ShiftNotification[]>(STORAGE_KEYS.SHIFT_NOTIFICATIONS, []),
    attendances: readStorage<Attendance[]>(STORAGE_KEYS.ATTENDANCE, []),
    salaryPolicies: readStorage<SalaryPolicy[]>(STORAGE_KEYS.SALARY_POLICIES, []),
    payrollRuns: readStorage<PayrollRun[]>(STORAGE_KEYS.PAYROLL_RUNS, []),
    incidents: readStorage<LossIncident[]>(STORAGE_KEYS.INCIDENTS, []),
    movements: readStorage<StockMovement[]>(STORAGE_KEYS.MOVEMENTS, []),
    auditLogs: readStorage<AuditLog[]>(STORAGE_KEYS.AUDIT_LOGS, []),
    outboxQueue: readStorage<OutboxItem[]>(STORAGE_KEYS.OUTBOX, []),
    cfdDevices: readStorage<CustomerDisplayDevice[]>(STORAGE_KEYS.CFD_DEVICES, []),
    cfdStates: readStorage<Record<string, CFDState>>(STORAGE_KEYS.CFD_STATES, {}),
    inventoryAssets: readStorage<InventoryAsset[]>(STORAGE_KEYS.INVENTORY_ASSETS, []),
    inventoryAssetMovements: readStorage<InventoryAssetMovement[]>(
      STORAGE_KEYS.INVENTORY_ASSET_MOVEMENTS,
      []
    ),
    currentUserId: readStorage<string | null>(STORAGE_KEYS.CURRENT_USER_ID, null),
    currentOutletId: readStorage<string | null>(STORAGE_KEYS.CURRENT_OUTLET_ID, null),
    isSyncing: false,
    syncStatus: 'IDLE',
    lastSyncError: null,
    lastSyncedAt: null,
    pendingOutboxCount: 0,
    cfdChannel:
      typeof window !== 'undefined' && 'BroadcastChannel' in window
        ? new BroadcastChannel('khaeflow_cfd_sync')
        : null
  };

  private readonly listeners: Set<() => void> = new Set();
  private readonly ctx: StoreContext;

  constructor() {
    this.ctx = {
      state: this.state,
      notify: () => this.notify(),
      logAudit: (tenantId, action, category, performedBy, details) =>
        this.logAudit(tenantId, action, category, performedBy, details),
      enqueueOutboxItem: (item, autoSync) => enqueueOutboxItemAction(this.ctx, item, autoSync),
      rehydratePendingOutboxToLocalState: (tenantId) =>
        rehydratePendingOutboxToLocalStateAction(this.ctx, tenantId),
      refreshPendingOutboxCount: () => this.refreshPendingOutboxCount(),
      purgeNonTenantIndexedDBCache: (activeTenantId) =>
        purgeNonTenantIndexedDBCacheAction(activeTenantId),
      syncOutbox: () => this.syncOutbox(),
      syncWithCloud: (options) => this.syncWithCloud(options),
      getCurrentUser: () => this.getCurrentUser(),
      getCurrentTenant: () => this.getCurrentTenant(),
      getCurrentOutlet: () => this.getCurrentOutlet(),
      setCurrentOutlet: (outletId) => this.setCurrentOutlet(outletId),
      getOutlets: (tenantId) => this.getOutlets(tenantId),
      getUsers: (tenantId, outletId) => this.getUsers(tenantId, outletId),
      recordStockMovement: (data, enqueueOutbox) => this.recordStockMovement(data, enqueueOutbox)
    };

    const sanitized = sanitizeStoredUsers(this.state.users);
    this.state.users = sanitized.users;
    if (sanitized.migrated) {
      writeStorage(STORAGE_KEYS.USERS, this.state.users);
    }

    purgeStaleTestFixtures(this.state);

    const activeUser = this.getCurrentUser();
    if (activeUser) {
      rehydratePendingOutboxToLocalStateAction(this.ctx, activeUser.tenantId);
      this.state.pendingOutboxCount = this.state.outboxQueue.filter(
        (item) => item.tenantId === activeUser.tenantId && item.status !== 'SYNCED'
      ).length;
    }

    if (this.state.cfdChannel) {
      this.state.cfdChannel.onmessage = (event) => {
        if (event.data?.type === 'CFD_STATE_UPDATE') {
          const { token, state } = event.data as { token: string; state: CFDState };
          this.state.cfdStates[token] = state;
          writeStorage(STORAGE_KEYS.CFD_STATES, this.state.cfdStates);
          this.notify();
        }
      };
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (e.key === STORAGE_KEYS.CFD_STATES && e.newValue) {
          try {
            this.state.cfdStates = JSON.parse(e.newValue) as Record<string, CFDState>;
            this.notify();
          } catch {
            // Ignore corrupted cross-tab payload
          }
        }
        if (e.key === STORAGE_KEYS.CFD_DEVICES && e.newValue) {
          try {
            this.state.cfdDevices = JSON.parse(e.newValue) as CustomerDisplayDevice[];
            this.notify();
          } catch {
            // Ignore corrupted cross-tab payload
          }
        }
      });

      authApi.onSessionExpired(() => {
        this.clearExpiredSession();
      });

      window.addEventListener('online', () => {
        console.log('[KHAEFLOW] Terhubung ke internet. Menjalankan auto-sinkronisasi...');
        if (this.state.currentUserId) {
          this.syncWithCloud();
        }
      });

      setTimeout(() => {
        if (this.state.currentUserId && navigator.onLine !== false) {
          authApi
            .ensureAccessToken()
            .then((token) => {
              if (token && this.state.currentUserId) {
                return this.syncWithCloud({ minIntervalMs: 3000 });
              }
              return undefined;
            })
            .catch(() => {});
        }
      }, 500);
    }
  }

  public clearExpiredSession(): void {
    if (!this.state.currentUserId) return;
    authApi.clearToken();
    this.state.currentUserId = null;
    this.state.currentOutletId = null;
    writeStorage(STORAGE_KEYS.CURRENT_USER_ID, null);
    writeStorage(STORAGE_KEYS.CURRENT_OUTLET_ID, null);
    this.notify();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn());
  }

  public getSyncStatus() {
    return {
      isSyncing: this.state.isSyncing,
      status: this.state.syncStatus,
      lastError: this.state.lastSyncError,
      lastSyncedAt: this.state.lastSyncedAt,
      pendingCount: this.state.pendingOutboxCount
    };
  }

  public getOutboxItems(tenantId?: string): OutboxItem[] {
    return getOutboxItemsAction(this.ctx, tenantId);
  }
  public refreshPendingOutboxCount(): Promise<number> {
    return refreshPendingOutboxCountAction(this.ctx);
  }
  public syncOutbox(): Promise<{ success: boolean; syncedIds: string[]; error?: string }> {
    return syncOutboxAction(this.ctx);
  }
  public syncWithCloud(options?: { minIntervalMs?: number }): Promise<{ success: boolean; error?: string }> {
    return syncWithCloudAction(this.ctx, options);
  }

  public getCurrentUser(): User | null {
    return getCurrentUserAction(this.ctx);
  }
  public getCurrentTenant(): Tenant | null {
    return getCurrentTenantAction(this.ctx);
  }
  public getCurrentOutlet(): Outlet | null {
    return getCurrentOutletAction(this.ctx);
  }
  public setCurrentOutlet(outletId: string): void {
    setCurrentOutletAction(this.ctx, outletId);
  }
  public login(emailOrPhone: string, password: string) {
    return loginUser(this.ctx, emailOrPhone, password);
  }
  public provisionOfflinePin(pin: string, options?: { nowMs?: number }) {
    return provisionOfflinePinAction(this.ctx, pin, options);
  }
  public unlockCashierWithPin(pin: string, options?: { nowMs?: number }) {
    return unlockCashierWithPinAction(this.ctx, pin, options);
  }
  public getUnsyncedOutboxCount(): number {
    return getUnsyncedOutboxCountAction(this.ctx);
  }
  public updateOutletQris(outletId: string, qrisImageDataUrl: string | null): Promise<Outlet> {
    return updateOutletQrisAction(this.ctx, outletId, qrisImageDataUrl);
  }
  public logout(options?: { checkUnsyncedOnly?: boolean }) {
    return logoutUser(this.ctx, options);
  }
  public registerBusiness(params: Parameters<typeof registerBusinessAccount>[1]) {
    return registerBusinessAccount(this.ctx, params);
  }
  public updateOwnProfile(updates: Parameters<typeof updateOwnProfileAction>[1]) {
    return updateOwnProfileAction(this.ctx, updates);
  }
  public changeOwnPassword(params: Parameters<typeof changeOwnPasswordAction>[1]) {
    return changeOwnPasswordAction(this.ctx, params);
  }
  public checkoutSubscription(params: Parameters<typeof checkoutSubscriptionPlan>[1]) {
    return checkoutSubscriptionPlan(this.ctx, params);
  }
  public checkMidtransSubscriptionStatus(orderId: string) {
    return checkMidtransSubscriptionStatusAction(this.ctx, orderId);
  }

  public getOutlets(tenantId?: string): Outlet[] {
    return getOutletsAction(this.ctx, tenantId);
  }
  public addOutlet(name: string, address: string, phone: string): Outlet {
    return addOutletAction(this.ctx, name, address, phone);
  }
  public getReceiptSettings(outletId?: string): ReceiptSettings {
    return getReceiptSettingsAction(this.ctx, outletId);
  }
  public updateOutletLogo(outletId: string, logoImageDataUrl: string | null): Promise<Outlet> {
    return updateOutletLogoAction(this.ctx, outletId, logoImageDataUrl);
  }
  public saveReceiptSettings(outletId: string, settings: ReceiptSettings): Promise<Outlet> {
    return saveReceiptSettingsAction(this.ctx, outletId, settings);
  }
  public getUsers(tenantId?: string, outletId?: string): User[] {
    return getUsersAction(this.ctx, tenantId, outletId);
  }
  public fetchEmployeesFromServer(outletId?: string): Promise<User[]> {
    return fetchEmployeesFromServerAction(this.ctx, outletId);
  }
  public addEmployee(params: Parameters<typeof addEmployeeAction>[1]): Promise<User> {
    return addEmployeeAction(this.ctx, params);
  }
  public updateEmployee(
    id: string,
    updates: Parameters<typeof updateEmployeeAction>[2]
  ): Promise<User> {
    return updateEmployeeAction(this.ctx, id, updates);
  }

  public getProducts(outletId?: string): Product[] {
    return getProductsAction(this.ctx, outletId);
  }
  public addProduct(product: Omit<Product, 'id' | 'tenantId' | 'createdAt'>): Product {
    return addProductAction(this.ctx, product);
  }
  public updateProduct(id: string, updates: Partial<Product>): void {
    updateProductAction(this.ctx, id, updates);
  }
  public deleteProduct(id: string): void {
    deleteProductAction(this.ctx, id);
  }
  public getIngredients(outletId?: string): Ingredient[] {
    return getIngredientsAction(this.ctx, outletId);
  }
  public addIngredient(data: Omit<Ingredient, 'id' | 'tenantId'>): Ingredient {
    return addIngredientAction(this.ctx, data);
  }
  public restockIngredient(
    ingredientId: string,
    amount: number,
    supplier?: string,
    notes?: string,
    newCostPerUnit?: number,
    movementType: 'RESTOCK' | 'PURCHASE' = 'PURCHASE'
  ): void {
    restockIngredientAction(this.ctx, ingredientId, amount, supplier, notes, newCostPerUnit, movementType);
  }
  public useIngredient(
    ingredientId: string,
    amount: number,
    type: 'USAGE' | 'WASTE' = 'USAGE',
    reason: string
  ): void {
    useIngredientAction(this.ctx, ingredientId, amount, type, reason);
  }
  public updateIngredient(
    ingredientId: string,
    updates: Partial<
      Pick<
        Ingredient,
        | 'name'
        | 'category'
        | 'unit'
        | 'costPerUnit'
        | 'minimumStock'
        | 'supplierName'
        | 'ingredientType'
        | 'prepYieldQty'
        | 'prepRecipe'
      >
    >
  ): Ingredient {
    return updateIngredientAction(this.ctx, ingredientId, updates);
  }
  public producePrepIngredient(
    ingredientId: string,
    payload: {
      batchMultiplier: number;
      actualYieldQty: number;
      notes?: string;
      idempotencyKey: string;
    }
  ): ReturnType<typeof producePrepIngredientAction> {
    return producePrepIngredientAction(this.ctx, ingredientId, payload);
  }
  public deleteIngredient(ingredientId: string): Promise<void> {
    return deleteIngredientAction(this.ctx, ingredientId);
  }
  public adjustStock(ingredientId: string, actualStock: number, reason: string): void {
    adjustStockAction(this.ctx, ingredientId, actualStock, reason);
  }
  public recordStockMovement(
    data: {
      ingredientId: string;
      ingredientName: string;
      outletId?: string;
      type: 'RESTOCK' | 'PURCHASE' | 'USAGE' | 'POS_SALE' | 'ADJUSTMENT' | 'WASTE' | 'INCIDENT';
      quantityDelta: number;
      unit: Ingredient['unit'];
      reason: string;
    },
    enqueueOutbox: boolean = false
  ): void {
    recordStockMovementAction(this.ctx, data, enqueueOutbox);
  }
  public getStockMovements(): StockMovement[] {
    return getStockMovementsAction(this.ctx);
  }
  public loadStandardCoffeeShopStarterPack(): void {
    loadStarterPackAction(this.ctx);
  }

  public getInventoryAssets(outletId?: string): InventoryAsset[] {
    return getInventoryAssetsAction(this.ctx, outletId);
  }
  public getInventoryAssetMovements(outletId?: string): InventoryAssetMovement[] {
    return getInventoryAssetMovementsAction(this.ctx, outletId);
  }
  public addInventoryAsset(data: {
    outletId?: string;
    assetCode?: string;
    name: string;
    category: AssetCategory;
    unit: string;
    quantity: number;
    condition?: AssetCondition;
    unitValue: number;
    location?: string;
    notes?: string;
  }): InventoryAsset {
    return addInventoryAssetAction(this.ctx, data);
  }
  public updateInventoryAsset(
    assetId: string,
    updates: Parameters<typeof updateInventoryAssetAction>[2]
  ): InventoryAsset {
    return updateInventoryAssetAction(this.ctx, assetId, updates);
  }
  public recordAssetMovement(params: {
    assetId: string;
    type: AssetMovementType;
    quantity: number;
    conditionAfter?: AssetCondition;
    reason: string;
  }): InventoryAssetMovement {
    return recordAssetMovementAction(this.ctx, params);
  }

  public getActiveShift(): CashShift | null {
    return getActiveShiftAction(this.ctx);
  }
  public getAllActiveShiftsInOutlet(): CashShift[] {
    return getAllActiveShiftsInOutletAction(this.ctx);
  }
  public getShifts(): CashShift[] {
    return getShiftsAction(this.ctx);
  }
  public openShift(
    openingCash: number,
    targetEmployeeId?: string,
    targetEmployeeName?: string,
    assignedWage?: number,
    scheduleId?: string
  ): CashShift {
    return openShiftAction(
      this.ctx,
      openingCash,
      targetEmployeeId,
      targetEmployeeName,
      assignedWage,
      scheduleId
    );
  }
  public getShiftPaymentBreakdown(shiftId: string): ShiftPaymentMethodBreakdown {
    return getShiftPaymentBreakdownAction(this.ctx, shiftId);
  }
  public closeShift(
    actualCash: number,
    closingNotes?: string,
    options?: { nonCashVerified?: boolean }
  ): CashShift {
    return closeShiftAction(this.ctx, actualCash, closingNotes, options);
  }
  public checkoutOrder(
    orderData: Omit<Order, 'id' | 'tenantId' | 'orderNumber' | 'createdAt'>
  ): Order {
    return checkoutOrderAction(this.ctx, orderData);
  }
  public getOrders(): Order[] {
    return getOrdersAction(this.ctx);
  }

  public getTodayAttendance(employeeId?: string): Attendance | null {
    return getTodayAttendanceAction(this.ctx, employeeId);
  }
  public getAttendances(): Attendance[] {
    return getAttendancesAction(this.ctx);
  }
  public clockIn(notes?: string): Attendance {
    return clockInAction(this.ctx, notes);
  }
  public clockOut(): Attendance {
    return clockOutAction(this.ctx);
  }
  public getIncidents(): LossIncident[] {
    return getIncidentsAction(this.ctx);
  }
  public reportIncident(data: Parameters<typeof reportIncidentAction>[1]): LossIncident {
    return reportIncidentAction(this.ctx, data);
  }
  public resolveIncident(
    incidentId: string,
    decision: 'BUSINESS_LOSS' | 'SHARED_RESPONSIBILITY' | 'INDIVIDUAL_RESPONSIBILITY',
    percentage: number,
    notes: string
  ): void {
    resolveIncidentAction(this.ctx, incidentId, decision, percentage, notes);
  }

  public getSalaryPolicies(): SalaryPolicy[] {
    return getSalaryPoliciesAction(this.ctx);
  }
  public updateSalaryPolicy(employeeId: string, updates: Partial<SalaryPolicy>): SalaryPolicy {
    return updateSalaryPolicyAction(this.ctx, employeeId, updates);
  }
  public getShiftSchedules(outletId?: string, date?: string): ShiftSchedule[] {
    return getShiftSchedulesAction(this.ctx, outletId, date);
  }
  public getMyShiftSchedules(employeeId?: string): ShiftSchedule[] {
    return getMyShiftSchedulesAction(this.ctx, employeeId);
  }
  public createShiftSchedule(
    params: Parameters<typeof createShiftScheduleAction>[1]
  ): ShiftSchedule {
    return createShiftScheduleAction(this.ctx, params);
  }
  public getNotifications(employeeId?: string): ShiftNotification[] {
    return getNotificationsAction(this.ctx, employeeId);
  }
  public getUnreadNotificationsCount(employeeId?: string): number {
    return getUnreadNotificationsCountAction(this.ctx, employeeId);
  }
  public markNotificationAsRead(id: string): void {
    markNotificationAsReadAction(this.ctx, id);
  }
  public markAllNotificationsAsRead(employeeId?: string): void {
    markAllNotificationsAsReadAction(this.ctx, employeeId);
  }
  public confirmShiftSchedule(id: string): void {
    confirmShiftScheduleAction(this.ctx, id);
  }
  public deleteShiftSchedule(id: string): void {
    deleteShiftScheduleAction(this.ctx, id);
  }
  public getPayrollRuns(): PayrollRun[] {
    return getPayrollRunsAction(this.ctx);
  }
  public generatePayroll(periodStart: string, periodEnd: string): PayrollRun[] {
    return generatePayrollAction(this.ctx, periodStart, periodEnd);
  }
  public approvePayrollRun(runId: string): void {
    approvePayrollRunAction(this.ctx, runId);
  }

  public logAudit(
    tenantId: string,
    action: string,
    category: AuditLog['category'],
    performedBy: string,
    details: string
  ): void {
    logAuditAction(this.ctx, tenantId, action, category, performedBy, details);
  }
  public getAuditLogs(): AuditLog[] {
    return getAuditLogsAction(this.ctx);
  }

  public getAllTenants(): Tenant[] {
    return getAllTenantsAction(this.ctx);
  }
  public removeTenantLocalCache(tenantId: string): void {
    removeTenantLocalCacheAction(this.ctx, tenantId);
  }
  public switchTenant(tenantId: string): void {
    switchTenantAction(this.ctx, tenantId);
  }

  public getCFDDevices(outletId?: string): CustomerDisplayDevice[] {
    return getCFDDevicesAction(this.ctx, outletId);
  }
  public createCFDDevice(name: string, targetOutletId?: string): CustomerDisplayDevice {
    return createCFDDeviceAction(this.ctx, name, targetOutletId);
  }
  public revokeCFDDevice(deviceId: string): void {
    revokeCFDDeviceAction(this.ctx, deviceId);
  }
  public pairCFDDevice(pairingCode: string) {
    return pairCFDDeviceAction(this.ctx, pairingCode);
  }
  public getCFDStateByToken(token: string) {
    return getCFDStateByTokenAction(this.ctx, token);
  }
  public broadcastCFDState(displayToken: string, updates: Partial<CFDState>): void {
    broadcastCFDStateAction(this.ctx, displayToken, updates);
  }
  public getActiveCashierDeviceToken(outletId: string): string {
    return getActiveCashierDeviceTokenAction(this.ctx, outletId);
  }
}

export const repo = new KhaeflowRepository();
export { KhaeflowRepository as KopireaRepository };
