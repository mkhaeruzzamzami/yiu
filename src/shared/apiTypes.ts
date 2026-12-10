import { z } from 'zod';
import {
  ingredientAdjustSchema,
  ingredientCreateSchema,
  ingredientRestockSchema,
  ingredientUpdateSchema,
  productCreateSchema,
  productUpdateSchema,
  purchaseCancelSchema,
  purchaseCorrectionSchema,
  purchaseCreateSchema,
  purchasePaymentCreateSchema,
  purchaseReceiveSchema,
  saleCorrectionSchema,
  saleRefundCompleteSchema,
  saleRefundSchema,
  saleVoidSchema,
  shiftCloseSchema,
  shiftOpenSchema,
  subscriptionCheckoutRequestSchema,
  superAdminResetDatabaseSchema,
  syncBatchRequestSchema,
  syncOrderPayloadSchema,
  syncOutboxItemEnvelopeSchema
} from '../server/validation/schemas';

// Shared Request DTOs derived directly from strict Zod validation schemas
export type ProductCreateDto = z.infer<typeof productCreateSchema>;
export type ProductUpdateDto = z.infer<typeof productUpdateSchema>;

export type IngredientCreateDto = z.infer<typeof ingredientCreateSchema>;
export type IngredientRestockDto = z.infer<typeof ingredientRestockSchema>;
export type IngredientAdjustDto = z.infer<typeof ingredientAdjustSchema>;
export type IngredientUpdateDto = z.infer<typeof ingredientUpdateSchema>;

export type ShiftOpenDto = z.infer<typeof shiftOpenSchema>;
export type ShiftCloseDto = z.infer<typeof shiftCloseSchema>;

export type SaleCorrectionDto = z.infer<typeof saleCorrectionSchema>;
export type SaleVoidDto = z.infer<typeof saleVoidSchema>;
export type SaleRefundDto = z.infer<typeof saleRefundSchema>;
export type SaleRefundCompleteDto = z.infer<typeof saleRefundCompleteSchema>;

export type PurchaseCreateDto = z.infer<typeof purchaseCreateSchema>;
export type PurchaseReceiveDto = z.infer<typeof purchaseReceiveSchema>;
export type PurchasePaymentCreateDto = z.infer<typeof purchasePaymentCreateSchema>;
export type PurchaseCorrectionDto = z.infer<typeof purchaseCorrectionSchema>;
export type PurchaseCancelDto = z.infer<typeof purchaseCancelSchema>;

export type SyncOrderPayloadDto = z.infer<typeof syncOrderPayloadSchema>;
export type SyncOutboxItemDto = z.infer<typeof syncOutboxItemEnvelopeSchema>;
export type SyncBatchRequestDto = z.infer<typeof syncBatchRequestSchema>;

export type SuperAdminResetDatabaseDto = z.infer<typeof superAdminResetDatabaseSchema>;
export type SubscriptionCheckoutRequestDto = z.infer<typeof subscriptionCheckoutRequestSchema>;

// Shared API Response Envelopes
export interface ApiErrorResponse {
  success?: false;
  error: string;
  code?: string;
  requestId?: string;
}

export interface ApiSuccessResponse<T = unknown> {
  success: true;
  data?: T;
  message?: string;
}

export interface SyncBatchResponse {
  success: boolean;
  syncedCount?: number;
  syncedIds: string[];
  failedItemId?: string;
  rejectedItemId?: string;
  error?: string;
  code?: string;
  serverTime?: string;
}
