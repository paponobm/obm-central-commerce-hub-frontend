"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { usePathname, useParams, useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api-client";
import type { CustomerResponseStatus, PaymentMethod, Product, OrderDetail, OrderItem, OrderListItem, OrderLockHolder } from "@/lib/types";
import { formatAmount, formatDateTime } from "@/lib/format";
import { useAuth } from "@/lib/auth-context";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { WEB_STAGE_COLORS, WEB_STAGE_LABELS, webOrderStage } from "@/lib/web-orders";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { LoadingLine } from "@/components/ui/spinner";
import { CourierCheckPanel } from "@/components/orders/courier-check-panel";
import {
  HEARTBEAT_INTERVAL_MS,
  acquireOrderLock,
  heartbeatOrderLock,
  lockHolderFromError,
  releaseOrderLock,
} from "@/lib/order-locks";

// An Incomplete storefront checkout, as returned by /admin/orders/checkout-leads.
interface LeadRecord {
  id: string;
  channelId: string;
  customerResponse: CustomerResponseStatus | null;
  cancelled: boolean;
  phone: string;
  name: string | null;
  address: string | null;
  createdAt: string;
  updatedAt: string;
  total: number;
  // The customer's cart, as ordered on the website.
  items: { productId: string; productName: string; sku: string; image: string | null; quantity: number; unitPrice: number }[];
  // The admin's edited list in Ordered products, when it has been saved.
  adminItems: { productId: string; productName: string; sku: string; image: string | null; quantity: number; unitPrice: number }[] | null;
}

// Shapes a lead like an order so the same form and totals can be used. A lead
// has no order yet: approving it creates the order from these details.
function leadAsOrder(lead: LeadRecord): OrderDetail {
  return {
    id: `lead-${lead.id}`,
    orderNumber: "Not ordered",
    channelId: lead.channelId,
    channel: null,
    source: "WEBSITE",
    talkfuzePlatform: null,
    isCashSell: false,
    isEmployeeSell: false,
    status: "PENDING",
    paymentStatus: "UNPAID",
    shipmentStatus: "NOT_SHIPPED",
    customerResponse: lead.customerResponse ?? "NO_RESPONSE",
    overdueResponse: null,
    leadResponseSet: lead.customerResponse !== null,
    leadCancelled: lead.cancelled,
    subtotal: String(lead.total),
    discount: "0",
    manualDiscount: "0",
    shippingFee: "0",
    total: String(lead.total),
    shippingName: lead.name ?? "",
    shippingPhone: lead.phone,
    shippingAddress: lead.address ?? "",
    notes: null,
    deliveryMethod: null,
    preorderReason: null,
    preorderNotifyAt: null,
    createdAt: lead.createdAt,
    updatedAt: lead.updatedAt,
    statusEnteredAt: lead.createdAt,
    responseEnteredAt: lead.createdAt,
    customer: { id: "", name: lead.name ?? "", phone: lead.phone, email: null, address: lead.address, city: null, district: null, notes: null, createdAt: lead.createdAt, orderCount: 0, totalSpent: 0, lastSource: null },
    statusHistory: [],
    timeline: [],
    payments: [],
    shipment: null,
    webHandledBy: null,
    items: lead.items.map((i) => ({
      id: i.productId,
      productId: i.productId,
      productName: i.productName,
      sku: i.sku,
      quantity: i.quantity,
      unitPrice: String(i.unitPrice),
      discount: "0",
      total: String(i.quantity * i.unitPrice),
      isSuggested: false,
      product: { thumbnailUrl: i.image ?? null, images: i.image ? [{ url: i.image }] : [] },
    })),
  };
}

// How many Activity log entries show before "See more".
const ACTIVITY_PREVIEW = 3;

function ActivityRow({ entry }: { entry: ActivityEntry }) {
  if (entry.toStatus === "CANCELLED") {
    // The reason is the note's first line; anything after that is the
    // optional free-text note (see cancelOrder).
    const [reason, ...rest] = (entry.note ?? "").split("\n");
    const extra = rest.join("\n").trim();
    return (
      <div className="rounded-lg border border-status-cancelled/30 bg-status-cancelled/5 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-status-cancelled">⛔ Order cancelled</span>
          <span className="text-xs text-foreground/50">{formatDateTime(entry.at)}</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          {reason && (
            <span className="rounded-full bg-status-cancelled/10 px-2 py-1 font-medium text-status-cancelled">
              Reason: {reason}
            </span>
          )}
          {entry.by && (
            <span className="rounded-full bg-black/5 px-2 py-1 font-medium text-foreground/70">
              Cancelled by: {entry.by}
            </span>
          )}
        </div>
        {extra && <div className="mt-2 whitespace-pre-line text-sm text-foreground">{extra}</div>}
      </div>
    );
  }

  return (
    <div className="text-sm">
      <div className="flex flex-wrap items-center gap-2 text-xs text-foreground/50">
        <span>{formatDateTime(entry.at)}</span>
        {entry.by && (
          <span className="rounded-full bg-indigo-100 px-2 py-0.5 font-semibold text-indigo-700">{entry.by}</span>
        )}
      </div>
      <div className="whitespace-pre-line">{entry.text}</div>
    </div>
  );
}

// One row of the read-only "Order items"/"Suggested products" lists.
function OrderItemRow({ item }: { item: OrderItem }) {
  const thumb = item.product?.thumbnailUrl ?? item.product?.images[0]?.url;
  return (
    <div className="flex items-center gap-3 text-sm">
      {thumb ? (
        // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded product image
        <img src={thumb} alt={item.productName} className="h-12 w-12 shrink-0 rounded-md object-cover" />
      ) : (
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-black/5 text-foreground/40">
          {item.productName.charAt(0).toUpperCase()}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{item.productName}</div>
        <div className="text-xs text-foreground/50">{formatAmount(item.unitPrice)}৳</div>
      </div>
      <span className="shrink-0 text-foreground/60">{item.quantity}x</span>
    </div>
  );
}

// One line of the Activity log, as the server describes it.
interface ActivityEntry {
  key: string;
  at: string;
  by: string | null;
  text: string;
  // Status entries only — lets a cancellation get its own highlighted card.
  toStatus?: string;
  note?: string | null;
}

interface OrderNote {
  id: string;
  createdAt: string;
  after: { note?: string } | null;
  user: { id: string; name: string } | null;
}

// Same starting set as New Order / Edit Order.
// Bolder, darker field-name labels for this page specifically, per the
// reference design — Label's own default style (used on every other page)
// is left untouched.
const LABEL_CLASSES = "!text-sm !font-semibold !text-foreground";

const DELIVERY_METHODS = ["Steadfast", "Pathao", "RedX", "eCourier", "Own Delivery", "Other"];
const PAYMENT_METHODS: PaymentMethod[] = ["COD", "BKASH", "NAGAD", "BANK_TRANSFER", "CARD", "OTHER"];
// Mirrors OrdersService's TRANSITIONS for PENDING. The backend enforces the
// same rule; this only limits the dropdown to valid choices.
type CustomerResponse = CustomerResponseStatus;
// The only choices Order actions offers.
const CUSTOMER_RESPONSES: CustomerResponse[] = [
  "GOOD_BUT_NO_RESPONSE",
  "NO_RESPONSE",
  "ADVANCE_PAYMENT",
  "ON_HOLD",
];
const RESPONSE_LABELS: Record<CustomerResponse, string> = {
  NO_RESPONSE: "No Response",
  ON_HOLD: "On Hold",
  ADVANCE_PAYMENT: "Advance Payment",
  GOOD_BUT_NO_RESPONSE: "Good But No Response",
  CALL_BACK: "Call Back",
  INTERESTED: "Interested",
  NOT_INTERESTED: "Not Interested",
  CONFIRMED: "Confirmed",
};

// Matches the reference's Cancellation Details reason list.
const CANCEL_REASONS = [
  "Customer Request",
  "Out of Stock",
  "Duplicate Order",
  "Wrong Number",
  "Phone Off",
  "No Answer",
  "Fraudulent Order",
  "Price Issue",
  "Advance Payment Issue",
  "Other",
];

interface LineItem {
  productId: string;
  productName: string;
  sku: string;
  image?: string;
  quantity: number;
  unitPrice: string; // blank = let the backend resolve channel/base price
  // The per-item discount already applied when this order was placed (e.g. a
  // storefront quantity-tier discount) — carried through on save so Approve
  // doesn't silently reset it to 0 and inflate the order's real total. Never
  // edited directly in this UI.
  lineDiscount: string;
  // This line's price when it first appeared on the page — never changes
  // after that. Editing Price below this moves the gap into the manual
  // Discount field instead of silently selling the line for less (see
  // applyPriceEdit) — the website's own discount stays completely separate.
  originalUnitPrice: string;
}

function availableStock(p: Product): number {
  return p.inventory ? p.inventory.currentStock - p.inventory.reservedStock : 0;
}

// The backend can now hold the same product as two separate rows — an
// "original" one and a "suggested" one from a later quantity bump (see
// updateOrder's isSuggested split) — but this form edits one Qty per
// product, same as it always has. Merges them back into one line here so
// reopening a previously-split order doesn't show it as two separately
// editable rows; the split itself is re-derived from scratch on the next
// save anyway (see updateOrder), so nothing about it is lost by merging here.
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
        originalUnitPrice: item.unitPrice,
      });
    } else {
      merged[i].quantity += item.quantity;
      merged[i].lineDiscount = String(Number(merged[i].lineDiscount || 0) + Number(item.discount || 0));
    }
  }
  return merged;
}

// A web order is reviewed and approved here, in the same form as New Order.
// Layout: form and products on the left, order summary and customer success
// rate on the right. Approve saves those changes first, then marks the order
// approved so it moves to the Pending list.
export default function WebOrderDetailsPage() {
  const router = useRouter();
  const pathname = usePathname();
  // This same component is reused at /talkfuze-orders/[id] (Talkfuze never
  // has checkout leads, so `isLead` just never triggers there) — read off
  // the URL, not the loaded order, so every redirect below (including ones
  // that fire before the order finishes loading) goes back to the right list.
  const basePath = pathname.startsWith("/talkfuze-orders") ? "/talkfuze-orders" : "/web-orders";
  const pageLabel = basePath === "/talkfuze-orders" ? "Talkfuze Order" : "Web Order";
  const params = useParams<{ id: string }>();
  const orderId = params.id;
  // Incomplete checkouts are opened with a "lead-" id from the Web Orders list.
  const isLead = orderId.startsWith("lead-");
  const leadId = isLead ? orderId.slice("lead-".length) : null;
  const notesPath = isLead ? `/admin/orders/checkout-leads/${leadId}/notes` : `/admin/orders/${orderId}/notes`;
  const activityPath = isLead ? `/admin/orders/checkout-leads/${leadId}/activity` : `/admin/orders/${orderId}/activity`;
  const { user } = useAuth();

  // Per-order view lock — one admin at a time, see reference images:
  // "restricted" blocks the rest of the page behind an Access Restricted
  // panel; "granted" means this tab holds it and heartbeats to keep it.
  const [lockStatus, setLockStatus] = useState<"pending" | "granted" | "restricted">("pending");
  const [lockHolder, setLockHolder] = useState<OrderLockHolder | null>(null);

  const attemptAcquire = useCallback(
    (force: boolean) =>
      acquireOrderLock(orderId, force)
        .then(() => {
          setLockStatus("granted");
          setLockHolder(null);
        })
        .catch((err) => {
          const holder = lockHolderFromError(err);
          if (holder) {
            setLockStatus("restricted");
            setLockHolder(holder);
          } else {
            // An unexpected error (e.g. offline) shouldn't permanently lock a
            // legitimate admin out of their own order — fail open.
            setLockStatus("granted");
          }
        }),
    [orderId],
  );

  useEffect(() => {
    if (!user) return;
    attemptAcquire(false);
  }, [user, attemptAcquire]);

  // Keeps the lock alive while this tab has the order open; if the response
  // says it's no longer ours (someone took over), this is the 1st user
  // getting auto-restricted — send them back to the list.
  useEffect(() => {
    if (lockStatus !== "granted") return;
    const interval = setInterval(() => {
      heartbeatOrderLock(orderId)
        .then((res) => {
          if (!res.ok) router.push(basePath);
        })
        .catch(() => {});
    }, HEARTBEAT_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [lockStatus, orderId, router]);

  // Releases the lock on navigating away (every router.push below unmounts
  // this page) or closing the tab's route; a crashed tab still falls back to
  // the backend's own staleness expiry.
  useEffect(() => {
    return () => {
      releaseOrderLock(orderId).catch(() => {});
    };
  }, [orderId]);

  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [successRate, setSuccessRate] = useState<OrderListItem["customer"] | null>(null);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryMethod, setDeliveryMethod] = useState(DELIVERY_METHODS[0]);
  const [shippingAddress, setShippingAddress] = useState("");
  const [shippingNote, setShippingNote] = useState("");
  const [lineItems, setLineItems] = useState<LineItem[]>([]);
  const [productSearch, setProductSearch] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const [discount, setDiscount] = useState("");
  // How much of the current Discount total came from each line's own Price
  // edit — see applyPriceEdit.
  const [lineDiscountContrib, setLineDiscountContrib] = useState<Record<string, number>>({});
  const [advanceAmount, setAdvanceAmount] = useState("");
  const [shippingFee, setShippingFee] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("COD");
  const [transactionId, setTransactionId] = useState("");
  // Payment Method / Transaction ID only appear once an advance has a value,
  // same as New Order.
  const hasAdvance = Number(advanceAmount) > 0;

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // "CANCEL" is a choice in the dropdown, not a customer response.
  const [nextResponse, setNextResponse] = useState<CustomerResponse | "CANCEL" | "">("");
  const [cancelReason, setCancelReason] = useState("");
  const [cancelNote, setCancelNote] = useState("");
  const [responseSaving, setResponseSaving] = useState(false);
  const [responseError, setResponseError] = useState<string | null>(null);
  const [notes, setNotes] = useState<OrderNote[]>([]);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [showAllActivity, setShowAllActivity] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  async function addNote() {
    const text = noteText.trim();
    if (!text) return;
    setNoteError(null);
    setNoteSaving(true);
    try {
      const created = await api.post<OrderNote>(notesPath, { note: text });
      setNotes((list) => [created, ...list]);
      api.get<ActivityEntry[]>(activityPath).then(setActivity).catch(() => {});
      setNoteText("");
    } catch (err) {
      setNoteError(err instanceof ApiError ? err.message : "Failed to add note");
    } finally {
      setNoteSaving(false);
    }
  }

  // Saves the chosen response on the order, or on the checkout lead while it
  // is still incomplete.
  // Cancelling has its own panel and button below the dropdown (see JSX),
  // not the generic Update button — a reason is required there.
  async function cancelOrder() {
    if (!order || !cancelReason) return;
    setResponseError(null);
    setResponseSaving(true);
    const note = cancelReason + (cancelNote.trim() ? `\n${cancelNote.trim()}` : "");
    try {
      if (isLead) {
        // A lead with enough on it to be a real order becomes one — same as
        // Approve — and that order is cancelled, so Cancel leaves a real
        // order behind just like every other stage. A lead with no product
        // or no address can't become an order, so it's cancelled in place.
        const validItems = lineItems.filter((i) => i.quantity > 0);
        const canBecomeOrder = validItems.length > 0 && customerName && customerPhone && shippingAddress;
        if (canBecomeOrder) {
          let createdId: string | null = null;
          try {
            const created = await api.post<OrderDetail>("/admin/orders", {
              source: "WEBSITE",
              checkoutLeadId: leadId ?? undefined,
              channelId: order?.channelId ?? undefined,
              customerName,
              customerPhone,
              shippingName: customerName,
              shippingPhone: customerPhone,
              shippingAddress,
              deliveryMethod: deliveryMethod || undefined,
              items: validItems.map((i) => ({
                productId: i.productId,
                quantity: i.quantity,
                unitPrice: i.unitPrice ? submitUnitPrice(i) : undefined,
              })),
              // realWebsiteDiscount is always 0 for a lead (it isn't a real
              // order yet), so this is just the typed amount — kept for the
              // same "website portion + manual on top" rule as the two
              // sites below.
              discount: realWebsiteDiscount + (Number(discount) || 0),
              shippingFee: shippingFee ? Number(shippingFee) : undefined,
              notes: shippingNote || undefined,
            });
            createdId = created.id;
            await api.patch(`/admin/orders/${created.id}/status`, { status: "CANCELLED", note });
          } catch (err) {
            setResponseError(
              createdId
                ? "The order was created but could not be cancelled. Open it from Processing to cancel it."
                : err instanceof ApiError
                  ? err.message
                  : "Failed to cancel order",
            );
            return;
          }
        } else {
          await api.patch(`/admin/orders/checkout-leads/${leadId}/cancel`, { note });
        }
      } else {
        await api.patch(`/admin/orders/${orderId}/status`, { status: "CANCELLED", note });
      }
      router.push(basePath);
    } catch (err) {
      setResponseError(err instanceof ApiError ? err.message : "Failed to cancel order");
    } finally {
      setResponseSaving(false);
    }
  }

  async function updateResponse() {
    if (!order || !nextResponse || nextResponse === "CANCEL") return;
    setResponseError(null);
    // Saves what is on the page as well, so edits to Ordered products (e.g. an
    // agent adding another product while following up) are never lost just
    // because the admin used Update here instead of Approve Order below —
    // same products/discount/advance protection either button gives.
    const validItems = lineItems.filter((i) => i.quantity > 0);
    if (validItems.length === 0) {
      setResponseError("Add at least one product.");
      return;
    }
    if (!isLead && Number(advanceAmount) > orderTotal) {
      setResponseError("Advance cannot be more than the order total.");
      return;
    }
    setResponseSaving(true);
    try {
      if (isLead) {
        await api.patch(`/admin/orders/checkout-leads/${leadId}`, {
          customerName: customerName || undefined,
          shippingAddress: shippingAddress || undefined,
          items: validItems.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            unitPrice: i.unitPrice ? submitUnitPrice(i) : undefined,
          })),
        });
      } else {
        if (order.status === "CANCELLED") {
          // Setting a response on a cancelled order picks it back up, same as
          // Approve does — it needs a real reactivation (stock re-reserved),
          // not just a response change on an order with nothing held for it.
          await api.patch(`/admin/orders/${orderId}/status`, {
            status: "PENDING",
            note: `Reactivated from ${pageLabel}s`,
          });
        }
        // Any product not already on the order (e.g. Dr Rhazes Foot Cream
        // added just now) comes back from this save flagged isSuggested by
        // the backend, and shows up in the Suggested products card below —
        // no separate "mark as suggested" step needed here.
        await api.patch(`/admin/orders/${orderId}`, {
          customerName,
          customerPhone,
          shippingAddress,
          deliveryMethod: deliveryMethod || undefined,
          items: validItems.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            unitPrice: i.unitPrice ? submitUnitPrice(i) : undefined,
            discount: Number(i.lineDiscount) > 0 ? Number(i.lineDiscount) : undefined,
          })),
          discount: realWebsiteDiscount + (Number(discount) || 0),
          manualDiscount: Number(discount) || 0,
          shippingFee: shippingFee ? Number(shippingFee) : undefined,
          notes: shippingNote || undefined,
        });
        if (Number(advanceAmount) > 0) {
          await api.post(`/admin/orders/${orderId}/payments`, {
            amount: Number(advanceAmount),
            method: paymentMethod,
            transactionId: transactionId || undefined,
          });
        }
      }
      const path = isLead
        ? `/admin/orders/checkout-leads/${leadId}/customer-response`
        : `/admin/orders/${orderId}/customer-response`;
      await api.patch(path, { customerResponse: nextResponse });
      // Back to the list; it reopens on the tab this order was opened from.
      router.push(basePath);
    } catch (err) {
      setResponseError(err instanceof ApiError ? err.message : "Failed to update");
    } finally {
      setResponseSaving(false);
    }
  }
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

  // Close the product picker when clicking anywhere outside it.
  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  useEffect(() => {
    if (!user) return;
    api.get<Product[]>("/admin/products").then(setProducts).catch(() => {});
    api.get<OrderNote[]>(notesPath).then(setNotes).catch(() => {});
    api.get<ActivityEntry[]>(activityPath).then(setActivity).catch(() => {});
  }, [notesPath, activityPath, user]);

  useEffect(() => {
    if (!user) return;
    // formItems: what Ordered products starts with. For a lead that is the
    // admin's saved list, if any; otherwise the customer's cart.
    type Loaded = { order: OrderDetail; formItems: LineItem[] | null };
    const load: Promise<Loaded> = isLead
      ? api.get<LeadRecord[]>("/admin/orders/checkout-leads").then((list) => {
          const lead = list.find((l) => l.id === leadId);
          if (!lead) throw new Error("This checkout is no longer incomplete.");
          const source = lead.adminItems ?? lead.items;
          return {
            order: leadAsOrder(lead),
            formItems: source.map((i) => ({
              productId: i.productId,
              productName: i.productName,
              sku: i.sku,
              image: i.image ?? undefined,
              quantity: i.quantity,
              unitPrice: String(i.unitPrice),
              lineDiscount: "0",
              originalUnitPrice: String(i.unitPrice),
            })),
          };
        })
      : api.get<OrderDetail>(`/admin/orders/${orderId}`).then((order) => ({ order, formItems: null }));
    load
      .then(({ order: o, formItems }) => {
        setOrder(o);
        setCustomerName(o.shippingName);
        setCustomerPhone(o.shippingPhone);
        setDeliveryMethod(o.deliveryMethod ?? DELIVERY_METHODS[0]);
        setShippingAddress(o.shippingAddress);
        setShippingNote(o.notes ?? "");
        // Manual-only — prefilled with whatever manual amount is already
        // saved (manualDiscount), never the website's own discount (that
        // shows in the breakdown box below instead, via realWebsiteDiscount)
        // — so reopening this page after a previous manual discount was
        // saved doesn't make it look like it vanished.
        setDiscount(Number(o.manualDiscount) > 0 ? o.manualDiscount : "");
        setShippingFee(Number(o.shippingFee) > 0 ? o.shippingFee : "");
        setLineItems(formItems ?? mergeOrderItemsIntoLineItems(o.items));
        if (isLead) return null;
        return api.get<OrderListItem[]>(`/admin/orders?customerId=${o.customer.id}`);
      })
      .then((list) => {
        if (list) setSuccessRate(list[0]?.customer ?? null);
      })
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : "Failed to load order"));
  }, [orderId, user, isLead, leadId]);

  // Only products published on this order's store can be added to it.
  const storeChannelId = order?.channelId ?? null;
  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    const onStore = storeChannelId
      ? products.filter((p) => p.channels?.some((c) => c.channelId === storeChannelId))
      : products;
    const pool = q
      ? onStore.filter(
          (p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q),
        )
      : onStore;
    // Already-added products drop out of the picker instead of staying
    // clickable — adjust the Qty on the left to add more of the same item.
    const notAdded = pool.filter((p) => !lineItems.some((li) => li.productId === p.id));
    return notAdded.slice(0, 20);
  }, [products, productSearch, storeChannelId, lineItems]);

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
          // Starts at the price the picker shows, so it can be edited like the rest.
          unitPrice: String(Number(p.basePrice)),
          lineDiscount: "0",
          originalUnitPrice: String(Number(p.basePrice)),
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

  // A Price edit that goes BELOW this line's original price is a discount,
  // not a silent price override — the gap (× quantity) ALSO shows in the
  // manual Discount field below, live, as it's typed. Price itself still
  // shows exactly what's typed (and that line's own Total column reflects
  // it) — Sub Total/Grand Total don't double-count this because they price
  // every line at max(current, original): a reduction is picked up via
  // Discount instead, while a genuine increase (price typed ABOVE original)
  // still flows through normally. Keeps the website's own already-applied
  // discount (the breakdown box) completely untouched — this only ever
  // adds to the separate, manual-only Discount field.
  //
  // lineDiscountContrib remembers how much of the current Discount total
  // came from THIS line, so re-typing replaces that line's own slice
  // instead of stacking on top of it on every keystroke.
  function applyPriceEdit(item: LineItem, rawValue: string) {
    updateLineItem(item.productId, { unitPrice: rawValue });
    if (rawValue === "") return;
    const newPrice = Math.max(0, Number(rawValue));
    // Falls back to the line's current price if originalUnitPrice is ever
    // missing (e.g. a row created before this field existed) — without
    // this, Number(undefined) is NaN, every "newPrice < original" check
    // is false, and a reduction would never reach Discount.
    const original = Number(item.originalUnitPrice || item.unitPrice || 0);
    const prevContrib = lineDiscountContrib[item.productId] ?? 0;
    const newContrib =
      newPrice < original ? Math.round((original - newPrice) * item.quantity * 100) / 100 : 0;
    setDiscount((prev) => {
      const base = Math.max(0, (Number(prev) || 0) - prevContrib);
      const next = base + newContrib;
      return next > 0 ? String(next) : "";
    });
    setLineDiscountContrib((prev) => ({ ...prev, [item.productId]: newContrib }));
  }

  // The price actually sent to the backend for a line — same max(current,
  // original) protection as Sub Total/netSubtotal below, applied here too.
  // Without this, Approve/Save would send the already-discounted price AND
  // the Discount field for the same cut, taking it off the total twice.
  function submitUnitPrice(item: LineItem): number {
    const current = item.unitPrice ? Number(item.unitPrice) : 0;
    const original = Number(item.originalUnitPrice || item.unitPrice || 0);
    return Math.max(current, original);
  }

  // Sub Total — priced at max(current, original) per line, not the raw
  // current price: a Price edit BELOW original is a discount (already
  // counted via Discount below, see applyPriceEdit), so it's excluded here
  // to avoid counting it twice; a genuine increase above original still
  // flows through normally. Each line's own Total column (further down)
  // still shows the actual current price × qty, so what's displayed per
  // row always matches what was typed there.
  const subTotal = lineItems.reduce((sum, item) => {
    const unitPrice = item.unitPrice
      ? Number(item.unitPrice)
      : Number(products.find((p) => p.id === item.productId)?.basePrice ?? 0);
    const original = Number(item.originalUnitPrice || item.unitPrice || 0);
    return sum + item.quantity * Math.max(unitPrice, original);
  }, 0);
  // The real, already-charged breakdown from the order as it was placed —
  // used for the read-only box below.
  const realItemDiscountTotal =
    order?.items.reduce((sum, item) => sum + Number(item.discount || 0), 0) ?? 0;
  const realSubtotal = Number(order?.subtotal ?? 0);
  const realRawProductTotal = realSubtotal + realItemDiscountTotal;
  // order.discount is the real COMBINED figure (website + any manual extra
  // already saved); manualDiscount is just the admin-added slice of it — so
  // the breakdown box (and the Discount field right below it) can show the
  // website's own portion on its own, instead of re-showing a manual amount
  // that was already saved last time as if it were freshly website-applied.
  const realOrderDiscount = Number(order?.discount ?? 0);
  const realManualDiscount = Number(order?.manualDiscount ?? 0);
  const realWebsiteDiscount = Math.max(0, realOrderDiscount - realManualDiscount);
  const realShippingFee = Number(order?.shippingFee ?? 0);
  const itemDiscountPercent =
    realRawProductTotal > 0 ? Math.round((realItemDiscountTotal / realRawProductTotal) * 100) : 0;
  const orderDiscountPercent =
    realRawProductTotal > 0 ? Math.round((realWebsiteDiscount / realRawProductTotal) * 100) : 0;
  const hasRealBreakdown = realItemDiscountTotal > 0 || realOrderDiscount > 0 || realRawProductTotal > 0;
  // Each line's own already-applied discount (lineDiscount) netted out, same
  // as OrdersService.updateOrder's own per-line total — so this always
  // starts from সর্বমোট's real basis (১৮০০, not ২০০০) whether or not the
  // admin has touched anything yet.
  const netSubtotal = lineItems.reduce((sum, item) => {
    const unitPrice = item.unitPrice
      ? Number(item.unitPrice)
      : Number(products.find((p) => p.id === item.productId)?.basePrice ?? 0);
    // Same max(current, original) reasoning as Sub Total above — a Price
    // reduction is already counted via Discount, not here.
    const original = Number(item.originalUnitPrice || item.unitPrice || 0);
    const effectivePrice = Math.max(unitPrice, original);
    return sum + Math.max(0, item.quantity * effectivePrice - (Number(item.lineDiscount) || 0));
  }, 0);
  // The website's own discount (realWebsiteDiscount) always comes off
  // first — the Discount field is the full manual amount on top of it
  // (prefilled with whatever manual amount is already saved, so reopening
  // this page doesn't lose sight of it), never a replacement for it.
  const orderTotal = Math.max(
    0,
    netSubtotal - realWebsiteDiscount - (Number(discount) || 0) + (Number(shippingFee) || 0),
  );
  // Same as New Order: what is still due after the advance.
  const grandTotal = Math.max(0, orderTotal - (Number(advanceAmount) || 0));

  async function handleApprove(e: FormEvent) {
    e.preventDefault();
    if (!order || (isLead ? order.leadCancelled : !["PENDING", "CANCELLED"].includes(order.status))) return;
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
    if (Number(advanceAmount) > orderTotal) {
      setFormError("Advance cannot be more than the order total.");
      return;
    }

    setSubmitting(true);
    if (isLead) {
      // The order is created from the lead's details, which removes the lead
      // and moves its notes in the same step. Then it is approved.
      let createdId: string | null = null;
      try {
        const created = await api.post<OrderDetail>("/admin/orders", {
          source: "WEBSITE",
          checkoutLeadId: leadId ?? undefined,
          channelId: order?.channelId ?? undefined,
          customerName,
          customerPhone,
          shippingName: customerName,
          shippingPhone: customerPhone,
          shippingAddress,
          deliveryMethod: deliveryMethod || undefined,
          items: validItems.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            unitPrice: i.unitPrice ? submitUnitPrice(i) : undefined,
          })),
          // realWebsiteDiscount is always 0 for a lead — see the same note
          // on cancelOrder above.
          discount: realWebsiteDiscount + (Number(discount) || 0),
          shippingFee: shippingFee ? Number(shippingFee) : undefined,
          notes: shippingNote || undefined,
          paymentMethod,
          advanceAmount: advanceAmount ? Number(advanceAmount) : undefined,
          transactionId: hasAdvance ? transactionId || undefined : undefined,
        });
        createdId = created.id;
        await api.post(`/admin/orders/${created.id}/web-approve`);
        router.push(basePath);
      } catch (err) {
        setFormError(
          createdId
            ? "The order was created but could not be approved. Open it from Processing to approve it."
            : err instanceof ApiError
              ? err.message
              : "Something went wrong. Try again.",
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    try {
      if (order.status === "CANCELLED") {
        // Reactivates it (re-reserving its stock) before any item edits are
        // saved, so the edit below has a PENDING order to edit, same as any
        // other order here.
        await api.patch(`/admin/orders/${orderId}/status`, {
          status: "PENDING",
          note: `Reactivated from ${pageLabel}s`,
        });
      }
      await api.patch(`/admin/orders/${orderId}`, {
        customerName,
        customerPhone,
        shippingAddress,
        deliveryMethod: deliveryMethod || undefined,
        items: validItems.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          unitPrice: i.unitPrice ? submitUnitPrice(i) : undefined,
          // Preserves whatever per-item discount checkout already applied —
          // omitting it here would reset it to 0 and silently inflate the
          // order's total on save (see lineDiscount on LineItem).
          discount: Number(i.lineDiscount) > 0 ? Number(i.lineDiscount) : undefined,
        })),
        // Discount is prefilled with whatever manual amount is already
        // saved (see the load effect), so it's always the full intended
        // manual total now, not an extra on top of the order's current
        // combined discount — explicitly re-adding the website's own
        // portion (realWebsiteDiscount) every save, never the stale
        // combined figure, is what stops that portion from quietly
        // growing a previous manual amount into itself on repeat edits.
        discount: realWebsiteDiscount + (Number(discount) || 0),
        // Tracked separately so the "Employee Discount Order" tag shows
        // only the manual slice, not the combined figure above.
        manualDiscount: Number(discount) || 0,
        shippingFee: shippingFee ? Number(shippingFee) : undefined,
        notes: shippingNote || undefined,
      });
      await api.post(`/admin/orders/${orderId}/web-approve`);
      if (Number(advanceAmount) > 0) {
        // Recorded after approval, so a failure here can't leave the order
        // half-done in a way that double-charges on retry.
        await api.post(`/admin/orders/${orderId}/payments`, {
          amount: Number(advanceAmount),
          method: paymentMethod,
          transactionId: transactionId || undefined,
        });
      }
      router.push(basePath);
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? `${err.message}. If the order was already approved, add the advance from the order page.`
          : "Something went wrong. Try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (lockStatus === "restricted" && lockHolder) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="w-full max-w-md rounded-xl border border-red-200 bg-red-50 p-6 text-center">
          <h2 className="text-lg font-bold text-red-700">Access Restricted</h2>
          <p className="mt-2 text-sm text-foreground/70">
            This order is currently being viewed by <span className="font-semibold text-foreground">{lockHolder.name}</span>.
          </p>
          <p className="mt-1 text-sm text-foreground/50">
            {isLead ? "Checkout not completed" : `Order #${order?.orderNumber ?? orderId}`}
          </p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => attemptAcquire(true)}
              className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100"
            >
              Take Over
            </button>
            <button
              type="button"
              onClick={() => attemptAcquire(false)}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-4">
        <p className="rounded-lg bg-status-cancelled/10 px-3 py-2 text-sm text-status-cancelled">
          {loadError}
        </p>
      </div>
    );
  }

  if (!order) {
    return <LoadingLine />;
  }

  // Where the order is now: the same stage that decides its Web Orders tab.
  const stage = webOrderStage({
    ...order,
    isLead,
    webApproved: order.webApproved ?? false,
    hasResponse: isLead ? (order.leadResponseSet ?? false) : true,
    leadCancelled: order.leadCancelled ?? false,
  });
  const stageLabel = stage ? WEB_STAGE_LABELS[stage] : order.status.replaceAll("_", " ");
  // The response shown as selected in Order actions. A lead that has never
  // had one set shows the placeholder instead.
  // Shows "Cancel" as selected whenever the thing is actually cancelled right
  // now, rather than whatever response it happened to have before that —
  // the dropdown should reflect where it is, not stale history.
  const currentResponse: CustomerResponse | "CANCEL" | "" = isLead
    ? order.leadCancelled
      ? "CANCEL"
      : order.leadResponseSet
        ? (order.customerResponse ?? "")
        : ""
    : order.status === "CANCELLED"
      ? "CANCEL"
      : (order.customerResponse ?? "");
  // Only a real order past PENDING is locked — cancelling it releases stock
  // and the backend's status rules never let it move again. A cancelled
  // lead has no order yet, so it stays fully usable, same as Processing;
  // the cancellation still shows, as a card in the Activity log below.
  // CANCELLED is reactivatable (see handleApprove), so it stays usable too —
  // only a real order that has moved past PENDING some other way is locked.
  const done = !isLead && order.status !== "PENDING" && order.status !== "CANCELLED";

  // Order items vs. products added on a later edit — split for display so a
  // product added while following up (e.g. on a non-responsive customer)
  // reads as what it is, not as part of what the customer originally ordered.
  const realOrderItems = order.items.filter((item) => !item.isSuggested);
  const suggestedOrderItems = order.items.filter((item) => item.isSuggested);

  // Clock cursor while something is being saved on this page.
  const busy = submitting || responseSaving || noteSaving;

  return (
    <div className={`space-y-4 ${busy ? "cursor-wait" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.push(basePath)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-black/10 text-foreground/70 hover:bg-black/5"
            aria-label={`Back to ${pageLabel.toLowerCase()}s`}
            title={`Back to ${pageLabel.toLowerCase()}s`}
          >
            ←
          </button>
          <div>
            <h1 className="text-xl font-bold text-foreground">{pageLabel} Details</h1>
            <p className="text-sm text-foreground/60">
              {isLead
                ? "Complete the details and approve to create this order."
                : `Review and approve order #${order.orderNumber}`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className={`rounded-full px-3 py-1 font-semibold ${stage ? WEB_STAGE_COLORS[stage] : "bg-black/5 text-foreground/70"}`}>
            {stageLabel}
          </span>
          <span className="rounded-full bg-sky-100 px-3 py-1 font-semibold text-sky-700">WEB</span>
          <span className="rounded-full border border-black/10 px-3 py-1 text-foreground/70">
            Created {formatDateTime(order.createdAt)}
          </span>
          {order.webHandledBy && (
            <span className="rounded-full border border-black/10 px-3 py-1 text-foreground/70">
              Handled by {order.webHandledBy.name}
            </span>
          )}
        </div>
      </div>

     

      {done && (
        <p className="rounded-lg bg-status-cancelled/10 px-3 py-2 text-sm text-status-cancelled">
          Order {order.orderNumber} is already past web approval (status: {order.status.replaceAll("_", " ")}).
        </p>
      )}
      <form onSubmit={handleApprove} className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
             <CourierCheckPanel
                phone={customerPhone}
                orderId={isLead ? undefined : orderId}
                leadId={isLead ? (leadId ?? undefined) : undefined}
              />
            <Card>
              <h2 className="mb-4 text-sm font-semibold text-foreground">Customer details</h2>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div>
                  <Label className={LABEL_CLASSES}>Mobile Number</Label>
                  <Input
                    required
                    disabled={done}
                    placeholder="Mobile Number"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                  />
                </div>
                <div>
                  <Label className={LABEL_CLASSES}>Name</Label>
                  <Input
                    required
                    disabled={done}
                    placeholder="Customer Name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                </div>
                <div>
                  <Label className={LABEL_CLASSES}>Delivery Method</Label>
                  <Select value={deliveryMethod} disabled={done} onChange={(e) => setDeliveryMethod(e.target.value)}>
                    {DELIVERY_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div>
                  <Label className={LABEL_CLASSES}>Address</Label>
                  <Textarea
                    required
                    disabled={done}
                    rows={3}
                    placeholder="Enter address"
                    value={shippingAddress}
                    onChange={(e) => setShippingAddress(e.target.value)}
                  />
                </div>
                <div>
                  <Label className={LABEL_CLASSES}>Shipping Note</Label>
                  <Textarea
                    disabled={done}
                    rows={3}
                    placeholder="Enter shipping note"
                    value={shippingNote}
                    onChange={(e) => setShippingNote(e.target.value)}
                    className={
                      shippingNote
                        ? "w-full !bg-[color-mix(in_srgb,var(--status-pending)_12%,transparent)]"
                        : "w-full"
                    }
                  />
                </div>
              </div>

            </Card>

            {!done && (
            <Card>
              <h2 className="mb-4 text-sm font-semibold text-foreground">Add products</h2>
              <div ref={pickerRef} className="relative">
                <Input
                  placeholder="Search by name or SKU, then click to add…"
                  value={productSearch}
                  onFocus={() => setPickerOpen(true)}
                  onChange={(e) => {
                    setProductSearch(e.target.value);
                    setPickerOpen(true);
                  }}
                />
                {pickerOpen && (
                  <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-96 overflow-y-auto rounded-lg border border-black/10 bg-white p-2 shadow-lg">
                    {filteredProducts.map((p) => {
                      const available = availableStock(p);
                      return (
                        <div
                          key={p.id}
                          className="flex items-center gap-3 rounded-lg p-2 hover:bg-black/5"
                        >
                          {p.images?.[0]?.url ? (
                            // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded product image
                            <img src={p.images[0].url} alt={p.name} className="h-12 w-12 shrink-0 rounded-md object-cover" />
                          ) : (
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-black/5 text-sm text-foreground/40">
                              {p.name.charAt(0).toUpperCase()}
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium text-foreground">{p.name}</div>
                            <div className="text-xs font-medium text-primary">SKU: {p.sku}</div>
                            <div className="mt-0.5 flex items-center gap-3 text-xs">
                              <span className="text-foreground/60">Price: {formatAmount(p.basePrice)}</span>
                              <span className={available <= 0 ? "text-status-cancelled" : "text-foreground/40"}>
                                Stock: {available}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => addProduct(p)}
                            className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-fg hover:opacity-90"
                          >
                            + Add
                          </button>
                        </div>
                      );
                    })}
                    {filteredProducts.length === 0 && (
                      <p className="py-6 text-center text-sm text-foreground/50">No products found.</p>
                    )}
                  </div>
                )}
              </div>
            </Card>
            )}

            <Card>
              <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-foreground">
                Ordered products
                {lineItems.length > 0 && (
                  <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary/10 px-1.5 text-xs font-semibold text-primary">
                    {lineItems.length}
                  </span>
                )}
              </h2>
              {lineItems.length === 0 ? (
                <div className="flex min-h-[12rem] items-center justify-center">
                  <p className="text-sm text-status-cancelled">
                    No products added. Use Add products above.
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
                      applyPriceEdit(item, String(Math.max(0, next)));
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
                          {!done && (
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
                          )}
                        </div>

                        <div className="mt-3 grid grid-cols-3 gap-3">
                          <div>
                            <Label className={LABEL_CLASSES}>Qty</Label>
                            <div className="flex min-w-0 items-center gap-1">
                              {!done && (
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
                              )}
                              <Input
                                type="number"
                                min="1"
                                disabled={done}
                                value={item.quantity}
                                onChange={(e) =>
                                  updateLineItem(item.productId, {
                                    quantity: Math.max(1, Number(e.target.value)),
                                  })
                                }
                                className="w-0 min-w-0 flex-1 text-center"
                              />
                              {!done && (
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
                              )}
                            </div>
                          </div>
                          <div>
                            <Label className={LABEL_CLASSES}>Price</Label>
                            <div className="flex min-w-0 items-center gap-1">
                              {!done && (
                                <button
                                  type="button"
                                  onClick={() => setPrice(unitPrice - 1)}
                                  className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg border border-black/10 text-foreground/60 hover:bg-black/5"
                                  aria-label="Decrease price"
                                >
                                  −
                                </button>
                              )}
                              <Input
                                type="number"
                                min="0"
                                step="0.01"
                                disabled={done}
                                value={item.unitPrice !== "" ? String(Number(item.unitPrice)) : ""}
                                onBlur={(e) => applyPriceEdit(item, e.target.value)}
                                placeholder={product?.basePrice}
                                onChange={(e) => applyPriceEdit(item, e.target.value)}
                                className="w-0 min-w-0 flex-1 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                title="Unit price (blank = storefront/base price)"
                              />
                              {!done && (
                                <button
                                  type="button"
                                  onClick={() => setPrice(unitPrice + 1)}
                                  className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg border border-black/10 text-foreground/60 hover:bg-black/5"
                                  aria-label="Increase price"
                                >
                                  +
                                </button>
                              )}
                            </div>
                          </div>
                          <div>
                            <Label className={LABEL_CLASSES}>Total</Label>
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

            <div ref={pricingRef}>
              <Card>
                <div
                  className={`grid grid-cols-2 gap-3 whitespace-nowrap ${
                    hasAdvance ? "sm:grid-cols-6" : "sm:grid-cols-5"
                  }`}
                >
                  <div>
                    <Label className={LABEL_CLASSES}>Discount</Label>
                    <Input
                      type="number"
                      min="0"
                      step="1"
                      disabled={done}
                      placeholder="0"
                      value={discount}
                      onChange={(e) => setDiscount(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label className={LABEL_CLASSES}>Advance</Label>
                    <Input
                      type="number"
                      min="0"
                      step="1"
                      disabled={done}
                      placeholder="0"
                      value={advanceAmount}
                      onChange={(e) => setAdvanceAmount(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label className={LABEL_CLASSES}>Sub Total</Label>
                    <div className="rounded-lg border border-black/10 bg-black/5 px-3 py-2 text-sm text-foreground/50">
                      {formatAmount(subTotal)}
                    </div>
                  </div>
                  <div>
                    <Label className={LABEL_CLASSES}>Delivery Charge</Label>
                    <Input
                      type="number"
                      min="0"
                      step="1"
                      disabled={done}
                      placeholder="0"
                      value={shippingFee}
                      onChange={(e) => setShippingFee(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label className="!text-sm !font-semibold !text-status-cancelled">Grand Total</Label>
                    <div className="rounded-lg border border-status-cancelled/30 bg-status-cancelled/5 px-3 py-2 text-sm font-semibold text-status-cancelled">
                      {formatAmount(grandTotal)}
                    </div>
                  </div>
                  {hasAdvance && (
                    <div>
                      <Label className={LABEL_CLASSES}>Payment Method</Label>
                      <Select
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
                    <Label className={LABEL_CLASSES}>Transaction ID</Label>
                    <Input
                      placeholder="Enter transaction ID"
                      value={transactionId}
                      onChange={(e) => setTransactionId(e.target.value)}
                    />
                  </div>
                )}

                {!done && formError && (
                  <p className="mt-4 rounded-lg bg-status-cancelled/10 px-3 py-2 text-sm text-status-cancelled">
                    {formError}
                  </p>
                )}

                {!done && (
                  <Button type="submit" disabled={submitting} className="mt-4 w-full">
                    {submitting ? "Approving…" : `Approve Order (${formatAmount(grandTotal)}৳)`}
                  </Button>
                )}
              </Card>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <Card>
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-foreground">Order summary</h2>
                  <span className="text-xs text-foreground/50">#{order.orderNumber}</span>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  <div>
                    <div className="text-xs text-foreground/50">Date</div>
                    <div className="font-medium">{formatDateTime(order.createdAt)}</div>
                  </div>
                  <div>
                    <div className="text-xs text-foreground/50">Status</div>
                    <div className="font-medium">{stageLabel}</div>
                  </div>
                  <div>
                    <div className="text-xs text-foreground/50">Payment</div>
                    <div className="font-medium">{order.paymentStatus}</div>
                  </div>
                  <div>
                    <div className="text-xs text-foreground/50">Source</div>
                    <div className="font-medium">{isLead || order.createdFromLead ? "Incomplete" : "Processing"}</div>
                  </div>
                </div>

              </Card>
            </div>
             <Card>
              <h2 className="mb-3 text-sm font-semibold text-foreground">Customer success rate</h2>
              {successRate && successRate.successRate !== null ? (
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <div className="text-xs text-foreground/50">Success rate</div>
                    <div className="text-2xl font-bold text-status-delivered">{successRate.successRate}%</div>
                  </div>
                  <div>
                    <div className="text-xs text-foreground/50">Total orders</div>
                    <div className="text-2xl font-bold">{successRate.orderCount}</div>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-foreground/50">No order history yet.</p>
              )}
            </Card>

            {!isLead && hasRealBreakdown && (
              <div className="rounded-lg border border-dashed border-orange-700 bg-red-100 p-3">
                <div className="mb-2 text-md font-semibold text-red/70">
                  Website checkout breakdown 
                </div>
                <div className="space-y-1.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-foreground/70">পণ্যের মূল দাম</span>
                    <span className="font-medium text-foreground">{formatAmount(realRawProductTotal)}৳</span>
                  </div>
                  {realItemDiscountTotal > 0 && (
                    <div className="flex items-center justify-between">
                      <span className="text-foreground/70">পণ্যে ছাড়{itemDiscountPercent > 0 ? `(${itemDiscountPercent}%)` : ""}</span>
                      <span className="font-bold text-status-cancelled">-{formatAmount(realItemDiscountTotal)}৳</span>
                    </div>
                  )}
                  {realWebsiteDiscount > 0 && (
                    <div className="flex items-center justify-between">
                      <span className="text-foreground/70">পরিমাণে ছাড়{orderDiscountPercent > 0 ? `(${orderDiscountPercent}%)` : ""}</span>
                      <span className="font-bold text-status-cancelled">-{formatAmount(realWebsiteDiscount)}৳</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-foreground/70">ডেলিভারি চার্জ</span>
                    <span className=" font-bold text-foreground">
                      {realShippingFee > 0 ? `${formatAmount(realShippingFee)}৳` : "ফ্রি"}
                    </span>
                  </div>
                </div>
              </div>
            )}

           
            <div className="border border-dashed border-orange-700">
            <Card>
              <h2 className="mb-3 text-sm font-semibold text-foreground">Order items</h2>
              <div className="space-y-3">
                {realOrderItems.map((item) => (
                  <OrderItemRow key={item.id} item={item} />
                ))}
              </div>
            </Card>

            {suggestedOrderItems.length > 0 && (
              <div className="  bg-orange-100 p-3">
                <h2 className="mb-3 text-sm font-semibold text-foreground">Suggested products</h2>
                <div className="space-y-3">
                  {suggestedOrderItems.map((item) => (
                    <OrderItemRow key={item.id} item={item} />
                  ))}
                </div>
              </div>
            )}
            </div>

            <Card>
              <h2 className="mb-3 text-sm font-semibold text-foreground">Order tags</h2>
              <div className="flex flex-wrap gap-2">
                {(successRate?.orderCount ?? 0) > 1 && (
                  <span className="rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-700">REPEAT</span>
                )}
                {(successRate?.orderCount ?? 0) <= 1 && (
                  <p className="text-sm text-foreground/50">No tags.</p>
                )}
              </div>
            </Card>

            <Card>
              <h2 className="mb-3 text-sm font-semibold text-foreground">Order actions</h2>
              {!done && (
              <>
              <select
                value={nextResponse || currentResponse}
                onChange={(e) => setNextResponse(e.target.value as CustomerResponse | "CANCEL" | "")}
                className="w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-sm"
              >
                <option value="">Select response</option>
                {CUSTOMER_RESPONSES.map((r) => (
                  <option key={r} value={r}>
                    {RESPONSE_LABELS[r]}
                  </option>
                ))}
                <option value="CANCEL">Cancel</option>
              </select>

              {nextResponse === "CANCEL" ? (
                <div className="mt-3 rounded-lg border border-status-cancelled/30 bg-status-cancelled/5 p-3">
                  <p className="mb-2 text-sm font-semibold text-status-cancelled">Cancellation Details</p>
                  <Label className={LABEL_CLASSES}>Cancel reason</Label>
                  <select
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    className="w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Select cancel reason</option>
                    {CANCEL_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <div className="mt-2">
                    <Label className={LABEL_CLASSES}>Note (optional)</Label>
                    <Textarea
                      rows={2}
                      placeholder="Add note about cancellation (optional)"
                      value={cancelNote}
                      onChange={(e) => setCancelNote(e.target.value)}
                    />
                  </div>
                  {responseError && (
                    <p className="mt-2 rounded-lg bg-status-cancelled/10 px-3 py-2 text-sm text-status-cancelled">
                      {responseError}
                    </p>
                  )}
                  <Button
                    type="button"
                    variant="danger"
                    disabled={!cancelReason || responseSaving}
                    onClick={cancelOrder}
                    className="mt-3 w-full"
                  >
                    {responseSaving ? "Cancelling…" : "Cancel Order"}
                  </Button>
                </div>
              ) : (
                <>
                  {responseError && (
                    <p className="mt-3 rounded-lg bg-status-cancelled/10 px-3 py-2 text-sm text-status-cancelled">
                      {responseError}
                    </p>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={!nextResponse || responseSaving}
                    onClick={updateResponse}
                    className="mt-3 w-full"
                  >
                    {responseSaving ? "Updating…" : "Update"}
                  </Button>
                </>
              )}
              </>
              )}


              <div className="mt-4 rounded-lg border border-black/10 p-3">
                <Label className={LABEL_CLASSES}>Note</Label>
                <Textarea
                  rows={3}
                  placeholder="Write a note about this order"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                />
                {noteError && (
                  <p className="mt-2 rounded-lg bg-status-cancelled/10 px-3 py-2 text-sm text-status-cancelled">
                    {noteError}
                  </p>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!noteText.trim() || noteSaving}
                  onClick={addNote}
                  className="mt-3"
                >
                  {noteSaving ? "Adding…" : "Add Note"}
                </Button>
                {notes.length > 0 && (
                  <div className="mt-4 space-y-3 border-t border-black/5 pt-3">
                    {notes.map((n) => (
                      <div key={n.id} className="text-sm">
                        <div className="text-xs text-foreground/50">
                          {n.user?.name ?? "Unknown"} · {formatDateTime(n.createdAt)}
                        </div>
                        <div className="whitespace-pre-line">{n.after?.note}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>


          <Card>
            <h2 className="mb-3 text-sm font-semibold text-foreground">Activity log</h2>
            {activity.length === 0 ? (
              <p className="text-sm text-foreground/50">No activity yet.</p>
            ) : (
              <div className="space-y-3">
                {activity.slice(0, ACTIVITY_PREVIEW).map((a) => (
                  <ActivityRow key={a.key} entry={a} />
                ))}
                {activity.length > ACTIVITY_PREVIEW && (
                  <button
                    type="button"
                    onClick={() => setShowAllActivity(true)}
                    className="text-sm font-medium text-primary hover:underline"
                  >
                    See more ({activity.length - ACTIVITY_PREVIEW} more)
                  </button>
                )}
              </div>
            )}
          </Card>
          </div>

          {!done && lineItems.length > 0 && !pricingInView && (
            <div className="sticky bottom-0 z-10 rounded-lg bg-primary px-6 py-1.5 shadow-card lg:col-span-3">
              <button
                type="button"
                onClick={() => pricingRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
                className="flex w-full items-center justify-between text-primary-fg"
              >
                <span className="text-sm font-medium opacity-80">Total</span>
                <span className="flex items-center gap-2 text-sm font-semibold">
                  {formatAmount(orderTotal)}৳
                  <span aria-hidden="true">▲</span>
                </span>
              </button>
            </div>
          )}
      </form>

      {showAllActivity && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setShowAllActivity(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="activity-log-title"
            className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-card bg-card p-5 shadow-card"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="activity-log-title" className="mb-4 text-sm font-semibold text-foreground">
              Activity log
            </h2>
            <div className="flex-1 space-y-4 overflow-y-auto pr-1">
              {activity.map((a) => (
                <ActivityRow key={a.key} entry={a} />
              ))}
            </div>
            <div className="mt-4 flex justify-end">
              <Button type="button" variant="secondary" onClick={() => setShowAllActivity(false)}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
