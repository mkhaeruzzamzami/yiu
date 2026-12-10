/**
 * Integer-Safe Indonesian Rupiah (IDR) Money & Financial Math Utilities.
 *
 * Indonesian Rupiah has no circulating fractional subunits; all monetary amounts
 * are computed as exact integer Rupiah using scaled integer arithmetic (basis points
 * for percentages, milli-units for fractional ingredient quantities) so IEEE-754
 * floating-point errors (e.g. 0.1 + 0.2 !== 0.3 or 33333 * 0.11) cannot drift totals.
 */

export const BASIS_POINTS_PER_PERCENT = 100; // 1% = 100 bps, 100% = 10_000 bps
export const FULL_PERCENTAGE_BPS = 10_000;
export const MILLI_UNIT_SCALE = 1000;

/**
 * Normalizes a numeric or numeric-string input to an exact integer Rupiah amount.
 * Non-finite inputs return 0 unless `strict` is true (in which case an error is thrown).
 */
export function toIntegerRupiah(value: unknown, strict = false): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      if (strict) throw new RangeError('Nominal Rupiah harus berupa angka finite.');
      return 0;
    }
    return Math.round(value);
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      if (strict) throw new RangeError('Nominal Rupiah kosong.');
      return 0;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      if (strict) throw new RangeError(`Nominal Rupiah tidak valid: "${trimmed}"`);
      return 0;
    }
    return Math.round(parsed);
  }

  if (strict) {
    throw new RangeError('Tipe nominal Rupiah tidak valid.');
  }
  return 0;
}

/**
 * Alias for `toIntegerRupiah(value)` — keeps integer Rupiah semantics explicit across modules.
 */
export function roundRupiah(value: unknown): number {
  return toIntegerRupiah(value, false);
}

/**
 * Scales fractional ingredient/stock quantities (up to 3 decimals) into exact integer milli-units.
 * Example: 0.125 kg -> 125 milli-kg.
 */
export function toMilliUnits(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value ?? 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * MILLI_UNIT_SCALE);
}

export function fromMilliUnits(milliUnits: number): number {
  if (!Number.isFinite(milliUnits)) return 0;
  return Math.round(milliUnits) / MILLI_UNIT_SCALE;
}

/**
 * Computes `Math.round(baseRupiah * (percentage / 100))` using exact integer basis points
 * (half-up rounding for positive amounts) without IEEE-754 binary fraction drift.
 *
 * Example:
 * - baseRupiah = 100_000, percentage = 11 -> bps = 1100 -> (100_000 * 1100 + 5000) / 10_000 = 11_000
 * - baseRupiah = 15_000, percentage = 10.5 -> bps = 1050 -> round((15_000 * 1050) / 10_000) = 1_575
 */
export function calculatePercentageRupiah(baseRupiah: number, percentage: number): number {
  const safeBase = toIntegerRupiah(baseRupiah);
  if (!Number.isFinite(percentage) || percentage <= 0 || safeBase === 0) {
    return 0;
  }
  const bps = Math.round(percentage * BASIS_POINTS_PER_PERCENT);
  if (bps <= 0) return 0;

  if (safeBase > 0) {
    // Integer half-up division: floor((base * bps + 5000) / 10000)
    // Uses BigInt when product approaches Number.MAX_SAFE_INTEGER
    if (safeBase > 900_000_000_000) {
      const scaled = BigInt(safeBase) * BigInt(bps) + 5000n;
      return Number(scaled / 10000n);
    }
    return Math.floor((safeBase * bps + 5000) / FULL_PERCENTAGE_BPS);
  }

  // Negative amounts round symmetrically away from zero on .5
  const absResult = Math.floor((Math.abs(safeBase) * bps + 5000) / FULL_PERCENTAGE_BPS);
  return -absResult;
}

/**
 * Calculates a line-item total in integer Rupiah (`unitPrice * quantity`),
 * supporting integer quantities as well as up to 3-decimal quantities cleanly.
 */
export function calculateLineTotalRupiah(unitPriceRupiah: number, quantity: number): number {
  const safePrice = toIntegerRupiah(unitPriceRupiah);
  if (!Number.isFinite(quantity) || quantity <= 0 || safePrice === 0) return 0;
  if (Number.isInteger(quantity)) {
    return safePrice * quantity;
  }
  const milliQty = toMilliUnits(quantity);
  return Math.floor((safePrice * milliQty + 500) / MILLI_UNIT_SCALE);
}

/**
 * Calculates clamped discount in integer Rupiah for either FIXED or PERCENTAGE discounts.
 */
export function calculateDiscountRupiah(
  subtotalRupiah: number,
  discountType: 'FIXED' | 'PERCENTAGE',
  discountValue: number
): number {
  const safeSubtotal = Math.max(0, toIntegerRupiah(subtotalRupiah));
  if (safeSubtotal === 0 || !Number.isFinite(discountValue) || discountValue <= 0) {
    return 0;
  }
  const rawDiscount =
    discountType === 'PERCENTAGE'
      ? calculatePercentageRupiah(safeSubtotal, Math.min(100, discountValue))
      : toIntegerRupiah(discountValue);
  return Math.max(0, Math.min(safeSubtotal, rawDiscount));
}

export interface OrderFinancialInput {
  subtotal: number;
  discountAmount?: number;
  discountType?: 'FIXED' | 'PERCENTAGE';
  discountValue?: number;
  isTaxEnabled?: boolean;
  taxPercentage?: number;
  isServiceChargeEnabled?: boolean;
  serviceChargePercentage?: number;
}

export interface OrderFinancialBreakdown {
  subtotal: number;
  discountAmount: number;
  afterDiscount: number;
  taxAmount: number;
  serviceChargeAmount: number;
  totalAmount: number;
}

/**
 * Authoritative integer-Rupiah calculation for POS order subtotal, discount, tax,
 * service charge, and final grand total.
 */
export function calculateOrderFinancials(input: OrderFinancialInput): OrderFinancialBreakdown {
  const subtotal = Math.max(0, toIntegerRupiah(input.subtotal));

  let discountAmount = 0;
  if (typeof input.discountAmount === 'number') {
    discountAmount = Math.max(0, Math.min(subtotal, toIntegerRupiah(input.discountAmount)));
  } else if (input.discountType && typeof input.discountValue === 'number') {
    discountAmount = calculateDiscountRupiah(subtotal, input.discountType, input.discountValue);
  }

  const afterDiscount = Math.max(0, subtotal - discountAmount);
  const taxRate =
    input.isTaxEnabled && Number.isFinite(input.taxPercentage) && (input.taxPercentage ?? 0) > 0
      ? Number(input.taxPercentage)
      : 0;
  const serviceRate =
    input.isServiceChargeEnabled &&
    Number.isFinite(input.serviceChargePercentage) &&
    (input.serviceChargePercentage ?? 0) > 0
      ? Number(input.serviceChargePercentage)
      : 0;

  const taxAmount = calculatePercentageRupiah(afterDiscount, taxRate);
  const serviceChargeAmount = calculatePercentageRupiah(afterDiscount, serviceRate);
  const totalAmount = afterDiscount + taxAmount + serviceChargeAmount;

  return {
    subtotal,
    discountAmount,
    afterDiscount,
    taxAmount,
    serviceChargeAmount,
    totalAmount
  };
}

export interface RefundValidationResult {
  requestedAmount: number;
  newRefundedTotal: number;
  remainingRefundable: number;
  isFullyRefunded: boolean;
  netSalesAfterRefund: number;
}

/**
 * Computes exact integer-Rupiah cumulative and remaining refundable amounts for partial/full refunds.
 */
export function calculateCumulativeRefund(params: {
  orderTotalAmount: number;
  alreadyRefundedAmount: number;
  requestedRefundAmount: number;
}): RefundValidationResult {
  const orderTotal = Math.max(0, toIntegerRupiah(params.orderTotalAmount));
  const alreadyRefunded = Math.max(0, toIntegerRupiah(params.alreadyRefundedAmount));
  const requestedAmount = Math.max(0, toIntegerRupiah(params.requestedRefundAmount));
  const newRefundedTotal = alreadyRefunded + requestedAmount;
  const remainingRefundable = Math.max(0, orderTotal - newRefundedTotal);
  const isFullyRefunded = newRefundedTotal >= orderTotal;
  const netSalesAfterRefund = Math.max(0, orderTotal - newRefundedTotal);

  return {
    requestedAmount,
    newRefundedTotal,
    remainingRefundable,
    isFullyRefunded,
    netSalesAfterRefund
  };
}
