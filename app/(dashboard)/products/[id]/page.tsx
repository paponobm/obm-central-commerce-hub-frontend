"use client";

import { useContext, useEffect, useRef, useState, type ChangeEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api-client";
import type { Category, Channel, Product, ProductVariant } from "@/lib/types";
import { SetProductSavingContext } from "./saving-context";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { LoadingLine } from "@/components/ui/spinner";
import {
  ComingSoonTab,
  DraftAutoSaveStatus,
  ImageLightbox,
  PRODUCT_TABS,
  ProductFooterBar,
  ProductTabNav,
  PublishChecklist,
  type ChecklistItem,
  type ProductTabKey,
} from "@/components/products/product-form-tabs";

interface MasterForm {
  name: string;
  baseSku: string;
  urlSlug: string;
  slogan: string;
  shortDescription: string;
  description: string;
  unit: string;
}

// Simple-product pricing + stock — its own card (matching the New Product
// page's "Pricing & Variants" section), separate from the Details card
// above it, but all saved together by the one page-level Save button.
interface PricingForm {
  basePrice: string;
  compareAtPrice: string;
  stock: string;
}

// Matches the storefront's own flag lookup (relief-care-bd's
// components/flash-deal.tsx COUNTRY_FLAGS) — keeping the same list and
// spelling here is what makes a product's flag badge actually show up.
const ORIGIN_COUNTRIES = [
  "Bangladesh",
  "India",
  "Thailand",
  "China",
  "Indonesia",
  "Malaysia",
  "USA",
  "UK",
  "Germany",
  "Japan",
  "Pakistan",
  "Sri Lanka",
  "Singapore",
  "UAE",
  "Myanmar",
  "Cambodia",
  "Vietnam",
];

// "কার জন্য" (Who is this for) — multi-select, unlike Origin, so it's a
// checkbox list rather than a single dropdown. Not a fixed enum: shown here
// as a starting point merged with GET /admin/products/for-who-tags (the
// distinct set already used across every product), so a tag typed once in
// "+ Add new" becomes a real checkbox for every product after that.
const DEFAULT_FOR_WHO_TAGS = ["নিজের জন্য", "পরিবারের জন্য", "বাবা-মায়ের জন্য", "শিশুর জন্য"];

// One row of the single Pricing & Variants table — same shape whether it
// already exists (id set) or is a new, not-yet-saved row (id null), so the
// table looks and behaves exactly like the New Product page's Step 2, just
// pre-populated from this product's real variants.
interface VariantDraft {
  id: string | null;
  sku: string;
  unitLabel: string;
  basePrice: string;
  compareAtPrice: string;
  stock: string;
  imageUrl: string;
  isDefault: boolean;
  isActive: boolean;
  uploading: boolean;
}

function draftFromVariant(v: ProductVariant): VariantDraft {
  return {
    id: v.id,
    sku: v.sku,
    unitLabel: v.unitLabel ?? "",
    basePrice: v.basePrice,
    compareAtPrice: v.compareAtPrice ?? "",
    stock: String(v.stock),
    imageUrl: v.imageUrl ?? "",
    isDefault: v.isDefault,
    isActive: v.isActive,
    uploading: false,
  };
}

const EMPTY_VARIANT_DRAFT: VariantDraft = {
  id: null,
  sku: "",
  unitLabel: "",
  basePrice: "",
  compareAtPrice: "",
  stock: "",
  imageUrl: "",
  isDefault: false,
  isActive: true,
  uploading: false,
};

// "Step 1 — Options (attributes)" generator — identical to the New Product
// page's: batch-creates new rows in the one Variants table below instead of
// typing each one by hand with "+ Add row". Purely a convenience for adding
// several at once; generated rows land in the same table, nothing separate.
const MAX_OPTIONS = 3;

interface ProductOption {
  id: number;
  name: string;
  values: string[];
  draft: string;
}

let optionIdSeq = 1;
function nextOptionId() {
  return optionIdSeq++;
}

function skuToken(value: string): string {
  const words = value.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "X";
  if (words.length === 1) {
    return words[0].replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 8) || "X";
  }
  return words
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 6);
}

function cartesianProduct(lists: string[][]): string[][] {
  return lists.reduce<string[][]>(
    (acc, list) => acc.flatMap((combo) => list.map((v) => [...combo, v])),
    [[]],
  );
}

export default function ProductDetailsTab() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const productId = params.id;

  const [tab, setTab] = useState<ProductTabKey>("general");

  const [product, setProduct] = useState<Product | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [master, setMaster] = useState<MasterForm | null>(null);

  // Simple-product Pricing & Variants card — stock here is the product's
  // real Inventory.currentStock, edited as an absolute number but saved as
  // a delta through the same adjust endpoint the Inventory page uses.
  const [pricing, setPricing] = useState<PricingForm | null>(null);
  const [originalStock, setOriginalStock] = useState(0);

  // Specifications / Key Features — just the one field (country of origin)
  // in practice, so it's a single dropdown rather than a generic key/value
  // list (which only ever led to inconsistent keys like "Country" vs
  // "Origin" across products).
  const [origin, setOrigin] = useState("");
  // The checkbox list itself — starts with the defaults, grows with
  // whatever GET /admin/products/for-who-tags returns plus anything typed
  // into "+ Add new" during this session.
  const [forWhoTags, setForWhoTags] = useState<string[]>(DEFAULT_FOR_WHO_TAGS);
  const [selectedForWho, setSelectedForWho] = useState<string[]>([]);
  const [newForWhoTag, setNewForWhoTag] = useState("");

  // Simple vs Variable — a local, editable copy of hasVariants
  // (which used to be read directly everywhere below, making the toggle
  // purely decorative/uneditable). A draft that was accidentally saved as
  // the wrong mode can now actually be switched before it's ever published.
  const [hasVariants, setHasVariants] = useState(false);

  // Pricing & Variants (Variable product) — one flat list, exactly like the
  // New Product page's Step 2 table, saved by the one page-level button.
  const [variantDrafts, setVariantDrafts] = useState<VariantDraft[]>([]);
  // Still used for the row-level actions that save immediately, independent
  // of the page's main Save button: a variant's own image upload, and
  // removing an already-saved row.
  const [variantsError, setVariantsError] = useState<string | null>(null);
  const [genOptions, setGenOptions] = useState<ProductOption[]>([]);

  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);

  const [uploadingThumbnail, setUploadingThumbnail] = useState(false);
  const [thumbnailError, setThumbnailError] = useState<string | null>(null);
  const [zoomedImage, setZoomedImage] = useState<string | null>(null);

  // Multi-select — the first pick is the product's primary categoryId,
  // every pick (including that one) also goes into the shared
  // ProductCategory join, same as the New Product page.
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);

  // SEO & Social Sharing
  const [metaTitle, setMetaTitle] = useState("");
  const [metaDescription, setMetaDescription] = useState("");
  const [focusKeywords, setFocusKeywords] = useState<string[]>([]);
  const [focusKeywordDraft, setFocusKeywordDraft] = useState("");

  // Stock & Delivery
  const [manufacturingDate, setManufacturingDate] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [expiryAlertDays, setExpiryAlertDays] = useState("");
  const [lowStockThreshold, setLowStockThreshold] = useState("");

  // Publish — same simple channel-checkbox + per-channel-category design as
  // the New Product page, not the old per-channel name/slug/price/featured
  // override table.
  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>([]);
  const [channelCategoryIds, setChannelCategoryIds] = useState<Record<string, string[]>>({});

  // The one page-level Save — persists Details, Specifications, Pricing &
  // Variants, and Publish together (see handleSaveAll).
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  // True only while a genuine Publish click (publish=true) is actually
  // running — distinct from `saving`, which is also true during a plain
  // background auto-save tick. Without this, the footer button showed
  // "Publishing…" during an ordinary auto-save too, making it look like
  // Publish had fired on its own.
  const [publishing, setPublishing] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [duplicating, setDuplicating] = useState(false);
  const [duplicateNotice, setDuplicateNotice] = useState<string | null>(null);

  async function handleDuplicate() {
    setDuplicating(true);
    setDuplicateNotice(null);
    try {
      const copy = await api.post<Product>(`/admin/products/${productId}/duplicate`, {});
      setDuplicateNotice(`Created draft "${copy.name}" (SKU ${copy.sku}) — find it in Products.`);
    } catch (err) {
      setDuplicateNotice(err instanceof ApiError ? err.message : "Failed to duplicate this product.");
    } finally {
      setDuplicating(false);
    }
  }

  // Tells the shared layout to lock "Back to Products" and the tab links
  // while a save is in flight, so navigating away mid-save (the save keeps
  // running in the background regardless) can't look like "it just dumped
  // me back on the list" once it finishes.
  const setParentSaving = useContext(SetProductSavingContext);
  useEffect(() => {
    setParentSaving(saving);
  }, [saving, setParentSaving]);

  async function loadProduct() {
    try {
      const data = await api.get<Product>(`/admin/products/${productId}`);
      setProduct(data);
      setMaster({
        name: data.name,
        baseSku: data.sku,
        urlSlug: data.slug ?? "",
        slogan: data.slogan ?? "",
        shortDescription: data.shortDescription ?? "",
        description: data.description ?? "",
        unit: data.unit,
      });
      setMetaTitle(data.metaTitle ?? "");
      setMetaDescription(data.metaDescription ?? "");
      setFocusKeywords(data.focusKeywords ?? []);
      setManufacturingDate(data.inventory?.manufacturingDate?.slice(0, 10) ?? "");
      setExpiryDate(data.inventory?.expiryDate?.slice(0, 10) ?? "");
      setExpiryAlertDays(data.inventory?.expiryAlertDays?.toString() ?? "");
      setLowStockThreshold(data.inventory?.lowStockThreshold?.toString() ?? "");
      setHasVariants(data.hasVariants);
      const currentStock = data.inventory?.currentStock ?? 0;
      setPricing({
        basePrice: data.basePrice,
        compareAtPrice: data.compareAtPrice ?? "",
        stock: String(currentStock),
      });
      setOriginalStock(currentStock);
      // "Origin" is the only key this page ever writes now, but older
      // products may still have it saved as "Country" from before this
      // became a single dedicated field — read either so nothing's lost.
      const originSpec = (data.specifications ?? []).find((s) => /^origin$|^country$/i.test(s.key));
      setOrigin(originSpec?.value ?? "");
      setSelectedForWho(data.forWho ?? []);
      setForWhoTags((prev) => Array.from(new Set([...prev, ...(data.forWho ?? [])])));
      setVariantDrafts((data.variants ?? []).map(draftFromVariant));
      // Seed Step 1 with the existing variants' own labels (e.g. "red") as
      // one option's value tags, named from the product's own saved
      // variantOptionLabel when it has one (e.g. "সাইজ") so it doesn't come
      // back blank every time — only on first load, so it never clobbers an
      // in-progress edit.
      setGenOptions((prev) => {
        if (prev.length > 0) return prev;
        const labels = Array.from(
          new Set(
            (data.variants ?? [])
              .map((v) => v.unitLabel?.trim())
              .filter((l): l is string => !!l),
          ),
        );
        return labels.length > 0
          ? [{ id: nextOptionId(), name: data.variantOptionLabel ?? "", values: labels, draft: "" }]
          : prev;
      });
      const channelRows = await api.get<{ channelId: string; isPublished: boolean }[]>(
        `/admin/products/${productId}/channels`,
      );
      const publishedChannelIds = channelRows.filter((r) => r.isPublished).map((r) => r.channelId);
      setSelectedChannelIds(publishedChannelIds);

      // The shared extra-categories set (ProductCategory join), same one the
      // New Product page's Publish section writes to.
      const productCategories = await api
        .get<Category[]>(`/admin/products/${productId}/categories`)
        .catch(() => []);
      const extraCategoryIds = productCategories.map((c) => c.id);
      setSelectedCategoryIds(
        Array.from(new Set([...(data.categoryId ? [data.categoryId] : []), ...extraCategoryIds])),
      );
      // Pre-fill every currently-published channel's category picker with
      // the full existing set — so it doesn't look empty when categories
      // are already set.
      if (extraCategoryIds.length > 0) {
        setChannelCategoryIds((prev) => {
          const next = { ...prev };
          for (const channelId of publishedChannelIds) {
            if (!(channelId in next)) next[channelId] = extraCategoryIds;
          }
          return next;
        });
      }
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Failed to load product");
    }
  }

  useEffect(() => {
    loadProduct();
    api.get<Category[]>("/admin/categories").then(setCategories).catch(() => {});
    api.get<Channel[]>("/admin/channels").then(setChannels).catch(() => {});
    api
      .get<string[]>("/admin/products/for-who-tags")
      .then((tags) => setForWhoTags((prev) => Array.from(new Set([...prev, ...tags]))))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  function toggleForWho(tag: string) {
    setSelectedForWho((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }
  function addForWhoTag() {
    const tag = newForWhoTag.trim();
    if (!tag) return;
    setForWhoTags((prev) => (prev.includes(tag) ? prev : [...prev, tag]));
    setSelectedForWho((prev) => (prev.includes(tag) ? prev : [...prev, tag]));
    setNewForWhoTag("");
  }

  function addFocusKeyword() {
    // Comma-separated entry — "qww, asdsd, sads" becomes three keywords,
    // not one literal string with commas in it.
    const words = focusKeywordDraft
      .split(",")
      .map((w) => w.trim())
      .filter(Boolean);
    setFocusKeywordDraft("");
    if (words.length === 0) return;
    setFocusKeywords((prev) => {
      const next = [...prev];
      for (const w of words) {
        if (!next.includes(w)) next.push(w);
      }
      return next;
    });
  }
  function removeFocusKeyword(kw: string) {
    setFocusKeywords((prev) => prev.filter((k) => k !== kw));
  }

  function updateVariantDraft(index: number, patch: Partial<VariantDraft>) {
    setVariantDrafts((rows) => rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  function addVariantDraftRow() {
    setVariantDrafts((rows) => [...rows, { ...EMPTY_VARIANT_DRAFT }]);
  }

  function addGenOption() {
    setGenOptions((prev) =>
      prev.length >= MAX_OPTIONS
        ? prev
        : [...prev, { id: nextOptionId(), name: "", values: [], draft: "" }],
    );
  }
  function removeGenOption(id: number) {
    setGenOptions((prev) => prev.filter((o) => o.id !== id));
  }
  function updateGenOptionName(id: number, value: string) {
    setGenOptions((prev) => prev.map((o) => (o.id === id ? { ...o, name: value } : o)));
  }
  function updateGenOptionDraft(id: number, value: string) {
    setGenOptions((prev) => prev.map((o) => (o.id === id ? { ...o, draft: value } : o)));
  }
  function addGenOptionValue(id: number) {
    setGenOptions((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        // The option's name feeds the storefront's "২টি সাইজ · বাছুন"-style
        // button label now, not just a cosmetic column header — so a value
        // can't be added until it's named (including the pre-seeded,
        // not-yet-named option built from this product's existing labels).
        const v = o.name.trim() ? o.draft.trim() : "";
        if (!v || o.values.includes(v)) return { ...o, draft: "" };
        return { ...o, values: [...o.values, v], draft: "" };
      }),
    );
  }
  function removeGenOptionValue(id: number, value: string) {
    setGenOptions((prev) =>
      prev.map((o) => (o.id === id ? { ...o, values: o.values.filter((v) => v !== value) } : o)),
    );
  }

  // Appends one new, not-yet-saved row per generated combination straight
  // into the single Variants table below — no separate table, nothing to
  // review elsewhere. Resets Step 1 afterward so it's ready for another batch.
  function handleGenerateVariants() {
    const base = master?.baseSku.trim() || "SKU";
    // Step 1 is pre-seeded with existing rows' own labels (see loadProduct),
    // so a combo matching one of those is already in the table below —
    // skip it instead of adding a duplicate row.
    const existingLabels = new Set(
      variantDrafts.map((d) => d.unitLabel.trim().toLowerCase()).filter(Boolean),
    );
    const newRows: VariantDraft[] = genCombos
      .filter((combo) => !existingLabels.has(combo.join(" / ").trim().toLowerCase()))
      .map((combo) => ({
        ...EMPTY_VARIANT_DRAFT,
        sku: `${base}-${combo.map(skuToken).join("-")}`,
        unitLabel: combo.join(" / "),
      }));
    const allLabels = Array.from(
      new Set([...variantDrafts, ...newRows].map((d) => d.unitLabel.trim()).filter(Boolean)),
    );
    if (newRows.length > 0) {
      setVariantDrafts((prev) => [...prev, ...newRows]);
    }
    setGenOptions(
      allLabels.length > 0 ? [{ id: nextOptionId(), name: "", values: allLabels, draft: "" }] : [],
    );
  }

  // Default is exclusive across the whole table (existing rows and any
  // not-yet-saved new ones) — enforced locally here; the backend also
  // clears every other variant's isDefault when this row is saved.
  function selectDefaultVariantDraft(index: number) {
    setVariantDrafts((rows) => rows.map((r, i) => ({ ...r, isDefault: i === index })));
  }

  async function handleVariantImageSelect(index: number, e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    updateVariantDraft(index, { uploading: true });
    try {
      const { url } = await api.upload<{ url: string }>("/admin/uploads/image", file);
      updateVariantDraft(index, { imageUrl: url, uploading: false });
    } catch (err) {
      updateVariantDraft(index, { uploading: false });
      setVariantsError(err instanceof ApiError ? err.message : "Failed to upload image");
    }
  }

  // Removing an already-saved row deletes it right away (same confirm-then-
  // delete the row always had); a not-yet-saved row just disappears.
  async function removeVariantDraftRow(index: number) {
    const row = variantDrafts[index];
    if (!row.id) {
      setVariantDrafts((rows) => rows.filter((_, i) => i !== index));
      return;
    }
    if (!confirm(`Remove variant "${row.sku}"? Its stock will be removed from this product's total.`)) {
      return;
    }
    try {
      await api.delete(`/admin/products/${productId}/variants/${row.id}`);
      await loadProduct();
    } catch (err) {
      setVariantsError(err instanceof ApiError ? err.message : "Failed to remove this row");
    }
  }

  // Bulk-set only touches the local draft, same as the New Product page's
  // own Bulk set buttons — nothing is sent until Save is pressed.
  function bulkSetVariantPrice() {
    const value = window.prompt("Set this Sell Price on every variant below:");
    if (value === null || !value.trim() || Number.isNaN(Number(value))) return;
    setVariantDrafts((rows) => rows.map((r) => ({ ...r, basePrice: value.trim() })));
  }

  function bulkSetVariantStock() {
    const value = window.prompt("Set this Stock on every variant below:");
    if (value === null || !value.trim() || Number.isNaN(Number(value))) return;
    setVariantDrafts((rows) => rows.map((r) => ({ ...r, stock: value.trim() })));
  }

  async function handleImageSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImageError(null);
    setUploadingImage(true);
    try {
      const { url } = await api.upload<{ url: string }>("/admin/uploads/image", file);
      await api.post(`/admin/products/${productId}/images`, { url });
      await loadProduct();
    } catch (err) {
      setImageError(err instanceof ApiError ? err.message : "Failed to upload image");
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleRemoveImage(imageId: string) {
    setImageError(null);
    try {
      await api.delete(`/admin/products/${productId}/images/${imageId}`);
      await loadProduct();
    } catch (err) {
      setImageError(err instanceof ApiError ? err.message : "Failed to remove image");
    }
  }

  // Separate from the gallery above — a single dedicated image, persisted
  // directly on the product (not another ProductImage row), since this is
  // "the one" shown wherever a small product icon is needed elsewhere in
  // the app (order lines, inventory, product lists).
  async function handleThumbnailSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setThumbnailError(null);
    setUploadingThumbnail(true);
    try {
      const { url } = await api.upload<{ url: string }>("/admin/uploads/image", file);
      await api.patch(`/admin/products/${productId}`, { thumbnailUrl: url });
      await loadProduct();
    } catch (err) {
      setThumbnailError(err instanceof ApiError ? err.message : "Failed to upload thumbnail");
    } finally {
      setUploadingThumbnail(false);
    }
  }

  async function handleRemoveThumbnail() {
    setThumbnailError(null);
    try {
      await api.patch(`/admin/products/${productId}`, { thumbnailUrl: null });
      await loadProduct();
    } catch (err) {
      setThumbnailError(err instanceof ApiError ? err.message : "Failed to remove thumbnail");
    }
  }

  function toggleChannel(channelId: string) {
    setSelectedChannelIds((ids) =>
      ids.includes(channelId) ? ids.filter((id) => id !== channelId) : [...ids, channelId],
    );
  }

  function toggleCategory(id: string) {
    setSelectedCategoryIds((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  }
  function toggleChannelCategory(channelId: string, categoryId: string) {
    setChannelCategoryIds((prev) => {
      const current = prev[channelId] ?? [];
      const next = current.includes(categoryId)
        ? current.filter((c) => c !== categoryId)
        : [...current, categoryId];
      return { ...prev, [channelId]: next };
    });
  }

  // A channel's own curated category list (Settings → Badge & Category →
  // categorySlugs) when it has one, else every published category — same
  // fallback the storefront's own category endpoint uses.
  function categoriesForChannel(channel: Channel): Category[] {
    const curatedSlugs = channel.themeConfig?.categorySlugs;
    const published = categories.filter((c) => c.isPublished);
    if (!curatedSlugs) return published;
    return published.filter((c) => curatedSlugs.includes(c.slug));
  }

  // The one page-level Save — persists everything on this page together:
  // Details + Specifications (Origin), SEO, Pricing & Variants, and
  // Publish. Runs each section in sequence and stops at the first failure,
  // so a save error always means "something after this point wasn't saved"
  // rather than a silently partial save.
  // `publish` flips a draft live (isActive:true/isDraft:false) — omitted
  // entirely otherwise, so an already-published product's own isActive
  // stays untouched exactly like before this existed. `reload` skips the
  // post-save refetch for the auto-save path below (that refetch would
  // otherwise re-seed every piece of form state with a new object
  // reference, re-triggering the auto-save effect that just ran — an
  // infinite loop). `silent` keeps a real validation error (e.g. missing
  // Sell Price) from flashing the error banner while the admin is still
  // mid-typing other fields; the explicit Publish/Save Changes buttons
  // still always surface it.
  // Returns whether the save actually succeeded — the Publish button uses
  // this to decide whether to navigate back to the list afterward (never
  // on a failed save, since that would hide the error that just happened).
  async function runSaveAll(
    publish: boolean,
    { reload, silent }: { reload: boolean; silent: boolean },
  ): Promise<boolean> {
    if (!master || !pricing || !product) return false;
    if (!silent) setSaveError(null);
    setSaving(true);
    if (publish) setPublishing(true);
    setSaved(false);
    try {
      const specifications = origin.trim() ? [{ key: "Origin", value: origin.trim() }] : [];
      // The storefront's "২টি সাইজ · বাছুন"-style button label — only
      // updated when Step 1 clearly has exactly one (→ its name) or two-plus
      // (→ null, generic "ভ্যারিয়েন্ট") named+valued options this session;
      // otherwise omitted entirely so a save that never touched Step 1
      // doesn't wipe out a label set in an earlier session.
      const usedGenOptions = genOptions.filter((o) => o.name.trim() && o.values.length > 0);
      const variantOptionLabel =
        usedGenOptions.length === 1
          ? usedGenOptions[0].name.trim()
          : usedGenOptions.length >= 2
            ? null
            : undefined;
      await api.patch(`/admin/products/${productId}`, {
        name: master.name,
        sku: master.baseSku.trim(),
        slug: master.urlSlug.trim() || undefined,
        slogan: master.slogan.trim() || undefined,
        shortDescription: master.shortDescription.trim() || undefined,
        description: master.description || undefined,
        specifications,
        forWho: selectedForWho,
        unit: master.unit || undefined,
        categoryId: selectedCategoryIds[0] || undefined,
        metaTitle: metaTitle.trim() || null,
        metaDescription: metaDescription.trim() || null,
        focusKeywords,
        hasVariants,
        ...(variantOptionLabel !== undefined ? { variantOptionLabel } : {}),
        manufacturingDate: manufacturingDate || null,
        expiryDate: expiryDate || null,
        expiryAlertDays: expiryAlertDays ? Number(expiryAlertDays) : null,
        ...(lowStockThreshold ? { lowStockThreshold: Number(lowStockThreshold) } : {}),
        ...(publish ? { isActive: true, isDraft: false } : {}),
      });

      if (!hasVariants) {
        if (!pricing.basePrice) {
          throw new Error("Sell Price is required.");
        }
        await api.patch(`/admin/products/${productId}`, {
          basePrice: Number(pricing.basePrice),
          compareAtPrice: pricing.compareAtPrice ? Number(pricing.compareAtPrice) : null,
        });
        const newStock = pricing.stock ? Number(pricing.stock) : 0;
        const delta = newStock - originalStock;
        if (delta !== 0) {
          await api.post(`/admin/inventory/${productId}/adjust`, {
            delta,
            note: "Stock set from the product's Pricing & Variants card",
          });
        }
      } else {
        for (const row of variantDrafts) {
          if (!row.sku.trim() || !row.basePrice) continue;
          const payload = {
            sku: row.sku.trim(),
            unitLabel: row.unitLabel.trim() || undefined,
            basePrice: Number(row.basePrice),
            compareAtPrice: row.compareAtPrice ? Number(row.compareAtPrice) : undefined,
            stock: row.stock ? Number(row.stock) : 0,
            imageUrl: row.imageUrl || undefined,
            isDefault: row.isDefault,
            isActive: row.isActive,
          };
          if (row.id) {
            await api.patch(`/admin/products/${productId}/variants/${row.id}`, payload);
          } else {
            await api.post(`/admin/products/${productId}/variants`, payload);
          }
        }
      }

      const current = await api.get<{ channelId: string; isPublished: boolean }[]>(
        `/admin/products/${productId}/channels`,
      );
      for (const row of current) {
        const shouldBePublished = selectedChannelIds.includes(row.channelId);
        if (shouldBePublished && !row.isPublished) {
          await api.post(`/admin/products/${productId}/channels/${row.channelId}/publish`, {});
        } else if (!shouldBePublished && row.isPublished) {
          await api.post(`/admin/products/${productId}/channels/${row.channelId}/unpublish`, {});
        }
      }
      const categoryIdSet = new Set<string>(selectedCategoryIds);
      for (const ids of Object.values(channelCategoryIds)) {
        for (const id of ids) categoryIdSet.add(id);
      }
      // Always sent, even empty — a multi-select the admin clears down to
      // nothing needs that to actually persist, not just silently keep
      // whatever was there before.
      await api.put(`/admin/products/${productId}/categories`, {
        categoryIds: Array.from(categoryIdSet),
      });

      if (reload) await loadProduct();
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      return true;
    } catch (err) {
      if (!silent) {
        setSaveError(
          err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Something went wrong. Try again.",
        );
      }
      return false;
    } finally {
      setSaving(false);
      if (publish) setPublishing(false);
    }
  }

  // Queues every call (auto-save debounce ticks and explicit Save
  // Changes/Publish clicks alike) onto one serial chain instead of letting
  // two saves run concurrently — important because a save here is several
  // sequential network calls, slow enough that a later auto-save tick can
  // easily still be mid-flight when the admin clicks Publish. Dropping the
  // click silently (the previous `if (saving) return`) is exactly what
  // caused Publish to sometimes appear to do nothing — this way the click
  // always runs, just right after whatever was already in progress.
  const saveChainRef = useRef<Promise<boolean | undefined>>(Promise.resolve(undefined));
  function handleSaveAll(
    publish = false,
    { reload = true, silent = false }: { reload?: boolean; silent?: boolean } = {},
  ) {
    const run = () => runSaveAll(publish, { reload, silent });
    const next = saveChainRef.current.then(run, run);
    saveChainRef.current = next.catch(() => undefined);
    return next;
  }

  // Auto-save while still a draft — a draft's own real product id already
  // exists, so every change just PATCHes it directly (no "create" branch
  // like the New Product page needs). Skipped once published: an
  // already-live product keeps today's explicit Save Changes button, same
  // as before this existed.
  const autoSaveReadyRef = useRef(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!product?.isDraft) return;
    if (!autoSaveReadyRef.current) {
      // The render where loadProduct() just finished seeding every piece
      // of form state below — nothing the admin actually typed yet.
      autoSaveReadyRef.current = true;
      return;
    }
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      handleSaveAll(false, { reload: false, silent: true });
    }, 1200);
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    product?.isDraft,
    master,
    origin,
    selectedForWho,
    selectedCategoryIds,
    channelCategoryIds,
    metaTitle,
    metaDescription,
    focusKeywords,
    hasVariants,
    genOptions,
    manufacturingDate,
    expiryDate,
    expiryAlertDays,
    lowStockThreshold,
    pricing,
    variantDrafts,
    selectedChannelIds,
  ]);

  if (loadError) {
    return <p className="text-base text-status-cancelled">{loadError}</p>;
  }
  if (!product || !master || !pricing) {
    return <LoadingLine className="text-base text-foreground/60" />;
  }

  const inv = product.inventory;
  const available = inv ? inv.currentStock - inv.reservedStock : 0;
  const galleryImages = product.images ?? [];
  const activeChannels = channels.filter((c) => c.isActive);
  const variantsTotalStock = variantDrafts.reduce(
    (sum, r) => (r.isActive ? sum + (Number(r.stock) || 0) : sum),
    0,
  );
  const genOptionValueLists = genOptions.map((o) => o.values).filter((v) => v.length > 0);
  const genCombos: string[][] =
    genOptionValueLists.length > 0 ? cartesianProduct(genOptionValueLists) : [];
  // Combos already present as a row below (pre-seeded existing labels, or
  // ones generated earlier) don't count as "new" for the button/count.
  const genExistingLabels = new Set(
    variantDrafts.map((d) => d.unitLabel.trim().toLowerCase()).filter(Boolean),
  );
  const genNewCombos = genCombos.filter(
    (combo) => !genExistingLabels.has(combo.join(" / ").trim().toLowerCase()),
  );

  // Price shown in the Live Preview and counted toward the publish
  // checklist — the master Sell Price for a simple product, or the
  // cheapest active variant row for a variable one (same rule the New
  // Product page uses when it computes its own submitted basePrice).
  const activeVariantRows = variantDrafts.filter((r) => r.isActive !== false && r.basePrice);
  const sellPriceFilled = hasVariants ? activeVariantRows.length > 0 : !!pricing.basePrice;
  const previewSellPrice = hasVariants
    ? activeVariantRows.length
      ? String(Math.min(...activeVariantRows.map((r) => Number(r.basePrice))))
      : ""
    : pricing.basePrice;
  const previewRegularPrice = hasVariants ? "" : pricing.compareAtPrice;

  const checklist: ChecklistItem[] = [
    { label: "Product Name", done: !!master.name.trim(), tab: "general" },
    { label: "Base SKU", done: !!master.baseSku.trim(), tab: "general" },
    { label: "Short Description", done: !!master.shortDescription.trim(), tab: "general" },
    { label: "Thumbnail", done: !!product.thumbnailUrl, tab: null },
    { label: "Price", done: sellPriceFilled, tab: "priceVariants" },
    { label: "Meta Description", done: !!metaDescription.trim(), tab: "seo" },
  ];
  const currentTabIndex = PRODUCT_TABS.findIndex((t) => t.key === tab);
  const nextTab = PRODUCT_TABS[currentTabIndex + 1];

  return (
    <div className="pb-20">
      <div className="-mx-4 mb-6 flex items-center justify-between bg-card px-4 shadow-card sm:-mx-6 sm:px-6">
        <ProductTabNav tab={tab} onChange={setTab} checklist={checklist} />
        <DraftAutoSaveStatus
          status={product.isDraft ? (saving ? "saving" : saved ? "saved" : null) : null}
          onDuplicate={handleDuplicate}
          duplicating={duplicating}
        />
      </div>

      {duplicateNotice && (
        <p className="mb-6 rounded-lg bg-primary/10 px-3 py-2 text-base text-primary">{duplicateNotice}</p>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {tab === "general" && (
            <>
              <Card>
                <h2 className="mb-4 text-lg font-bold text-primary">Details</h2>
                <div className="space-y-4">
                  <div>
                    <Label className="!text-base !font-bold">Product Name</Label>
                    <Input
                      required
                      className="w-full mb-5"
                      value={master.name}
                      onChange={(e) => setMaster((m) => (m ? { ...m, name: e.target.value } : m))}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label className="!text-base !font-bold">Base SKU</Label>
                      <Input
                        required
                        className="w-full"
                        value={master.baseSku}
                        onChange={(e) => setMaster((m) => (m ? { ...m, baseSku: e.target.value } : m))}
                      />
                    </div>
                    <div>
                      <Label className="!text-base !font-bold">URL Slug</Label>
                      <Input
                        className="w-full"
                        value={master.urlSlug}
                        onChange={(e) => setMaster((m) => (m ? { ...m, urlSlug: e.target.value } : m))}
                        placeholder="e.g. premium-shutki"
                      />
                    </div>
                  </div>

                  <div>
                    <Label className="!text-base !font-bold">Slogan / Tagline</Label>
                    <Input
                      className="w-full mb-5"
                      maxLength={80}
                      value={master.slogan}
                      onChange={(e) => setMaster((m) => (m ? { ...m, slogan: e.target.value } : m))}
                      placeholder="A short, punchy line shown with the product"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <Label className="!text-base !font-bold">Short Description</Label>
                      <span className="text-xs text-foreground/40">{master.shortDescription.length}/250</span>
                    </div>
                    <Textarea
                      rows={2}
                      maxLength={250}
                      className="w-full mb-5"
                      value={master.shortDescription}
                      onChange={(e) =>
                        setMaster((m) => (m ? { ...m, shortDescription: e.target.value } : m))
                      }
                      placeholder="One or two sentences — shown on the product card"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label className="!text-base !font-bold">Category</Label>
                      <p className="mb-2 text-xs text-foreground/50">
                        Pick any that apply — the first one picked is the product&rsquo;s primary category.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {categories.length === 0 && (
                          <span className="text-sm text-foreground/50">No categories yet.</span>
                        )}
                        {categories.map((c) => (
                          <label
                            key={c.id}
                            className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${
                              selectedCategoryIds.includes(c.id)
                                ? "border-primary bg-primary/10 text-primary"
                                : "border-black/10 text-foreground/70"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={selectedCategoryIds.includes(c.id)}
                              onChange={() => toggleCategory(c.id)}
                              className="mr-1.5"
                            />
                            {c.name}
                            {!c.isPublished ? " (Unpublished)" : ""}
                          </label>
                        ))}
                      </div>
                    </div>
                    <div>
                      <Label className="!text-base !font-bold">Unit</Label>
                      <Input
                        className="w-full mb-5"
                        value={master.unit}
                        onChange={(e) => setMaster((m) => (m ? { ...m, unit: e.target.value } : m))}
                      />
                    </div>
                  </div>

                  <div>
                    <Label className="!text-base !font-bold">Full Description</Label>
                    <RichTextEditor
                      value={master.description}
                      onChange={(html) => setMaster((m) => (m ? { ...m, description: html } : m))}
                    />
                  </div>
                </div>
              </Card>

              <Card>
                <h2 className="mb-3 text-lg font-bold text-primary">Specifications / Key Features</h2>
                <div>
                  <Label className="!text-base">Origin</Label>
                  <Input
                    list="origin-countries"
                    className="w-full !text-base"
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value)}
                    placeholder="Select or type a country"
                  />
                  <datalist id="origin-countries">
                    {ORIGIN_COUNTRIES.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>

                <div className="mt-4">
                  <Label className="!text-base">For Who</Label>
                  <p className="mb-2 text-xs text-foreground/50">
                    Powers the storefront combo builder&rsquo;s &ldquo;কম্বোটা কার জন্য?&rdquo; filter. Pick any that
                    apply, or add a brand new tag — it becomes a real option for every product after this.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {forWhoTags.map((tag) => (
                      <label
                        key={tag}
                        className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${
                          selectedForWho.includes(tag)
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-black/10 text-foreground/70"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={selectedForWho.includes(tag)}
                          onChange={() => toggleForWho(tag)}
                          className="mr-1.5"
                        />
                        {tag}
                      </label>
                    ))}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <Input
                      value={newForWhoTag}
                      onChange={(e) => setNewForWhoTag(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addForWhoTag();
                        }
                      }}
                      placeholder="e.g. প্রবীণদের জন্য"
                      className="!text-sm"
                    />
                    <Button type="button" variant="secondary" onClick={addForWhoTag}>
                      + Add new
                    </Button>
                  </div>
                </div>
              </Card>
            </>
          )}

          {tab === "priceVariants" && (
            <Card>
              <h2 className="mb-1 text-lg font-bold text-primary">Pricing &amp; Variants</h2>
              <div className="mb-4 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setHasVariants(false)}
                  className={`rounded-lg border p-3 text-left ${
                    !hasVariants ? "border-primary bg-primary/5" : "border-black/10 hover:bg-black/5"
                  }`}
                >
                  <div className="font-bold text-foreground">Simple Product</div>
                  <div className="text-xs text-foreground/50">One price, one SKU, one stock</div>
                </button>
                <button
                  type="button"
                  onClick={() => setHasVariants(true)}
                  className={`rounded-lg border p-3 text-left ${
                    hasVariants ? "border-primary bg-primary/5" : "border-black/10 hover:bg-black/5"
                  }`}
                >
                  <div className="font-bold text-foreground">Variable Product</div>
                  <div className="text-xs text-foreground/50">
                    Weight / size / color — each its own price, SKU, stock
                  </div>
                </button>
              </div>

              {!hasVariants && (
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <Label className="!text-base">Sell Price</Label>
                    <Input
                      required
                      type="number"
                      min="0"
                      step="0.01"
                      className="w-full !text-base"
                      value={pricing.basePrice}
                      onChange={(e) => setPricing((p) => (p ? { ...p, basePrice: e.target.value } : p))}
                    />
                  </div>
                  <div>
                    <Label className="!text-base">Regular Price</Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      className="w-full !text-base"
                      value={pricing.compareAtPrice}
                      onChange={(e) =>
                        setPricing((p) => (p ? { ...p, compareAtPrice: e.target.value } : p))
                      }
                      placeholder="Optional"
                    />
                  </div>
                  <div>
                    <Label className="!text-base">Stock</Label>
                    <Input
                      type="number"
                      min="0"
                      className="w-full !text-base"
                      value={pricing.stock}
                      onChange={(e) => setPricing((p) => (p ? { ...p, stock: e.target.value } : p))}
                    />
                  </div>
                </div>
              )}

              {hasVariants && (
                <div className="space-y-6">
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-sm font-bold text-foreground">Step 1 — Options (attributes)</h3>
                      {genOptions.length > 0 && genOptionValueLists.length > 0 && (
                        <span className="text-xs text-foreground/50">
                          {genOptionValueLists.map((l) => l.length).join(" × ")} = {genCombos.length} variants
                        </span>
                      )}
                    </div>
                    <div className="space-y-2">
                      {genOptions.map((option) => (
                        <div key={option.id} className="grid grid-cols-[1fr_2fr_auto] items-start gap-3">
                          <Input
                            className="w-full !text-base"
                            value={option.name}
                            onChange={(e) => updateGenOptionName(option.id, e.target.value)}
                            placeholder="e.g. Weight"
                          />
                          <div
                            className={`flex flex-wrap items-center gap-1.5 rounded-lg border border-black/10 bg-white px-2 py-1.5 ${
                              option.name.trim() ? "" : "opacity-50"
                            }`}
                          >
                            {option.values.map((v) => (
                              <span
                                key={v}
                                className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary"
                              >
                                {v}
                                <button
                                  type="button"
                                  onClick={() => removeGenOptionValue(option.id, v)}
                                  aria-label={`Remove ${v}`}
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                            <input
                              className="min-w-[80px] flex-1 border-none text-sm outline-none disabled:cursor-not-allowed"
                              value={option.draft}
                              onChange={(e) => updateGenOptionDraft(option.id, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  addGenOptionValue(option.id);
                                }
                              }}
                              onBlur={() => addGenOptionValue(option.id)}
                              disabled={!option.name.trim()}
                              placeholder={option.name.trim() ? "value, Enter…" : "Name this option first…"}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => removeGenOption(option.id)}
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-black/15 text-status-cancelled hover:bg-status-cancelled/10"
                            aria-label="Remove option"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="mt-2 flex items-center justify-between">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={genOptions.length >= MAX_OPTIONS}
                        onClick={addGenOption}
                        className="!text-sm"
                      >
                        + Add option (Color, Size…)
                      </Button>
                      <span className="text-xs text-foreground/40">up to {MAX_OPTIONS} options</span>
                    </div>
                    {genNewCombos.length > 0 && (
                      <div className="mt-3 flex justify-end">
                        <Button type="button" onClick={handleGenerateVariants} className="!text-sm">
                          + Add {genNewCombos.length} generated variant{genNewCombos.length > 1 ? "s" : ""} to table below
                        </Button>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <h3 className="text-sm font-bold text-foreground">Variants</h3>
                        <span className="text-xs text-foreground/50">
                          Total Stock: <span className="font-bold text-foreground">{variantsTotalStock}</span>
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <Button type="button" variant="secondary" onClick={bulkSetVariantPrice} className="!text-xs">
                          Bulk set price
                        </Button>
                        <Button type="button" variant="secondary" onClick={bulkSetVariantStock} className="!text-xs">
                          Bulk set stock
                        </Button>
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="text-xs font-bold text-foreground/60">
                            <th className="pb-2 pr-2">Image</th>
                            <th className="pb-2 pr-2">Variant</th>
                            <th className="pb-2 pr-2">SKU</th>
                            <th className="pb-2 pr-2">Sell Price</th>
                            <th className="pb-2 pr-2">Regular Price</th>
                            <th className="pb-2 pr-2">Stock</th>
                            <th className="pb-2 pr-2 text-center">Default</th>
                            <th className="pb-2 text-center">Active</th>
                            <th className="pb-2" />
                          </tr>
                        </thead>
                        <tbody>
                          {variantDrafts.map((row, index) => (
                            <tr key={row.id ?? `new-${index}`} className="border-t border-black/5">
                              <td className="py-2 pr-2">
                                <label className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-dashed border-black/15 bg-black/5 text-xs text-foreground/40 hover:bg-black/10">
                                  {row.imageUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded, per-variant preview
                                    <img src={row.imageUrl} alt={row.unitLabel || row.sku} className="h-9 w-9 rounded-lg object-cover" />
                                  ) : row.uploading ? (
                                    "…"
                                  ) : (
                                    "+"
                                  )}
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp,image/gif"
                                    className="hidden"
                                    disabled={row.uploading}
                                    onChange={(e) => handleVariantImageSelect(index, e)}
                                  />
                                </label>
                              </td>
                              <td className="py-2 pr-2">
                                <Input
                                  className="w-28 !text-sm"
                                  value={row.unitLabel}
                                  onChange={(e) => updateVariantDraft(index, { unitLabel: e.target.value })}
                                  placeholder="e.g. 200ml"
                                />
                              </td>
                              <td className="py-2 pr-2">
                                <Input
                                  className="w-32 !text-sm"
                                  value={row.sku}
                                  onChange={(e) => updateVariantDraft(index, { sku: e.target.value })}
                                />
                              </td>
                              <td className="py-2 pr-2">
                                <Input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  className="w-24 !text-sm"
                                  value={row.basePrice}
                                  onChange={(e) => updateVariantDraft(index, { basePrice: e.target.value })}
                                />
                              </td>
                              <td className="py-2 pr-2">
                                <Input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  className="w-24 !text-sm"
                                  value={row.compareAtPrice}
                                  onChange={(e) => updateVariantDraft(index, { compareAtPrice: e.target.value })}
                                  placeholder="—"
                                />
                              </td>
                              <td className="py-2 pr-2">
                                <Input
                                  type="number"
                                  min="0"
                                  className="w-20 !text-sm"
                                  value={row.stock}
                                  onChange={(e) => updateVariantDraft(index, { stock: e.target.value })}
                                />
                              </td>
                              <td className="py-2 pr-2 text-center">
                                <input
                                  type="radio"
                                  name="editDefaultVariant"
                                  checked={row.isDefault}
                                  onChange={() => selectDefaultVariantDraft(index)}
                                />
                              </td>
                              <td className="py-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={row.isActive}
                                  onChange={(e) => updateVariantDraft(index, { isActive: e.target.checked })}
                                />
                              </td>
                              <td className="py-2 pl-2">
                                <button
                                  type="button"
                                  onClick={() => removeVariantDraftRow(index)}
                                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-black/15 text-status-cancelled hover:bg-status-cancelled/10"
                                  aria-label="Remove variant"
                                >
                                  ✕
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="mt-3">
                      <Button type="button" variant="secondary" onClick={addVariantDraftRow} className="!text-sm">
                        + Add row
                      </Button>
                    </div>
                    {variantsError && (
                      <p className="mt-2 text-sm text-status-cancelled">{variantsError}</p>
                    )}
                  </div>
                </div>
              )}
            </Card>
          )}

          {tab === "stockDelivery" && (
            <Card>
              <h2 className="mb-1 text-lg font-bold text-primary">Stock &amp; Delivery</h2>
              <p className="mb-4 text-xs text-foreground/50">
                Optional — leave blank if this product doesn&apos;t expire or you don&apos;t want
                a custom low-stock alert.
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label className="!text-base">Manufacturing Date</Label>
                  <Input
                    className="w-full !text-base"
                    type="date"
                    value={manufacturingDate}
                    onChange={(e) => setManufacturingDate(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="!text-base">Expiry Date</Label>
                  <Input
                    className="w-full !text-base"
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="!text-base">Alert Before Expiry (days)</Label>
                  <Input
                    className="w-full !text-base"
                    type="number"
                    min={1}
                    value={expiryAlertDays}
                    onChange={(e) => setExpiryAlertDays(e.target.value)}
                    placeholder="e.g. 30"
                  />
                </div>
                <div>
                  <Label className="!text-base">Minimum Quantity (low stock alert)</Label>
                  <Input
                    className="w-full !text-base"
                    type="number"
                    min={0}
                    value={lowStockThreshold}
                    onChange={(e) => setLowStockThreshold(e.target.value)}
                    placeholder="e.g. 10"
                  />
                </div>
              </div>
            </Card>
          )}
          {tab === "detailsCompliance" && <ComingSoonTab label="Details & Compliance" />}

          {tab === "seo" && (
            <Card>
              <h2 className="mb-1 text-lg font-bold text-primary">SEO &amp; Social Sharing</h2>
              <p className="mb-4 text-xs text-foreground/50">
                Leave blank to auto-use the product name &amp; Short Description.
              </p>
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between">
                    <Label className="!text-base">Meta Title</Label>
                    <span className="text-xs text-foreground/40">{metaTitle.length}/60</span>
                  </div>
                  <Input
                    className="w-full !text-base"
                    maxLength={60}
                    value={metaTitle}
                    onChange={(e) => setMetaTitle(e.target.value)}
                    placeholder={master.name.trim() || "Auto from product name"}
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <Label className="!text-base">Meta Description</Label>
                    <span className="text-xs text-foreground/40">{metaDescription.length}/160</span>
                  </div>
                  <Textarea
                    className="w-full !text-base"
                    rows={3}
                    maxLength={160}
                    value={metaDescription}
                    onChange={(e) => setMetaDescription(e.target.value)}
                    placeholder="140–160 characters: key benefit + delivery/offer"
                  />
                </div>
                <div>
                  <Label className="!text-base">Focus Keywords</Label>
                  <p className="mb-1.5 text-sm text-foreground/60">
                    Also used for on-site search, not just SEO — add spelling variants, Banglish, or the
                    English/Bengali name a customer might type instead (e.g. দাদ, দাউদ, Vicks, ভিক্স) so this product
                    turns up no matter which one they use.
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-black/10 bg-white px-2 py-1.5">
                    {focusKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary"
                      >
                        {kw}
                        <button type="button" onClick={() => removeFocusKeyword(kw)} aria-label={`Remove ${kw}`}>
                          ×
                        </button>
                      </span>
                    ))}
                    <input
                      className="min-w-[100px] flex-1 border-none text-sm outline-none"
                      value={focusKeywordDraft}
                      onChange={(e) => setFocusKeywordDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addFocusKeyword();
                        }
                      }}
                      onBlur={addFocusKeyword}
                      placeholder="Add keyword"
                    />
                  </div>
                </div>
              </div>
            </Card>
          )}

          {tab === "marketing" && <ComingSoonTab label="Marketing" />}
          {tab === "activity" && <ComingSoonTab label="Activity" />}

          {saveError && (
            <p className="rounded-lg bg-status-cancelled/10 px-3 py-2 text-base text-status-cancelled">
              {saveError}
            </p>
          )}
        </div>

        <div className="space-y-6 lg:sticky lg:top-16 lg:max-h-[calc(100vh-7rem)] lg:self-start lg:overflow-y-auto lg:pb-2">
          <Card>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold text-primary">Live Preview</h2>
              <span className="text-xs text-foreground/40">Product card</span>
            </div>
            <div className="overflow-hidden rounded-xl border border-black/10">
              <div className="flex h-40 items-center justify-center bg-black/5 text-sm text-foreground/40">
                {product.thumbnailUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded product image
                  <img src={product.thumbnailUrl} alt={product.name} className="h-full w-full object-contain" />
                ) : (
                  "Thumbnail"
                )}
              </div>
              <div className="space-y-1 p-3">
                <p className="font-bold leading-snug text-foreground">{master.name.trim() || "Product name"}</p>
                {master.slogan.trim() && <p className="text-xs text-foreground/60">{master.slogan.trim()}</p>}
                <p className="flex items-center gap-2 font-bold text-primary">
                  {previewSellPrice ? `৳ ${previewSellPrice}` : "৳ [PRICE]"}
                  {previewRegularPrice && (
                    <span className="text-xs font-normal text-foreground/40 line-through">
                      ৳ {previewRegularPrice}
                    </span>
                  )}
                </p>
                {/* <p className="text-xs font-medium text-status-delivered">Free delivery inside Dhaka</p> */}
              </div>
            </div>
          </Card>

          {/* Simple products edit Stock directly in Pricing & Variants now —
              this summary only still earns its place for variant products,
              where it's the one place that shows the combined total. */}
          {hasVariants && (
            <Card>
              <h2 className="mb-3 text-lg font-bold text-primary">Inventory</h2>
              <div className="flex items-center justify-between">
                <span className="text-base text-foreground/60">Available</span>
                <span
                  className={`text-2xl font-bold ${
                    available <= 0 ? "text-status-cancelled" : "text-status-delivered"
                  }`}
                >
                  {available}
                </span>
              </div>
              <p className="mt-2 text-sm text-foreground/50">
                Sum of every variant&rsquo;s stock below — edit a row&rsquo;s own Stock field to
                change it.
              </p>
            </Card>
          )}

          <Card>
            <h2 className="mb-1 text-lg font-bold text-primary">Thumbnail</h2>
            <div className="mb-3 flex items-center justify-center gap-3">
              {product.thumbnailUrl ? (
                <button
                  type="button"
                  onClick={() => setZoomedImage(product.thumbnailUrl)}
                  className="shrink-0 cursor-zoom-in"
                  title="Click to zoom in"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- admin-uploaded product image */}
                  <img
                    src={product.thumbnailUrl}
                    alt={product.name}
                    className="h-20 w-20 rounded-md border border-black/10 object-cover"
                  />
                </button>
              ) : (
                <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-md border border-dashed border-black/15 bg-black/5 text-sm text-foreground/40">
                  None
                </span>
              )}
              <div className="flex items-center gap-2">
                <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-primary px-2.5 py-1 text-xs font-medium text-primary-fg hover:opacity-90">
                  {uploadingThumbnail ? "Uploading…" : product.thumbnailUrl ? "Replace" : "Add Thumbnail"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    disabled={uploadingThumbnail}
                    onChange={handleThumbnailSelect}
                  />
                </label>
                {product.thumbnailUrl && (
                  <Button variant="ghost" className="!px-2.5 !py-1 !text-xs" onClick={handleRemoveThumbnail}>
                    Remove
                  </Button>
                )}
              </div>
            </div>
            {thumbnailError && <p className="text-center text-base text-status-cancelled">{thumbnailError}</p>}
          </Card>

          <Card>
            <h2 className="mb-10 text-lg font-bold text-primary">Gallery Images</h2>
            <div className="mb-3 flex flex-wrap justify-center gap-2">
              {galleryImages.map((img) => (
                <div key={img.id} className="group relative">
                  {/* eslint-disable-next-line @next/next/no-img-element -- admin-uploaded product image */}
                  <img
                    src={img.url}
                    alt={product.name}
                    className="h-16 w-16 rounded-md object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveImage(img.id)}
                    className="absolute -right-1 -top-1 hidden h-5 w-5 items-center justify-center rounded-full bg-status-cancelled text-xs text-white group-hover:flex"
                    aria-label="Remove image"
                  >
                    ✕
                  </button>
                </div>
              ))}
              {galleryImages.length === 0 && (
                <p className="text-sm text-foreground/50">No gallery images yet.</p>
              )}
            </div>
            <div className="flex justify-center">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-black/10 bg-white px-2.5 py-1 text-xs font-medium text-foreground hover:bg-black/5">
                {uploadingImage ? "Uploading…" : "Add Image"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  disabled={uploadingImage}
                  onChange={handleImageSelect}
                />
              </label>
            </div>
            {imageError && <p className="mt-2 text-center text-sm text-status-cancelled">{imageError}</p>}
          </Card>

          <Card>
            <h2 className="mb-4 text-lg font-bold text-primary">Publish</h2>
            <div className="space-y-3">
              {activeChannels.length === 0 && (
                <p className="text-base text-foreground/50">No active channels found.</p>
              )}
              {activeChannels.map((channel) => {
                const checked = selectedChannelIds.includes(channel.id);
                const channelCategories = categoriesForChannel(channel);
                return (
                  <div key={channel.id} className="rounded-lg border border-black/10 p-3">
                    <label className="flex items-center gap-2 text-base font-medium text-foreground">
                      <input type="checkbox" checked={checked} onChange={() => toggleChannel(channel.id)} />
                      {channel.name}
                    </label>
                    {checked && (
                      <div className="mt-2">
                        <Label className="!text-sm">Category on {channel.name}</Label>
                        <div className="flex flex-wrap gap-2">
                          {channelCategories.length === 0 && (
                            <span className="text-sm text-foreground/50">No categories yet.</span>
                          )}
                          {channelCategories.map((c) => (
                            <label
                              key={c.id}
                              className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${
                                (channelCategoryIds[channel.id] ?? []).includes(c.id)
                                  ? "border-primary bg-primary/10 text-primary"
                                  : "border-black/10 text-foreground/70"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={(channelCategoryIds[channel.id] ?? []).includes(c.id)}
                                onChange={() => toggleChannelCategory(channel.id, c.id)}
                                className="mr-1.5"
                              />
                              {c.name}
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </div>

      <ProductFooterBar>
        <PublishChecklist checklist={checklist} />
        <div className="flex items-center justify-end gap-3 pb-3">
          <Button
            type="button"
            variant="secondary"
            disabled={saving}
            onClick={() => router.push("/products")}
            className="!text-base"
          >
            Cancel
          </Button>
          {nextTab && (
            <Button type="button" variant="secondary" onClick={() => setTab(nextTab.key)} className="!text-base">
              Next: {nextTab.label} →
            </Button>
          )}
          {saved && <span className="text-sm text-status-delivered">Saved</span>}
          {product.isDraft ? (
            <Button
              onClick={async () => {
                const ok = await handleSaveAll(true);
                if (ok) router.push("/products");
              }}
              disabled={saving}
              className="!text-base"
            >
              {publishing ? "Publishing…" : "Publish"}
            </Button>
          ) : (
            <Button onClick={() => handleSaveAll(false)} disabled={saving} className="!text-base">
              {saving ? "Saving…" : "Save Changes"}
            </Button>
          )}
        </div>
      </ProductFooterBar>

      {zoomedImage && (
        <ImageLightbox src={zoomedImage} alt={product.name} onClose={() => setZoomedImage(null)} />
      )}
    </div>
  );
}
