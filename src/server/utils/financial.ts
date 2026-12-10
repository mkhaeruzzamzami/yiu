import type { UnitType } from '../../types';
import { ALL_INGREDIENT_UNITS } from '../../shared/units';

export const SUPPORTED_UNITS = new Set<UnitType>(ALL_INGREDIENT_UNITS);

const UNIT_ALIASES: Record<string, UnitType> = {
  l: 'l',
  liter: 'l',
  litre: 'l',
  ml: 'ml',
  mililiter: 'ml',
  cl: 'cl',
  sentiliter: 'cl',
  mg: 'mg',
  miligram: 'mg',
  g: 'g',
  gr: 'g',
  gram: 'g',
  ons: 'ons',
  hg: 'ons',
  kg: 'kg',
  kilogram: 'kg',
  pcs: 'pcs',
  pc: 'pcs',
  buah: 'pcs',
  dus: 'karton',
  kotak: 'box',
  bungkus: 'pack',
  kantong: 'bag',
  gelas: 'cup',
  potong: 'slice',
  mm: 'mm',
  milimeter: 'mm',
  cm: 'cm',
  sentimeter: 'cm',
  centimeter: 'cm',
  m: 'm',
  meter: 'm',
  km: 'km',
  kilometer: 'km',
  inch: 'inch',
  in: 'inch',
  inci: 'inch'
};

const MASS_TO_GRAMS: Partial<Record<UnitType, number>> = {
  mg: 0.001,
  g: 1,
  ons: 100,
  kg: 1000
};

const VOLUME_TO_ML: Partial<Record<UnitType, number>> = {
  ml: 1,
  cl: 10,
  l: 1000
};

const LENGTH_TO_METERS: Partial<Record<UnitType, number>> = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  km: 1000,
  inch: 0.0254
};

const COUNT_TO_PCS: Partial<Record<UnitType, number>> = {
  pcs: 1,
  lusin: 12
};

/**
 * Validates and normalizes an ingredient/recipe unit against SUPPORTED_UNITS.
 * Any unknown unit is rejected.
 */
export function normalizeUnit(unitRaw: unknown): {
  valid: boolean;
  unit?: UnitType;
  error?: string;
} {
  if (typeof unitRaw !== 'string' || unitRaw.trim() === '') {
    return {
      valid: false,
      error: 'Satuan pengukuran wajib dipilih atau diisi dengan satuan yang valid.'
    };
  }

  const trimmed = unitRaw.trim();
  const lowered = trimmed.toLowerCase();
  const normalized = UNIT_ALIASES[lowered] ?? lowered;

  if (!SUPPORTED_UNITS.has(normalized as UnitType)) {
    return {
      valid: false,
      error: `Satuan "${trimmed}" tidak dikenal atau tidak didukung.`
    };
  }

  return {
    valid: true,
    unit: normalized as UnitType
  };
}

/**
 * Validates that a value is a strict finite number (rejects NaN, Infinity, strings, booleans, objects, null/undefined).
 */
export function isStrictFiniteNumber(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

/**
 * Validates that a value is a strict positive finite number (> 0).
 */
export function isStrictPositiveNumber(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0;
}

/**
 * Validates that a value is a strict positive finite integer (1, 2, 3, ...).
 */
export function isStrictPositiveInteger(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && Number.isInteger(val) && val > 0;
}

/**
 * Validates that a value is a strict non-negative finite number (>= 0).
 */
export function isStrictNonNegativeNumber(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

/**
 * Converts a positive/non-negative quantity from `fromUnitRaw` to `toUnitRaw`.
 * Explicitly supports:
 * - Same unit (exact 1:1)
 * - Mass: mg <-> g <-> ons <-> kg
 * - Volume: ml <-> cl <-> l
 * - Count: pcs <-> lusin (1 lusin = 12 pcs)
 * Rejects unknown units, cross-dimension conversions (e.g. g <-> ml, pcs <-> g), or invalid amounts.
 */
export function convertUnitAmount(
  amount: unknown,
  fromUnitRaw: unknown,
  toUnitRaw: unknown,
  requirePositive = true
): {
  valid: boolean;
  convertedAmount?: number;
  fromUnit?: UnitType;
  toUnit?: UnitType;
  error?: string;
} {
  if (requirePositive ? !isStrictPositiveNumber(amount) : !isStrictNonNegativeNumber(amount)) {
    return {
      valid: false,
      error: 'Kuantitas harus berupa angka finite positif yang valid.'
    };
  }

  const fromCheck = normalizeUnit(fromUnitRaw);
  if (!fromCheck.valid || !fromCheck.unit) {
    return { valid: false, error: fromCheck.error };
  }

  const toCheck = normalizeUnit(toUnitRaw);
  if (!toCheck.valid || !toCheck.unit) {
    return { valid: false, error: toCheck.error };
  }

  const fromUnit = fromCheck.unit;
  const toUnit = toCheck.unit;
  const numericAmount = amount as number;

  if (fromUnit === toUnit) {
    return {
      valid: true,
      convertedAmount: numericAmount,
      fromUnit,
      toUnit
    };
  }

  let converted: number | null = null;

  const fromMass = MASS_TO_GRAMS[fromUnit];
  const toMass = MASS_TO_GRAMS[toUnit];
  const fromVol = VOLUME_TO_ML[fromUnit];
  const toVol = VOLUME_TO_ML[toUnit];
  const fromLen = LENGTH_TO_METERS[fromUnit];
  const toLen = LENGTH_TO_METERS[toUnit];
  const fromCount = COUNT_TO_PCS[fromUnit];
  const toCount = COUNT_TO_PCS[toUnit];

  if (fromMass !== undefined && toMass !== undefined) {
    converted = Number(((numericAmount * fromMass) / toMass).toFixed(9));
  } else if (fromVol !== undefined && toVol !== undefined) {
    converted = Number(((numericAmount * fromVol) / toVol).toFixed(9));
  } else if (fromLen !== undefined && toLen !== undefined) {
    converted = Number(((numericAmount * fromLen) / toLen).toFixed(9));
  } else if (fromCount !== undefined && toCount !== undefined) {
    converted = Number(((numericAmount * fromCount) / toCount).toFixed(9));
  }

  if (converted === null || !Number.isFinite(converted) || converted < 0) {
    return {
      valid: false,
      error: `Konversi satuan tidak kompatibel antara "${fromUnit}" dan "${toUnit}".`
    };
  }

  return {
    valid: true,
    convertedAmount: converted,
    fromUnit,
    toUnit
  };
}
