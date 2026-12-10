import Dexie, { type Table } from 'dexie';
import type { Order, CashShift, OutboxItem, Product, Ingredient } from '../types';

export interface OfflinePinCredential {
  id: string; // `${tenantId}:${userId}:${deviceId}`
  tenantId: string;
  userId: string;
  deviceId: string;
  saltHex: string;
  derivedHashHex: string;
  iterations: number;
  provisionedAt: number;
  expiresAt: number;
  failedAttempts: number;
}

export class KhaeflowOfflineDB extends Dexie {
  outbox!: Table<OutboxItem, string>;
  cachedProducts!: Table<Product, string>;
  cachedIngredients!: Table<Ingredient, string>;
  offlineOrders!: Table<Order, string>;
  activeLocalShift!: Table<CashShift, string>;
  offlinePinCredentials!: Table<OfflinePinCredential, string>;

  constructor() {
    super('KhaeflowPOS_DB');
    this.version(1).stores({
      outbox: 'id, tenantId, type, status, createdAt',
      cachedProducts: 'id, tenantId, outletId, category',
      cachedIngredients: 'id, tenantId, outletId',
      offlineOrders: 'id, tenantId, outletId, shiftId, createdAt',
      activeLocalShift: 'id, tenantId, outletId, employeeId, status'
    });
    this.version(2).stores({
      outbox: 'id, tenantId, type, status, createdAt',
      cachedProducts: 'id, tenantId, outletId, category',
      cachedIngredients: 'id, tenantId, outletId',
      offlineOrders: 'id, tenantId, outletId, shiftId, createdAt',
      activeLocalShift: 'id, tenantId, outletId, employeeId, status',
      offlinePinCredentials: 'id, tenantId, userId, deviceId, expiresAt'
    });
  }
}

export const offlineDB = new KhaeflowOfflineDB();
