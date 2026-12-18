"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api-client";
import { useChannelScope } from "@/lib/channel-scope-context";
import type { OrderSource, PaymentMethod, Product, ProductVariant, OrderDetail } from "@/lib/types";
import { formatAmount } from "@/lib/format";
import { minPreorderNotifyAt, PREORDER_REASONS } from "@/lib/order-pipeline";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { CourierCheckPanel } from "@/components/orders/courier-check-panel";

const SOURCES: OrderSource[] = [
  "UNKNOWN",
  "MANUAL",
  "PHONE",
  "FACEBOOK",
  "WHATSAPP",
  "WEBSITE",
  "OTHER",
  "DIRECT",
  "INSTAGRAM",
  "TIKTOK",
  "EXCHANGE",
  "MESSENGER",
];
const PAYMENT_METHODS: PaymentMethod[] = ["COD", "BKASH", "NAGAD", "BANK_TRANSFER", "CARD", "OTHER"];
// Free-text on the order, purely informational (see Order.deliveryMethod) —
// not tied to any courier integration, so this list is just a starting set.
const DELIVERY_METHODS = ["Steadfast", "Pathao", "RedX", "eCourier", "Own Delivery", "Other"];

// Opens the Preorder Reason/Notification Date bar — same hand-drawn-SVG
// convention as the sidebar's own icons.
function BellIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M5 8a5 5 0 0 1 10 0c0 3 1 4.5 1.5 5H3.5C4 12.5 5 11 5 8Z" />
      <path d="M8.3 15.5a1.8 1.8 0 0 0 3.4 0" />
    </svg>
  );
}

// One icon per OrderSource for the Extra Options source picker — same
// hand-drawn-SVG convention as every other icon in this codebase, since a
// native <select>'s <option>s can't render icons at all.
const SOURCE_ICONS: Record<OrderSource, (props: { className?: string }) => JSX.Element> = {
  UNKNOWN: ({ className }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.5-2.5 2-2.5 3.5" />
      <path d="M12 17h.01" />
    </svg>
  ),
  MANUAL: ({ className }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
    </svg>
  ),
  PHONE: ({ className }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M4.5 4h3.5l1.5 5-2 1.5a12 12 0 0 0 6 6l1.5-2 5 1.5V19a2 2 0 0 1-2.2 2A17 17 0 0 1 2.5 6.2 2 2 0 0 1 4.5 4Z" />
    </svg>
  ),
  FACEBOOK: ({ className }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M14 8.5h-1.5A1.5 1.5 0 0 0 11 10v2m0 0H9m2 0v6m0-6h2.2" />
    </svg>
  ),
  WHATSAPP: ({ className }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M4 20l1.3-3.8A8 8 0 1 1 8.5 19L4 20Z" />
      <path d="M9 10.5c.3 1.8 1.7 3.2 3.5 3.5" />
    </svg>
  ),
  WEBSITE: ({ className }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z" />
    </svg>
  ),
  OTHER: ({ className }) => (
    <svg viewBox="0 0 24 24" fill="currentColor" stroke="none" className={className} aria-hidden>
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
    </svg>
  ),
  DIRECT: ({ className }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M3 10.5 12 4l9 6.5" />
      <path d="M5 9.5V20h14V9.5" />
    </svg>
  ),
  INSTAGRAM: ({ className }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17" cy="7" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  ),
  TIKTOK: ({ className }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5" />
      <path d="M14 3a5 5 0 0 0 5 5" />
    </svg>
  ),
  EXCHANGE: ({ className }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M4 7h13l-3-3M20 17H7l3 3" />
    </svg>
  ),
  MESSENGER: ({ className }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M12 3C6.9 3 3 6.7 3 11.5c0 2.6 1.2 4.9 3.2 6.4V21l3-1.6c.9.25 1.8.4 2.8.4 5.1 0 9-3.7 9-8.3S17.1 3 12 3Z" />
      <path d="m8 12 3-3.5 2.6 2 3-2.5-3 3.5-2.6-2-3 2.5Z" />
    </svg>
  ),
  TALKFUZE: ({ className }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M4 5.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-4 3.5v-3.5H6a2 2 0 0 1-2-2v-9Z" />
      <path d="M8.5 9h7M8.5 12.5h4.5" />
    </svg>
  ),
};

interface LineItem {
  productId: string;
  // Set only when this line is one specific variant of a hasVariants
  // product, not the base product — same OrderItem.variantId distinction
  // the backend already stores (see create-order-item.dto.ts).
  variantId?: string;
  productName: string;
  sku: string;
  image?: string;
  quantity: number;
  unitPrice: string; // blank = let the backend resolve channel/base price
}

// A plain productId isn't a unique line identity once variants are in play
// (two variants of the same product are two different line items) — every
// place that used to match/key on productId alone now goes through this.
function lineKey(item: { productId: string; variantId?: string }): string {
  return item.variantId ? `${item.productId}:${item.variantId}` : item.productId;
}

function availableStock(p: Product): number {
  return p.inventory ? p.inventory.currentStock - p.inventory.reservedStock : 0;
}

export default function NewOrderPage() {
  const router = useRouter();
  const { channels: scopedChannels, activeChannelId: globalChannelId } =
    useChannelScope();
  const channels = scopedChannels ?? [];

  const [products, setProducts] = useState<Product[]>([]);

  // A single customer field pair — the backend already resolves an existing
  // customer by phone number (CustomersService.resolveCustomer), so there's
  // no need for a separate "existing customer" search flow here.
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");

  const [deliveryMethod, setDeliveryMethod] = useState(DELIVERY_METHODS[0]);
  const [source, setSource] = useState<OrderSource>("UNKNOWN");
  const [sourceOpen, setSourceOpen] = useState(false);
  const sourceRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (sourceRef.current && !sourceRef.current.contains(e.target as Node)) {
        setSourceOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);
  const [channelId, setChannelId] = useState(globalChannelId ?? "");

  // Preorder — the order starts life in the Preorder list instead of
  // Pending; reason/notify date are both optional even when this is on.
  const [isPreorder, setIsPreorder] = useState(false);
  // Opens the moment Preorder is switched on (see the Switch's onChange
  // below) — the bell icon still lets it be toggled shut/reopened from there.
  const [showPreorderDetails, setShowPreorderDetails] = useState(false);
  const [preorderReason, setPreorderReason] = useState(PREORDER_REASONS[0]);
  const [preorderNotifyAt, setPreorderNotifyAt] = useState("");

  // Cash Sell — an in-person cash sale: backend ignores Payment Method/
  // Advance Payment above and creates the order straight into Delivered,
  // fully paid in cash, with its own CS-### number. Mutually exclusive with
  // Preorder (can't both book ahead of stock and be already delivered).
  const [isCashSell, setIsCashSell] = useState(false);

  // Employee Sell — a sale rung up for a staff member, settled via payroll
  // deduction instead of cash: same Delivered/ES-### treatment as Cash
  // Sell, but tied to a specific employee (the dropdown below, sourced from
  // every store's users — not just the active one). Mutually exclusive
  // with both Preorder and Cash Sell.
  const [isEmployeeSell, setIsEmployeeSell] = useState(false);
  const [employeeUserId, setEmployeeUserId] = useState("");
  const [employeeOptions, setEmployeeOptions] = useState<{ id: string; name: string }[]>([]);
  const [employeeOptionsLoading, setEmployeeOptionsLoading] = useState(false);

  // Fetched once, the first time Employee Sell is switched on.
  useEffect(() => {
    if (!isEmployeeSell || employeeOptions.length > 0) return;
    setEmployeeOptionsLoading(true);
    api
      .get<{ id: string; name: string }[]>("/admin/users/pickable")
      .then(setEmployeeOptions)
      .catch(() => setFormError("Failed to load employee list."))
      .finally(() => setEmployeeOptionsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEmployeeSell]);

  // Follows the global Store Selector — creating an order while a specific
  // store is active shouldn't default to "no channel".
  useEffect(() => {
    setChannelId(globalChannelId ?? "");
  }, [globalChannelId]);

  const [shippingAddress, setShippingAddress] = useState("");
  const [shippingNote, setShippingNote] = useState("");

  const [lineItems, setLineItems] = useState<LineItem[]>([]);
  const [productSearch, setProductSearch] = useState("");
  const [discount, setDiscount] = useState("");
  const [advanceAmount, setAdvanceAmount] = useState("");
  const [shippingFee, setShippingFee] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("BKASH");
  const [transactionId, setTransactionId] = useState("");
  // Payment Method / Transaction ID only make sense once there's actually a
  // payment being recorded — collapsed until Advance has a value, per the
  // reference layout, instead of showing controls that do nothing yet.
  const hasAdvance = Number(advanceAmount) > 0;

  const [formError, setFormError] = useState<string | null>(null);
  const [createdOrderNumber, setCreatedOrderNumber] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const pricingRef = useRef<HTMLDivElement>(null);
  // Hides the sticky Total bar once the actual pricing/Create Order section
  // scrolls into view, so it doesn't sit there duplicating a button that's
  // already on screen.
  const [pricingInView, setPricingInView] = useState(false);

  useEffect(() => {
    const el = pricingRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setPricingInView(entry.isIntersecting), {
      threshold: 0.2,
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    api.get<Product[]>("/admin/products").then(setProducts).catch(() => {});
  }, []);

  // One pickable row per sellable unit — a plain product is one row, but a
  // `hasVariants` product (e.g. Tiger Balm 19.4g vs 30g, often priced and
  // stocked differently — see ProductVariant's own schema comment) expands
  // into one row per active variant instead of one row for the parent, so
  // the picker always reflects what's actually orderable.
  interface PickRow {
    key: string;
    product: Product;
    variant?: ProductVariant;
  }

  const pickRows = useMemo<PickRow[]>(() => {
    const rows: PickRow[] = [];
    for (const p of products) {
      const activeVariants = p.hasVariants ? (p.variants ?? []).filter((v) => v.isActive) : [];
      if (activeVariants.length > 0) {
        for (const v of activeVariants) rows.push({ key: `${p.id}:${v.id}`, product: p, variant: v });
      } else {
        rows.push({ key: p.id, product: p });
      }
    }

    const q = productSearch.trim().toLowerCase();
    const matched = q
      ? rows.filter((r) => {
          const name = r.variant ? `${r.product.name} ${r.variant.unitLabel ?? ""}` : r.product.name;
          const sku = r.variant?.sku ?? r.product.sku;
          return name.toLowerCase().includes(q) || sku.toLowerCase().includes(q);
        })
      : rows;
    // Already-added lines drop out of the picker instead of staying
    // clickable — adjust the Qty on the left to add more of the same line.
    const notAdded = matched.filter((r) => !lineItems.some((li) => lineKey(li) === r.key));
    return notAdded.slice(0, 20);
  }, [products, productSearch, lineItems]);

  function addPickRow(row: PickRow) {
    const { product: p, variant, key } = row;
    setLineItems((rows) => {
      const existing = rows.find((r) => lineKey(r) === key);
      if (existing) {
        return rows.map((r) => (lineKey(r) === key ? { ...r, quantity: r.quantity + 1 } : r));
      }
      return [
        ...rows,
        {
          productId: p.id,
          variantId: variant?.id,
          productName: variant ? `${p.name} — ${variant.unitLabel ?? variant.sku}` : p.name,
          sku: variant?.sku ?? p.sku,
          image: variant?.imageUrl ?? p.thumbnailUrl ?? p.images?.[0]?.url,
          quantity: 1,
          unitPrice: "",
        },
      ];
    });
  }

  function updateLineItem(key: string, patch: Partial<LineItem>) {
    setLineItems((rows) =>
      rows.map((r) => (lineKey(r) === key ? { ...r, ...patch } : r)),
    );
  }

  function removeLineItem(key: string) {
    setLineItems((rows) => rows.filter((r) => lineKey(r) !== key));
  }

  // subTotal/orderTotal mirror OrdersService.createOrder's exact formula
  // (subtotal = sum(qty * unitPrice), total = subtotal - discount + shippingFee)
  // — orderTotal is what actually gets stored as Order.total server-side,
  // unaffected by any advance payment. "Grand Total" as shown on this page
  // is the balance still due after that advance (COD collection amount),
  // which is why it's a separate figure from orderTotal.
  const subTotal = lineItems.reduce((sum, item) => {
    const product = products.find((p) => p.id === item.productId);
    const variant = item.variantId ? product?.variants?.find((v) => v.id === item.variantId) : undefined;
    const unitPrice = item.unitPrice
      ? Number(item.unitPrice)
      : Number(variant?.basePrice ?? product?.basePrice ?? 0);
    return sum + item.quantity * unitPrice;
  }, 0);
  const orderTotal = Math.max(
    0,
    subTotal - (Number(discount) || 0) + (Number(shippingFee) || 0),
  );
  const grandTotal = Math.max(0, orderTotal - (Number(advanceAmount) || 0));

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    const validItems = lineItems.filter((i) => i.quantity > 0);
    if (validItems.length === 0) {
      setFormError("Add at least one product line item.");
      return;
    }
    if (!customerName || !customerPhone) {
      setFormError("Mobile number and name are required.");
      return;
    }
    if (!/^\d{11}$/.test(customerPhone)) {
      setFormError("Mobile number must be exactly 11 digits.");
      return;
    }
    if (!shippingAddress) {
      setFormError("Address is required.");
      return;
    }
    if (isEmployeeSell && !employeeUserId) {
      setFormError("Select an employee for Employee Sell.");
      return;
    }
    if (isEmployeeSell && !deliveryMethod) {
      setFormError("Delivery Method is required for Employee Sell.");
      return;
    }

    setSubmitting(true);
    try {
      const order = await api.post<OrderDetail>("/admin/orders", {
        source,
        channelId: channelId || undefined,
        customerName,
        customerPhone,
        shippingName: customerName,
        shippingPhone: customerPhone,
        shippingAddress,
        deliveryMethod: deliveryMethod || undefined,
        items: validItems.map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          quantity: i.quantity,
          unitPrice: i.unitPrice ? Number(i.unitPrice) : undefined,
        })),
        discount: discount ? Number(discount) : undefined,
        shippingFee: shippingFee ? Number(shippingFee) : undefined,
        notes: shippingNote || undefined,
        paymentMethod,
        advanceAmount: advanceAmount ? Number(advanceAmount) : undefined,
        transactionId: hasAdvance ? transactionId || undefined : undefined,
        isPreorder,
        preorderReason: isPreorder ? preorderReason || undefined : undefined,
        preorderNotifyAt: isPreorder && preorderNotifyAt ? new Date(preorderNotifyAt).toISOString() : undefined,
        isCashSell,
        isEmployeeSell,
        employeeUserId: isEmployeeSell ? employeeUserId : undefined,
      });
      setCreatedOrderNumber(order.orderNumber);
      setCustomerName("");
      setCustomerPhone("");
      setShippingAddress("");
      setShippingNote("");
      setLineItems([]);
      setDiscount("");
      setAdvanceAmount("");
      setShippingFee("");
      setTransactionId("");
      setIsPreorder(false);
      setShowPreorderDetails(false);
      setPreorderReason(PREORDER_REASONS[0]);
      setPreorderNotifyAt("");
      setIsCashSell(false);
      setIsEmployeeSell(false);
      setEmployeeUserId("");
      setDeliveryMethod(DELIVERY_METHODS[0]);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="New Order"
        description="Manual, phone, Facebook, or WhatsApp order — enters the same reservation system as website checkout."
        actions={
          <Button variant="secondary" onClick={() => router.push("/orders")}>
            Cancel
          </Button>
        }
      />

      <CourierCheckPanel
        phone={customerPhone}
        onAutofill={(name, address) => {
          if (!customerName) setCustomerName(name);
          if (!shippingAddress) setShippingAddress(address);
        }}
      />

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div>
              <Label className="!text-base !font-bold">
                Mobile Number <span className="text-status-cancelled">*</span>
              </Label>
              <Input
                required
                maxLength={11}
                inputMode="numeric"
                className="w-full !text-base"
                placeholder="Mobile Number"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
              />
            </div>
            <div>
              <Label className="!text-base !font-bold">
                Name <span className="text-status-cancelled">*</span>
              </Label>
              <Input
                required
                className="w-full !text-base"
                placeholder="Customer Name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
            </div>
            <div>
              <Label className="!text-base !font-bold">
                Delivery Method
                {/* Mandatory and unselected by default only once an Employee
                    Sell actually has an employee picked — everyone else
                    keeps the normal, always-pre-selected Steadfast default. */}
                {isEmployeeSell && employeeUserId && <span className="text-status-cancelled"> *</span>}
              </Label>
              <Select
                required={isEmployeeSell && !!employeeUserId}
                className="w-full !text-base"
                value={deliveryMethod}
                onChange={(e) => setDeliveryMethod(e.target.value)}
              >
                {isEmployeeSell && employeeUserId && (
                  <option value="">Select Delivery Method</option>
                )}
                {DELIVERY_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div>
              <Label className="!text-base !font-bold">
                Address <span className="text-status-cancelled">*</span>
              </Label>
              <Textarea
                required
                rows={3}
                className="w-full !text-base"
                placeholder="Enter address"
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
              />
            </div>
            <div>
              <Label className="!text-base !font-bold">Shipping Note</Label>
              <Textarea
                rows={3}
                className="w-full !text-base"
                placeholder="Enter shipping note"
                value={shippingNote}
                onChange={(e) => setShippingNote(e.target.value)}
              />
            </div>
            <div>
              <Label className="!text-base !font-bold">Extra Options</Label>
              <div className="space-y-3 rounded-lg border border-black/10 p-3">
                {!globalChannelId && (
                  <Select className="w-full !text-base" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
                    <option value="">No channel (manual)</option>
                    {channels.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                )}
                <div ref={sourceRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setSourceOpen((v) => !v)}
                    className="flex w-full items-center gap-2 rounded-lg border border-black/10 bg-white px-3 py-2 text-left text-base text-foreground outline-none hover:border-black/20 focus:border-primary focus:ring-1 focus:ring-primary"
                  >
                    {(() => {
                      const SourceIcon = SOURCE_ICONS[source];
                      return <SourceIcon className="h-4 w-4 shrink-0 text-foreground/80" />;
                    })()}
                    <span className="flex-1">{source.charAt(0) + source.slice(1).toLowerCase()}</span>
                    <span className="text-xs text-foreground/40" aria-hidden>
                      ▾
                    </span>
                  </button>
                  {sourceOpen && (
                    <div className="absolute left-0 top-full z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-black/10 bg-white py-1 shadow-lg">
                      {SOURCES.map((s) => {
                        const SourceIcon = SOURCE_ICONS[s];
                        return (
                          <button
                            key={s}
                            type="button"
                            onClick={() => {
                              setSource(s);
                              setSourceOpen(false);
                            }}
                            className={`flex w-full items-center gap-2 px-3 py-2 text-left text-base hover:bg-black/5 ${
                              source === s ? "font-medium text-foreground" : "text-foreground/70"
                            }`}
                          >
                            <SourceIcon className="h-4 w-4 shrink-0 text-foreground/80" />
                            <span className="flex-1">{s.charAt(0) + s.slice(1).toLowerCase()}</span>
                            {source === s && <span aria-hidden>✓</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-black/5 pt-3">
                  <div className="flex items-center gap-2">
                    <span className="text-base font-medium text-foreground">Preorder</span>
                    {isPreorder && (
                      <button
                        type="button"
                        onClick={() => setShowPreorderDetails((v) => !v)}
                        aria-label="Preorder reason and notification date"
                        title="Preorder reason and notification date"
                        className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                          showPreorderDetails ? "bg-primary/10 text-primary" : "text-foreground/50 hover:bg-black/5"
                        }`}
                      >
                        <BellIcon className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <Switch
                    checked={isPreorder}
                    onChange={() =>
                      setIsPreorder((v) => {
                        const next = !v;
                        // Opens the bar the moment Preorder is switched on,
                        // and collapses it again when switched off, so
                        // turning it back on later starts fresh.
                        setShowPreorderDetails(next);
                        if (next) {
                          setIsCashSell(false);
                          setIsEmployeeSell(false);
                          setEmployeeUserId("");
                        }
                        return next;
                      })
                    }
                  />
                </div>
                {isPreorder && showPreorderDetails && (
                  <div className="space-y-3">
                    <div>
                      <Label className="!text-base !font-bold">Preorder Reason</Label>
                      <Select
                        className="w-full !text-base"
                        value={preorderReason}
                        onChange={(e) => setPreorderReason(e.target.value)}
                      >
                        {PREORDER_REASONS.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <Label className="!text-base !font-bold">Notification Date</Label>
                      <Input
                        type="datetime-local"
                        className="w-full !text-base"
                        min={minPreorderNotifyAt()}
                        value={preorderNotifyAt}
                        onChange={(e) => setPreorderNotifyAt(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Cash Sell / Employee Sell — deliberately their own section,
              under Extra Options, not nested inside it. */}
          <div className="mt-4 flex flex-wrap items-center justify-end gap-x-6 gap-y-2 border-t border-black/10 pt-4">
            <div className="flex items-center gap-2">
              <span className="text-base font-medium text-status-delivered">Cash Sell</span>
              <Switch
                checked={isCashSell}
                onChange={() =>
                  setIsCashSell((v) => {
                    const next = !v;
                    if (next) {
                      setIsPreorder(false);
                      setShowPreorderDetails(false);
                      setIsEmployeeSell(false);
                      setEmployeeUserId("");
                    }
                    return next;
                  })
                }
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-base font-medium text-primary">Employee Sell</span>
              <Switch
                checked={isEmployeeSell}
                onChange={() =>
                  setIsEmployeeSell((v) => {
                    const next = !v;
                    if (next) {
                      setIsPreorder(false);
                      setShowPreorderDetails(false);
                      setIsCashSell(false);
                    } else {
                      setEmployeeUserId("");
                      setDeliveryMethod((d) => d || DELIVERY_METHODS[0]);
                    }
                    return next;
                  })
                }
              />
            </div>
          </div>
          {isCashSell && (
            <p className="mt-4 text-sm text-foreground/60">
              Order is created as Delivered, paid in full in cash, with its own CS-### number.
            </p>
          )}
          {isEmployeeSell && (
            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div>
                <Label className="!text-base !font-bold">
                  Employee <span className="text-status-cancelled">*</span>
                </Label>
                <Select
                  required
                  className="w-full !text-base"
                  value={employeeUserId}
                  disabled={employeeOptionsLoading}
                  onChange={(e) => {
                    const next = e.target.value;
                    setEmployeeUserId(next);
                    // Forces an explicit Delivery Method choice once an
                    // employee is actually picked (see the field above)
                    // instead of silently keeping Steadfast.
                    setDeliveryMethod(next ? "" : DELIVERY_METHODS[0]);
                  }}
                >
                  <option value="">
                    {employeeOptionsLoading ? "Loading..." : "Select Employee"}
                  </option>
                  {employeeOptions.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name}
                    </option>
                  ))}
                </Select>
                <p className="mt-1 text-sm text-foreground/60">
                  Order is created as Delivered, settled via payroll deduction, with its own ES-### number.
                </p>
              </div>
            </div>
          )}
        </Card>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
          <Card>
            <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-foreground">
              Ordered Products
              {lineItems.length > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary/10 px-1.5 text-sm font-semibold text-primary">
                  {lineItems.length}
                </span>
              )}
            </h2>
            {lineItems.length === 0 ? (
              <div className="flex min-h-[24rem] items-center justify-center">
                <p className="text-base text-status-cancelled">
                  No Products added. Please add products to the order
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {lineItems.map((item) => {
                  const product = products.find((p) => p.id === item.productId);
                  const variant = item.variantId ? product?.variants?.find((v) => v.id === item.variantId) : undefined;
                  const catalogPrice = variant?.basePrice ?? product?.basePrice ?? 0;
                  const unitPrice = item.unitPrice ? Number(item.unitPrice) : Number(catalogPrice);
                  const available = variant ? variant.stock : product ? availableStock(product) : null;
                  const lineTotal = item.quantity * unitPrice;
                  const key = lineKey(item);

                  function setPrice(next: number) {
                    updateLineItem(key, { unitPrice: String(Math.max(0, next)) });
                  }

                  return (
                    <div key={key} className="rounded-lg border border-black/5 p-3">
                      <div className="flex items-start gap-3">
                        {item.image ? (
                          // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded product image
                          <img
                            src={item.image}
                            alt={item.productName}
                            className="h-14 w-14 shrink-0 rounded-md object-cover"
                          />
                        ) : (
                          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-black/5 text-base text-foreground/40">
                            {item.productName.charAt(0).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-base font-medium text-foreground">
                            {item.productName}
                          </div>
                          <div className="text-sm font-medium text-primary">SKU: {item.sku}</div>
                          <div className="mt-1 flex items-center gap-3 text-sm">
                            {/* Always the product's catalog price, not the
                                (possibly edited) unitPrice below — so editing
                                this line's price never looks like it changed
                                the product's actual price. */}
                            <span className="text-foreground/60">{formatAmount(catalogPrice)}</span>
                            {available !== null && (
                              <span className={available <= 0 ? "text-status-cancelled" : "text-foreground/40"}>
                                Stock: {available}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeLineItem(key)}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-status-cancelled/20 bg-status-cancelled/5 text-status-cancelled transition-colors hover:bg-status-cancelled hover:text-white"
                          aria-label="Remove"
                          title="Remove"
                        >
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M3 6h18" />
                            <path d="M8 6V4h8v2" />
                            <path d="M19 6l-1 14H6L5 6" />
                            <path d="M10 11v6M14 11v6" />
                          </svg>
                        </button>
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-3">
                        <div>
                          <Label className="!text-base !font-bold">Qty</Label>
                          <div className="flex min-w-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                updateLineItem(key, {
                                  quantity: Math.max(1, item.quantity - 1),
                                })
                              }
                              className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg border border-black/10 text-foreground/60 hover:bg-black/5"
                              aria-label="Decrease quantity"
                            >
                              −
                            </button>
                            <Input
                              type="number"
                              min="1"
                              value={item.quantity}
                              onChange={(e) =>
                                updateLineItem(key, {
                                  quantity: Math.max(1, Number(e.target.value)),
                                })
                              }
                              className="w-0 min-w-0 flex-1 text-center !text-base"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateLineItem(key, { quantity: item.quantity + 1 })
                              }
                              className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg border border-black/10 text-foreground/60 hover:bg-black/5"
                              aria-label="Increase quantity"
                            >
                              +
                            </button>
                          </div>
                        </div>
                        <div>
                          <Label className="!text-base !font-bold">Price</Label>
                          <div className="flex min-w-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setPrice(unitPrice - 1)}
                              className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg border border-black/10 text-foreground/60 hover:bg-black/5"
                              aria-label="Decrease price"
                            >
                              −
                            </button>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={String(Number(item.unitPrice !== "" ? item.unitPrice : catalogPrice))}
                              onBlur={(e) => {
                                if (e.target.value !== "") {
                                  updateLineItem(key, { unitPrice: String(Number(e.target.value)) });
                                }
                              }}
                              onChange={(e) => updateLineItem(key, { unitPrice: e.target.value })}
                              className="w-0 min-w-0 flex-1 text-center !text-base [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                              title="Unit price (blank = storefront/base price)"
                            />
                            <button
                              type="button"
                              onClick={() => setPrice(unitPrice + 1)}
                              className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg border border-black/10 text-foreground/60 hover:bg-black/5"
                              aria-label="Increase price"
                            >
                              +
                            </button>
                          </div>
                        </div>
                        <div>
                          <Label className="!text-base !font-bold">Total</Label>
                          <div className="rounded-lg border border-black/10 bg-black/5 px-3 py-2 text-center text-base text-foreground/70">
                            {formatAmount(lineTotal)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card>
            <h2 className="mb-4 text-base font-semibold text-foreground">Click To Add Products</h2>
            <Input
              className="w-full !text-base"
              placeholder="Search by name or SKU…"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
            />
            <div className="mt-3 max-h-[32rem] space-y-2 overflow-y-auto">
              {pickRows.map((row) => {
                const { product: p, variant } = row;
                const available = variant ? variant.stock : availableStock(p);
                const thumb = variant?.imageUrl ?? p.thumbnailUrl ?? p.images?.[0]?.url;
                const name = variant ? `${p.name} — ${variant.unitLabel ?? variant.sku}` : p.name;
                const sku = variant?.sku ?? p.sku;
                const price = variant?.basePrice ?? p.basePrice;
                return (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() => addPickRow(row)}
                    className="flex w-full items-center gap-3 rounded-lg border border-black/5 p-2.5 text-left hover:bg-black/5"
                  >
                    {thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded product image
                      <img
                        src={thumb}
                        alt={name}
                        className="h-14 w-14 shrink-0 rounded-md object-cover"
                      />
                    ) : (
                      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-black/5 text-base text-foreground/40">
                        {p.name.charAt(0).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-base font-medium text-foreground">{name}</div>
                      <div className="text-sm font-medium text-primary">SKU: {sku}</div>
                      <div className="mt-1 flex items-center justify-between text-sm">
                        <span className="text-foreground/60">Price: {formatAmount(price)}</span>
                        <span className={available <= 0 ? "text-status-cancelled" : "text-foreground/40"}>
                          Stock: {available}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
              {pickRows.length === 0 && (
                <p className="py-6 text-center text-base text-foreground/50">No products found.</p>
              )}
            </div>
          </Card>
        </div>

        <div ref={pricingRef}>
        <Card>
          <div
            className={`grid grid-cols-2 gap-3 whitespace-nowrap ${
              hasAdvance ? "sm:grid-cols-6" : "sm:grid-cols-5"
            }`}
          >
            <div>
              <Label className="!text-base !font-bold">Discount</Label>
              <Input
                type="number"
                min="0"
                step="1"
                className="w-full !text-base"
                placeholder="0"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
              />
            </div>
            <div>
              <Label className="!text-base !font-bold">Advance</Label>
              <Input
                type="number"
                min="0"
                step="1"
                className="w-full !text-base"
                placeholder="0"
                value={advanceAmount}
                onChange={(e) => setAdvanceAmount(e.target.value)}
              />
            </div>
            <div>
              <Label className="!text-base !font-bold">Sub Total</Label>
              <div className="rounded-lg border border-black/10 bg-black/5 px-3 py-2 text-base text-foreground/50">
                {formatAmount(subTotal)}
              </div>
            </div>
            <div>
              <Label className="!text-base !font-bold">Delivery Charge</Label>
              <Input
                type="number"
                min="0"
                step="1"
                className="w-full !text-base"
                placeholder="0"
                value={shippingFee}
                onChange={(e) => setShippingFee(e.target.value)}
              />
            </div>
            <div>
              <Label className="!text-base !font-bold text-status-cancelled">Grand Total</Label>
              <div className="rounded-lg border border-status-cancelled/30 bg-status-cancelled/5 px-3 py-2 text-base font-semibold text-status-cancelled">
                {formatAmount(grandTotal)}
              </div>
            </div>
            {hasAdvance && (
              <div>
                <Label className="!text-base !font-bold">Payment Method</Label>
                <Select
                  className="w-full !text-base"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m.replaceAll("_", " ")}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>

          {hasAdvance && (
            <div className="mt-3">
              <Label className="!text-base !font-bold">Transaction ID</Label>
              <Input
                className="w-full !text-base"
                placeholder="Enter transaction ID"
                value={transactionId}
                onChange={(e) => setTransactionId(e.target.value)}
              />
            </div>
          )}

          {formError && (
            <p className="mt-4 rounded-lg bg-status-cancelled/10 px-3 py-2 text-base text-status-cancelled">
              {formError}
            </p>
          )}

          <Button type="submit" disabled={submitting} className="mt-4 w-full">
            {submitting ? "Creating Order…" : `Create Order (${formatAmount(grandTotal)}৳)`}
          </Button>
        </Card>
        </div>

        {lineItems.length > 0 && !pricingInView && (
          <div className="sticky bottom-0 z-10 mt-6 cursor-pointer rounded-lg bg-primary px-6 py-1.5 shadow-card transition-colors hover:bg-status-cancelled">
            <button
              type="button"
              onClick={() => pricingRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
              className="flex w-full items-center justify-between text-primary-fg"
            >
              <span className="text-base font-medium opacity-80">Total</span>
              <span className="flex items-center gap-2 text-base font-semibold">
                {formatAmount(orderTotal)}৳
                <span aria-hidden="true">▲</span>
              </span>
            </button>
          </div>
        )}
      </form>

      {createdOrderNumber && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setCreatedOrderNumber(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl bg-white p-6 text-center shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-2xl text-primary">
              ✓
            </div>
            <h3 className="text-base font-semibold text-foreground">Order created</h3>
            <p className="mt-1 text-base text-foreground/60">
              Order {createdOrderNumber} has been created successfully.
            </p>
            <Button className="mt-5 w-full" onClick={() => setCreatedOrderNumber(null)}>
              OK
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
