import type { StoreContext } from './types';
import { addIngredient, addProduct } from './catalogActions';

export function loadStandardCoffeeShopStarterPack(ctx: StoreContext): void {
  const user = ctx.getCurrentUser();
  const outlet = ctx.getCurrentOutlet();
  if (!user || !outlet) return;

  const arabicaBeans = addIngredient(ctx, {
    outletId: outlet.id,
    name: 'Biji Kopi Arabika House Blend',
    category: 'Kopi',
    unit: 'g',
    costPerUnit: 250,
    currentStock: 2500,
    minimumStock: 500,
    supplierName: 'Kopi Nusantara Roastery'
  });

  const freshMilk = addIngredient(ctx, {
    outletId: outlet.id,
    name: 'Susu Fresh Milk Pasteurisasi',
    category: 'Susu',
    unit: 'ml',
    costPerUnit: 20,
    currentStock: 10000,
    minimumStock: 2000,
    supplierName: 'Diamond / Greenfields'
  });

  const arenSyrup = addIngredient(ctx, {
    outletId: outlet.id,
    name: 'Gula Aren Cair Premium',
    category: 'Sirup',
    unit: 'ml',
    costPerUnit: 35,
    currentStock: 3000,
    minimumStock: 500,
    supplierName: 'Aren Wangi Indonesia'
  });

  const cup16oz = addIngredient(ctx, {
    outletId: outlet.id,
    name: 'Paper Cup 16oz + Tutup Lid',
    category: 'Kemasan',
    unit: 'pcs',
    costPerUnit: 850,
    currentStock: 200,
    minimumStock: 50,
    supplierName: 'Packindo Supplier'
  });

  addProduct(ctx, {
    outletId: outlet.id,
    name: 'Es Kopi Susu Gula Aren',
    category: 'Milk Based',
    basePrice: 22000,
    description: 'Espresso ganda dipadu susu creamy dan manisnya gula aren murni khas Khaeflow.',
    isAvailable: true,
    variants: [
      { id: 'v1', name: 'Regular (12oz)', priceAdjustment: 0, hppAdjustment: 0 },
      { id: 'v2', name: 'Large (16oz)', priceAdjustment: 4000, hppAdjustment: 1200 }
    ],
    modifiers: [
      { id: 'm1', name: 'Extra Shot Espresso', price: 5000 },
      { id: 'm2', name: 'Ganti Oat Milk (+Oat)', price: 8000 },
      { id: 'm3', name: 'Less Sugar 50%', price: 0 }
    ],
    recipe: {
      id: 'rcp_1',
      productId: '',
      items: [
        { ingredientId: arabicaBeans.id, ingredientName: arabicaBeans.name, amount: 18, unit: 'g', cost: 18 * 250 },
        { ingredientId: freshMilk.id, ingredientName: freshMilk.name, amount: 120, unit: 'ml', cost: 120 * 20 },
        { ingredientId: arenSyrup.id, ingredientName: arenSyrup.name, amount: 25, unit: 'ml', cost: 25 * 35 },
        { ingredientId: cup16oz.id, ingredientName: cup16oz.name, amount: 1, unit: 'pcs', cost: 850 }
      ],
      totalHPP: 18 * 250 + 120 * 20 + 25 * 35 + 850,
      updatedAt: new Date().toISOString()
    }
  });

  addProduct(ctx, {
    outletId: outlet.id,
    name: 'Caffe Latte',
    category: 'Milk Based',
    basePrice: 26000,
    description: 'Espresso halus dengan busa susu sutra bertekstur microfoam latte art.',
    isAvailable: true,
    variants: [
      { id: 'v_hot', name: 'Hot Latte', priceAdjustment: 0, hppAdjustment: 0 },
      { id: 'v_ice', name: 'Iced Latte', priceAdjustment: 2000, hppAdjustment: 300 }
    ],
    modifiers: [
      { id: 'm_caramel', name: 'Caramel Syrup', price: 5000 },
      { id: 'm_vanilla', name: 'Vanilla Syrup', price: 5000 }
    ],
    recipe: {
      id: 'rcp_2',
      productId: '',
      items: [
        { ingredientId: arabicaBeans.id, ingredientName: arabicaBeans.name, amount: 18, unit: 'g', cost: 18 * 250 },
        { ingredientId: freshMilk.id, ingredientName: freshMilk.name, amount: 160, unit: 'ml', cost: 160 * 20 },
        { ingredientId: cup16oz.id, ingredientName: cup16oz.name, amount: 1, unit: 'pcs', cost: 850 }
      ],
      totalHPP: 18 * 250 + 160 * 20 + 850,
      updatedAt: new Date().toISOString()
    }
  });

  addProduct(ctx, {
    outletId: outlet.id,
    name: 'Americano / Long Black',
    category: 'Espresso Based',
    basePrice: 18000,
    description: 'Double shot espresso aromatik dipadu air mineral segar, kaya rasa dan berkarakter.',
    isAvailable: true,
    variants: [
      { id: 'v_amh', name: 'Hot Americano', priceAdjustment: 0, hppAdjustment: 0 },
      { id: 'v_ami', name: 'Iced Americano', priceAdjustment: 2000, hppAdjustment: 200 }
    ],
    modifiers: [],
    recipe: {
      id: 'rcp_3',
      productId: '',
      items: [
        { ingredientId: arabicaBeans.id, ingredientName: arabicaBeans.name, amount: 18, unit: 'g', cost: 18 * 250 },
        { ingredientId: cup16oz.id, ingredientName: cup16oz.name, amount: 1, unit: 'pcs', cost: 850 }
      ],
      totalHPP: 18 * 250 + 850,
      updatedAt: new Date().toISOString()
    }
  });

  ctx.logAudit(
    user.tenantId,
    'LOAD_STARTER_PACK',
    'INVENTORY',
    user.name,
    'Memuat paket awal produk & resep standar operasional bisnis (3 produk, 4 bahan baku).'
  );
}
