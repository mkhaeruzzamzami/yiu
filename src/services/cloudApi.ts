import { authApi } from './authApi';
import type {
  Product,
  Ingredient,
  PrepRecipeItem,
  Order,
  OutboxItem,
  CashShift,
  StockMovement,
  Attendance,
  LossIncident,
  SalaryPolicy,
  PayrollRun,
  ShiftSchedule,
  ShiftNotification,
  AuditLog,
  User,
  Outlet,
  InventoryAsset,
  InventoryAssetMovement
} from '../types';

export interface PullStateResponse {
  success: boolean;
  source?: 'POSTGRESQL' | 'LOCAL_MEMORY';
  products?: Product[];
  ingredients?: Ingredient[];
  orders?: Order[];
  movements?: StockMovement[];
  shifts?: CashShift[];
  attendances?: Attendance[];
  incidents?: LossIncident[];
  salaryPolicies?: SalaryPolicy[];
  payrollRuns?: PayrollRun[];
  shiftSchedules?: ShiftSchedule[];
  shiftNotifications?: ShiftNotification[];
  auditLogs?: AuditLog[];
  users?: User[];
  outlets?: Outlet[];
  inventoryAssets?: InventoryAsset[];
  inventoryAssetMovements?: InventoryAssetMovement[];
  serverTime?: string;
  error?: string;
}

export class CloudApiClient {
  private getHeaders(): HeadersInit {
    return { 'Content-Type': 'application/json' };
  }

  // 1. Pull complete tenant business state from cloud PostgreSQL
  public async pullCloudState(outletId?: string): Promise<PullStateResponse> {
    try {
      const q = outletId ? `?outletId=${encodeURIComponent(outletId)}` : '';
      const res = await authApi.authenticatedFetch(`/api/sync/pull${q}`, {
        method: 'GET',
        headers: this.getHeaders()
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return { success: false, error: data.error || `HTTP ${res.status}` };
      }
      return await res.json();
    } catch (err: any) {
      return { success: false, error: err.message || 'Jaringan offline' };
    }
  }

  // 2. Push offline / batched orders via /api/sync with idempotency
  public async pushSyncOutbox(
    items: OutboxItem[]
  ): Promise<{ success: boolean; syncedIds?: string[]; failedItemId?: string; error?: string }> {
    try {
      const sanitizedItems = items.map((item) => {
        const { errorMessage: _ignoredErr, ...restEnvelope } = item as OutboxItem & {
          errorMessage?: string;
        };
        if (item.type === 'ORDER' && item.payload && typeof item.payload === 'object') {
          const orderPayload = item.payload as Order;
          const sanitizedOrderItems = Array.isArray(orderPayload.items)
            ? orderPayload.items.map((it) => ({
                ...it,
                unitPrice: it.unitPrice ?? it.basePrice,
                basePrice: it.basePrice ?? it.unitPrice ?? 0,
                selectedModifiers: Array.isArray(it.selectedModifiers)
                  ? it.selectedModifiers.map((m) => ({
                      id: m.id,
                      name: m.name,
                      price: m.price
                    }))
                  : []
              }))
            : [];
          return {
            ...restEnvelope,
            payload: {
              ...orderPayload,
              items: sanitizedOrderItems
            }
          };
        }
        return restEnvelope;
      });

      const res = await authApi.authenticatedFetch('/api/sync', {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({ items: sanitizedItems })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          syncedIds: Array.isArray(data.syncedIds) ? data.syncedIds : [],
          failedItemId: data.failedItemId || data.rejectedItemId,
          error: data.error || `HTTP ${res.status}`
        };
      }
      return data;
    } catch (err: any) {
      return { success: false, syncedIds: [], error: err.message || 'Jaringan offline' };
    }
  }

  // 3. Products Cloud CRUD
  public async createProduct(productData: any): Promise<{ success: boolean; product?: Product; error?: string }> {
    try {
      const res = await authApi.authenticatedFetch('/api/products', {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(productData)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error || `HTTP ${res.status}` };
      return data;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  public async updateProduct(id: string, updates: any): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await authApi.authenticatedFetch(`/api/products/${encodeURIComponent(id)}/update`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(updates)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error || `HTTP ${res.status}` };
      return data;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  public async deleteProduct(id: string): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await authApi.authenticatedFetch(`/api/products/${encodeURIComponent(id)}/delete`, {
        method: 'POST',
        headers: this.getHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error || `HTTP ${res.status}` };
      return data;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  // 4. Ingredients & Stock Cloud Operations
  public async createIngredient(
    data: Partial<Ingredient> & {
      outletId: string;
      name: string;
      ingredientType?: 'raw' | 'prep';
      prepYieldQty?: number | null;
      prepRecipe?: PrepRecipeItem[] | null;
    }
  ): Promise<{ success: boolean; ingredient?: Ingredient; error?: string }> {
    try {
      const res = await authApi.authenticatedFetch('/api/ingredients', {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({
          outletId: data.outletId,
          name: data.name,
          category: data.category,
          unit: data.unit,
          costPerUnit: data.costPerUnit,
          currentStock: data.currentStock,
          minimumStock: data.minimumStock,
          supplierName: data.supplierName,
          ...(data.ingredientType !== undefined ? { ingredientType: data.ingredientType } : {}),
          ...(data.prepYieldQty !== undefined ? { prepYieldQty: data.prepYieldQty } : {}),
          ...(data.prepRecipe !== undefined ? { prepRecipe: data.prepRecipe } : {})
        })
      });
      const dataRes = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: dataRes.error || `HTTP ${res.status}` };
      return dataRes;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  public async restockIngredient(
    id: string,
    amount: number,
    supplier?: string,
    notes?: string,
    newCostPerUnit?: number
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await authApi.authenticatedFetch(`/api/ingredients/${encodeURIComponent(id)}/restock`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({ amount, supplier, notes, newCostPerUnit })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error || `HTTP ${res.status}` };
      return data;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  public async updateIngredient(
    id: string,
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
  ): Promise<{ success: boolean; ingredient?: Ingredient; message?: string; error?: string }> {
    try {
      const payload: Record<string, unknown> = {};
      if (updates.name !== undefined) payload.name = updates.name;
      if (updates.category !== undefined) payload.category = updates.category;
      if (updates.unit !== undefined) payload.unit = updates.unit;
      if (updates.costPerUnit !== undefined) payload.costPerUnit = updates.costPerUnit;
      if (updates.minimumStock !== undefined) payload.minimumStock = updates.minimumStock;
      if (updates.supplierName !== undefined) payload.supplierName = updates.supplierName;
      if (updates.ingredientType !== undefined) payload.ingredientType = updates.ingredientType;
      if (updates.prepYieldQty !== undefined) payload.prepYieldQty = updates.prepYieldQty;
      if (updates.prepRecipe !== undefined) payload.prepRecipe = updates.prepRecipe;

      const res = await authApi.authenticatedFetch(`/api/ingredients/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: this.getHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error || `HTTP ${res.status}` };
      return data;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  public async producePrepIngredient(
    id: string,
    payload: {
      batchMultiplier: number;
      actualYieldQty: number;
      notes?: string;
      idempotencyKey: string;
    }
  ): Promise<{
    success: boolean;
    duplicate?: boolean;
    message?: string;
    ingredient?: Ingredient;
    currentStock?: number;
    costPerUnit?: number;
    batchCost?: number;
    referenceId?: string;
    error?: string;
  }> {
    try {
      const res = await authApi.authenticatedFetch(`/api/ingredients/${encodeURIComponent(id)}/produce`, {
        method: 'POST',
        headers: {
          ...this.getHeaders(),
          'x-idempotency-key': payload.idempotencyKey
        },
        body: JSON.stringify({
          batchMultiplier: payload.batchMultiplier,
          actualYieldQty: payload.actualYieldQty,
          ...(payload.notes !== undefined && payload.notes.trim() ? { notes: payload.notes.trim() } : {}),
          idempotencyKey: payload.idempotencyKey
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error || `HTTP ${res.status}` };
      return data;
    } catch (err: any) {
      return { success: false, error: err.message || 'Gagal terhubung ke server.' };
    }
  }

  public async adjustStock(id: string, actualStock: number, reason: string): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await authApi.authenticatedFetch(`/api/ingredients/${encodeURIComponent(id)}/adjust`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({ actualStock, reason })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error || `HTTP ${res.status}` };
      return data;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  public async deleteIngredient(id: string): Promise<{ success: boolean; message?: string; error?: string }> {
    try {
      const res = await authApi.authenticatedFetch(`/api/ingredients/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: this.getHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error || `HTTP ${res.status}` };
      return data;
    } catch (err: any) {
      return { success: false, error: err.message || 'Gagal menghubungi server.' };
    }
  }

  // 5. Shift Cloud Operations
  public async openShift(outletId: string, openingCash: number): Promise<{ success: boolean; shift?: CashShift; error?: string }> {
    try {
      const res = await authApi.authenticatedFetch('/api/shifts/open', {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({ outletId, openingCash })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error || `HTTP ${res.status}` };
      return data;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  public async closeShift(shiftId: string, actualCash: number, closingNotes?: string): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await authApi.authenticatedFetch('/api/shifts/close', {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({ shiftId, actualCash, closingNotes })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error || `HTTP ${res.status}` };
      return data;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }
}

export const cloudApi = new CloudApiClient();
