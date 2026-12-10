import React, { useState, useEffect, useMemo, useDeferredValue, useRef } from 'react';
import { repo } from '../../services/store';
import type { Product, OrderItem, ProductVariant, ProductModifier, OrderType } from '../../types';
import { formatIDR } from '../../utils/formatters';
import { calculateOrderFinancials } from '../../shared/money';
import { Button, Input, Modal } from '../common';
import {
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  Lock,
  Coffee,
  PauseCircle,
  PlayCircle,
  UtensilsCrossed,
  Monitor,
  X,
  ArrowRight,
  Tag
} from 'lucide-react';

const areModifiersEqual = (a: ProductModifier[], b: ProductModifier[]): boolean => {
  if (a.length !== b.length) return false;
  if (a.length === 0) return true;
  const idsA = a.map((m) => m.id).sort();
  const idsB = b.map((m) => m.id).sort();
  return idsA.every((id, i) => id === idsB[i]);
};

interface POSTabProps {
  onOpenPayment: (
    items: OrderItem[],
    subtotal: number,
    tax: number,
    serviceCharge: number,
    discount: number,
    total: number,
    orderType: OrderType,
    tableNo?: string,
    customerName?: string,
    discountType?: 'FIXED' | 'PERCENTAGE',
    discountValue?: number
  ) => void;
  onOpenShiftModal: () => void;
  onOpenCFDModal?: () => void;
  onOpenAddProduct?: () => void;
  cartResetVersion?: number;
}

export const POSTab: React.FC<POSTabProps> = ({
  onOpenPayment,
  onOpenShiftModal,
  onOpenCFDModal,
  onOpenAddProduct,
  cartResetVersion = 0
}) => {
  const currentUser = repo.getCurrentUser();
  const currentOutlet = repo.getCurrentOutlet();
  const products = repo.getProducts();
  const activeShift = repo.getActiveShift();

  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [orderType, setOrderType] = useState<OrderType>('DINE_IN');
  const [tableNumber, setTableNumber] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');

  // Cart state
  const [cart, setCart] = useState<OrderItem[]>([]);
  const [discountType, setDiscountType] = useState<'PERCENTAGE' | 'FIXED'>('PERCENTAGE');
  const [discountInput, setDiscountInput] = useState<string>('');
  const [includeTax, setIncludeTax] = useState<boolean>(() => Boolean(currentOutlet?.isTaxEnabled));

  // Prevent overwriting CFD 'SUCCESS' screen with 'IDLE' immediately after checkout clears the cart
  const lastCartResetVersionRef = useRef<number>(cartResetVersion);
  const skipNextIdleBroadcastRef = useRef<boolean>(false);

  useEffect(() => {
    setIncludeTax(Boolean(currentOutlet?.isTaxEnabled));
  }, [currentOutlet?.id, currentOutlet?.isTaxEnabled]);

  // Responsive Drawer State (for Mobile / Tablet Portrait < 1024px)
  const [isMobileCartOpen, setIsMobileCartOpen] = useState<boolean>(false);

  // Auto-clear cart, discount, table/customer fields & close drawer when a transaction completes
  useEffect(() => {
    if (cartResetVersion !== lastCartResetVersionRef.current) {
      lastCartResetVersionRef.current = cartResetVersion;
      skipNextIdleBroadcastRef.current = true;
      setCart([]);
      setDiscountType('PERCENTAGE');
      setDiscountInput('');
      setTableNumber('');
      setCustomerName('');
      setIsMobileCartOpen(false);
    }
  }, [cartResetVersion]);

  // Held Orders (Hold / Resume)
  const [heldOrders, setHeldOrders] = useState<
    Array<{
      id: string;
      time: string;
      cart: OrderItem[];
      orderType: OrderType;
      tableNumber?: string;
      customerName?: string;
      discountType?: 'PERCENTAGE' | 'FIXED';
      discountInput?: string;
    }>
  >([]);

  // Selected product for variant modal
  const [customizingProduct, setCustomizingProduct] = useState<Product | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<ProductVariant | undefined>(undefined);
  const [selectedModifiers, setSelectedModifiers] = useState<ProductModifier[]>([]);
  const [itemNote, setItemNote] = useState<string>('');

  // Dynamic menu categories derived from active products (supports custom categories immediately)
  const categories = useMemo(() => {
    const uniqueCats: string[] = [];
    const seen = new Set<string>();
    for (const p of products) {
      if (!p.isAvailable) continue;
      const cat = typeof p.category === 'string' ? p.category.trim() : '';
      if (cat && !seen.has(cat.toLowerCase())) {
        seen.add(cat.toLowerCase());
        uniqueCats.push(cat);
      }
    }
    return ['ALL', ...uniqueCats];
  }, [products]);

  useEffect(() => {
    if (selectedCategory !== 'ALL' && !categories.includes(selectedCategory)) {
      setSelectedCategory('ALL');
    }
  }, [categories, selectedCategory]);

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const filteredProducts = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.isAvailable) return false;
      const matchCat = selectedCategory === 'ALL' || p.category === selectedCategory;
      if (!matchCat) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
    });
  }, [products, selectedCategory, deferredSearchQuery]);

  const handleProductClick = (p: Product) => {
    if (p.variants.length > 0 || p.modifiers.length > 0) {
      setCustomizingProduct(p);
      setSelectedVariant(p.variants[0] || undefined);
      setSelectedModifiers([]);
      setItemNote('');
    } else {
      addToCartDirect(p);
    }
  };

  const addToCartDirect = (p: Product, variant?: ProductVariant, mods: ProductModifier[] = [], note?: string) => {
    const varPrice = variant ? variant.priceAdjustment : 0;
    const modPrice = mods.reduce((sum, m) => sum + m.price, 0);
    const unitPrice = p.basePrice + varPrice + modPrice;
    const itemHPP = (p.recipe?.totalHPP || 0) + (variant?.hppAdjustment || 0);

    const existingIndex = cart.findIndex(
      (c) =>
        c.productId === p.id &&
        c.variant?.id === variant?.id &&
        areModifiersEqual(c.selectedModifiers, mods) &&
        c.notes === note
    );

    if (existingIndex > -1) {
      const updated = [...cart];
      const existingCartItem = updated[existingIndex];
      if (existingCartItem) {
        const nextQty = existingCartItem.quantity + 1;
        updated[existingIndex] = {
          ...existingCartItem,
          quantity: nextQty,
          itemTotal: nextQty * unitPrice
        };
      }
      setCart(updated);
    } else {
      const newItem: OrderItem = {
        id: 'itm_' + Math.random().toString(36).substring(2, 9),
        productId: p.id,
        productName: p.name,
        basePrice: unitPrice,
        unitPrice,
        variant,
        selectedModifiers: mods,
        quantity: 1,
        notes: note,
        itemTotal: unitPrice,
        itemHPP: itemHPP
      };
      setCart([...cart, newItem]);
    }
  };

  const handleConfirmCustomization = () => {
    if (!customizingProduct) return;
    addToCartDirect(customizingProduct, selectedVariant, selectedModifiers, itemNote);
    setCustomizingProduct(null);
  };

  const updateQuantity = (itemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.id === itemId) {
            const newQty = item.quantity + delta;
            if (newQty <= 0) return null;
            return {
              ...item,
              quantity: newQty,
              itemTotal: newQty * item.basePrice
            };
          }
          return item;
        })
        .filter(Boolean) as OrderItem[]
    );
  };

  const removeItem = (itemId: string) => {
    setCart((prev) => prev.filter((i) => i.id !== itemId));
  };

  const handleHoldOrder = () => {
    if (cart.length === 0) return;
    setHeldOrders([
      ...heldOrders,
      {
        id: 'hld_' + Math.random().toString(36).substring(2, 7),
        time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
        cart: [...cart],
        orderType,
        tableNumber,
        customerName,
        discountType,
        discountInput
      }
    ]);
    setCart([]);
    setDiscountType('PERCENTAGE');
    setDiscountInput('');
    setTableNumber('');
    setCustomerName('');
  };

  const handleResumeOrder = (heldId: string) => {
    const target = heldOrders.find((h) => h.id === heldId);
    if (!target) return;
    setCart(target.cart);
    setOrderType(target.orderType);
    setTableNumber(target.tableNumber || '');
    setCustomerName(target.customerName || '');
    setDiscountType(target.discountType || 'PERCENTAGE');
    setDiscountInput(target.discountInput || '');
    setHeldOrders(heldOrders.filter((h) => h.id !== heldId));
  };

  // Financial calculations (shared integer-Rupiah formula matching backend orderValidator)
  const totalItemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const rawSubtotal = cart.reduce((sum, item) => sum + item.itemTotal, 0);
  const parsedDiscountRaw = parseFloat(discountInput.replace(',', '.'));
  const normalizedDiscountValue =
    Number.isFinite(parsedDiscountRaw) && parsedDiscountRaw > 0
      ? discountType === 'PERCENTAGE'
        ? Math.min(100, Number(parsedDiscountRaw.toFixed(2)))
        : Math.min(rawSubtotal, Math.round(parsedDiscountRaw))
      : 0;
  const activeDiscountType = normalizedDiscountValue > 0 ? discountType : undefined;
  const activeDiscountValue = normalizedDiscountValue > 0 ? normalizedDiscountValue : undefined;

  const configuredTaxRate =
    currentOutlet?.taxPercentage && currentOutlet.taxPercentage > 0
      ? currentOutlet.taxPercentage
      : 10;
  const taxRate = includeTax ? configuredTaxRate : 0;
  const serviceRate = currentOutlet?.isServiceChargeEnabled ? currentOutlet.serviceChargePercentage ?? 0 : 0;
  const financials = calculateOrderFinancials({
    subtotal: rawSubtotal,
    discountType: activeDiscountType,
    discountValue: activeDiscountValue,
    isTaxEnabled: includeTax,
    taxPercentage: taxRate,
    isServiceChargeEnabled: Boolean(currentOutlet?.isServiceChargeEnabled),
    serviceChargePercentage: serviceRate
  });
  const subtotal = financials.subtotal;
  const discountAmount = financials.discountAmount;
  const taxAmount = financials.taxAmount;
  const serviceChargeAmount = financials.serviceChargeAmount;
  const totalAmount = financials.totalAmount;

  // Real-time synchronization to Customer Facing Display (CFD)
  useEffect(() => {
    if (!currentOutlet) return;
    const token = repo.getActiveCashierDeviceToken(currentOutlet.id);
    if (!token) return;

    // Keep CFD 'SUCCESS' celebration visible when cart was just auto-cleared after checkout
    if (skipNextIdleBroadcastRef.current && cart.length === 0) {
      skipNextIdleBroadcastRef.current = false;
      return;
    }

    repo.broadcastCFDState(token, {
      orderStatus: cart.length > 0 ? 'BUILDING' : 'IDLE',
      items: cart.map((it) => ({
        name: it.productName,
        variantName: it.variant?.name,
        modifiers: it.selectedModifiers.map((m) => m.name),
        quantity: it.quantity,
        price: it.basePrice,
        total: it.itemTotal,
        notes: it.notes
      })),
      subtotal,
      discountAmount,
      taxAmount,
      serviceChargeAmount,
      totalAmount,
      orderType,
      tableNumber: tableNumber.trim() || undefined,
      customerName: customerName.trim() || undefined
    });
  }, [
    cart,
    discountType,
    discountInput,
    orderType,
    tableNumber,
    customerName,
    subtotal,
    discountAmount,
    taxAmount,
    serviceChargeAmount,
    totalAmount,
    currentOutlet
  ]);

  const handleTriggerPayment = () => {
    if (!activeShift) {
      onOpenShiftModal();
      return;
    }
    setIsMobileCartOpen(false);
    onOpenPayment(
      cart,
      subtotal,
      taxAmount,
      serviceChargeAmount,
      discountAmount,
      totalAmount,
      orderType,
      tableNumber,
      customerName,
      activeDiscountType,
      activeDiscountValue
    );
  };

  // Shared Cart Panel Content (used by both Desktop Panel and Mobile Drawer)
  const renderCartContent = (isDrawer = false) => (
    <div className="flex flex-col h-full justify-between">
      {/* Shift Alert if not active */}
      {!activeShift && (
        <div className="mb-3.5 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-900 text-xs space-y-2 shrink-0">
          <div className="flex items-center gap-2 font-bold text-amber-900">
            <Lock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Shift Kasir Belum Dibuka</span>
          </div>
          <p className="text-[11px] text-amber-800">
            Buka shift dan input kas awal sebelum memproses transaksi.
          </p>
          <Button
            size="sm"
            variant="primary"
            onClick={onOpenShiftModal}
            className="w-full"
          >
            Buka Shift
          </Button>
        </div>
      )}

      {/* Cart Controls Header */}
      <div className="space-y-3 pb-3 border-b border-line shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingCart className="w-4 h-4 text-brand" />
            <h3 className="font-black text-sm text-ink">
              Keranjang {totalItemCount > 0 && <span className="text-brand">({totalItemCount})</span>}
            </h3>
            {onOpenCFDModal && (
              <button
                type="button"
                onClick={onOpenCFDModal}
                className="px-2 py-0.5 rounded-lg bg-canvas hover:bg-subtle border border-line text-brand text-[10px] font-black flex items-center gap-1 transition cursor-pointer"
                title="Buka atau atur Layar Pelanggan (CFD)"
              >
                <Monitor className="w-3 h-3 text-accent-ink" />
                <span>CFD</span>
              </button>
            )}
          </div>

          {/* Dine In vs Take Away Switch */}
          <div className="flex items-center bg-canvas p-1 rounded-xl text-xs font-bold border border-line/80">
            <button
              type="button"
              onClick={() => setOrderType('DINE_IN')}
              className={`px-3 py-1.5 rounded-lg transition min-h-[34px] cursor-pointer ${
                orderType === 'DINE_IN' ? 'bg-panel text-on-panel shadow-xs' : 'text-muted hover:text-ink'
              }`}
            >
              Dine In
            </button>
            <button
              type="button"
              onClick={() => setOrderType('TAKE_AWAY')}
              className={`px-3 py-1.5 rounded-lg transition min-h-[34px] cursor-pointer ${
                orderType === 'TAKE_AWAY' ? 'bg-panel text-on-panel shadow-xs' : 'text-muted hover:text-ink'
              }`}
            >
              Take Away
            </button>
          </div>
        </div>

        {/* Table & Customer Inputs */}
        <div className="grid grid-cols-2 gap-2">
          {orderType === 'DINE_IN' ? (
            <input
              type="text"
              placeholder="No. Meja"
              value={tableNumber}
              onChange={(e) => setTableNumber(e.target.value)}
              className="px-3 py-2 rounded-xl border border-line/90 bg-canvas text-base sm:text-xs text-ink focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent min-h-[44px] sm:min-h-[40px]"
            />
          ) : null}
          <input
            type="text"
            placeholder="Nama Pelanggan"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            className={`px-3 py-2 rounded-xl border border-line/90 bg-canvas text-base sm:text-xs text-ink focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent min-h-[44px] sm:min-h-[40px] ${
              orderType === 'DINE_IN' ? '' : 'col-span-2'
            }`}
          />
        </div>

        {/* Held Orders Quick Resume Bar */}
        {heldOrders.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto py-1 text-xs scrollbar-none">
            <span className="text-[10px] font-bold text-muted uppercase shrink-0">Tertahan:</span>
            {heldOrders.map((h) => (
              <button
                key={h.id}
                onClick={() => handleResumeOrder(h.id)}
                className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-900 font-bold text-[10px] hover:bg-amber-500/25 flex items-center gap-1 shrink-0 cursor-pointer min-h-[32px]"
              >
                <PlayCircle className="w-3.5 h-3.5 text-amber-700" />
                <span>{h.tableNumber ? `Meja ${h.tableNumber}` : h.time}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Cart Items List with Touch-Friendly Buttons */}
      <div className="flex-1 overflow-y-auto py-3 space-y-2.5 min-h-[140px]">
        {cart.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-4 text-muted select-none">
            <UtensilsCrossed className="w-10 h-10 stroke-1 text-gray-300 mb-2" />
            <p className="text-xs font-bold text-muted">Keranjang kosong</p>
            <p className="text-[11px] text-muted mt-0.5">Pilih menu untuk memulai pesanan.</p>
          </div>
        ) : (
          cart.map((item) => (
            <div
              key={item.id}
              className="p-3 rounded-2xl bg-canvas border border-line/60 flex items-center justify-between text-xs transition"
            >
              <div className="flex-1 pr-2 min-w-0">
                <div className="font-extrabold text-ink text-xs sm:text-sm truncate leading-snug">
                  {item.productName}
                </div>
                {item.variant && (
                  <div className="text-[11px] font-semibold text-brand">{item.variant.name}</div>
                )}
                {item.selectedModifiers.map((m, idx) => (
                  <div key={idx} className="text-[10px] text-brand">
                    + {m.name}
                  </div>
                ))}
                {item.notes && (
                  <div className="text-[10px] text-amber-800 italic mt-0.5 font-medium">"{item.notes}"</div>
                )}
                <div className="font-black text-brand mt-1 tabular-nums text-xs sm:text-sm">
                  {formatIDR(item.itemTotal)}
                </div>
              </div>

              {/* Touch Target Quantity Controls */}
              <div className="flex items-center gap-1 shrink-0 select-none">
                <button
                  type="button"
                  onClick={() => updateQuantity(item.id, -1)}
                  className="w-9 h-9 rounded-xl bg-surface border border-line text-ink flex items-center justify-center hover:bg-subtle active:scale-95 transition cursor-pointer"
                  title="Kurangi kuantitas"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-6 text-center font-black text-xs sm:text-sm text-ink tabular-nums">
                  {item.quantity}
                </span>
                <button
                  type="button"
                  onClick={() => updateQuantity(item.id, 1)}
                  className="w-9 h-9 rounded-xl bg-surface border border-line text-ink flex items-center justify-center hover:bg-subtle active:scale-95 transition cursor-pointer"
                  title="Tambah kuantitas"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeItem(item.id)}
                  className="w-9 h-9 rounded-xl text-muted hover:text-danger-ink hover:bg-danger/10 flex items-center justify-center ml-0.5 transition cursor-pointer"
                  title="Hapus menu"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Financial Breakdown & Action Buttons */}
      <div className="pt-3 border-t border-line space-y-2 text-xs shrink-0">
        <div className="flex justify-between text-muted font-medium">
          <span>Subtotal</span>
          <span className="tabular-nums font-semibold">{formatIDR(subtotal)}</span>
        </div>

        {/* Diskon Subtotal (% Persen atau Rp Nominal) */}
        <div className="p-2.5 rounded-xl bg-canvas border border-line/80 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-ink">
              <Tag className="w-3.5 h-3.5 text-accent-ink" />
              <span>Diskon Subtotal</span>
            </span>
            <div className="flex items-center bg-surface rounded-lg border border-line p-0.5 text-[10px] font-extrabold">
              <button
                type="button"
                onClick={() => {
                  setDiscountType('PERCENTAGE');
                  setDiscountInput('');
                }}
                className={`px-2 py-1 rounded-md transition cursor-pointer ${
                  discountType === 'PERCENTAGE'
                    ? 'bg-panel text-on-panel'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Persen (%)
              </button>
              <button
                type="button"
                onClick={() => {
                  setDiscountType('FIXED');
                  setDiscountInput('');
                }}
                className={`px-2 py-1 rounded-md transition cursor-pointer ${
                  discountType === 'FIXED'
                    ? 'bg-panel text-on-panel'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Nominal (Rp)
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              {discountType === 'FIXED' && (
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-muted pointer-events-none">
                  Rp
                </span>
              )}
              <input
                type="text"
                inputMode={discountType === 'PERCENTAGE' ? 'decimal' : 'numeric'}
                value={discountInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (discountType === 'PERCENTAGE') {
                    const cleaned = raw.replace(/[^0-9.]/g, '');
                    const num = parseFloat(cleaned);
                    if (!cleaned) {
                      setDiscountInput('');
                    } else if (!Number.isNaN(num) && num <= 100) {
                      setDiscountInput(cleaned);
                    } else if (!Number.isNaN(num) && num > 100) {
                      setDiscountInput('100');
                    }
                  } else {
                    const cleaned = raw.replace(/[^0-9]/g, '');
                    setDiscountInput(cleaned);
                  }
                }}
                placeholder={discountType === 'PERCENTAGE' ? '0 - 100' : '0'}
                aria-label="Nilai diskon subtotal"
                className={`w-full py-1.5 rounded-lg border border-line bg-surface text-xs font-bold text-ink tabular-nums focus:outline-none focus:ring-2 focus:ring-accent min-h-[34px] ${
                  discountType === 'FIXED' ? 'pl-8 pr-2.5' : 'pl-2.5 pr-7'
                }`}
              />
              {discountType === 'PERCENTAGE' && (
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-muted pointer-events-none">
                  %
                </span>
              )}
            </div>

            {discountInput && (
              <button
                type="button"
                onClick={() => setDiscountInput('')}
                className="p-1.5 rounded-lg bg-surface border border-line text-muted hover:text-danger-ink hover:border-danger-ink/40 cursor-pointer min-h-[34px] min-w-[34px] flex items-center justify-center"
                title="Hapus diskon"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1">
            {discountType === 'PERCENTAGE'
              ? [5, 10, 15, 20].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setDiscountInput(String(pct))}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer ${
                      Number(discountInput) === pct
                        ? 'bg-accent text-ink border-accent'
                        : 'bg-surface text-muted border-line hover:border-accent'
                    }`}
                  >
                    {pct}%
                  </button>
                ))
              : [5000, 10000, 15000, 20000].map((nom) => (
                  <button
                    key={nom}
                    type="button"
                    onClick={() => setDiscountInput(String(nom))}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer tabular-nums ${
                      Number(discountInput) === nom
                        ? 'bg-accent text-ink border-accent'
                        : 'bg-surface text-muted border-line hover:border-accent'
                    }`}
                  >
                    {formatIDR(nom)}
                  </button>
                ))}
          </div>

          {discountAmount > 0 && (
            <div className="flex justify-between items-center text-[11px] font-bold text-ok-ink pt-1 border-t border-line/70">
              <span>
                Potongan Diskon
                {activeDiscountType === 'PERCENTAGE' && activeDiscountValue
                  ? ` (${activeDiscountValue}%)`
                  : ' (Nominal)'}
              </span>
              <span className="tabular-nums">-{formatIDR(discountAmount)}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 text-muted font-medium">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeTax}
              onChange={(e) => setIncludeTax(e.target.checked)}
              className="w-4 h-4 rounded border-line text-ink accent-strong cursor-pointer"
              aria-label={`Aktifkan Pajak Restoran (${configuredTaxRate}%)`}
            />
            <span className={includeTax ? 'text-ink' : 'text-muted line-through'}>
              Pajak Restoran ({configuredTaxRate}%)
            </span>
            <span className="text-[10px] font-semibold text-muted">Opsional</span>
          </label>
          <span
            className={`tabular-nums font-semibold ${
              includeTax ? 'text-ink' : 'text-muted'
            }`}
          >
            {includeTax ? formatIDR(taxAmount) : 'Rp 0'}
          </span>
        </div>

        {serviceRate > 0 && (
          <div className="flex justify-between text-muted font-medium">
            <span>Service Charge ({serviceRate}%)</span>
            <span className="tabular-nums font-semibold">{formatIDR(serviceChargeAmount)}</span>
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-line/80 text-ink">
          <span className="font-extrabold text-sm">TOTAL</span>
          <span className="font-black text-lg text-ink tabular-nums">{formatIDR(totalAmount)}</span>
        </div>

        {/* Action Controls */}
        <div className="grid grid-cols-3 gap-2 pt-1.5">
          <Button
            type="button"
            variant="secondary"
            onClick={handleHoldOrder}
            disabled={cart.length === 0}
            leftIcon={<PauseCircle className="w-4 h-4 text-muted" />}
            className="text-xs"
            title="Tahan pesanan sementara"
          >
            Tahan
          </Button>

          <button
            type="button"
            onClick={handleTriggerPayment}
            disabled={cart.length === 0}
            className="col-span-2 py-3 px-4 rounded-xl bg-panel text-on-panel font-black text-xs sm:text-sm hover:bg-panel-2 active:scale-98 transition disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-between cursor-pointer shadow-md min-h-[44px]"
          >
            <span>Bayar & Proses</span>
            <span className="px-2 py-0.5 rounded-md bg-accent text-ink font-black text-xs tabular-nums">
              {formatIDR(totalAmount)}
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative flex flex-col lg:flex-row gap-4 lg:gap-5 min-h-[calc(100dvh-150px)] pb-36 md:pb-20 lg:pb-0">
      {/* LEFT: Catalog & Filter */}
      <div className="flex-1 flex flex-col min-w-0 bg-surface rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 shadow-xs border border-line/70 overflow-hidden">
        {/* Search & Categories Bar */}
        <div className="space-y-3 pb-3 border-b border-line shrink-0">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <div className="flex-1 min-w-[180px] flex items-center gap-2 bg-canvas px-3.5 py-2 rounded-xl border border-line/90 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30 transition min-h-[44px]">
              <Search className="w-4 h-4 text-muted shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari menu, kopi, pastry..."
                className="w-full bg-transparent text-base sm:text-sm font-medium text-ink placeholder:text-muted focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="p-1.5 text-muted hover:text-muted cursor-pointer"
                  title="Hapus pencarian"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {onOpenAddProduct && (currentUser?.role === 'OWNER' || currentUser?.role === 'ADMIN') && (
              <Button
                variant="primary"
                size="md"
                onClick={onOpenAddProduct}
                leftIcon={<Plus className="w-4 h-4 text-accent-ink" />}
                className="text-xs whitespace-nowrap shrink-0"
              >
                Tambah Menu
              </Button>
            )}
          </div>

          {/* Categories Pill Tabs with Horizontal Scroll */}
          <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer min-h-[44px] sm:min-h-[40px] ${
                  selectedCategory === cat
                    ? 'bg-panel text-on-panel shadow-xs'
                    : 'bg-canvas text-muted hover:bg-subtle border border-line/60'
                }`}
              >
                {cat === 'ALL' ? 'Semua Menu' : cat}
              </button>
            ))}
          </div>
        </div>

        {/* Product Grid - Responsive across Mobile (2 col), Tablet (3 col), Desktop (3-4 col), 1920px (5 col) */}
        <div className="flex-1 overflow-y-auto py-3">
          {filteredProducts.length === 0 ? (
            <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center p-6 text-muted select-none">
              <Coffee className="w-12 h-12 stroke-1 mb-2 text-accent-ink" />
              <p className="text-sm font-bold text-ink">Belum ada menu di kategori ini</p>
              <p className="text-xs text-muted max-w-xs mt-1">
                Klik "+ Tambah Menu" untuk menambahkan produk baru.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-2.5 sm:gap-3">
              {filteredProducts.map((prod) => (
                <button
                  key={prod.id}
                  type="button"
                  onClick={() => handleProductClick(prod)}
                  className="group relative p-3 sm:p-3.5 rounded-2xl bg-canvas hover:bg-subtle/70 hover:-translate-y-0.5 hover:shadow-md border border-line/70 hover:border-accent/60 transition-all duration-150 flex flex-col justify-between text-left cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent shadow-xs select-none min-h-[132px] sm:min-h-[144px] min-w-0 overflow-hidden"
                >
                  <div className="w-full min-w-0">
                    <div className="flex items-center justify-between gap-1.5 mb-1 min-w-0">
                      <span className="text-[10px] font-bold text-muted uppercase tracking-wider truncate">
                        {prod.category}
                      </span>
                      {prod.recipe && (currentUser?.role === 'OWNER' || currentUser?.role === 'ADMIN') && (
                        <span
                          className="text-[10px] font-bold text-ok-ink shrink-0 tabular-nums"
                          title={`HPP: ${formatIDR(prod.recipe.totalHPP)}`}
                        >
                          HPP {formatIDR(prod.recipe.totalHPP)}
                        </span>
                      )}
                    </div>
                    <h3 className="font-black text-xs sm:text-sm text-ink leading-snug line-clamp-2 break-words">
                      {prod.name}
                    </h3>
                    {prod.description && (
                      <p className="text-[11px] text-muted mt-1 line-clamp-1">{prod.description}</p>
                    )}
                  </div>

                  <div className="w-full mt-3 pt-2 border-t border-line/70 flex items-center justify-between gap-1.5 min-w-0">
                    <span className="text-xs sm:text-sm font-black text-brand tabular-nums min-w-0 truncate">
                      {formatIDR(prod.basePrice)}
                    </span>
                    {prod.variants.length > 0 || prod.modifiers.length > 0 ? (
                      <span className="text-[10px] font-bold px-2 py-1 rounded-lg bg-panel text-on-panel whitespace-nowrap shrink-0">
                        + Varian
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-accent text-ink flex items-center justify-center font-bold text-xs group-hover:scale-105 transition-transform duration-150 shadow-xs shrink-0"
                      >
                        <Plus className="w-4 h-4" />
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* RIGHT: Desktop Cart Panel (Hidden on Mobile/Tablet Portrait < 1024px) */}
      <div className="hidden lg:flex w-[340px] xl:w-[390px] shrink-0 bg-surface rounded-3xl p-4 xl:p-5 shadow-xs border border-line/70 flex-col justify-between">
        {renderCartContent(false)}
      </div>

      {/* MOBILE / TABLET PORTRAIT FLOATING CART BAR (< 1024px) — Safe-Area Cleared Above Bottom Nav */}
      <div className="lg:hidden fixed bottom-above-nav md:bottom-0 left-0 right-0 z-20 px-3 sm:px-4 py-2 bg-surface/95 backdrop-blur-md border-t border-line shadow-lg">
        <div className="max-w-lg mx-auto flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => setIsMobileCartOpen(true)}
            className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-xl py-0.5 min-h-[44px]"
          >
            <div className="relative w-10 h-10 rounded-xl bg-panel text-on-panel flex items-center justify-center shrink-0">
              <ShoppingCart className="w-5 h-5 text-accent-ink" />
              {totalItemCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-danger text-white font-black text-[10px] flex items-center justify-center border-2 border-white tabular-nums">
                  {totalItemCount}
                </span>
              )}
            </div>

            <div className="min-w-0">
              <div className="text-[11px] font-bold text-muted uppercase tracking-tight truncate">
                {orderType === 'DINE_IN' ? 'Dine In' : 'Take Away'}
                {tableNumber ? ` · Meja ${tableNumber}` : ''}
              </div>
              <div className="font-black text-sm text-ink tabular-nums truncate">
                {cart.length > 0 ? formatIDR(totalAmount) : 'Keranjang Kosong'}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsMobileCartOpen(true)}
              className="text-xs whitespace-nowrap min-h-[44px] sm:min-h-[38px]"
            >
              Keranjang
            </Button>
            {cart.length > 0 && (
              <Button
                variant="primary"
                size="sm"
                onClick={handleTriggerPayment}
                className="text-xs whitespace-nowrap min-h-[44px] sm:min-h-[38px]"
                rightIcon={<ArrowRight className="w-3.5 h-3.5 text-accent-ink" />}
              >
                Bayar
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* MOBILE / TABLET PORTRAIT CART SLIDE-OVER DRAWER (< 1024px) */}
      {isMobileCartOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div
            className="fixed inset-0"
            onClick={() => setIsMobileCartOpen(false)}
            aria-hidden="true"
          />

          <div className="relative w-full max-w-md bg-surface h-full flex flex-col p-4 sm:p-5 shadow-2xl z-10 animate-in slide-in-from-right duration-200">
            {/* Drawer Header */}
            <div className="flex items-center justify-between pb-3 border-b border-line mb-2 shrink-0">
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-5 h-5 text-brand" />
                <h3 className="font-black text-base text-ink">Keranjang Pesanan</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileCartOpen(false)}
                className="p-2 rounded-xl text-muted hover:bg-subtle min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
                title="Tutup keranjang"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Reusable Cart Content inside Drawer */}
            <div className="flex-1 overflow-y-auto">
              {renderCartContent(true)}
            </div>
          </div>
        </div>
      )}

      {/* Product Customization Modal (Variants & Modifiers) using Standardized Modal */}
      {customizingProduct && (
        <Modal
          isOpen={!!customizingProduct}
          onClose={() => setCustomizingProduct(null)}
          title={customizingProduct.name}
          subtitle={`Harga Dasar: ${formatIDR(customizingProduct.basePrice)}`}
          maxWidth="sm"
        >
          <div className="space-y-4">
            {/* Variants Selector */}
            {customizingProduct.variants.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-ink mb-2">Pilih Varian / Ukuran:</label>
                <div className="grid grid-cols-2 gap-2">
                  {customizingProduct.variants.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVariant(v)}
                      className={`p-3 rounded-xl text-xs font-bold border transition text-left cursor-pointer min-h-[44px] flex flex-col justify-center ${
                        selectedVariant?.id === v.id
                          ? 'border-strong bg-panel text-on-panel shadow-xs'
                          : 'border-line bg-canvas text-ink hover:border-line'
                      }`}
                    >
                      <div>{v.name}</div>
                      {v.priceAdjustment > 0 && (
                        <div className="text-[10px] opacity-80 tabular-nums">+{formatIDR(v.priceAdjustment)}</div>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Modifiers Checkboxes */}
            {customizingProduct.modifiers.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-ink mb-2">Tambahan / Modifier:</label>
                <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                  {customizingProduct.modifiers.map((m) => {
                    const isSelected = selectedModifiers.some((sm) => sm.id === m.id);
                    return (
                      <div
                        key={m.id}
                        onClick={() => {
                          if (isSelected) {
                            setSelectedModifiers(selectedModifiers.filter((sm) => sm.id !== m.id));
                          } else {
                            setSelectedModifiers([...selectedModifiers, m]);
                          }
                        }}
                        className={`p-2.5 rounded-xl border flex items-center justify-between text-xs cursor-pointer min-h-[44px] transition ${
                          isSelected
                            ? 'bg-accent/20 border-accent font-bold text-ink'
                            : 'bg-surface border-line text-ink hover:border-line'
                        }`}
                      >
                        <span>{m.name}</span>
                        <span className="tabular-nums font-semibold">
                          {m.price > 0 ? `+${formatIDR(m.price)}` : 'Gratis'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Note Input */}
            <div>
              <Input
                label="Catatan Barista"
                placeholder="Misal: Kurangi es, tanpa sedotan..."
                value={itemNote}
                onChange={(e) => setItemNote(e.target.value)}
              />
            </div>

            {/* Confirm CTA */}
            <div className="pt-2">
              <Button
                variant="primary"
                size="lg"
                onClick={handleConfirmCustomization}
                className="w-full"
              >
                Tambahkan ke Keranjang
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
