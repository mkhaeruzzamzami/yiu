import { z } from 'zod';

// ============================================================================
// 0. EMAIL & INDONESIAN PHONE NORMALIZATION / VALIDATION HELPERS
// ============================================================================

/**
 * Normalizes email input by trimming whitespace and converting to lowercase.
 */
export function normalizeEmail(rawEmail: unknown): string {
  if (typeof rawEmail !== 'string') return '';
  return rawEmail.trim().toLowerCase();
}

/**
 * Normalizes an Indonesian phone number:
 * - Removes whitespace, hyphens (-), and plus signs (+)
 * - Converts leading '08...' into '628...' consistently
 */
export function normalizeIndonesianPhone(rawPhone: unknown): string {
  if (typeof rawPhone !== 'string' && typeof rawPhone !== 'number') return '';
  let cleaned = String(rawPhone)
    .trim()
    .replace(/[\s\-+]/g, '');

  if (cleaned.startsWith('08')) {
    cleaned = '62' + cleaned.slice(1);
  }
  return cleaned;
}

/**
 * Validates that a phone number, after Indonesian normalization,
 * contains only digits (0-9) with a length of 10 to 15 digits.
 */
export function validateNormalizedIndonesianPhone(rawPhone: unknown): {
  valid: boolean;
  normalizedPhone: string;
  error?: string;
} {
  const normalizedPhone = normalizeIndonesianPhone(rawPhone);
  if (!normalizedPhone) {
    return {
      valid: false,
      normalizedPhone: '',
      error: 'Nomor handphone/WhatsApp wajib diisi.'
    };
  }

  if (!/^\d{10,15}$/.test(normalizedPhone)) {
    return {
      valid: false,
      normalizedPhone,
      error:
        'Nomor handphone tidak valid. Setelah dinormalisasi (628...), nomor wajib hanya berisi angka dengan panjang 10 hingga 15 digit.'
    };
  }

  return {
    valid: true,
    normalizedPhone
  };
}

export const normalizedEmailSchema = z
  .string({ error: 'Alamat email wajib diisi.' })
  .transform((val) => normalizeEmail(val))
  .pipe(
    z
      .string()
      .min(5, 'Alamat email terlalu pendek.')
      .max(254, 'Alamat email terlalu panjang.')
      .email('Format alamat email tidak valid.')
  );

export const indonesianPhoneSchema = z
  .string({ error: 'Nomor handphone/WhatsApp wajib diisi.' })
  .transform((val) => normalizeIndonesianPhone(val))
  .refine((val) => /^\d{10,15}$/.test(val), {
    message:
      'Nomor handphone tidak valid. Setelah dinormalisasi (628...), nomor wajib hanya berisi angka dengan panjang 10 hingga 15 digit.'
  });

const finiteNonNegativeNumber = (label: string) =>
  z
    .number({
      error: `${label} harus berupa angka yang valid.`
    })
    .finite({ message: `${label} harus berupa angka finite.` })
    .min(0, { message: `${label} tidak boleh bernilai negatif (< 0).` });

const finitePositiveNumber = (label: string) =>
  z
    .number({
      error: `${label} harus berupa angka yang valid.`
    })
    .finite({ message: `${label} harus berupa angka finite.` })
    .gt(0, { message: `${label} harus bernilai positif (> 0).` });

const positiveInteger = (label: string) =>
  z
    .number({
      error: `${label} harus berupa angka bulat.`
    })
    .int({ message: `${label} harus berupa bilangan bulat.` })
    .gt(0, { message: `${label} harus lebih besar dari 0.` });

// ============================================================================
// 1. PRODUCTS & RECIPES SCHEMAS (.strict())
// ============================================================================
export const productVariantSchema = z
  .object({
    id: z
      .string()
      .trim()
      .max(100)
      .optional()
      .transform((v) => v || 'var_' + Math.random().toString(36).substring(2, 9)),
    name: z.string().trim().min(1, 'Setiap varian wajib memiliki nama yang valid.').max(120),
    priceAdjustment: z.number().finite().default(0),
    hppAdjustment: finiteNonNegativeNumber('Penyesuaian HPP varian').default(0)
  })
  .strict();

export const productModifierSchema = z
  .object({
    id: z
      .string()
      .trim()
      .max(100)
      .optional()
      .transform((v) => v || 'mod_' + Math.random().toString(36).substring(2, 9)),
    name: z.string().trim().min(1, 'Setiap modifier/topping wajib memiliki nama yang valid.').max(120),
    price: finiteNonNegativeNumber('Harga modifier/topping').default(0),
    hpp: finiteNonNegativeNumber('HPP modifier/topping').optional()
  })
  .strict();

export const recipeItemInputSchema = z
  .object({
    id: z.string().trim().max(100).optional(),
    ingredientId: z.string().trim().min(1, 'ID bahan baku pada resep wajib diisi.').max(100),
    ingredientName: z.string().trim().max(200).optional(),
    amount: finitePositiveNumber('Takaran bahan baku pada resep'),
    unit: z.string().trim().min(1).max(30).optional(),
    cost: finiteNonNegativeNumber('Biaya bahan resep').optional()
  })
  .strict();

export const productRecipeInputSchema = z
  .object({
    id: z.string().trim().max(100).optional(),
    productId: z.string().trim().max(100).optional(),
    items: z.array(recipeItemInputSchema),
    totalHPP: finiteNonNegativeNumber('Total HPP resep').optional(),
    updatedAt: z.string().trim().max(100).optional()
  })
  .strict();

export const productCreateSchema = z
  .object({
    id: z.string().trim().max(100).optional(),
    tenantId: z.string().trim().max(100).optional(),
    outletId: z.string().trim().max(100).optional(),
    name: z.string().trim().min(1, 'Nama produk wajib diisi.').max(200),
    category: z.string().trim().min(1, 'Kategori produk wajib diisi.').max(100),
    basePrice: finiteNonNegativeNumber('Harga dasar produk (basePrice)'),
    description: z.string().trim().max(1000).nullable().optional(),
    imageUrl: z.string().trim().max(2048).nullable().optional(),
    sku: z.string().trim().max(100).nullable().optional(),
    variants: z.array(productVariantSchema).max(50).optional(),
    modifiers: z.array(productModifierSchema).max(50).optional(),
    recipe: productRecipeInputSchema.nullable().optional(),
    isAvailable: z.boolean().optional(),
    createdAt: z.string().trim().max(100).optional()
  })
  .strict();

export const productUpdateSchema = z
  .object({
    id: z.string().trim().max(100).optional(),
    tenantId: z.string().trim().max(100).optional(),
    outletId: z.string().trim().max(100).optional(),
    name: z.string().trim().min(1, 'Nama produk tidak boleh kosong.').max(200).optional(),
    category: z.string().trim().min(1, 'Kategori produk tidak boleh kosong.').max(100).optional(),
    basePrice: finiteNonNegativeNumber('Harga dasar produk (basePrice)').optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    imageUrl: z.string().trim().max(2048).nullable().optional(),
    sku: z.string().trim().max(100).nullable().optional(),
    variants: z.array(productVariantSchema).max(50).optional(),
    modifiers: z.array(productModifierSchema).max(50).optional(),
    recipe: productRecipeInputSchema.nullable().optional(),
    isAvailable: z.boolean().optional(),
    createdAt: z.string().trim().max(100).optional()
  })
  .strict();

// ============================================================================
// 2. INGREDIENTS & STOCK SCHEMAS (.strict())
// ============================================================================
export const ingredientTypeEnum = z.enum(['raw', 'prep']);

export const prepRecipeItemSchema = z
  .object({
    ingredientId: z
      .string()
      .trim()
      .min(1, 'ID bahan baku penyusun pada resep prep wajib diisi.')
      .max(100),
    ingredientName: z.string().trim().max(200).optional(),
    amount: finitePositiveNumber('Takaran bahan penyusun pada resep prep (amount)'),
    unit: z.string().trim().min(1).max(30).optional()
  })
  .strict();

export const ingredientCreateSchema = z
  .object({
    id: z.string().trim().max(100).optional(),
    tenantId: z.string().trim().max(100).optional(),
    outletId: z.string().trim().max(100).optional(),
    name: z.string().trim().min(1, 'Nama bahan baku wajib diisi.').max(200),
    category: z.string().trim().min(1).max(100).optional(),
    unit: z.string().trim().min(1).max(30).optional(),
    costPerUnit: finiteNonNegativeNumber('Harga per unit (costPerUnit)').optional(),
    currentStock: finiteNonNegativeNumber('Stok awal (currentStock)').optional(),
    minimumStock: finiteNonNegativeNumber('Stok minimum (minimumStock)').optional(),
    supplierName: z.string().trim().max(200).nullable().optional(),
    lastRestockedAt: z.string().trim().max(100).nullable().optional(),
    ingredientType: ingredientTypeEnum.optional(),
    prepYieldQty: finitePositiveNumber('Hasil produksi per batch (prepYieldQty)').nullable().optional(),
    prepRecipe: z.array(prepRecipeItemSchema).max(100).nullable().optional()
  })
  .strict()
  .superRefine((val, ctx) => {
    const type = val.ingredientType ?? 'raw';
    if (type === 'raw' && val.costPerUnit === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['costPerUnit'],
        message: 'Harga per unit (costPerUnit) harus berupa angka yang valid.'
      });
    }
    if (type === 'prep') {
      if (val.prepYieldQty === undefined || val.prepYieldQty === null || !(val.prepYieldQty > 0)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['prepYieldQty'],
          message:
            'Bahan olahan (prep) wajib memiliki hasil produksi per batch (prepYieldQty) lebih besar dari 0.'
        });
      }
      if (!Array.isArray(val.prepRecipe) || val.prepRecipe.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['prepRecipe'],
          message:
            'Bahan olahan (prep) wajib memiliki daftar resep penyusun (prepRecipe) yang tidak kosong.'
        });
      }
    }
  });

export const ingredientRestockSchema = z
  .object({
    amount: finitePositiveNumber('Jumlah restock (amount)'),
    supplier: z.string().trim().max(200).nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    newCostPerUnit: finiteNonNegativeNumber('Harga per unit baru (newCostPerUnit)').optional()
  })
  .strict();

export const ingredientAdjustSchema = z
  .object({
    actualStock: finiteNonNegativeNumber('Stok aktual fisik (actualStock)'),
    reason: z.string().trim().max(500).nullable().optional()
  })
  .strict();

export const ingredientUpdateSchema = z
  .object({
    name: z.string().trim().min(1, 'Nama bahan baku tidak boleh kosong.').max(200).optional(),
    category: z.string().trim().min(1).max(100).optional(),
    unit: z.string().trim().min(1).max(30).optional(),
    costPerUnit: finiteNonNegativeNumber('Harga per unit (costPerUnit)').optional(),
    minimumStock: finiteNonNegativeNumber('Stok minimum (minimumStock)').optional(),
    supplierName: z.string().trim().max(200).nullable().optional(),
    ingredientType: ingredientTypeEnum.optional(),
    prepYieldQty: finitePositiveNumber('Hasil produksi per batch (prepYieldQty)').nullable().optional(),
    prepRecipe: z.array(prepRecipeItemSchema).max(100).nullable().optional()
  })
  .strict();

export const ingredientProduceSchema = z
  .object({
    batchMultiplier: finitePositiveNumber('Pengali batch (batchMultiplier)'),
    actualYieldQty: finitePositiveNumber('Hasil produksi aktual (actualYieldQty)'),
    notes: z.string().trim().max(500).nullable().optional(),
    idempotencyKey: z.string().trim().max(200).optional()
  })
  .strict();

// ============================================================================
// 3. SHIFTS SCHEMAS (.strict() — Financial Cash Register Endpoints)
// ============================================================================
export const shiftOpenSchema = z
  .object({
    id: z.string().trim().max(100).optional(),
    outletId: z.string().trim().max(100).optional(),
    openingCash: finiteNonNegativeNumber('Modal awal shift (openingCash)').optional(),
    employeeId: z.string().trim().max(100).optional(),
    employeeName: z.string().trim().max(200).optional(),
    startTime: z.string().trim().max(100).optional()
  })
  .strict();

export const shiftCloseSchema = z
  .object({
    shiftId: z.string().trim().min(1, 'Shift ID wajib diisi.').max(100),
    actualCash: finiteNonNegativeNumber('Nominal uang kas aktual (actualCash)'),
    closingNotes: z.string().trim().max(1000).nullable().optional(),
    paymentMethodBreakdown: z.record(z.string(), z.unknown()).nullable().optional(),
    nonCashVerified: z.boolean().optional()
  })
  .strict();

// ============================================================================
// 4. FINANCIAL TRANSACTIONS SCHEMAS (.strict() — Rejects Any Unknown Fields)
// ============================================================================
export const salePaymentMethodEnum = z.enum(['CASH', 'QRIS', 'DEBIT', 'TRANSFER', 'CARD']);
export const purchasePaymentMethodEnum = z.enum([
  'CASH',
  'TRANSFER',
  'QRIS',
  'CARD',
  'DEBIT',
  'CREDIT'
]);

export const saleCorrectionItemSchema = z
  .object({
    id: z.string().trim().max(100).optional(),
    productId: z.string().trim().min(1, 'ID produk wajib diisi.').max(100),
    productName: z.string().trim().max(200).optional(),
    variantId: z.string().trim().max(100).nullable().optional(),
    variantName: z.string().trim().max(120).nullable().optional(),
    variant: productVariantSchema
      .nullable()
      .optional()
      .transform((v) => v ?? undefined),
    quantity: positiveInteger('Kuantitas item penjualan (quantity)').max(100_000),
    basePrice: finiteNonNegativeNumber('Harga dasar item (basePrice)').optional(),
    unitPrice: finiteNonNegativeNumber('Harga satuan item (unitPrice)').optional(),
    itemTotal: finiteNonNegativeNumber('Subtotal item').optional(),
    subtotal: finiteNonNegativeNumber('Subtotal item').optional(),
    itemHPP: finiteNonNegativeNumber('HPP item').optional(),
    hpp: finiteNonNegativeNumber('HPP item').optional(),
    modifiers: z.array(productModifierSchema).optional(),
    selectedModifiers: z.array(productModifierSchema).optional(),
    notes: z
      .string()
      .trim()
      .max(500)
      .nullable()
      .optional()
      .transform((v) => v ?? undefined)
  })
  .strict();

export const saleCorrectionSchema = z
  .object({
    ownerPassword: z.string().min(1, 'Password akun Owner wajib diisi.').max(200),
    reason: z
      .string()
      .trim()
      .min(3, 'Alasan koreksi/pembatalan wajib diisi minimal 3 karakter.')
      .max(500),
    expectedVersion: z.number().int().min(1).optional(),
    idempotencyKey: z.string().trim().max(200).optional(),
    items: z
      .array(saleCorrectionItemSchema)
      .min(1, 'Minimal harus terdapat 1 item produk pada transaksi penjualan.')
      .max(200),
    discountAmount: finiteNonNegativeNumber('Nominal diskon (discountAmount)').optional(),
    paymentMethod: salePaymentMethodEnum.optional(),
    customerName: z.string().trim().max(200).nullable().optional(),
    tableNumber: z.string().trim().max(50).nullable().optional(),
    reconciliationNote: z.string().trim().max(500).nullable().optional()
  })
  .strict();

export const saleVoidSchema = z
  .object({
    ownerPassword: z.string().min(1, 'Password akun Owner wajib diisi.').max(200),
    reason: z
      .string()
      .trim()
      .min(3, 'Alasan koreksi/pembatalan wajib diisi minimal 3 karakter.')
      .max(500),
    expectedVersion: z.number().int().min(1).optional(),
    idempotencyKey: z.string().trim().max(200).optional(),
    restockIngredients: z.boolean().optional()
  })
  .strict();

export const saleRefundReturnedItemSchema = z
  .object({
    productId: z.string().trim().min(1).max(100),
    productName: z
      .string()
      .trim()
      .max(200)
      .optional()
      .transform((v) => v || ''),
    variantName: z.string().trim().max(120).nullable().optional(),
    quantity: finitePositiveNumber('Kuantitas barang diretur (quantity)')
  })
  .strict();

export const saleRefundSchema = z
  .object({
    ownerPassword: z.string().min(1, 'Password akun Owner wajib diisi.').max(200),
    reason: z
      .string()
      .trim()
      .min(3, 'Alasan koreksi/pembatalan wajib diisi minimal 3 karakter.')
      .max(500),
    amount: finitePositiveNumber('Nominal refund (amount)'),
    method: salePaymentMethodEnum.optional(),
    markCompleted: z.boolean().optional(),
    restockItems: z.boolean().optional(),
    returnedItems: z.array(saleRefundReturnedItemSchema).max(200).optional(),
    expectedVersion: z.number().int().min(1).optional(),
    idempotencyKey: z.string().trim().max(200).optional()
  })
  .strict();

export const saleRefundCompleteSchema = z
  .object({
    ownerPassword: z.string().min(1, 'Password akun Owner wajib diisi.').max(200),
    reason: z.string().trim().min(3).max(500).optional()
  })
  .strict();

export const purchaseLineItemSchema = z
  .object({
    id: z.string().trim().max(100).optional(),
    purchaseItemId: z.string().trim().max(100).optional(),
    ingredientId: z
      .string()
      .trim()
      .max(100)
      .optional()
      .transform((v) => v || ''),
    ingredientName: z.string().trim().max(200).optional(),
    quantity: finitePositiveNumber('Kuantitas pembelian bahan baku (quantity)'),
    receivedQuantity: finiteNonNegativeNumber('Kuantitas diterima (receivedQuantity)').optional(),
    unit: z.string().trim().min(1).max(30).optional(),
    unitPrice: finiteNonNegativeNumber('Harga beli per unit (unitPrice)'),
    discountAmount: finiteNonNegativeNumber('Diskon item pembelian').optional(),
    subtotal: finiteNonNegativeNumber('Subtotal item pembelian').optional(),
    notes: z
      .string()
      .trim()
      .max(500)
      .nullable()
      .optional()
      .transform((v) => v ?? undefined)
  })
  .strict();

export const purchaseCreateSchema = z
  .object({
    outletId: z.string().trim().max(100).optional(),
    supplierName: z.string().trim().min(1, 'Nama supplier wajib diisi.').max(200),
    supplierInvoiceNumber: z.string().trim().max(150).nullable().optional(),
    purchaseDate: z.string().trim().max(100).optional(),
    items: z
      .array(purchaseLineItemSchema)
      .min(1, 'Minimal harus terdapat 1 item bahan baku pada pembelian.')
      .max(200),
    discountAmount: finiteNonNegativeNumber('Diskon pembelian (discountAmount)').optional(),
    taxAmount: finiteNonNegativeNumber('Pajak pembelian (taxAmount)').optional(),
    initialPaidAmount: finiteNonNegativeNumber('Pembayaran awal (initialPaidAmount)').optional(),
    paymentMethod: purchasePaymentMethodEnum.optional(),
    paymentReference: z.string().trim().max(200).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    idempotencyKey: z.string().trim().max(200).optional(),
    receiveImmediately: z.boolean().optional()
  })
  .strict();

export const purchaseReceiveEntrySchema = z
  .object({
    purchaseItemId: z
      .string()
      .trim()
      .max(100)
      .optional()
      .transform((v) => v || ''),
    id: z.string().trim().max(100).optional(),
    ingredientId: z.string().trim().max(100).optional(),
    receiveQuantity: finiteNonNegativeNumber('Kuantitas diterima (receiveQuantity)').optional(),
    receivedQuantity: finiteNonNegativeNumber('Kuantitas diterima (receivedQuantity)').optional(),
    quantityReceived: finiteNonNegativeNumber('Kuantitas diterima (quantityReceived)').optional(),
    quantity: finiteNonNegativeNumber('Kuantitas diterima (quantity)').optional(),
    notes: z
      .string()
      .trim()
      .max(500)
      .nullable()
      .optional()
      .transform((v) => v ?? undefined)
  })
  .strict();

export const purchaseReceiveSchema = z
  .object({
    items: z
      .array(purchaseReceiveEntrySchema)
      .min(1, 'Daftar barang yang diterima wajib diisi.')
      .max(200),
    notes: z.string().trim().max(1000).nullable().optional(),
    idempotencyKey: z.string().trim().max(200).optional()
  })
  .strict();

export const purchasePaymentCreateSchema = z
  .object({
    amount: finitePositiveNumber('Nominal pembayaran supplier (amount)'),
    paymentMethod: purchasePaymentMethodEnum.optional(),
    paymentDate: z.string().trim().max(100).optional(),
    reference: z.string().trim().max(200).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    idempotencyKey: z.string().trim().max(200).optional()
  })
  .strict();

export const purchaseCorrectionSchema = z
  .object({
    ownerPassword: z.string().min(1, 'Password akun Owner wajib diisi.').max(200),
    reason: z
      .string()
      .trim()
      .min(3, 'Alasan koreksi/pembatalan wajib diisi minimal 3 karakter.')
      .max(500),
    expectedVersion: z.number().int().min(1).optional(),
    idempotencyKey: z.string().trim().max(200).optional(),
    supplierName: z.string().trim().min(1).max(200).optional(),
    supplierInvoiceNumber: z.string().trim().max(150).nullable().optional(),
    discountAmount: finiteNonNegativeNumber('Diskon pembelian (discountAmount)').optional(),
    taxAmount: finiteNonNegativeNumber('Pajak pembelian (taxAmount)').optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    items: z
      .array(purchaseLineItemSchema)
      .min(1, 'Minimal harus terdapat 1 item bahan baku pada koreksi pembelian.')
      .max(200)
  })
  .strict();

export const purchaseCancelSchema = z
  .object({
    ownerPassword: z.string().min(1, 'Password akun Owner wajib diisi.').max(200),
    reason: z
      .string()
      .trim()
      .min(3, 'Alasan koreksi/pembatalan wajib diisi minimal 3 karakter.')
      .max(500),
    mode: z.enum(['CANCEL', 'RETURN']).optional(),
    expectedVersion: z.number().int().min(1).optional(),
    idempotencyKey: z.string().trim().max(200).optional()
  })
  .strict();

// ============================================================================
// 5. SYNC BATCH & FINANCIAL ORDER OUTBOX SCHEMAS (.strict())
// ============================================================================
export const outboxItemTypeEnum = z.enum([
  'ORDER',
  'SHIFT',
  'SHIFT_START',
  'SHIFT_END',
  'STOCK_MOVEMENT',
  'ATTENDANCE',
  'INCIDENT',
  'OUTLET',
  'SALARY_POLICY',
  'PAYROLL_RUN',
  'SHIFT_SCHEDULE',
  'SHIFT_NOTIFICATION',
  'INVENTORY_ASSET',
  'INVENTORY_ASSET_MOVEMENT'
]);

const syncOrderVariantSchema = z
  .object({
    id: z.string().trim().max(100).optional(),
    name: z.string().trim().min(1).max(120),
    priceAdjustment: z.number().finite().optional(),
    hppAdjustment: finiteNonNegativeNumber('HPP varian').optional()
  })
  .strict();

const syncOrderModifierSchema = z
  .object({
    id: z.string().trim().max(100).optional(),
    name: z.string().trim().min(1).max(120),
    price: finiteNonNegativeNumber('Harga modifier').optional(),
    hpp: finiteNonNegativeNumber('HPP modifier').optional(),
    recipeItem: recipeItemInputSchema.nullable().optional()
  })
  .strict();

export const syncOrderItemPayloadSchema = z
  .object({
    id: z.string().trim().max(120).optional(),
    productId: z.string().trim().min(1, 'ID produk pada pesanan wajib diisi.').max(100),
    productName: z.string().trim().max(200).optional(),
    quantity: positiveInteger('Kuantitas item pesanan (quantity)').max(100_000),
    basePrice: finiteNonNegativeNumber('Harga dasar item pesanan (basePrice)').optional(),
    unitPrice: finiteNonNegativeNumber('Harga satuan item pesanan (unitPrice)').optional(),
    itemTotal: finiteNonNegativeNumber('Subtotal item pesanan (itemTotal)').optional(),
    subtotal: finiteNonNegativeNumber('Subtotal item pesanan').optional(),
    itemHPP: finiteNonNegativeNumber('HPP item pesanan').optional(),
    hpp: finiteNonNegativeNumber('HPP item pesanan').optional(),
    variant: syncOrderVariantSchema.nullable().optional(),
    selectedVariant: syncOrderVariantSchema.nullable().optional(),
    variantId: z.string().trim().max(100).nullable().optional(),
    variantName: z.string().trim().max(120).nullable().optional(),
    selectedModifiers: z.array(syncOrderModifierSchema).optional(),
    modifiers: z.array(syncOrderModifierSchema).optional(),
    notes: z.string().trim().max(500).nullable().optional()
  })
  .strict();

export const syncOrderPayloadSchema = z
  .object({
    id: z.string().trim().min(1, 'ID pesanan wajib diisi.').max(120),
    tenantId: z.string().trim().max(100).optional(),
    outletId: z.string().trim().min(1, 'Outlet ID pesanan wajib diisi.').max(100),
    outletName: z.string().trim().max(200).nullable().optional(),
    employeeId: z.string().trim().max(100).optional(),
    employeeName: z.string().trim().max(200).optional(),
    shiftId: z.string().trim().max(120).optional(),
    orderNumber: z.string().trim().max(120).optional(),
    orderType: z.enum(['DINE_IN', 'TAKEAWAY', 'TAKE_AWAY', 'DELIVERY']).optional(),
    tableNumber: z.string().trim().max(50).nullable().optional(),
    customerName: z.string().trim().max(200).nullable().optional(),
    items: z
      .array(syncOrderItemPayloadSchema)
      .min(1, 'Pesanan (ORDER) harus memiliki minimal 1 item produk.')
      .max(200),
    subtotal: finiteNonNegativeNumber('Subtotal pesanan'),
    discountType: z.enum(['FIXED', 'PERCENTAGE']).optional(),
    discountValue: finiteNonNegativeNumber('Nilai diskon (discountValue)').optional(),
    discountAmount: finiteNonNegativeNumber('Diskon pesanan').optional(),
    taxAmount: finiteNonNegativeNumber('Pajak pesanan').optional(),
    serviceChargeAmount: finiteNonNegativeNumber('Service charge pesanan').optional(),
    totalAmount: finiteNonNegativeNumber('Total pembayaran pesanan (totalAmount)'),
    totalHPP: finiteNonNegativeNumber('Total HPP pesanan').optional(),
    netProfit: z.number().finite().optional(),
    paymentMethod: z.enum(['CASH', 'QRIS', 'DEBIT', 'TRANSFER', 'CARD']).optional(),
    paymentStatus: z.enum(['PAID', 'REFUNDED', 'CANCELLED', 'VOID', 'PENDING']).optional(),
    transactionStatus: z
      .enum(['COMPLETED', 'NEEDS_REVIEW', 'EDITED', 'VOIDED', 'PARTIALLY_REFUNDED', 'REFUNDED'])
      .optional(),
    refundedAmount: finiteNonNegativeNumber('Nominal refund').optional(),
    version: z.number().int().min(1).optional(),
    cashGiven: finiteNonNegativeNumber('Uang tunai diterima (cashGiven)').nullable().optional(),
    cashChange: finiteNonNegativeNumber('Kembalian tunai (cashChange)').nullable().optional(),
    paymentReference: z.string().trim().max(200).nullable().optional(),
    idempotencyKey: z.string().trim().max(200).optional(),
    deviceId: z.string().trim().max(120).optional(),
    deviceSequence: z.number().int().min(0).optional(),
    offlineCreatedAt: z.string().trim().max(100).optional(),
    isOfflineCreated: z.boolean().optional(),
    receivedAt: z.string().trim().max(100).optional(),
    syncFlags: z.record(z.string(), z.unknown()).nullable().optional(),
    syncedAt: z.string().trim().max(100).optional(),
    createdAt: z.string().trim().max(100).optional(),
    updatedAt: z.string().trim().max(100).optional(),
    isSynced: z.boolean().optional()
  })
  .strict();

export const syncOutboxItemEnvelopeSchema = z
  .object({
    id: z.string().trim().min(1, 'ID item outbox wajib diisi.').max(150),
    tenantId: z.string().trim().max(100).optional(),
    type: outboxItemTypeEnum,
    payload: z.record(z.string(), z.unknown()),
    timestamp: z.string().trim().max(100).optional(),
    createdAt: z.string().trim().max(100).optional(),
    retryCount: z.number().int().min(0).optional(),
    status: z.enum(['PENDING', 'SYNCING', 'SYNCED', 'FAILED', 'COMPLETED']).optional(),
    lastError: z.string().max(1000).nullable().optional(),
    errorMessage: z.string().max(1000).nullable().optional()
  })
  .strict();

export const syncBatchRequestSchema = z
  .object({
    items: z
      .array(syncOutboxItemEnvelopeSchema, {
        error: 'Daftar items harus berupa array.'
      })
      .max(500, 'Batch sinkronisasi maksimal 500 item per permintaan.')
  })
  .strict();

// ============================================================================
// 6. SUPER ADMIN RESET DATABASE & SUBSCRIPTION CHECKOUT SCHEMAS
// ============================================================================
export const superAdminResetDatabaseSchema = z
  .object({
    password: z.string().min(1, 'Password Super Admin wajib diisi untuk otorisasi ulang.').max(200),
    confirmName: z
      .string()
      .trim()
      .min(1, 'Konfirmasi ketik nama Super Admin wajib diisi.')
      .max(200)
  })
  .strict();

export const subscriptionBillingCycleEnum = z.enum(['MONTHLY', 'ANNUAL']);

export const subscriptionCheckoutRequestSchema = z
  .object({
    tier: z.enum(['FREE_TRIAL', 'STARTER', 'BUSINESS', 'ENTERPRISE']),
    billingCycle: subscriptionBillingCycleEnum.optional().default('MONTHLY'),
    billingMonths: z.number().int().positive().optional(),
    billingMode: z.enum(['TRIAL', 'PAID']).optional(),
    paymentMethod: z.string().trim().max(50).optional(),
    idempotencyKey: z.string().trim().max(200).optional(),
    simulate: z.boolean().optional()
  });

// ============================================================================
// VALIDATION HELPER
// ============================================================================
export function validateZodInput<T>(
  schema: z.ZodType<T>,
  payload: unknown
): { valid: true; data: T } | { valid: false; error: string } {
  const result = schema.safeParse(payload ?? {});
  if (result.success) {
    return { valid: true, data: result.data };
  }

  const firstIssue = result.error.issues[0];
  if (!firstIssue) {
    return { valid: false, error: 'Payload permintaan tidak valid.' };
  }

  if (firstIssue.code === 'unrecognized_keys') {
    const keys = (firstIssue as any).keys || [];
    return {
      valid: false,
      error: `Field tidak dikenal atau tidak diizinkan pada endpoint ini: ${keys.join(', ')}.`
    };
  }

  const pathLabel = firstIssue.path.length > 0 ? `${firstIssue.path.join('.')}: ` : '';
  return {
    valid: false,
    error: `${pathLabel}${firstIssue.message}`
  };
}
