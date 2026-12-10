import type {
  AssetCategory,
  AssetCondition,
  AssetMovementType,
  InventoryAsset,
  InventoryAssetMovement
} from '../../types';
import { roundRupiah } from '../../shared/money';
import { STORAGE_KEYS, writeStorage } from './storage';
import type { StoreContext } from './types';

function deriveDominantCondition(
  goodQty: number,
  serviceQty: number,
  damagedQty: number,
  lostQty: number
): AssetCondition {
  const activeTotal = goodQty + serviceQty + damagedQty;
  if (activeTotal <= 0 && lostQty > 0) return 'HILANG';
  if (damagedQty > 0 && goodQty === 0 && serviceQty === 0) return 'RUSAK';
  if (serviceQty > 0 && goodQty === 0) return 'PERLU_SERVIS';
  if (damagedQty > 0) return 'RUSAK';
  if (serviceQty > 0) return 'PERLU_SERVIS';
  return 'BAIK';
}

export function getInventoryAssets(ctx: StoreContext, outletId?: string): InventoryAsset[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  const targetOutletId = outletId || ctx.state.currentOutletId || ctx.getCurrentOutlet()?.id;
  return ctx.state.inventoryAssets.filter(
    (a) => a.tenantId === user.tenantId && (!targetOutletId || a.outletId === targetOutletId)
  );
}

export function getInventoryAssetMovements(
  ctx: StoreContext,
  outletId?: string
): InventoryAssetMovement[] {
  const user = ctx.getCurrentUser();
  if (!user) return [];
  const targetOutletId = outletId || ctx.state.currentOutletId || ctx.getCurrentOutlet()?.id;
  return ctx.state.inventoryAssetMovements.filter(
    (m) => m.tenantId === user.tenantId && (!targetOutletId || m.outletId === targetOutletId)
  );
}

export function addInventoryAsset(
  ctx: StoreContext,
  data: {
    outletId?: string;
    assetCode?: string;
    name: string;
    category: AssetCategory;
    unit: string;
    quantity: number;
    condition?: AssetCondition;
    unitValue: number;
    location?: string;
    notes?: string;
  }
): InventoryAsset {
  const user = ctx.getCurrentUser();
  const outlet = ctx.getCurrentOutlet();
  if (!user || user.role === 'KARYAWAN') {
    throw new Error('Hanya Owner atau Admin yang dapat menambah aset inventaris.');
  }

  const effectiveOutletId = data.outletId || outlet?.id;
  if (!effectiveOutletId) throw new Error('Outlet aktif belum dipilih.');

  const qty = Math.max(0, Math.round(Number(data.quantity) || 0));
  const initCondition: AssetCondition = data.condition || 'BAIK';
  const goodQty = initCondition === 'BAIK' ? qty : 0;
  const serviceQty = initCondition === 'PERLU_SERVIS' ? qty : 0;
  const damagedQty = initCondition === 'RUSAK' ? qty : 0;
  const lostQty = initCondition === 'HILANG' ? qty : 0;
  const activeQty = goodQty + serviceQty + damagedQty;

  const existingCount = ctx.state.inventoryAssets.filter((a) => a.tenantId === user.tenantId).length;
  const generatedCode =
    data.assetCode?.trim() || `AST-${String(existingCount + 1).padStart(3, '0')}`;
  const nowIso = new Date().toISOString();

  const asset: InventoryAsset = {
    id: 'ast_' + Math.random().toString(36).substring(2, 9),
    tenantId: user.tenantId,
    outletId: effectiveOutletId,
    assetCode: generatedCode,
    name: data.name.trim(),
    category: data.category.trim() || 'Lainnya',
    unit: data.unit.trim() || 'unit',
    quantity: activeQty,
    goodQuantity: goodQty,
    serviceNeededQuantity: serviceQty,
    damagedQuantity: damagedQty,
    lostQuantity: lostQty,
    condition: initCondition,
    unitValue: Math.max(0, roundRupiah(data.unitValue || 0)),
    location: data.location?.trim() || undefined,
    notes: data.notes?.trim() || undefined,
    lastUpdatedAt: nowIso,
    createdAt: nowIso
  };

  ctx.state.inventoryAssets.unshift(asset);
  writeStorage(STORAGE_KEYS.INVENTORY_ASSETS, ctx.state.inventoryAssets);

  ctx.enqueueOutboxItem(
    {
      id: 'obx_ast_' + asset.id,
      tenantId: user.tenantId,
      type: 'INVENTORY_ASSET',
      payload: { ...asset, idempotencyKey: 'idem_ast_create_' + asset.id },
      status: 'PENDING',
      retryCount: 0,
      createdAt: nowIso
    },
    qty === 0
  );

  if (qty > 0) {
    const initMovement: InventoryAssetMovement = {
      id: 'amv_' + Math.random().toString(36).substring(2, 9),
      tenantId: user.tenantId,
      outletId: effectiveOutletId,
      assetId: asset.id,
      assetCode: asset.assetCode,
      assetName: asset.name,
      type: initCondition === 'HILANG' ? 'HILANG' : initCondition === 'RUSAK' ? 'RUSAK' : 'MASUK',
      quantity: qty,
      previousQuantity: 0,
      resultingQuantity: activeQty,
      conditionAfter: initCondition,
      reason: data.notes?.trim() || 'Pencatatan awal aset inventaris outlet',
      performedBy: user.name,
      timestamp: nowIso
    };
    ctx.state.inventoryAssetMovements.unshift(initMovement);
    writeStorage(STORAGE_KEYS.INVENTORY_ASSET_MOVEMENTS, ctx.state.inventoryAssetMovements);

    ctx.enqueueOutboxItem({
      id: 'obx_amv_' + initMovement.id,
      tenantId: user.tenantId,
      type: 'INVENTORY_ASSET_MOVEMENT',
      payload: { ...initMovement, idempotencyKey: 'idem_amv_' + initMovement.id },
      status: 'PENDING',
      retryCount: 0,
      createdAt: nowIso
    });
  }

  ctx.logAudit(
    user.tenantId,
    'ADD_INVENTORY_ASSET',
    'INVENTORY',
    user.name,
    `Menambah aset inventaris: ${asset.name} (${asset.assetCode}) sebanyak ${qty} ${asset.unit}.`
  );
  ctx.notify();
  return asset;
}

export function updateInventoryAsset(
  ctx: StoreContext,
  assetId: string,
  updates: Partial<
    Pick<
      InventoryAsset,
      | 'assetCode'
      | 'name'
      | 'category'
      | 'unit'
      | 'unitValue'
      | 'location'
      | 'notes'
      | 'goodQuantity'
      | 'serviceNeededQuantity'
      | 'damagedQuantity'
      | 'lostQuantity'
      | 'condition'
    >
  >
): InventoryAsset {
  const user = ctx.getCurrentUser();
  if (!user || user.role === 'KARYAWAN') {
    throw new Error('Hanya Owner atau Admin yang dapat memperbarui aset inventaris.');
  }

  const idx = ctx.state.inventoryAssets.findIndex((a) => a.id === assetId && a.tenantId === user.tenantId);
  const prev = idx >= 0 ? ctx.state.inventoryAssets[idx] : undefined;
  if (!prev) throw new Error('Aset inventaris tidak ditemukan.');

  const goodQty = Math.max(0, Math.round(updates.goodQuantity ?? prev.goodQuantity));
  const serviceQty = Math.max(0, Math.round(updates.serviceNeededQuantity ?? prev.serviceNeededQuantity));
  const damagedQty = Math.max(0, Math.round(updates.damagedQuantity ?? prev.damagedQuantity));
  const lostQty = Math.max(0, Math.round(updates.lostQuantity ?? prev.lostQuantity));
  const activeQty = goodQty + serviceQty + damagedQty;
  const nowIso = new Date().toISOString();

  const nextCondition =
    updates.condition || deriveDominantCondition(goodQty, serviceQty, damagedQty, lostQty);

  const updated: InventoryAsset = {
    ...prev,
    ...updates,
    assetCode: updates.assetCode !== undefined ? updates.assetCode.trim() || prev.assetCode : prev.assetCode,
    name: updates.name !== undefined ? updates.name.trim() || prev.name : prev.name,
    unit: updates.unit !== undefined ? updates.unit.trim() || prev.unit : prev.unit,
    unitValue: updates.unitValue !== undefined ? Math.max(0, roundRupiah(updates.unitValue)) : prev.unitValue,
    goodQuantity: goodQty,
    serviceNeededQuantity: serviceQty,
    damagedQuantity: damagedQty,
    lostQuantity: lostQty,
    quantity: activeQty,
    condition: nextCondition,
    lastUpdatedAt: nowIso
  };

  ctx.state.inventoryAssets[idx] = updated;
  writeStorage(STORAGE_KEYS.INVENTORY_ASSETS, ctx.state.inventoryAssets);

  ctx.enqueueOutboxItem({
    id: 'obx_ast_upd_' + updated.id + '_' + Date.now(),
    tenantId: user.tenantId,
    type: 'INVENTORY_ASSET',
    payload: { ...updated, idempotencyKey: 'idem_ast_upd_' + updated.id + '_' + nowIso },
    status: 'PENDING',
    retryCount: 0,
    createdAt: nowIso
  });

  ctx.logAudit(
    user.tenantId,
    'UPDATE_INVENTORY_ASSET',
    'INVENTORY',
    user.name,
    `Memperbarui detail & kondisi aset ${updated.name} (${updated.assetCode}): ${updated.quantity} ${updated.unit} aktif.`
  );
  ctx.notify();
  return updated;
}

export function recordAssetMovement(
  ctx: StoreContext,
  params: {
    assetId: string;
    type: AssetMovementType;
    quantity: number;
    conditionAfter?: AssetCondition;
    reason: string;
  }
): InventoryAssetMovement {
  const user = ctx.getCurrentUser();
  if (!user || user.role === 'KARYAWAN') {
    throw new Error('Hanya Owner atau Admin yang dapat mencatat pergerakan aset inventaris.');
  }

  const idx = ctx.state.inventoryAssets.findIndex(
    (a) => a.id === params.assetId && a.tenantId === user.tenantId
  );
  const existing = idx >= 0 ? ctx.state.inventoryAssets[idx] : undefined;
  if (!existing) throw new Error('Aset inventaris tidak ditemukan.');

  const qty = Math.round(Number(params.quantity));
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new Error('Jumlah unit pergerakan harus lebih dari 0.');
  }

  const asset = { ...existing };
  const prevQty = asset.quantity;
  const nowIso = new Date().toISOString();

  let goodQty = asset.goodQuantity;
  let serviceQty = asset.serviceNeededQuantity;
  let damagedQty = asset.damagedQuantity;
  let lostQty = asset.lostQuantity;

  if (params.type === 'MASUK') {
    const targetCond = params.conditionAfter || 'BAIK';
    if (targetCond === 'PERLU_SERVIS') serviceQty += qty;
    else if (targetCond === 'RUSAK') damagedQty += qty;
    else goodQty += qty;
  } else if (params.type === 'KELUAR') {
    if (qty > asset.quantity) {
      throw new Error(`Jumlah keluar melebihi persediaan aktif (${asset.quantity} ${asset.unit}).`);
    }
    let rem = qty;
    const fromGood = Math.min(rem, goodQty);
    goodQty -= fromGood;
    rem -= fromGood;
    if (rem > 0) {
      const fromService = Math.min(rem, serviceQty);
      serviceQty -= fromService;
      rem -= fromService;
    }
    if (rem > 0) {
      const fromDamaged = Math.min(rem, damagedQty);
      damagedQty -= fromDamaged;
    }
  } else if (params.type === 'RUSAK') {
    const availableToMark = goodQty + serviceQty;
    if (qty > availableToMark) {
      throw new Error(
        `Hanya tersedia ${availableToMark} ${asset.unit} dalam kondisi baik/servis untuk ditandai rusak.`
      );
    }
    let rem = qty;
    const fromGood = Math.min(rem, goodQty);
    goodQty -= fromGood;
    rem -= fromGood;
    if (rem > 0) {
      const fromService = Math.min(rem, serviceQty);
      serviceQty -= fromService;
    }
    if (params.conditionAfter === 'PERLU_SERVIS') serviceQty += qty;
    else damagedQty += qty;
  } else if (params.type === 'HILANG') {
    if (qty > asset.quantity) {
      throw new Error(
        `Jumlah hilang melebihi total unit aktif di outlet (${asset.quantity} ${asset.unit}).`
      );
    }
    let rem = qty;
    const fromGood = Math.min(rem, goodQty);
    goodQty -= fromGood;
    rem -= fromGood;
    if (rem > 0) {
      const fromService = Math.min(rem, serviceQty);
      serviceQty -= fromService;
      rem -= fromService;
    }
    if (rem > 0) {
      const fromDamaged = Math.min(rem, damagedQty);
      damagedQty -= fromDamaged;
    }
    lostQty += qty;
  } else if (params.type === 'PENYESUAIAN') {
    if (params.conditionAfter === 'BAIK') {
      const repairable = damagedQty + serviceQty;
      if (repairable > 0) {
        let rem = Math.min(qty, repairable);
        const fromDamaged = Math.min(rem, damagedQty);
        damagedQty -= fromDamaged;
        rem -= fromDamaged;
        const fromService = Math.min(rem, serviceQty);
        serviceQty -= fromService;
        goodQty += fromDamaged + fromService;
      } else {
        goodQty = qty;
      }
    } else if (params.conditionAfter === 'PERLU_SERVIS') {
      const fromGood = Math.min(qty, goodQty);
      goodQty -= fromGood;
      serviceQty += fromGood;
    }
  }

  const nextActiveQty = goodQty + serviceQty + damagedQty;
  const derivedCondition = deriveDominantCondition(goodQty, serviceQty, damagedQty, lostQty);
  const movementConditionAfter = params.conditionAfter || derivedCondition;

  const updatedAsset: InventoryAsset = {
    ...asset,
    goodQuantity: goodQty,
    serviceNeededQuantity: serviceQty,
    damagedQuantity: damagedQty,
    lostQuantity: lostQty,
    quantity: nextActiveQty,
    condition: derivedCondition,
    lastUpdatedAt: nowIso
  };

  const movement: InventoryAssetMovement = {
    id: 'amv_' + Math.random().toString(36).substring(2, 9),
    tenantId: user.tenantId,
    outletId: asset.outletId,
    assetId: asset.id,
    assetCode: asset.assetCode,
    assetName: asset.name,
    type: params.type,
    quantity: qty,
    previousQuantity: prevQty,
    resultingQuantity: nextActiveQty,
    conditionAfter: movementConditionAfter,
    reason: params.reason.trim() || `Pergerakan aset (${params.type})`,
    performedBy: user.name,
    timestamp: nowIso
  };

  ctx.state.inventoryAssets[idx] = updatedAsset;
  ctx.state.inventoryAssetMovements.unshift(movement);

  writeStorage(STORAGE_KEYS.INVENTORY_ASSETS, ctx.state.inventoryAssets);
  writeStorage(STORAGE_KEYS.INVENTORY_ASSET_MOVEMENTS, ctx.state.inventoryAssetMovements);

  ctx.enqueueOutboxItem(
    {
      id: 'obx_ast_mvt_' + movement.id,
      tenantId: user.tenantId,
      type: 'INVENTORY_ASSET',
      payload: { ...updatedAsset, idempotencyKey: 'idem_ast_sync_' + movement.id },
      status: 'PENDING',
      retryCount: 0,
      createdAt: nowIso
    },
    false
  );

  ctx.enqueueOutboxItem({
    id: 'obx_amv_' + movement.id,
    tenantId: user.tenantId,
    type: 'INVENTORY_ASSET_MOVEMENT',
    payload: { ...movement, idempotencyKey: 'idem_amv_' + movement.id },
    status: 'PENDING',
    retryCount: 0,
    createdAt: nowIso
  });

  ctx.logAudit(
    user.tenantId,
    `ASSET_${params.type}`,
    'INVENTORY',
    user.name,
    `Aset ${asset.name} (${asset.assetCode}) [${params.type}] ${qty} ${asset.unit}: ${movement.reason}`
  );
  ctx.notify();
  return movement;
}
