import { and, eq, or } from 'drizzle-orm';
import * as schema from '../../db/schema';
import type { AuthenticatedUser } from '../../middleware/auth';
import {
  calculateDiscountRupiah,
  calculateLineTotalRupiah,
  calculateOrderFinancials,
  roundRupiah
} from '../../../shared/money';
import {
  convertUnitAmount,
  isStrictNonNegativeNumber,
  isStrictPositiveInteger
} from '../../utils/financial';
import { syncOrderPayloadSchema, validateZodInput } from '../../validation/schemas';
import {
  verifyOutletAccessInTx,
  type DbTransaction,
  type TenantScope
} from '../tenantScope';
import type { Order, OrderItem, OutboxItem } from '../../../types';
import type { AuthoritativeOrderResolution, OutboxValidationResult } from './types';

const ALLOWED_PAYMENT_METHODS = new Set(['CASH', 'QRIS', 'TRANSFER', 'CARD', 'DEBIT']);

interface StoredVariantShape {
  id: string;
  name: string;
  priceAdjustment?: number;
  hppAdjustment?: number;
}

interface StoredModifierShape {
  id: string;
  name: string;
  price?: number;
}

interface StoredRecipeShape {
  items?: Array<{
    ingredientId?: string;
    amount?: number;
    unit?: string;
  }>;
}

export async function validateOrderOutboxItemInTx(
  tx: DbTransaction,
  scope: TenantScope,
  user: AuthenticatedUser,
  item: OutboxItem
): Promise<OutboxValidationResult> {
  const orderData = item.payload as Order & { discount?: number; total?: number };
  if (!orderData.id || !orderData.outletId) {
    return { valid: false, status: 400, error: 'Payload ORDER wajib menyertakan id dan outletId.' };
  }

  const orderZodCheck = validateZodInput(syncOrderPayloadSchema, orderData);
  if (!orderZodCheck.valid) {
    return { valid: false, status: 400, error: orderZodCheck.error };
  }

  const outletCheck = await verifyOutletAccessInTx(tx, scope, user, orderData.outletId);
  if (!outletCheck.valid) {
    return { valid: false, status: outletCheck.status || 403, error: outletCheck.error };
  }

  const reqIdemKey = orderData.idempotencyKey || orderData.id || item.id;
  let isAlreadyCommittedForTenant = false;
  const scopedReqIdemKey = reqIdemKey ? `${user.tenantId}:${reqIdemKey}` : '';

  const [existingOrder] = await tx
    .select({ tenantId: schema.orders.tenantId })
    .from(schema.orders)
    .where(eq(schema.orders.id, orderData.id))
    .limit(1);

  if (existingOrder) {
    if (existingOrder.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
      return { valid: false, status: 403, error: 'Pelanggaran isolasi tenant pada ID pesanan.' };
    }
    isAlreadyCommittedForTenant = true;
  } else if (reqIdemKey) {
    const [existingIdem] = await tx
      .select({ key: schema.processedIdempotencyKeys.key })
      .from(schema.processedIdempotencyKeys)
      .where(
        and(
          eq(schema.processedIdempotencyKeys.tenantId, user.tenantId),
          or(
            eq(schema.processedIdempotencyKeys.key, scopedReqIdemKey),
            eq(schema.processedIdempotencyKeys.key, reqIdemKey)
          )
        )
      )
      .limit(1);
    if (existingIdem) {
      isAlreadyCommittedForTenant = true;
    }
  }

  if (orderData.shiftId && orderData.shiftId !== 'shift_default') {
    const [shift] = await tx
      .select({
        tenantId: schema.cashShifts.tenantId,
        outletId: schema.cashShifts.outletId,
        status: schema.cashShifts.status
      })
      .from(schema.cashShifts)
      .where(eq(schema.cashShifts.id, orderData.shiftId))
      .limit(1);

    if (shift && (shift.tenantId !== user.tenantId || shift.outletId !== orderData.outletId)) {
      return {
        valid: false,
        status: 403,
        error: 'Pelanggaran keamanan: Shift pada pesanan bukan milik tenant/outlet Anda.'
      };
    }
    if (shift && shift.status === 'CLOSED' && !isAlreadyCommittedForTenant) {
      return {
        valid: false,
        status: 400,
        error:
          'Shift kasir pada pesanan sudah ditutup. Transaksi baru tidak dapat ditambahkan ke shift yang sudah ditutup.'
      };
    }
  }

  if (!Array.isArray(orderData.items) || orderData.items.length === 0) {
    return {
      valid: false,
      status: 400,
      error: 'Pesanan wajib memiliki minimal 1 item produk yang valid.'
    };
  }

  const authoritativeItems: OrderItem[] = [];
  const consumptionsByItem: AuthoritativeOrderResolution['consumptionsByItem'] = [];

  for (const it of orderData.items) {
    if (!it || typeof it !== 'object' || !it.productId || typeof it.productId !== 'string') {
      return { valid: false, status: 400, error: 'Item pesanan wajib memiliki productId yang valid.' };
    }

    if (!isStrictPositiveInteger(it.quantity)) {
      return {
        valid: false,
        status: 400,
        error: 'Kuantitas item pesanan harus berupa angka bulat finite positif (> 0).'
      };
    }

    const [storedProd] = await tx
      .select()
      .from(schema.products)
      .where(eq(schema.products.id, it.productId))
      .limit(1);

    if (!storedProd) {
      return {
        valid: false,
        status: 400,
        error: `Produk (${it.productId}) pada pesanan tidak ditemukan.`
      };
    }

    if (storedProd.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN') {
      return {
        valid: false,
        status: 403,
        error: 'Pelanggaran isolasi tenant: Produk pada pesanan bukan milik bisnis Anda.'
      };
    }

    if (storedProd.outletId && storedProd.outletId !== orderData.outletId) {
      return {
        valid: false,
        status: 403,
        error: 'Produk pada pesanan berasal dari outlet yang berbeda dengan outlet transaksi.'
      };
    }

    if (storedProd.isAvailable === false) {
      return {
        valid: false,
        status: 400,
        error: `Produk "${storedProd.name}" sedang tidak aktif atau tidak tersedia.`
      };
    }

    const rawBasePriceNum = Number(storedProd.basePrice);
    if (!Number.isFinite(rawBasePriceNum) || rawBasePriceNum < 0) {
      return { valid: false, status: 400, error: 'Harga dasar produk tersimpan tidak valid.' };
    }
    const prodBasePrice = roundRupiah(rawBasePriceNum);

    const storedVariants = (Array.isArray(storedProd.variants)
      ? storedProd.variants
      : []) as StoredVariantShape[];
    let variantPriceAdj = 0;
    let variantHppAdj = 0;
    let resolvedVariant: OrderItem['variant'] = undefined;

    const rawItemVariant =
      it.variant !== undefined && it.variant !== null
        ? it.variant
        : (it as { selectedVariant?: unknown }).selectedVariant;

    if (rawItemVariant !== undefined && rawItemVariant !== null) {
      if (typeof rawItemVariant !== 'object') {
        return { valid: false, status: 400, error: 'Format varian pada item pesanan tidak valid.' };
      }
      const rawVarId = (rawItemVariant as { id?: unknown }).id;
      const rawVarName = (rawItemVariant as { name?: unknown }).name;
      if (rawVarId !== undefined && typeof rawVarId !== 'string') {
        return { valid: false, status: 400, error: 'ID varian pada item pesanan harus berupa string.' };
      }
      if (rawVarName !== undefined && typeof rawVarName !== 'string') {
        return { valid: false, status: 400, error: 'Nama varian pada item pesanan harus berupa string.' };
      }
      const reqVarId = typeof rawVarId === 'string' && rawVarId.trim() !== '' ? rawVarId.trim() : undefined;
      const reqVarName =
        typeof rawVarName === 'string' && rawVarName.trim() !== '' ? rawVarName.trim() : undefined;
      if (!reqVarId && !reqVarName) {
        return {
          valid: false,
          status: 400,
          error: `Varian produk wajib menyertakan id atau nama yang sah untuk menu "${storedProd.name}".`
        };
      }

      const matchedVariant = storedVariants.find((v) => {
        if (!v || typeof v !== 'object') return false;
        if (reqVarId && reqVarName) return v.id === reqVarId && v.name === reqVarName;
        if (reqVarId) return v.id === reqVarId;
        return v.name === reqVarName;
      });

      if (!matchedVariant) {
        return {
          valid: false,
          status: 400,
          error: `Varian produk tidak valid untuk menu "${storedProd.name}".`
        };
      }
      const rawPriceAdj = Number(matchedVariant.priceAdjustment || 0);
      const rawHppAdj = Number(matchedVariant.hppAdjustment || 0);
      if (!Number.isFinite(rawPriceAdj) || !Number.isFinite(rawHppAdj) || rawHppAdj < 0) {
        return { valid: false, status: 400, error: 'Data harga/HPP varian tersimpan tidak valid.' };
      }
      variantPriceAdj = roundRupiah(rawPriceAdj);
      variantHppAdj = roundRupiah(rawHppAdj);
      resolvedVariant = {
        id: matchedVariant.id,
        name: matchedVariant.name,
        priceAdjustment: variantPriceAdj,
        hppAdjustment: variantHppAdj
      };
    }

    const storedModifiers = (Array.isArray(storedProd.modifiers)
      ? storedProd.modifiers
      : []) as StoredModifierShape[];
    let modifiersPriceSum = 0;
    const resolvedModifiers: OrderItem['selectedModifiers'] = [];

    const rawItemModifiers =
      it.selectedModifiers !== undefined && it.selectedModifiers !== null
        ? it.selectedModifiers
        : (it as { modifiers?: unknown }).modifiers;

    if (rawItemModifiers !== undefined && rawItemModifiers !== null) {
      if (!Array.isArray(rawItemModifiers)) {
        return { valid: false, status: 400, error: 'Format modifier/topping pada item pesanan tidak valid.' };
      }
      for (const reqMod of rawItemModifiers) {
        if (!reqMod || typeof reqMod !== 'object') {
          return { valid: false, status: 400, error: 'Item modifier pesanan tidak valid.' };
        }
        const rawModId = (reqMod as { id?: unknown }).id;
        const rawModName = (reqMod as { name?: unknown }).name;
        if (rawModId !== undefined && typeof rawModId !== 'string') {
          return { valid: false, status: 400, error: 'ID modifier pada item pesanan harus berupa string.' };
        }
        if (rawModName !== undefined && typeof rawModName !== 'string') {
          return { valid: false, status: 400, error: 'Nama modifier pada item pesanan harus berupa string.' };
        }
        const reqModId = typeof rawModId === 'string' && rawModId.trim() !== '' ? rawModId.trim() : undefined;
        const reqModName =
          typeof rawModName === 'string' && rawModName.trim() !== '' ? rawModName.trim() : undefined;
        if (!reqModId && !reqModName) {
          return {
            valid: false,
            status: 400,
            error: `Modifier/topping wajib menyertakan id atau nama yang sah untuk menu "${storedProd.name}".`
          };
        }

        const matchedMod = storedModifiers.find((m) => {
          if (!m || typeof m !== 'object') return false;
          if (reqModId && reqModName) return m.id === reqModId && m.name === reqModName;
          if (reqModId) return m.id === reqModId;
          return m.name === reqModName;
        });

        if (!matchedMod) {
          return {
            valid: false,
            status: 400,
            error: `Modifier/topping tidak valid untuk menu "${storedProd.name}".`
          };
        }
        const rawModPrice = Number(matchedMod.price || 0);
        if (!Number.isFinite(rawModPrice) || rawModPrice < 0) {
          return { valid: false, status: 400, error: 'Harga modifier tersimpan tidak valid.' };
        }
        const modPrice = roundRupiah(rawModPrice);
        modifiersPriceSum += modPrice;
        resolvedModifiers.push({
          id: matchedMod.id,
          name: matchedMod.name,
          price: modPrice
        });
      }
    }

    const authoritativeUnitPrice = prodBasePrice + variantPriceAdj + modifiersPriceSum;
    if (!Number.isFinite(authoritativeUnitPrice) || authoritativeUnitPrice < 0) {
      return { valid: false, status: 400, error: 'Harga satuan produk tidak boleh negatif.' };
    }

    const authoritativeItemTotal = calculateLineTotalRupiah(authoritativeUnitPrice, it.quantity);

    let recipeBaseHPP = 0;
    const ingredientConsumptions: Array<{ ingredientId: string; consumedInStoredUnit: number }> = [];
    const prodRecipe = storedProd.recipe as StoredRecipeShape | null;

    if (prodRecipe && Array.isArray(prodRecipe.items)) {
      for (const rItem of prodRecipe.items) {
        if (!rItem || !rItem.ingredientId) continue;

        const [storedIng] = await tx
          .select()
          .from(schema.ingredients)
          .where(eq(schema.ingredients.id, rItem.ingredientId))
          .limit(1);

        if (!storedIng || (storedIng.tenantId !== user.tenantId && user.role !== 'SUPER_ADMIN')) {
          return {
            valid: false,
            status: 403,
            error: 'Pelanggaran isolasi tenant pada bahan baku resep produk pesanan.'
          };
        }

        const recipeAmount = Number(rItem.amount);
        const conv = convertUnitAmount(
          recipeAmount,
          rItem.unit || storedIng.unit,
          storedIng.unit,
          true
        );
        if (!conv.valid || conv.convertedAmount === undefined) {
          return {
            valid: false,
            status: 400,
            error: conv.error || 'Konversi satuan resep produk tidak valid.'
          };
        }

        const storedCostPerUnit = Number(storedIng.costPerUnit);
        if (!Number.isFinite(storedCostPerUnit) || storedCostPerUnit < 0) {
          return { valid: false, status: 400, error: 'Biaya bahan baku tersimpan tidak valid.' };
        }

        recipeBaseHPP += roundRupiah(conv.convertedAmount * storedCostPerUnit);
        const consumedInStoredUnit = Number((conv.convertedAmount * it.quantity).toFixed(6));
        ingredientConsumptions.push({
          ingredientId: storedIng.id,
          consumedInStoredUnit
        });
      }
    }

    const authoritativeUnitHPP = recipeBaseHPP + variantHppAdj;

    const resolvedOrderItem: OrderItem = {
      id: it.id || 'itm_' + Math.random().toString(36).substring(2, 9),
      productId: storedProd.id,
      productName: storedProd.name,
      basePrice: authoritativeUnitPrice,
      variant: resolvedVariant,
      selectedModifiers: resolvedModifiers,
      quantity: it.quantity,
      notes: it.notes,
      itemTotal: authoritativeItemTotal,
      itemHPP: authoritativeUnitHPP
    };

    authoritativeItems.push(resolvedOrderItem);
    consumptionsByItem.push({
      orderItem: resolvedOrderItem,
      ingredientConsumptions
    });
  }

  const discrepancyReasons: string[] = [];

  for (let i = 0; i < orderData.items.length; i++) {
    const rawIt = orderData.items[i]!;
    const authIt = authoritativeItems[i]!;
    const clientUnit =
      rawIt.unitPrice !== undefined
        ? roundRupiah(Number(rawIt.unitPrice))
        : rawIt.basePrice !== undefined
        ? roundRupiah(Number(rawIt.basePrice))
        : undefined;
    if (clientUnit !== undefined && clientUnit !== authIt.basePrice) {
      discrepancyReasons.push(
        `Harga satuan item "${authIt.productName}" dari perangkat (${clientUnit}) berbeda dengan harga katalog server (${authIt.basePrice}).`
      );
    }
    const clientLineTotal =
      rawIt.itemTotal !== undefined
        ? roundRupiah(Number(rawIt.itemTotal))
        : (rawIt as { subtotal?: number }).subtotal !== undefined
        ? roundRupiah(Number((rawIt as { subtotal?: number }).subtotal))
        : undefined;
    if (clientLineTotal !== undefined && clientLineTotal !== authIt.itemTotal) {
      discrepancyReasons.push(
        `Subtotal item "${authIt.productName}" dari perangkat (${clientLineTotal}) berbeda dengan kalkulasi server (${authIt.itemTotal}).`
      );
    }
  }

  const authoritativeSubtotal = authoritativeItems.reduce((sum, entry) => sum + entry.itemTotal, 0);
  if (
    orderData.subtotal !== undefined &&
    orderData.subtotal !== null &&
    roundRupiah(Number(orderData.subtotal)) !== authoritativeSubtotal
  ) {
    discrepancyReasons.push(
      `Subtotal pesanan dari klien (${roundRupiah(Number(orderData.subtotal))}) tidak sesuai dengan subtotal katalog server (${authoritativeSubtotal}).`
    );
  }

  const rawDiscount = orderData.discountAmount !== undefined ? orderData.discountAmount : orderData.discount;
  const rawDiscountType = orderData.discountType;
  const rawDiscountValue = orderData.discountValue;

  if (rawDiscount !== undefined && rawDiscount !== null) {
    if (!isStrictNonNegativeNumber(rawDiscount)) {
      return { valid: false, status: 400, error: 'Nilai diskon tidak valid atau negatif.' };
    }
    if (rawDiscount > authoritativeSubtotal) {
      discrepancyReasons.push(
        `Nilai diskon klien (${roundRupiah(Number(rawDiscount))}) melebihi subtotal server (${authoritativeSubtotal}).`
      );
    }
  }

  let authoritativeDiscount = 0;
  if (rawDiscountType !== undefined || rawDiscountValue !== undefined) {
    if (rawDiscountType !== 'FIXED' && rawDiscountType !== 'PERCENTAGE') {
      return {
        valid: false,
        status: 400,
        error: 'Tipe diskon tidak valid. Gunakan FIXED (nominal Rp) atau PERCENTAGE (persen).'
      };
    }
    if (rawDiscountValue === undefined || !isStrictNonNegativeNumber(rawDiscountValue)) {
      return {
        valid: false,
        status: 400,
        error: 'Nilai diskon (discountValue) harus berupa angka finite non-negatif.'
      };
    }
    if (rawDiscountType === 'PERCENTAGE' && rawDiscountValue > 100) {
      return {
        valid: false,
        status: 400,
        error: 'Persentase diskon tidak boleh melebihi 100%.'
      };
    }
    if (rawDiscountType === 'FIXED' && roundRupiah(rawDiscountValue) > authoritativeSubtotal) {
      discrepancyReasons.push(
        `Nominal diskon FIXED (${roundRupiah(rawDiscountValue)}) melebihi subtotal server (${authoritativeSubtotal}).`
      );
    }

    authoritativeDiscount = Math.min(
      authoritativeSubtotal,
      calculateDiscountRupiah(authoritativeSubtotal, rawDiscountType, rawDiscountValue)
    );

    if (
      rawDiscount !== undefined &&
      rawDiscount !== null &&
      roundRupiah(Number(rawDiscount)) !== authoritativeDiscount
    ) {
      discrepancyReasons.push(
        `Nominal diskon dari klien (${roundRupiah(Number(rawDiscount))}) tidak sesuai dengan kalkulasi diskon server (${authoritativeDiscount}).`
      );
    }
  } else if (rawDiscount !== undefined && rawDiscount !== null && roundRupiah(Number(rawDiscount)) > 0) {
    authoritativeDiscount = Math.min(authoritativeSubtotal, roundRupiah(Number(rawDiscount)));
    discrepancyReasons.push(
      `Diskon pesanan (${roundRupiah(Number(rawDiscount))}) dikirim tanpa tipe diskon eksplisit (PERCENTAGE/FIXED).`
    );
  }

  const rawTotal = orderData.totalAmount !== undefined ? orderData.totalAmount : orderData.total;
  if (rawTotal !== undefined && rawTotal !== null) {
    if (!isStrictNonNegativeNumber(rawTotal)) {
      return { valid: false, status: 400, error: 'Total pembayaran tidak valid atau negatif.' };
    }
  }

  const [storedOutlet] = await tx
    .select()
    .from(schema.outlets)
    .where(and(eq(schema.outlets.id, orderData.outletId), eq(schema.outlets.tenantId, user.tenantId)))
    .limit(1);

  const outletTaxEnabled = Boolean(storedOutlet?.isTaxEnabled);
  const outletTaxRate = Number(storedOutlet?.taxPercentage ?? 10);
  const effectiveTaxRate = outletTaxRate > 0 ? outletTaxRate : 10;
  const rawTaxAmount = orderData.taxAmount;
  const hasExplicitTaxAmount = rawTaxAmount !== undefined && rawTaxAmount !== null;
  if (hasExplicitTaxAmount && !isStrictNonNegativeNumber(rawTaxAmount)) {
    return { valid: false, status: 400, error: 'Nominal pajak pesanan tidak valid atau negatif.' };
  }
  const clientTaxRounded = hasExplicitTaxAmount ? roundRupiah(Number(rawTaxAmount)) : undefined;
  const effectiveIsTaxEnabled = hasExplicitTaxAmount
    ? clientTaxRounded! > 0
    : outletTaxEnabled;

  const financials = calculateOrderFinancials({
    subtotal: authoritativeSubtotal,
    discountAmount: authoritativeDiscount,
    isTaxEnabled: effectiveIsTaxEnabled,
    taxPercentage: effectiveIsTaxEnabled ? effectiveTaxRate : 0,
    isServiceChargeEnabled: Boolean(storedOutlet?.isServiceChargeEnabled),
    serviceChargePercentage: Number(storedOutlet?.serviceChargePercentage ?? 0)
  });

  if (hasExplicitTaxAmount && clientTaxRounded !== financials.taxAmount) {
    discrepancyReasons.push(
      `Nominal pajak dari klien (${clientTaxRounded}) tidak konsisten dengan perhitungan pajak server (${financials.taxAmount}).`
    );
  }

  if (
    rawTotal !== undefined &&
    rawTotal !== null &&
    roundRupiah(Number(rawTotal)) !== financials.totalAmount
  ) {
    discrepancyReasons.push(
      `Total pembayaran dari klien (${roundRupiah(Number(rawTotal))}) tidak konsisten dengan perhitungan harga produk otoritatif server (${financials.totalAmount}).`
    );
  }

  const authoritativeTotalHPP = authoritativeItems.reduce(
    (sum, entry) => sum + calculateLineTotalRupiah(entry.itemHPP, entry.quantity),
    0
  );
  const authoritativeNetProfit = financials.totalAmount - authoritativeTotalHPP;

  if (orderData.paymentMethod !== undefined && orderData.paymentMethod !== null) {
    if (
      typeof orderData.paymentMethod !== 'string' ||
      !ALLOWED_PAYMENT_METHODS.has(orderData.paymentMethod)
    ) {
      return {
        valid: false,
        status: 400,
        error: `Metode pembayaran "${String(orderData.paymentMethod)}" tidak valid. Gunakan CASH, QRIS, TRANSFER, CARD, atau DEBIT.`
      };
    }
  }
  const rawPaymentMethod: string =
    typeof orderData.paymentMethod === 'string' && orderData.paymentMethod.length > 0
      ? orderData.paymentMethod
      : 'CASH';
  const resolvedPaymentMethod = rawPaymentMethod as Order['paymentMethod'];

  const rawPaymentRef =
    typeof orderData.paymentReference === 'string' ? orderData.paymentReference.trim() : '';
  if (
    rawPaymentMethod === 'TRANSFER' ||
    rawPaymentMethod === 'CARD' ||
    rawPaymentMethod === 'DEBIT'
  ) {
    if (rawPaymentRef.length < 4) {
      return {
        valid: false,
        status: 400,
        error: `Nomor referensi pembayaran (paymentReference) wajib diisi minimal 4 karakter untuk metode ${rawPaymentMethod}.`
      };
    }
  }

  if (orderData.paymentStatus !== undefined && orderData.paymentStatus !== null) {
    if (orderData.paymentStatus !== 'PAID') {
      return {
        valid: false,
        status: 400,
        error: `Status pembayaran "${String(orderData.paymentStatus)}" tidak diizinkan pada sinkronisasi transaksi baru. Wajib PAID.`
      };
    }
  }

  let resolvedCashGiven: number | undefined = undefined;
  let resolvedCashChange: number | undefined = undefined;
  if (orderData.cashGiven !== undefined && orderData.cashGiven !== null) {
    if (!isStrictNonNegativeNumber(orderData.cashGiven)) {
      return {
        valid: false,
        status: 400,
        error: 'Nominal uang tunai (cashGiven) harus berupa angka finite non-negatif.'
      };
    }
  }
  if (orderData.cashChange !== undefined && orderData.cashChange !== null) {
    if (!isStrictNonNegativeNumber(orderData.cashChange)) {
      return {
        valid: false,
        status: 400,
        error: 'Nominal kembalian (cashChange) harus berupa angka finite non-negatif.'
      };
    }
  }

  if (resolvedPaymentMethod === 'CASH') {
    if (orderData.cashGiven !== undefined && orderData.cashGiven !== null) {
      const roundedCashGiven = roundRupiah(orderData.cashGiven);
      if (roundedCashGiven < financials.totalAmount) {
        discrepancyReasons.push(
          `Nominal uang tunai yang diberikan (${roundedCashGiven}) kurang dari total pembayaran otoritatif server (${financials.totalAmount}).`
        );
      }
      const expectedCashChange = Math.max(0, roundedCashGiven - financials.totalAmount);
      if (
        orderData.cashChange !== undefined &&
        orderData.cashChange !== null &&
        roundRupiah(orderData.cashChange) !== roundedCashGiven - financials.totalAmount
      ) {
        discrepancyReasons.push(
          `Nominal kembalian (${roundRupiah(orderData.cashChange)}) tidak konsisten dengan selisih cashGiven (${roundedCashGiven}) dan total server (${financials.totalAmount}).`
        );
      }
      resolvedCashGiven = roundedCashGiven;
      resolvedCashChange =
        orderData.cashChange !== undefined && orderData.cashChange !== null
          ? roundRupiah(orderData.cashChange)
          : expectedCashChange;
    } else {
      resolvedCashGiven = financials.totalAmount;
      resolvedCashChange = 0;
    }
  } else {
    if (
      orderData.cashGiven !== undefined &&
      orderData.cashGiven !== null &&
      roundRupiah(orderData.cashGiven) !== financials.totalAmount
    ) {
      discrepancyReasons.push(
        `Nominal pembayaran non-tunai (${roundRupiah(orderData.cashGiven)}) tidak konsisten dengan total server (${financials.totalAmount}).`
      );
    }
    if (
      orderData.cashChange !== undefined &&
      orderData.cashChange !== null &&
      roundRupiah(orderData.cashChange) !== 0
    ) {
      return {
        valid: false,
        status: 400,
        error: 'Transaksi non-tunai tidak boleh memiliki kembalian tunai (cashChange).'
      };
    }
  }

  // Server reception timestamp & offline integrity checks (per-device sequence gap + clock drift)
  const receivedAtDate = new Date();
  const receivedAtIso = receivedAtDate.toISOString();
  const cleanDeviceId =
    typeof orderData.deviceId === 'string' && orderData.deviceId.trim().length > 0
      ? orderData.deviceId.trim()
      : undefined;
  const cleanDeviceSeq =
    typeof orderData.deviceSequence === 'number' &&
    Number.isInteger(orderData.deviceSequence) &&
    orderData.deviceSequence >= 0
      ? orderData.deviceSequence
      : undefined;

  const syncFlags: NonNullable<Order['syncFlags']> = {
    ...(orderData.syncFlags || {})
  };

  if (cleanDeviceId && cleanDeviceSeq !== undefined) {
    const dbDeviceOrders = await tx
      .select({
        id: schema.orders.id,
        deviceSequence: schema.orders.deviceSequence
      })
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.tenantId, user.tenantId),
          eq(schema.orders.deviceId, cleanDeviceId)
        )
      );

    let maxPriorSequence: number | null = null;
    for (const row of dbDeviceOrders) {
      if (row.id === orderData.id) continue;
      if (typeof row.deviceSequence === 'number' && Number.isFinite(row.deviceSequence)) {
        if (maxPriorSequence === null || row.deviceSequence > maxPriorSequence) {
          maxPriorSequence = row.deviceSequence;
        }
      }
    }

    const batchItems = (item as { _batchItems?: OutboxItem[] })._batchItems;
    if (Array.isArray(batchItems)) {
      for (const bItem of batchItems) {
        if (bItem.id === item.id) break;
        if (bItem.type === 'ORDER' && bItem.payload) {
          const bPayload = bItem.payload as Order;
          if (
            bPayload.deviceId === cleanDeviceId &&
            bPayload.id !== orderData.id &&
            typeof bPayload.deviceSequence === 'number' &&
            Number.isFinite(bPayload.deviceSequence)
          ) {
            if (maxPriorSequence === null || bPayload.deviceSequence > maxPriorSequence) {
              maxPriorSequence = bPayload.deviceSequence;
            }
          }
        }
      }
    }

    const expectedSequence = maxPriorSequence !== null ? maxPriorSequence + 1 : 1;
    if (cleanDeviceSeq !== expectedSequence) {
      syncFlags.sequenceGap = true;
      syncFlags.expectedSequence = expectedSequence;
      syncFlags.receivedSequence = cleanDeviceSeq;
    } else {
      syncFlags.sequenceGap = false;
      syncFlags.expectedSequence = expectedSequence;
      syncFlags.receivedSequence = cleanDeviceSeq;
    }
  }

  const clientTimestampRaw =
    (orderData as { offlineCreatedAt?: string }).offlineCreatedAt || orderData.createdAt;
  if (clientTimestampRaw && typeof clientTimestampRaw === 'string') {
    const clientMs = new Date(clientTimestampRaw).getTime();
    if (Number.isFinite(clientMs)) {
      const timeDriftSeconds = Math.round(Math.abs(receivedAtDate.getTime() - clientMs) / 1000);
      syncFlags.timeDriftSeconds = timeDriftSeconds;
      // Flag if client clock and server reception differ by more than 15 minutes (900 seconds)
      if (timeDriftSeconds > 900) {
        syncFlags.timeDriftFlagged = true;
      }
    }
  }

  const isQuarantinedForReview = discrepancyReasons.length > 0;
  if (isQuarantinedForReview) {
    syncFlags.quarantined = true;
    syncFlags.quarantineReason = discrepancyReasons.join(' | ');
  }

  const hasAnySyncFlag =
    syncFlags.sequenceGap !== undefined ||
    syncFlags.timeDriftSeconds !== undefined ||
    syncFlags.timeDriftFlagged !== undefined ||
    syncFlags.quarantined !== undefined;

  const effectiveEmployeeId =
    user.role === 'KARYAWAN' ? user.userId : orderData.employeeId || user.userId;
  const effectiveEmployeeName =
    user.role === 'KARYAWAN' ? user.name : orderData.employeeName || user.name;

  const authoritativeOrder: Order = {
    ...orderData,
    tenantId: user.tenantId,
    outletId: orderData.outletId,
    employeeId: effectiveEmployeeId,
    employeeName: effectiveEmployeeName,
    shiftId: orderData.shiftId || 'shift_default',
    orderNumber: orderData.orderNumber || `ORD-${orderData.id}`,
    orderType: orderData.orderType || 'DINE_IN',
    items: authoritativeItems,
    subtotal: financials.subtotal,
    discountAmount: financials.discountAmount,
    taxAmount: financials.taxAmount,
    serviceChargeAmount: financials.serviceChargeAmount,
    totalAmount: financials.totalAmount,
    totalHPP: authoritativeTotalHPP,
    netProfit: authoritativeNetProfit,
    paymentMethod: resolvedPaymentMethod,
    paymentStatus: 'PAID',
    transactionStatus: isQuarantinedForReview ? 'NEEDS_REVIEW' : 'COMPLETED',
    paymentReference: rawPaymentRef || undefined,
    cashGiven: resolvedCashGiven,
    cashChange: resolvedCashChange,
    deviceId: cleanDeviceId,
    deviceSequence: cleanDeviceSeq,
    receivedAt: receivedAtIso,
    syncFlags: hasAnySyncFlag ? syncFlags : undefined,
    createdAt: orderData.createdAt || receivedAtIso
  };

  return {
    valid: true,
    effectiveOutletId: outletCheck.effectiveOutletId,
    resolvedOrder: {
      order: authoritativeOrder,
      consumptionsByItem
    }
  };
}
