"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api-client";
import type { OrderSource, PaymentMethod, Product, OrderDetail, OrderItem, Payment, OverdueResponse } from "@/lib/types";
import { formatAmount, formatDateTime } from "@/lib/format";
import { isOverdueShipped } from "@/lib/order-overdue";
import { minPreorderNotifyAt, PREORDER_REASONS } from "@/lib/order-pipeline";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { LoadingLine } from "@/components/ui/spinner";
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

// Manual triage options for the "Shipped Action" card (Overdue, "New" is
// excluded — that's just the absence of a selection, never one itself).
const OVERDUE_RESPONSES: OverdueResponse[] = [
  "CUSTOMER_CONFIRM",
  "NO_RESPONSE",
  "CUSTOMER_REFUSED",
  "COURIER_CLAIM",
];
const OVERDUE_RESPONSE_LABELS: Record<OverdueResponse, string> = {
  CUSTOMER_CONFIRM: "Customer Confirm",
  NO_RESPONSE: "No Response",
  CUSTOMER_REFUSED: "Customer Refused",
  COURIER_CLAIM: "Courier Claim",
};

// Mirrors OrdersService's EDITABLE_STATUSES — content editing is only safe
// while stock is merely *reserved*, not yet deducted (i.e. before SHIPPED).
// This is just an early, friendlier guard; the backend enforces the same
// rule regardless.
const EDITABLE_STATUSES = new Set([
  "PENDING",
  "CONFIRMED",
  "PROCESSING",
  "READY_TO_SHIP",
  "PENDING_CANCEL",
  "PREORDER",
]);

interface LineItem {
  productId: string;
  productName: string;
  sku: string;
  image?: string;
  quantity: number;
  unitPrice: string; // blank = let the backend resolve channel/base price
  // The per-item discount this line already had (e.g. from a storefront
  // checkout) — carried through on save so it isn't silently reset to 0.
  lineDiscount: string;
}

// datetime-local inputs want local-time "YYYY-MM-DDTHH:mm", not an ISO string.
function toDatetimeLocal(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function availableStock(p: Product): number {
  return p.inventory ? p.inventory.currentStock - p.inventory.reservedStock : 0;
}

// The backend can hold the same product as two separate rows — an
// "original" one and a "suggested" one from a later quantity bump (see
// OrdersService.updateOrder's isSuggested split) — but this form edits one
// Qty per product, same as it always has. Merges them back into one line
// here so reopening a previously-split order doesn't show it as two
// separately editable rows; the split itself is re-derived from scratch on
// the next save anyway, so nothing about it is lost by merging here.
function mergeOrderItemsIntoLineItems(items: OrderItem[]): LineItem[] {
  const merged: LineItem[] = [];
  const indexByKey = new Map<string, number>();
  for (const item of items) {
    const key = `${item.productId}:${item.unitPrice}`;
    const i = indexByKey.get(key);
    if (i === undefined) {
      indexByKey.set(key, merged.length);
      merged.push({
        productId: item.productId,
        productName: item.productName,
        sku: item.sku,
        image: item.product?.thumbnailUrl ?? item.product?.images[0]?.url,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineDiscount: item.discount ?? "0",
      });
    } else {
      merged[i].quantity += item.quantity;
      merged[i].lineDiscount = String(Number(merged[i].lineDiscount || 0) + Number(item.discount || 0));
    }
  }
  return merged;
}

// One line of the Activity Log, as the server describes it (same
// /admin/orders/:id/activity shape the Web Order Details and Orders list
// pages use) — who did what, and when.
interface ActivityEntry {
  key: string;
  at: string;
  by: string | null;
  text: string;
}

function ActivityLogRow({ entry }: { entry: ActivityEntry }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border-l-4 border-primary bg-black/[0.02] py-2.5 pl-3 pr-4">
      <div className="min-w-0 text-sm font-medium text-foreground">{entry.text}</div>
      <div className="flex shrink-0 items-center gap-6 text-right text-xs">
        <div>
          <div className="text-foreground/40">At</div>
          <div className="text-foreground/70">{formatDateTime(entry.at)}</div>
        </div>
        <div>
          <div className="text-foreground/40">User Name</div>
          <div className="text-foreground/70">{entry.by ?? "—"}</div>
        </div>
      </div>
    </div>
  );
}

// One row of the read-only "Order items"/"Suggested products" lists below
// the Website Checkout Breakdown box — same split as Web Order Details,
// text-only to match this page's own (image-free) Products table above.
function OrderItemRow({ item }: { item: OrderItem }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <div className="min-w-0">
        <div className="truncate font-medium text-foreground">{item.productName}</div>
        <div className="text-xs text-foreground/50">{formatAmount(item.unitPrice)}৳</div>
      </div>
      <span className="shrink-0 text-foreground/60">{item.quantity}x</span>
    </div>
  );
}

export default function EditOrderPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const orderId = params.id;

  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryMethod, setDeliveryMethod] = useState(DELIVERY_METHODS[0]);
  const [source, setSource] = useState<OrderSource>("UNKNOWN");
  const [shippingAddress, setShippingAddress] = useState("");
  const [shippingNote, setShippingNote] = useState("");
  const [lineItems, setLineItems] = useState<LineItem[]>([]);
  const [productSearch, setProductSearch] = useState("");
  const [discount, setDiscount] = useState("");
  const [shippingFee, setShippingFee] = useState("");
  // Only meaningful while the order is still PREORDER — same panel New
  // Order itself offers, just prefilled from whatever's already saved.
  const [preorderReason, setPreorderReason] = useState(PREORDER_REASONS[0]);
  const [preorderNotifyAt, setPreorderNotifyAt] = useState("");

  // Advance Payment rows — editable in place, saved per-row via its own
  // "Update" button rather than the main form submit, since a payment edit
  // goes through a different endpoint (PATCH .../payments/:paymentId).
  const [payments, setPayments] = useState<Payment[]>([]);
  const [paymentDrafts, setPaymentDrafts] = useState<
    Record<string, { amount: string; method: PaymentMethod; transactionId: string }>
  >({});
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // "Shipped Action" — manual triage of an overdue SHIPPED order, saved via
  // its own Update button (same reasoning as paymentDrafts above: its own
  // endpoint, not the main form submit).
  const [overdueDraft, setOverdueDraft] = useState<OverdueResponse | "">("");
  const [overdueNote, setOverdueNote] = useState("");
  const [overdueSaving, setOverdueSaving] = useState(false);
  const [overdueError, setOverdueError] = useState<string | null>(null);
  const pricingRef = useRef<HTMLDivElement>(null);
  const [pricingInView, setPricingInView] = useState(false);

  useEffect(() => {
    const el = pricingRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setPricingInView(entry.isIntersecting), {
      threshold: 0.2,
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [order]);

  useEffect(() => {
    api.get<Product[]>("/admin/products").then(setProducts).catch(() => {});
  }, []);

  useEffect(() => {
    api
      .get<OrderDetail>(`/admin/orders/${orderId}`)
      .then((o) => {
        setOrder(o);
        setOverdueDraft(o.overdueResponse ?? "");
        setCustomerName(o.shippingName);
        setCustomerPhone(o.shippingPhone);
        setDeliveryMethod(o.deliveryMethod ?? DELIVERY_METHODS[0]);
        setSource(o.source);
        setShippingAddress(o.shippingAddress);
        setShippingNote(o.notes ?? "");
        // Manual-only, same as Web Order Details — prefilled with whatever
        // manual amount is already saved (manualDiscount), never the
        // website's own discount (that shows in the breakdown box below
        // instead, via realWebsiteDiscount).
        setDiscount(Number(o.manualDiscount) > 0 ? o.manualDiscount : "");
        setShippingFee(Number(o.shippingFee) > 0 ? o.shippingFee : "");
        setPreorderReason(o.preorderReason ?? PREORDER_REASONS[0]);
        setPreorderNotifyAt(toDatetimeLocal(o.preorderNotifyAt));
        setPayments(o.payments);
        setPaymentDrafts(
          Object.fromEntries(
            o.payments.map((p) => [
              p.id,
              {
                amount: String(Math.round(Number(p.amount))),
                method: p.method,
                transactionId: p.transactionId ?? "",
              },
            ]),
          ),
        );
        setLineItems(mergeOrderItemsIntoLineItems(o.items));
      })
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : "Failed to load order"));
    api
      .get<ActivityEntry[]>(`/admin/orders/${orderId}/activity`)
      .then(setActivity)
      .catch(() => {});
  }, [orderId]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    const pool = q
      ? products.filter(
          (p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q),
        )
      : products;
    // Already-added products drop out of the picker instead of staying
    // clickable — adjust the Qty on the left to add more of the same item.
    const notAdded = pool.filter((p) => !lineItems.some((li) => li.productId === p.id));
    return notAdded.slice(0, 20);
  }, [products, productSearch, lineItems]);

  function addProduct(p: Product) {
    setLineItems((rows) => {
      const existing = rows.find((r) => r.productId === p.id);
      if (existing) {
        return rows.map((r) =>
          r.productId === p.id ? { ...r, quantity: r.quantity + 1 } : r,
        );
      }
      return [
        ...rows,
        {
          productId: p.id,
          productName: p.name,
          sku: p.sku,
          image: p.images?.[0]?.url,
          quantity: 1,
          unitPrice: "",
          lineDiscount: "0",
        },
      ];
    });
  }

  function updateLineItem(productId: string, patch: Partial<LineItem>) {
    setLineItems((rows) =>
      rows.map((r) => (r.productId === productId ? { ...r, ...patch } : r)),
    );
  }

  function removeLineItem(productId: string) {
    setLineItems((rows) => rows.filter((r) => r.productId !== productId));
  }

  // Saves every Advance Payment row whose draft actually changed, as part of
  // the single Save Changes submit rather than a separate button per row.
  async function savePaymentDrafts() {
    let latestPayments = payments;
    for (const p of payments) {
      const draft = paymentDrafts[p.id];
      if (!draft) continue;
      const amount = Math.round(Number(draft.amount));
      const transactionId = draft.transactionId || null;
      const unchanged =
        amount === Math.round(Number(p.amount)) &&
        draft.method === p.method &&
        transactionId === p.transactionId;
      if (unchanged) continue;
      if (!amount || amount < 1) {
        throw new Error("Advance payment amount must be a whole number of at least 1.");
      }
      const updated = await api.patch<OrderDetail>(
        `/admin/orders/${orderId}/payments/${p.id}`,
        { amount, method: draft.method, transactionId },
      );
      latestPayments = updated.payments;
    }
    setPayments(latestPayments);
  }

  async function saveOverdueResponse() {
    if (!overdueDraft) return;
    setOverdueSaving(true);
    setOverdueError(null);
    try {
      const updated = await api.patch<OrderDetail>(`/admin/orders/${orderId}/overdue-response`, {
        overdueResponse: overdueDraft,
        note: overdueNote || undefined,
      });
      setOrder(updated);
      setOverdueNote("");
      api
        .get<ActivityEntry[]>(`/admin/orders/${orderId}/activity`)
        .then(setActivity)
        .catch(() => {});
    } catch (err) {
      setOverdueError(err instanceof ApiError ? err.message : "Failed to update");
    } finally {
      setOverdueSaving(false);
    }
  }

  // Sub Total shown below is the raw per-line total (matches each line's own
  // Total column). Total, though, is computed from netSubtotal, which nets
  // out each line's own already-applied discount (lineDiscount, e.g. a
  // storefront quantity-tier discount carried through from checkout) — so
  // it's never off by the amount that discount was, same fix already
  // applied to the Web Order Details page.
  const subTotal = lineItems.reduce((sum, item) => {
    const unitPrice = item.unitPrice
      ? Number(item.unitPrice)
      : Number(products.find((p) => p.id === item.productId)?.basePrice ?? 0);
    return sum + item.quantity * unitPrice;
  }, 0);
  const netSubtotal = lineItems.reduce((sum, item) => {
    const unitPrice = item.unitPrice
      ? Number(item.unitPrice)
      : Number(products.find((p) => p.id === item.productId)?.basePrice ?? 0);
    return sum + Math.max(0, item.quantity * unitPrice - (Number(item.lineDiscount) || 0));
  }, 0);
  // The real, already-charged breakdown from the order as it was placed —
  // same "Website checkout breakdown" box as the Web Order Details page.
  const realItemDiscountTotal =
    order?.items.reduce((sum, item) => sum + Number(item.discount || 0), 0) ?? 0;
  const realSubtotal = Number(order?.subtotal ?? 0);
  const realRawProductTotal = realSubtotal + realItemDiscountTotal;
  // order.discount is the real COMBINED figure (website + any manual extra
  // already saved); manualDiscount is just the admin-added slice of it —
  // same split as Web Order Details, so the breakdown box shows the
  // website's own portion on its own.
  const realOrderDiscount = Number(order?.discount ?? 0);
  const realManualDiscount = Number(order?.manualDiscount ?? 0);
  const realWebsiteDiscount = Math.max(0, realOrderDiscount - realManualDiscount);
  const realShippingFee = Number(order?.shippingFee ?? 0);
  const itemDiscountPercent =
    realRawProductTotal > 0 ? Math.round((realItemDiscountTotal / realRawProductTotal) * 100) : 0;
  const orderDiscountPercent =
    realRawProductTotal > 0 ? Math.round((realWebsiteDiscount / realRawProductTotal) * 100) : 0;
  // Only a real website order ever has a "website's own discount" to break
  // out — a MANUAL/PHONE/etc. order created from New Order has no
  // storefront checkout behind it at all, so this box would otherwise show
  // for one with a perfectly ordinary, fully-manual discount and imply a
  // website portion that was never real.
  const hasRealBreakdown =
    order?.source === "WEBSITE" &&
    (realItemDiscountTotal > 0 || realOrderDiscount > 0 || realRawProductTotal > 0);
  // Order items vs. products added on a later edit — same split as the Web
  // Order Details page's Order items/Suggested products cards, driven by
  // the same isSuggested flag the backend already tracks per line.
  const realOrderItems = order?.items.filter((item) => !item.isSuggested) ?? [];
  const suggestedOrderItems = order?.items.filter((item) => item.isSuggested) ?? [];

  // The website's own discount (realWebsiteDiscount) always comes off
  // first — Discount above is the full manual amount on top of it
  // (prefilled with whatever's already saved), never a replacement for it.
  // Same rule as Web Order Details.
  const orderTotal = Math.max(
    0,
    netSubtotal - realWebsiteDiscount - (Number(discount) || 0) + (Number(shippingFee) || 0),
  );
  // What's actually still owed — orderTotal is the order's full value, an
  // advance payment above is a partial payment against it, not a discount.
  // Same fix as the Order List's Total column and the printed invoice.
  const paidSoFar = payments
    .filter((p) => p.status !== "REFUNDED")
    .reduce((sum, p) => sum + Number(p.amount), 0);
  const amountDue = Math.max(0, orderTotal - paidSoFar);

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
    if (!shippingAddress) {
      setFormError("Address is required.");
      return;
    }

    setSubmitting(true);
    try {
      await api.patch<OrderDetail>(`/admin/orders/${orderId}`, {
        customerName,
        customerPhone,
        shippingAddress,
        deliveryMethod: deliveryMethod || undefined,
        source,
        items: validItems.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          unitPrice: i.unitPrice ? Number(i.unitPrice) : undefined,
          discount: Number(i.lineDiscount) > 0 ? Number(i.lineDiscount) : undefined,
        })),
        // Discount is prefilled with whatever manual amount is already
        // saved, so it's always the full intended manual total — adding it
        // to the website's own portion (realWebsiteDiscount) explicitly
        // every save (never the stale combined figure) is what stops that
        // portion from quietly growing a previous manual amount into
        // itself on repeat edits. manualDiscount tracks just the manual
        // slice, separately, for the "Employee Discount Order" tag — same
        // rule as Web Order Details.
        discount: realWebsiteDiscount + (Number(discount) || 0),
        manualDiscount: Number(discount) || 0,
        shippingFee: shippingFee ? Number(shippingFee) : undefined,
        notes: shippingNote || undefined,
        ...(order?.status === "PREORDER"
          ? {
              preorderReason: preorderReason || undefined,
              preorderNotifyAt: preorderNotifyAt
                ? new Date(preorderNotifyAt).toISOString()
                : undefined,
            }
          : {}),
      });
      await savePaymentDrafts();
      router.push("/orders");
    } catch (err) {
      setFormError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Something went wrong. Try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-6xl">
        <PageHeader title="Edit Order" />
        <p className="rounded-lg bg-status-cancelled/10 px-3 py-2 text-sm text-status-cancelled">
          {loadError}
        </p>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-6xl">
        <PageHeader title="Edit Order" />
        <LoadingLine />
      </div>
    );
  }

  if (!EDITABLE_STATUSES.has(order.status)) {
    const overdue = isOverdueShipped(order);
    return (
      <div className="mx-auto max-w-6xl">
        <PageHeader
          title="Edit Order"
          actions={
            <Button variant="secondary" onClick={() => router.push(`/orders/${orderId}`)}>
              Back
            </Button>
          }
        />
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <p className="rounded-lg bg-status-cancelled/10 px-3 py-2 text-sm text-status-cancelled">
              Order {order.orderNumber} can no longer be edited (status: {order.status.replaceAll("_", " ")}).
              Stock for this order has already shipped or otherwise moved past the editable stage. Read-only below.
            </p>

            <Card>
              <h2 className="mb-3 text-sm font-semibold text-foreground">Customer</h2>
              <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                <div>
                  <div className="font-medium text-foreground">{order.shippingName}</div>
                  <div className="text-foreground/60">{order.shippingPhone}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-foreground/40">
                    Shipping To
                  </div>
                  <div className="text-foreground/70">{order.shippingAddress}</div>
                  {order.deliveryMethod && (
                    <div className="text-xs text-foreground/50">Via {order.deliveryMethod}</div>
                  )}
                </div>
              </div>
              {order.notes && (
                <p className="mt-3 rounded-lg bg-black/5 px-3 py-2 text-sm text-foreground/70">
                  Note: {order.notes}
                </p>
              )}
            </Card>

            <Card>
              <h2 className="mb-4 text-sm font-semibold text-foreground">Products</h2>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-black/5 text-left text-xs text-foreground/50">
                    <th className="pb-2 font-medium">Product</th>
                    <th className="pb-2 font-medium text-right">Qty</th>
                    <th className="pb-2 font-medium text-right">Unit Price</th>
                    <th className="pb-2 font-medium text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((item) => (
                    <tr key={item.id} className="border-b border-black/5 last:border-0">
                      <td className="py-2.5">
                        <div className="font-medium text-foreground">{item.productName}</div>
                        <div className="text-xs text-foreground/50">{item.sku}</div>
                      </td>
                      <td className="py-2.5 text-right">{item.quantity}</td>
                      <td className="py-2.5 text-right">{formatAmount(item.unitPrice)}</td>
                      <td className="py-2.5 text-right font-medium text-foreground">
                        {formatAmount(item.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-4 ml-auto w-56 space-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-foreground/60">Subtotal</span>
                  <span>{formatAmount(order.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-foreground/60">Discount</span>
                  <span>-{formatAmount(order.discount)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-foreground/60">Shipping</span>
                  <span>{formatAmount(order.shippingFee)}</span>
                </div>
                <div className="flex justify-between border-t border-black/5 pt-1 font-semibold text-foreground">
                  <span>Total</span>
                  <span>{formatAmount(order.total)}</span>
                </div>
              </div>
            </Card>
          </div>

          <div className="space-y-4">
            {overdue && (
              <Card>
                <h2 className="mb-3 text-sm font-semibold text-foreground">Shipped Action</h2>
                <Select
                  value={overdueDraft}
                  onChange={(e) => setOverdueDraft(e.target.value as OverdueResponse | "")}
                >
                  <option value="">Select action</option>
                  {OVERDUE_RESPONSES.map((r) => (
                    <option key={r} value={r}>
                      {OVERDUE_RESPONSE_LABELS[r]}
                    </option>
                  ))}
                </Select>
                <div className="mt-3">
                  <Label>Note (optional)</Label>
                  <Textarea
                    rows={3}
                    placeholder="Add a note about this action (optional)"
                    value={overdueNote}
                    onChange={(e) => setOverdueNote(e.target.value)}
                  />
                </div>
                {overdueError && (
                  <p className="mt-2 rounded-lg bg-status-cancelled/10 px-3 py-2 text-sm text-status-cancelled">
                    {overdueError}
                  </p>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!overdueDraft || overdueSaving}
                  onClick={saveOverdueResponse}
                  className="mt-3 w-full"
                >
                  {overdueSaving ? "Updating…" : "Update"}
                </Button>
              </Card>
            )}

            <Card>
              <h2 className="mb-3 text-sm font-semibold text-foreground">Activity Log</h2>
              {activity.length === 0 ? (
                <p className="text-sm text-foreground/50">No activity yet.</p>
              ) : (
                <div className="space-y-2">
                  {activity.map((a) => (
                    <ActivityLogRow key={a.key} entry={a} />
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Edit Order"
        description={`Update items, customer info, and charges for order ${order.orderNumber}.`}
        actions={
          <Button variant="secondary" onClick={() => router.push("/orders")}>
            Cancel
          </Button>
        }
      />

      <CourierCheckPanel phone={customerPhone} orderId={orderId} />

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div>
              <Label>Mobile Number</Label>
              <Input
                required
                placeholder="Mobile Number"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
              />
            </div>
            <div>
              <Label>Name</Label>
              <Input
                required
                placeholder="Customer Name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
            </div>
            <div>
              <Label>Delivery Method</Label>
              <Select value={deliveryMethod} onChange={(e) => setDeliveryMethod(e.target.value)}>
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
              <Label>Address</Label>
              <Textarea
                required
                rows={3}
                placeholder="Enter address"
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
              />
            </div>
            <div>
              <Label>Shipping Note</Label>
              <Textarea
                rows={3}
                placeholder="Enter shipping note"
                value={shippingNote}
                onChange={(e) => setShippingNote(e.target.value)}
              />
            </div>
            <div>
              <Label>Extra Options</Label>
              <div className="space-y-3 rounded-lg border border-black/10 p-3">
                {/* Channel is set once at order creation (it's baked into
                    the line items' channel-scoped pricing) and isn't part
                    of UpdateOrderDto, so it's not editable here. Source is
                    just a tag, so it's editable, same as at creation. */}
                <Select value={source} onChange={(e) => setSource(e.target.value as OrderSource)}>
                  {SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {s.charAt(0) + s.slice(1).toLowerCase()}
                    </option>
                  ))}
                </Select>
                {order.status === "PREORDER" && (
                  <>
                    <div>
                      <Label>Preorder Reason</Label>
                      <Select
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
                      <Label>Notification Date</Label>
                      <Input
                        type="datetime-local"
                        min={minPreorderNotifyAt()}
                        value={preorderNotifyAt}
                        onChange={(e) => setPreorderNotifyAt(e.target.value)}
                      />
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </Card>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
          <Card>
            <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-foreground">
              Ordered Products
              {lineItems.length > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary/10 px-1.5 text-xs font-semibold text-primary">
                  {lineItems.length}
                </span>
              )}
            </h2>
            {lineItems.length === 0 ? (
              <div className="flex min-h-[24rem] items-center justify-center">
                <p className="text-sm text-status-cancelled">
                  No Products added. Please add products to the order
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {lineItems.map((item) => {
                  const product = products.find((p) => p.id === item.productId);
                  const unitPrice = item.unitPrice ? Number(item.unitPrice) : Number(product?.basePrice ?? 0);
                  const available = product ? availableStock(product) : null;
                  const lineTotal = item.quantity * unitPrice;

                  function setPrice(next: number) {
                    updateLineItem(item.productId, { unitPrice: String(Math.max(0, next)) });
                  }

                  return (
                    <div key={item.productId} className="rounded-lg border border-black/5 p-3">
                      <div className="flex items-start gap-3">
                        {item.image ? (
                          // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded product image
                          <img
                            src={item.image}
                            alt={item.productName}
                            className="h-14 w-14 shrink-0 rounded-md object-cover"
                          />
                        ) : (
                          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-black/5 text-sm text-foreground/40">
                            {item.productName.charAt(0).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-foreground">
                            {item.productName}
                          </div>
                          <div className="text-xs font-medium text-primary">SKU: {item.sku}</div>
                          <div className="mt-1 flex items-center gap-3 text-xs">
                            {/* Always the product's catalog price, not the
                                (possibly edited) unitPrice below — so editing
                                this line's price never looks like it changed
                                the product's actual price. */}
                            <span className="text-foreground/60">{formatAmount(product?.basePrice ?? 0)}</span>
                            {available !== null && (
                              <span className={available <= 0 ? "text-status-cancelled" : "text-foreground/40"}>
                                Stock: {available}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeLineItem(item.productId)}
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
                          <Label>Qty</Label>
                          <div className="flex min-w-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                updateLineItem(item.productId, {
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
                                updateLineItem(item.productId, {
                                  quantity: Math.max(1, Number(e.target.value)),
                                })
                              }
                              className="w-0 min-w-0 flex-1 text-center"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateLineItem(item.productId, { quantity: item.quantity + 1 })
                              }
                              className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg border border-black/10 text-foreground/60 hover:bg-black/5"
                              aria-label="Increase quantity"
                            >
                              +
                            </button>
                          </div>
                        </div>
                        <div>
                          <Label>Price</Label>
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
                              value={item.unitPrice !== "" ? String(Number(item.unitPrice)) : ""}
                              onBlur={(e) => {
                                if (e.target.value !== "") {
                                  updateLineItem(item.productId, { unitPrice: String(Number(e.target.value)) });
                                }
                              }}
                              placeholder={product?.basePrice}
                              onChange={(e) => updateLineItem(item.productId, { unitPrice: e.target.value })}
                              className="w-0 min-w-0 flex-1 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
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
                          <Label>Total</Label>
                          <div className="rounded-lg border border-black/10 bg-black/5 px-3 py-2 text-center text-sm text-foreground/70">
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
              placeholder="Search by name or SKU…"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
            />
            <div className="mt-3 max-h-[32rem] space-y-2 overflow-y-auto">
              {filteredProducts.map((p) => {
                const available = availableStock(p);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addProduct(p)}
                    className="flex w-full items-center gap-3 rounded-lg border border-black/5 p-2.5 text-left hover:bg-black/5"
                  >
                    {p.images?.[0]?.url ? (
                      // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded product image
                      <img
                        src={p.images[0].url}
                        alt={p.name}
                        className="h-14 w-14 shrink-0 rounded-md object-cover"
                      />
                    ) : (
                      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-black/5 text-sm text-foreground/40">
                        {p.name.charAt(0).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">{p.name}</div>
                      <div className="text-xs font-medium text-primary">SKU: {p.sku}</div>
                      <div className="mt-1 flex items-center justify-between text-xs">
                        <span className="text-foreground/60">Price: {formatAmount(p.basePrice)}</span>
                        <span className={available <= 0 ? "text-status-cancelled" : "text-foreground/40"}>
                          Stock: {available}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
              {filteredProducts.length === 0 && (
                <p className="py-6 text-center text-sm text-foreground/50">No products found.</p>
              )}
            </div>
          </Card>
        </div>

       

        <div ref={pricingRef}>
          <Card>
            <div className="grid grid-cols-2 gap-3 whitespace-nowrap sm:grid-cols-4">
              <div>
                <Label>Discount</Label>
                <Input
                  type="number"
                  min="0"
                  step="1"
                  placeholder="0"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                />
              </div>
              <div>
                <Label>Sub Total</Label>
                <div className="rounded-lg border border-black/10 bg-black/5 px-3 py-2 text-sm text-foreground/50">
                  {formatAmount(subTotal)}
                </div>
              </div>
              <div>
                <Label>Delivery Charge</Label>
                <Input
                  type="number"
                  min="0"
                  step="1"
                  placeholder="0"
                  value={shippingFee}
                  onChange={(e) => setShippingFee(e.target.value)}
                />
              </div>
              <div>
                <Label className="text-status-cancelled">Total</Label>
                <div className="rounded-lg border border-status-cancelled/30 bg-status-cancelled/5 px-3 py-2 text-sm font-semibold text-status-cancelled">
                  {formatAmount(amountDue)}
                </div>
              </div>
            </div>

            {payments.length > 0 && (
              <div className="mt-4 border-t border-black/5 pt-4">
                <Label>Advance Payment</Label>
                {/* Each payment is saved independently via its own Update
                    PATCH, folded into the single Save Changes submit below
                    rather than a separate button per row. Amount is whole
                    numbers only, no decimal point. */}
                <div className="mt-1 space-y-3">
                  {payments.map((p) => {
                    const draft = paymentDrafts[p.id];
                    if (!draft) return null;
                    return (
                      <div key={p.id} className="rounded-lg border border-black/10 p-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div>
                            <Label>Amount</Label>
                            <Input
                              type="number"
                              min="1"
                              step="1"
                              value={draft.amount}
                              onChange={(e) =>
                                setPaymentDrafts((prev) => ({
                                  ...prev,
                                  [p.id]: { ...prev[p.id], amount: e.target.value },
                                }))
                              }
                            />
                          </div>
                          <div>
                            <Label>Payment Method</Label>
                            <Select
                              value={draft.method}
                              onChange={(e) =>
                                setPaymentDrafts((prev) => ({
                                  ...prev,
                                  [p.id]: { ...prev[p.id], method: e.target.value as PaymentMethod },
                                }))
                              }
                            >
                              {PAYMENT_METHODS.map((m) => (
                                <option key={m} value={m}>
                                  {m.replaceAll("_", " ")}
                                </option>
                              ))}
                            </Select>
                          </div>
                          <div>
                            <Label>Transaction ID</Label>
                            <Input
                              placeholder="Enter transaction ID"
                              value={draft.transactionId}
                              onChange={(e) =>
                                setPaymentDrafts((prev) => ({
                                  ...prev,
                                  [p.id]: { ...prev[p.id], transactionId: e.target.value },
                                }))
                              }
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            

            {formError && (
              <p className="mt-4 rounded-lg bg-status-cancelled/10 px-3 py-2 text-sm text-status-cancelled">
                {formError}
              </p>
            )}

            <Button type="submit" disabled={submitting} className="mt-4 w-full">
              {submitting ? "Saving…" : `Save Changes (${formatAmount(amountDue)}৳)`}
            </Button>
          </Card>
        </div>
         {hasRealBreakdown && (
          <div className="rounded-lg border border-dashed border-orange-400 bg-orange-50 p-3">
            <div className="mb-2 text-xs font-semibold text-foreground/70">
              Website Checkout Breakdown
            </div>
            <div className="space-y-1.5 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-foreground/70">পণ্যের মূল দাম</span>
                <span className="font-medium text-foreground">{formatAmount(realRawProductTotal)}৳</span>
              </div>
              {realItemDiscountTotal > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-foreground/70">পণ্যে ছাড়{itemDiscountPercent > 0 ? `(${itemDiscountPercent}%)` : ""}</span>
                  <span className="font-medium text-status-cancelled">-{formatAmount(realItemDiscountTotal)}৳</span>
                </div>
              )}
              {realWebsiteDiscount > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-foreground/70">পরিমাণে ছাড়{orderDiscountPercent > 0 ? `(${orderDiscountPercent}%)` : ""}</span>
                  <span className="font-medium text-status-cancelled">-{formatAmount(realWebsiteDiscount)}৳</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-foreground/70">ডেলিভারি চার্জ</span>
                <span className="font-medium text-foreground">
                  {realShippingFee > 0 ? `${formatAmount(realShippingFee)}৳` : "ফ্রি"}
                </span>
              </div>
            </div>
          </div>
        )}

        {realOrderItems.length > 0 && (
          <Card>
            <h2 className="mb-3 text-sm font-semibold text-foreground">Order items</h2>
            <div className="space-y-3">
              {realOrderItems.map((item) => (
                <OrderItemRow key={item.id} item={item} />
              ))}
            </div>
          </Card>
        )}

        {suggestedOrderItems.length > 0 && (
          <div className="rounded-lg border border-dashed border-orange-700 bg-orange-100 p-3">
            <h2 className="mb-3 text-sm font-semibold text-foreground">Suggested products</h2>
            <div className="space-y-3">
              {suggestedOrderItems.map((item) => (
                <OrderItemRow key={item.id} item={item} />
              ))}
            </div>
          </div>
        )}

        <Card>
          <h2 className="mb-3 text-base font-semibold text-foreground">Activity Log</h2>
          {activity.length === 0 ? (
            <p className="text-sm text-foreground/50">No activity yet.</p>
          ) : (
            <div className="space-y-2">
              {activity.map((a) => (
                <ActivityLogRow key={a.key} entry={a} />
              ))}
            </div>
          )}
        </Card>

        {lineItems.length > 0 && !pricingInView && (
          <div className="sticky bottom-0 z-10 mt-6 rounded-lg bg-primary px-6 py-1.5 shadow-card">
            <button
              type="button"
              onClick={() => pricingRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
              className="flex w-full items-center justify-between text-primary-fg"
            >
              <span className="text-sm font-medium opacity-80">Total</span>
              <span className="flex items-center gap-2 text-base font-semibold">
                {formatAmount(amountDue)}৳
                <span aria-hidden="true">▲</span>
              </span>
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
