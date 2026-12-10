import type { UnitType } from '../types';

export interface IngredientUnitOption {
  value: UnitType;
  label: string;
  shortLabel: string;
}

export interface IngredientUnitGroup {
  groupLabel: string;
  options: IngredientUnitOption[];
}

export const INGREDIENT_UNIT_GROUPS: IngredientUnitGroup[] = [
  {
    groupLabel: 'Berat (Massa)',
    options: [
      { value: 'mg', label: 'miligram (mg)', shortLabel: 'mg' },
      { value: 'g', label: 'gram (g)', shortLabel: 'g' },
      { value: 'ons', label: 'ons / 100g (ons)', shortLabel: 'ons' },
      { value: 'kg', label: 'kilogram (kg)', shortLabel: 'kg' }
    ]
  },
  {
    groupLabel: 'Volume (Cairan)',
    options: [
      { value: 'ml', label: 'mililiter (ml)', shortLabel: 'ml' },
      { value: 'cl', label: 'sentiliter (cl)', shortLabel: 'cl' },
      { value: 'l', label: 'liter (l)', shortLabel: 'l' },
      { value: 'galon', label: 'galon (galon)', shortLabel: 'galon' }
    ]
  },
  {
    groupLabel: 'Panjang',
    options: [
      { value: 'mm', label: 'milimeter (mm)', shortLabel: 'mm' },
      { value: 'cm', label: 'sentimeter (cm)', shortLabel: 'cm' },
      { value: 'm', label: 'meter (m)', shortLabel: 'm' },
      { value: 'km', label: 'kilometer (km)', shortLabel: 'km' },
      { value: 'inch', label: 'inci (inch)', shortLabel: 'inch' }
    ]
  },
  {
    groupLabel: 'Takaran Bar & Dapur',
    options: [
      { value: 'shot', label: 'shot (shot)', shortLabel: 'shot' },
      { value: 'pump', label: 'pump (pump)', shortLabel: 'pump' },
      { value: 'scoop', label: 'scoop (scoop)', shortLabel: 'scoop' },
      { value: 'sdt', label: 'sendok teh (sdt)', shortLabel: 'sdt' },
      { value: 'sdm', label: 'sendok makan (sdm)', shortLabel: 'sdm' },
      { value: 'porsi', label: 'porsi (porsi)', shortLabel: 'porsi' },
      { value: 'slice', label: 'potong / slice (slice)', shortLabel: 'slice' },
      { value: 'butir', label: 'butir (butir)', shortLabel: 'butir' },
      { value: 'lembar', label: 'lembar (lembar)', shortLabel: 'lembar' }
    ]
  },
  {
    groupLabel: 'Satuan Hitung & Kemasan',
    options: [
      { value: 'pcs', label: 'pieces / buah (pcs)', shortLabel: 'pcs' },
      { value: 'cup', label: 'cup / gelas (cup)', shortLabel: 'cup' },
      { value: 'sachet', label: 'sachet (sachet)', shortLabel: 'sachet' },
      { value: 'pack', label: 'pack / bungkus (pack)', shortLabel: 'pack' },
      { value: 'bag', label: 'bag / kantong (bag)', shortLabel: 'bag' },
      { value: 'botol', label: 'botol (botol)', shortLabel: 'botol' },
      { value: 'kaleng', label: 'kaleng (kaleng)', shortLabel: 'kaleng' },
      { value: 'box', label: 'box / kotak (box)', shortLabel: 'box' },
      { value: 'karton', label: 'karton / dus (karton)', shortLabel: 'karton' },
      { value: 'tray', label: 'tray (tray)', shortLabel: 'tray' },
      { value: 'roll', label: 'roll (roll)', shortLabel: 'roll' },
      { value: 'lusin', label: 'lusin / 12 pcs (lusin)', shortLabel: 'lusin' }
    ]
  }
];

export const ALL_INGREDIENT_UNITS: UnitType[] = INGREDIENT_UNIT_GROUPS.flatMap((group) =>
  group.options.map((opt) => opt.value)
);
