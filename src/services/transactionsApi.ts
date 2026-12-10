import { authApi } from './authApi';
import type {
  Order,
  OrderItem,
  PaymentMethod,
  Purchase,
  PurchasePayment,
  PurchasePaymentStatus,
  PurchaseReceivingStatus,
  SalePaymentRecord,
  SaleTransactionStatus,
  SalesRefund,
  TransactionAuditActivityType,
  TransactionAuditTrail,
  UnitType
} from '../types';

export interface PaginationMeta {
  page: number;
  limit: number;
  totalCount: number;
  totalPages: number;
}

export interface SalesListSummary {
  totalTransactions: number;
  activeTransactions: number;
  voidedTransactions: number;
  netRevenue: number;
  totalRefunded: number;
}

export interface SalesListResponse {
  success: boolean;
  sales: Order[];
  pagination: PaginationMeta;
  summary: SalesListSummary;
  cashiers: { id: string; name: string }[];
}

export interface SaleDetailResponse {
  success: boolean;
  sale: Order;
  payments: SalePaymentRecord[];
  refunds: SalesRefund[];
  stockMovements: {
    id: string;
    ingredientId: string;
    ingredientName: string;
    type: string;
    quantityChange: number;
    reason: string;
    performedBy: string;
    timestamp: string;
  }[];
  auditTrails: TransactionAuditTrail[];
}

export interface PurchasesListSummary {
  totalTransactions: number;
  totalSpend: number;
  totalPaid: number;
  totalRemainingDebt: number;
  pendingReceivingCount: number;
}

export interface PurchasesListResponse {
  success: boolean;
  purchases: Purchase[];
  pagination: PaginationMeta;
  summary: PurchasesListSummary;
}

export interface PurchaseDetailResponse {
  success: boolean;
  purchase: Purchase;
  stockMovements: {
    id: string;
    ingredientId: string;
    ingredientName: string;
    type: string;
    quantityChange: number;
    reason: string;
    performedBy: string;
    timestamp: string;
  }[];
  auditTrails: TransactionAuditTrail[];
}

export interface UnifiedPaymentEntry {
  id: string;
  direction: 'INFLOW' | 'OUTFLOW';
  transactionType: 'SALE' | 'PURCHASE';
  transactionId: string;
  transactionNumber: string;
  outletId: string;
  outletName: string;
  counterparty: string;
  amount: number;
  method: string;
  status: string;
  reference?: string;
  recordedBy?: string;
  paymentDate: string;
}

export interface UnifiedPaymentsResponse {
  success: boolean;
  payments: UnifiedPaymentEntry[];
  pagination: PaginationMeta;
}

export interface AuditTrailsResponse {
  success: boolean;
  auditTrails: TransactionAuditTrail[];
  pagination: PaginationMeta;
}

function generateIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined)
  };

  const res = await authApi.authenticatedFetch(path, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      res.status === 401
        ? data.error || 'Sesi kedaluwarsa. Silakan login kembali.'
        : data.error || data.message || `Permintaan gagal (${res.status})`
    );
  }
  return data as T;
}

function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      qs.set(k, String(v));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export const transactionsApi = {
  // ---- SALES HISTORY ----
  async getSales(params: {
    search?: string;
    startDate?: string;
    endDate?: string;
    outletId?: string;
    cashierId?: string;
    paymentMethod?: string;
    status?: SaleTransactionStatus | 'ALL' | '';
    page?: number;
    limit?: number;
  }): Promise<SalesListResponse> {
    return apiRequest<SalesListResponse>(`/api/transactions/sales${buildQuery(params)}`);
  },

  async getSaleDetail(id: string): Promise<SaleDetailResponse> {
    return apiRequest<SaleDetailResponse>(`/api/transactions/sales/${encodeURIComponent(id)}`);
  },

  async correctSale(
    id: string,
    payload: {
      ownerPassword: string;
      reason: string;
      expectedVersion: number;
      items: Pick<OrderItem, 'productId' | 'productName' | 'quantity' | 'unitPrice' | 'itemHPP' | 'notes'>[];
      discountAmount: number;
      paymentMethod: PaymentMethod;
      customerName?: string;
      tableNumber?: string;
      idempotencyKey?: string;
    }
  ): Promise<{ success: boolean; message: string; sale: Order; paymentDelta: number }> {
    return apiRequest(`/api/transactions/sales/${encodeURIComponent(id)}/correct`, {
      method: 'PATCH',
      body: JSON.stringify({
        ...payload,
        idempotencyKey: payload.idempotencyKey || generateIdempotencyKey('sale_correct')
      })
    });
  },

  async voidSale(
    id: string,
    payload: {
      ownerPassword: string;
      reason: string;
      expectedVersion: number;
      restockIngredients: boolean;
      idempotencyKey?: string;
    }
  ): Promise<{ success: boolean; message: string; sale: Order }> {
    return apiRequest(`/api/transactions/sales/${encodeURIComponent(id)}/void`, {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        idempotencyKey: payload.idempotencyKey || generateIdempotencyKey('sale_void')
      })
    });
  },

  async refundSale(
    id: string,
    payload: {
      ownerPassword: string;
      reason: string;
      amount: number;
      method: PaymentMethod;
      markCompleted: boolean;
      restockItems: boolean;
      returnedItems?: { productId: string; quantity: number }[];
      expectedVersion: number;
      idempotencyKey?: string;
    }
  ): Promise<{ success: boolean; message: string; sale: Order; refund: SalesRefund }> {
    return apiRequest(`/api/transactions/sales/${encodeURIComponent(id)}/refund`, {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        idempotencyKey: payload.idempotencyKey || generateIdempotencyKey('sale_refund')
      })
    });
  },

  async completeSaleRefund(
    saleId: string,
    refundId: string,
    payload: { ownerPassword: string; reason?: string }
  ): Promise<{ success: boolean; message: string; sale: Order; refund: SalesRefund }> {
    return apiRequest(
      `/api/transactions/sales/${encodeURIComponent(saleId)}/refunds/${encodeURIComponent(refundId)}/complete`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    );
  },

  // ---- PURCHASE HISTORY ----
  async getPurchases(params: {
    search?: string;
    startDate?: string;
    endDate?: string;
    outletId?: string;
    paymentStatus?: PurchasePaymentStatus | 'ALL' | '';
    receivingStatus?: PurchaseReceivingStatus | 'ALL' | '';
    page?: number;
    limit?: number;
  }): Promise<PurchasesListResponse> {
    return apiRequest<PurchasesListResponse>(`/api/transactions/purchases${buildQuery(params)}`);
  },

  async createPurchase(payload: {
    outletId: string;
    supplierName: string;
    supplierInvoiceNumber?: string;
    purchaseDate?: string;
    items: {
      ingredientId: string;
      quantity: number;
      unit: UnitType;
      unitPrice: number;
      discountAmount?: number;
      taxAmount?: number;
    }[];
    discountAmount?: number;
    taxAmount?: number;
    initialPaidAmount?: number;
    paymentMethod?: PaymentMethod;
    notes?: string;
    idempotencyKey?: string;
  }): Promise<{ success: boolean; message: string; purchase: Purchase }> {
    return apiRequest('/api/transactions/purchases', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        idempotencyKey: payload.idempotencyKey || generateIdempotencyKey('purchase_create')
      })
    });
  },

  async getPurchaseDetail(id: string): Promise<PurchaseDetailResponse> {
    return apiRequest<PurchaseDetailResponse>(`/api/transactions/purchases/${encodeURIComponent(id)}`);
  },

  async receivePurchase(
    id: string,
    payload: {
      items: { purchaseItemId: string; receivedQuantity: number }[];
      notes?: string;
      idempotencyKey?: string;
    }
  ): Promise<{ success: boolean; message: string; purchase: Purchase }> {
    return apiRequest(`/api/transactions/purchases/${encodeURIComponent(id)}/receive`, {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        idempotencyKey: payload.idempotencyKey || generateIdempotencyKey('purchase_receive')
      })
    });
  },

  async recordPurchasePayment(
    id: string,
    payload: {
      amount: number;
      paymentMethod: PaymentMethod;
      paymentDate?: string;
      reference?: string;
      notes?: string;
      idempotencyKey?: string;
    }
  ): Promise<{ success: boolean; message: string; purchase: Purchase; payment: PurchasePayment }> {
    return apiRequest(`/api/transactions/purchases/${encodeURIComponent(id)}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        idempotencyKey: payload.idempotencyKey || generateIdempotencyKey('purchase_pay')
      })
    });
  },

  async correctPurchase(
    id: string,
    payload: {
      ownerPassword: string;
      reason: string;
      expectedVersion: number;
      supplierName: string;
      supplierInvoiceNumber?: string;
      discountAmount: number;
      taxAmount: number;
      notes?: string;
      items: {
        id?: string;
        ingredientId: string;
        quantity: number;
        unit: UnitType;
        unitPrice: number;
        discountAmount?: number;
        taxAmount?: number;
      }[];
      idempotencyKey?: string;
    }
  ): Promise<{ success: boolean; message: string; purchase: Purchase }> {
    return apiRequest(`/api/transactions/purchases/${encodeURIComponent(id)}/correct`, {
      method: 'PATCH',
      body: JSON.stringify({
        ...payload,
        idempotencyKey: payload.idempotencyKey || generateIdempotencyKey('purchase_correct')
      })
    });
  },

  async cancelPurchase(
    id: string,
    payload: {
      ownerPassword: string;
      reason: string;
      mode: 'CANCEL' | 'RETURN';
      expectedVersion: number;
      idempotencyKey?: string;
    }
  ): Promise<{ success: boolean; message: string; purchase: Purchase }> {
    return apiRequest(`/api/transactions/purchases/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        idempotencyKey: payload.idempotencyKey || generateIdempotencyKey('purchase_cancel')
      })
    });
  },

  // ---- UNIFIED PAYMENTS ----
  async getPayments(params: {
    type?: 'ALL' | 'SALE' | 'PURCHASE';
    outletId?: string;
    method?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
  }): Promise<UnifiedPaymentsResponse> {
    return apiRequest<UnifiedPaymentsResponse>(`/api/transactions/payments${buildQuery(params)}`);
  },

  // ---- IMMUTABLE AUDIT TRAILS (OWNER ONLY) ----
  async getAuditTrails(params: {
    transactionType?: 'ALL' | 'SALE' | 'PURCHASE';
    activityType?: TransactionAuditActivityType | 'ALL' | '';
    outletId?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<AuditTrailsResponse> {
    return apiRequest<AuditTrailsResponse>(`/api/transactions/audit-trails${buildQuery(params)}`);
  }
};
