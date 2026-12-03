"use client";

import { useEffect, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { Category, Channel } from "@/lib/types";
import { slugify } from "@/lib/slugify";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { Modal } from "@/components/ui/modal";
import { Pill } from "@/components/ui/badge";
import { LoadingLine } from "@/components/ui/spinner";

function PencilIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
    </svg>
  );
}

function TrashIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M3 6h18" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  );
}

function SummaryCard({
  label,
  value,
  tone,
  extra,
}: {
  label: string;
  value: string;
  tone: "primary" | "delivered" | "pending";
  extra?: ReactNode;
}) {
  const dotClasses = { primary: "bg-primary", delivered: "bg-status-delivered", pending: "bg-status-pending" };
  const badgeClasses = {
    primary: "bg-primary/10",
    delivered: "bg-status-delivered/10",
    pending: "bg-status-pending/10",
  };
  return (
    <div className="rounded-xl border border-black/10 bg-white p-4">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-foreground/60">{label}</span>
        <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${badgeClasses[tone]}`}>
          <span className={`h-2 w-2 rounded-full ${dotClasses[tone]}`} />
        </span>
      </div>
      <div className="mt-2 text-3xl font-bold text-foreground">{value}</div>
      {extra}
    </div>
  );
}

interface CategoryNode extends Category {
  children: CategoryNode[];
}

interface FlatRow {
  category: Category;
  depth: number;
}

// The API returns a flat, alphabetically-sorted list — nest it into a tree
// here so the table can render real hierarchy (indentation + parent-child
// ordering) instead of a flat list with a "Parent" text column.
function buildTree(categories: Category[]): CategoryNode[] {
  const nodes = new Map<string, CategoryNode>();
  categories.forEach((c) => nodes.set(c.id, { ...c, children: [] }));
  const roots: CategoryNode[] = [];
  nodes.forEach((node) => {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  });
  return roots;
}

function flattenTree(nodes: CategoryNode[], depth = 0): FlatRow[] {
  return nodes.flatMap((node) => [
    { category: node, depth },
    ...flattenTree(node.children, depth + 1),
  ]);
}

interface FormState {
  id: string | null; // null = creating, else editing this id
  name: string;
  slug: string;
  slugTouched: boolean;
  imageUrl: string;
  slogan: string;
  // Rich-text HTML (RichTextEditor) — the long-form SEO/buying-guide copy
  // shown at the bottom of this category's storefront page.
  description: string;
  parentId: string;
  // Active channels this category should be published to — exhaustive, sent
  // to PUT /admin/categories/:id/channels on save. Whether any are checked
  // is also what drives the category's own isPublished flag (see
  // handleSubmit) — a separate "Published" switch would just duplicate
  // what this section already controls.
  channelIds: string[];
}

const EMPTY_FORM: FormState = {
  id: null,
  name: "",
  slug: "",
  slugTouched: false,
  imageUrl: "",
  slogan: "",
  description: "",
  parentId: "",
  channelIds: [],
};

// A channel with no explicit categorySlugs (null/undefined — never
// curated) is "unrestricted" — every published category shows on it, same
// fallback the storefront's own StorefrontService.getCategories uses. An
// explicit empty array is a real restriction (every category unchecked
// here), not the same as "never configured" — mirrors that service's own
// distinction exactly so this admin page never shows a category as
// published somewhere the storefront wouldn't actually show it.
function isCategoryOnChannel(category: Category, channel: Channel): boolean {
  if (!category.isPublished) return false;
  const slugs = channel.themeConfig?.categorySlugs;
  if (!slugs) return true;
  return slugs.includes(category.slug);
}

function CategoryThumb({ imageUrl, name }: { imageUrl: string | null; name: string }) {
  if (imageUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- arbitrary admin-entered URLs, not part of the Next.js image pipeline
      <img
        src={imageUrl}
        alt={name}
        className="h-8 w-8 shrink-0 rounded-md object-cover"
      />
    );
  }
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-black/5 text-xs font-medium text-foreground/40">
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

export default function CategoriesPage() {
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [channelFilter, setChannelFilter] = useState(""); // "" = all stores

  const [form, setForm] = useState<FormState | null>(null); // null = modal closed
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // Set when a delete is refused because the category still has products —
  // null = that picker modal is closed. `targetId` is the admin's choice of
  // where to move them before the delete is retried.
  const [reassign, setReassign] = useState<{
    category: Category;
    productCount: number;
    targetId: string;
  } | null>(null);
  const [reassignError, setReassignError] = useState<string | null>(null);
  const [reassigning, setReassigning] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function loadCategories() {
    try {
      const data = await api.get<Category[]>("/admin/categories");
      setCategories(data);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Failed to load categories");
    }
  }

  async function loadChannels() {
    try {
      const data = await api.get<Channel[]>("/admin/channels");
      setChannels(data.filter((c) => c.isActive));
    } catch {
      // Non-fatal — the Published To column/badges just stay empty.
    }
  }

  useEffect(() => {
    loadCategories();
    loadChannels();
  }, []);

  function openCreateForm() {
    setFormError(null);
    setPreviewFailed(false);
    setUploadError(null);
    // A brand-new category isn't in any channel's categorySlugs yet, which
    // means it's implicitly included everywhere unrestricted channels
    // already show it — default every active channel checked to match.
    setForm({ ...EMPTY_FORM, channelIds: channels.map((c) => c.id) });
  }

  function openEditForm(category: Category) {
    setFormError(null);
    setPreviewFailed(false);
    setUploadError(null);
    setForm({
      id: category.id,
      name: category.name,
      slug: category.slug,
      slugTouched: true, // editing an existing slug shouldn't auto-regenerate under the admin
      imageUrl: category.imageUrl ?? "",
      slogan: category.slogan ?? "",
      description: category.description ?? "",
      parentId: category.parentId ?? "",
      channelIds: channels.filter((ch) => isCategoryOnChannel(category, ch)).map((ch) => ch.id),
    });
  }

  function closeForm() {
    setForm(null);
    setFormError(null);
  }

  function handleNameChange(name: string) {
    setForm((prev) =>
      prev
        ? { ...prev, name, slug: prev.slugTouched ? prev.slug : slugify(name) }
        : prev,
    );
  }

  function handleSlugChange(slug: string) {
    setForm((prev) => (prev ? { ...prev, slug, slugTouched: true } : prev));
  }

  async function handleImageSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file after a failed upload
    if (!file) return;

    setUploadError(null);
    setPreviewFailed(false);
    setUploading(true);
    try {
      const { url } = await api.upload<{ url: string }>(
        "/admin/uploads/image",
        file,
      );
      setForm((prev) => (prev ? { ...prev, imageUrl: url } : prev));
    } catch (err) {
      setUploadError(
        err instanceof ApiError ? err.message : "Failed to upload image",
      );
    } finally {
      setUploading(false);
    }
  }

  function removeImage() {
    setForm((prev) => (prev ? { ...prev, imageUrl: "" } : prev));
    setPreviewFailed(false);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setFormError(null);
    setSubmitting(true);

    const payload = {
      name: form.name,
      slug: form.slug,
      // null (not undefined/omitted) so "Remove image" actually clears the
      // field on save instead of silently keeping the old image — JSON.
      // stringify drops `undefined` keys entirely, so the backend would
      // never see the removal and the old file would never get deleted.
      imageUrl: form.imageUrl.trim() || null,
      slogan: form.slogan.trim() || undefined,
      description: form.description.trim() || undefined,
      parentId: form.parentId || undefined,
      // No separate Published switch — a category with no storefront
      // checked below is, by definition, published nowhere.
      isPublished: form.channelIds.length > 0,
    };

    try {
      let categoryId = form.id;
      if (form.id) {
        await api.patch(`/admin/categories/${form.id}`, payload);
      } else {
        const created = await api.post<Category>("/admin/categories", payload);
        categoryId = created.id;
      }
      await api.put(`/admin/categories/${categoryId}/channels`, {
        channelIds: form.channelIds,
      });
      closeForm();
      await Promise.all([loadCategories(), loadChannels()]);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function toggleFormChannel(channelId: string) {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            channelIds: prev.channelIds.includes(channelId)
              ? prev.channelIds.filter((id) => id !== channelId)
              : [...prev.channelIds, channelId],
          }
        : prev,
    );
  }

  async function handleDelete(category: Category) {
    if (!confirm(`Delete "${category.name}"? This can't be undone.`)) return;
    setDeletingId(category.id);
    setLoadError(null);
    try {
      await api.delete(`/admin/categories/${category.id}`);
      await loadCategories();
    } catch (err) {
      // The backend refuses with this code (plus how many products) instead
      // of just failing when the category still has products — open the
      // picker so the admin can say where those products go instead of
      // dead-ending on a generic error.
      const body = err instanceof ApiError ? (err.body as { code?: string; productCount?: number }) : undefined;
      if (body?.code === "CATEGORY_HAS_PRODUCTS") {
        setReassignError(null);
        setReassign({ category, productCount: body.productCount ?? 0, targetId: "" });
      } else {
        setLoadError(
          err instanceof ApiError ? err.message : "Failed to delete category",
        );
      }
    } finally {
      setDeletingId(null);
    }
  }

  function closeReassign() {
    setReassign(null);
    setReassignError(null);
  }

  async function confirmReassignAndDelete() {
    if (!reassign || !reassign.targetId) return;
    setReassigning(true);
    setReassignError(null);
    try {
      await api.delete(
        `/admin/categories/${reassign.category.id}?reassignTo=${encodeURIComponent(reassign.targetId)}`,
      );
      setReassign(null);
      await loadCategories();
    } catch (err) {
      setReassignError(
        err instanceof ApiError ? err.message : "Failed to move products and delete the category",
      );
    } finally {
      setReassigning(false);
    }
  }

  const parentOptions = (categories ?? []).filter((c) => c.id !== form?.id);
  const totalCategories = categories?.length ?? 0;
  const publishedCount = categories?.filter((c) => c.isPublished).length ?? 0;
  const unpublishedCount = totalCategories - publishedCount;
  const categoryChannels = (category: Category) =>
    channels.filter((ch) => isCategoryOnChannel(category, ch));

  const filterChannel = channels.find((ch) => ch.id === channelFilter) ?? null;
  const searchLower = search.trim().toLowerCase();
  const rows = (categories ? flattenTree(buildTree(categories)) : []).filter(({ category: c }) => {
    if (searchLower && !c.name.toLowerCase().includes(searchLower) && !c.slug.toLowerCase().includes(searchLower)) {
      return false;
    }
    if (filterChannel && !isCategoryOnChannel(c, filterChannel)) return false;
    return true;
  });

  return (
    <div>
      <PageHeader
        title="Categories"
        description="Organize products into a category tree shared across every storefront."
        actions={
          <Button variant="primary" onClick={openCreateForm}>
            New Category
          </Button>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <SummaryCard
          label="Total Categories"
          value={String(totalCategories)}
          tone="primary"
        />
        <SummaryCard
          label="Published"
          value={String(publishedCount)}
          tone="delivered"
          extra={
            channels.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {channels.map((ch) => (
                  <Pill key={ch.id} tone="default">
                    {ch.name}: {categories?.filter((c) => isCategoryOnChannel(c, ch)).length ?? 0}
                  </Pill>
                ))}
              </div>
            )
          }
        />
        <SummaryCard
          label="Unpublished"
          value={String(unpublishedCount)}
          tone="pending"
        />
      </div>

      <div className="mb-4 flex items-center gap-3">
        <div className="w-64">
          <Input
            placeholder="Search by name or slug…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="w-56">
          <Select value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)}>
            <option value="">All stores</option>
            {channels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <Card>
        {loadError && (
          <p className="mb-4 rounded-lg bg-status-cancelled/10 px-3 py-2 text-base text-status-cancelled">
            {loadError}
          </p>
        )}

        {!categories ? (
          <LoadingLine className="text-base text-foreground/60" />
        ) : categories.length === 0 ? (
          <p className="text-base text-foreground/50">
            No categories yet. Create the first one to start organizing products.
          </p>
        ) : rows.length === 0 ? (
          <p className="text-base text-foreground/50">No categories match your search/filter.</p>
        ) : (
          <table className="w-full text-left text-base">
            <thead>
              <tr style={{ backgroundColor: "rgba(47, 111, 235, 0.15)" }}>
                <th className="rounded-l-lg px-3 py-3 font-bold">#</th>
                <th className="px-3 py-3 font-bold">Name</th>
                <th className="px-3 py-3 font-bold">Slug</th>
                <th className="px-3 py-3 font-bold">Published To</th>
                <th className="rounded-r-lg px-3 py-3 text-right font-bold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ category: c, depth }, i) => (
                <tr key={c.id} className="border-b border-black/5 last:border-0">
                  <td className="px-3 py-3 text-foreground/50">{i + 1}</td>
                  <td className="px-3 py-3">
                    <div
                      className="flex items-center gap-2.5"
                      style={{ paddingLeft: depth * 24 }}
                    >
                      {depth > 0 && <span className="text-foreground/30">└</span>}
                      <CategoryThumb imageUrl={c.imageUrl} name={c.name} />
                      <span className="font-bold text-primary">{c.name}</span>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-foreground/60">{c.slug}</td>
                  <td className="px-3 py-3">
                    {!c.isPublished ? (
                      <Pill tone="default">Unpublished</Pill>
                    ) : categoryChannels(c).length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {categoryChannels(c).map((ch) => (
                          <Pill key={ch.id} tone="primary">
                            {ch.name}
                          </Pill>
                        ))}
                      </div>
                    ) : (
                      <span className="text-sm text-foreground/40">Not published</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        title="Edit"
                        aria-label={`Edit ${c.name}`}
                        onClick={() => openEditForm(c)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-black/15 text-foreground/50 hover:bg-black/5 hover:text-foreground"
                      >
                        <PencilIcon className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        title="Delete"
                        aria-label={`Delete ${c.name}`}
                        disabled={deletingId === c.id}
                        onClick={() => handleDelete(c)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-black/15 text-status-cancelled hover:bg-status-cancelled/10 disabled:opacity-50"
                      >
                        <TrashIcon className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal
        open={!!form}
        onClose={closeForm}
        title={form?.id ? "Edit Category" : "New Category"}
        titleClassName="!text-lg"
        size="lg"
      >
        {form && (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <Label className="!text-base !font-bold">Name</Label>
              <Input
                required
                className="w-full !text-base"
                value={form.name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g. Dried Seafood"
              />
            </div>

            <div>
              <Label className="!text-base !font-bold">Slug</Label>
              <Input
                required
                className="w-full !text-base"
                value={form.slug}
                onChange={(e) => handleSlugChange(e.target.value)}
                placeholder="e.g. dried-seafood"
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                title="lowercase kebab-case, e.g. dried-seafood"
              />
            </div>

            <div>
              <Label className="!text-base !font-bold">Image</Label>
              <div className="flex items-center gap-3">
                {form.imageUrl && !previewFailed ? (
                  // eslint-disable-next-line @next/next/no-img-element -- preview of an uploaded file, not part of the Next.js image pipeline
                  <img
                    src={form.imageUrl}
                    alt="Preview"
                    className="h-16 w-16 rounded-md object-cover"
                    onError={() => setPreviewFailed(true)}
                  />
                ) : (
                  <span className="flex h-16 w-16 items-center justify-center rounded-md bg-black/5 text-base text-foreground/40">
                    No image
                  </span>
                )}
                <div className="flex flex-col items-start gap-1">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-black/10 bg-white px-4 py-2 text-base font-medium text-foreground hover:bg-black/5">
                    {uploading
                      ? "Uploading…"
                      : form.imageUrl
                        ? "Replace image"
                        : "Upload from computer"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      className="hidden"
                      disabled={uploading}
                      onChange={handleImageSelect}
                    />
                  </label>
                  {form.imageUrl && (
                    <button
                      type="button"
                      onClick={removeImage}
                      className="text-base text-foreground/50 hover:text-status-cancelled"
                    >
                      Remove image
                    </button>
                  )}
                </div>
              </div>
              {uploadError && (
                <p className="mt-2 text-base text-status-cancelled">{uploadError}</p>
              )}
            </div>

            <div>
              <Label className="!text-base !font-bold">Slogan</Label>
              <Input
                className="w-full !text-base"
                value={form.slogan}
                onChange={(e) =>
                  setForm((prev) => (prev ? { ...prev, slogan: e.target.value } : prev))
                }
                placeholder="e.g. দাদ, চুলকানি, র‍্যাশ"
              />
            </div>

            <div>
              <Label className="!text-base !font-bold">Description</Label>
              <p className="mb-2 text-sm text-foreground/60">
                Shown at the bottom of this category&apos;s storefront page — a short (150–300 word) buying guide
                also helps this page rank better in search (e.g. &quot;কোমর ও জয়েন্ট ব্যথায় কোন বাম/জেল ভালো&quot;).
              </p>
              <RichTextEditor
                value={form.description}
                onChange={(html) => setForm((prev) => (prev ? { ...prev, description: html } : prev))}
              />
            </div>

            <div>
              <Label className="!text-base !font-bold">Parent Category</Label>
              <Select
                className="w-full !text-base"
                value={form.parentId}
                onChange={(e) =>
                  setForm((prev) => (prev ? { ...prev, parentId: e.target.value } : prev))
                }
              >
                <option value="">None (top-level)</option>
                {parentOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label className="!text-base !font-bold">Publish</Label>
              <p className="mb-2 text-xs text-foreground/50">
                Which storefronts show this category — leave all unchecked to take it down everywhere.
              </p>
              <div className="space-y-1.5">
                {channels.map((ch) => (
                  <label key={ch.id} className="flex items-center gap-2 text-base text-foreground">
                    <input
                      type="checkbox"
                      checked={form.channelIds.includes(ch.id)}
                      onChange={() => toggleFormChannel(ch.id)}
                    />
                    {ch.name}
                  </label>
                ))}
                {channels.length === 0 && (
                  <p className="text-sm text-foreground/50">No active storefronts found.</p>
                )}
              </div>
            </div>

            {formError && (
              <p className="rounded-lg bg-status-cancelled/10 px-3 py-2 text-base text-status-cancelled">
                {formError}
              </p>
            )}

            <div className="flex items-center gap-2">
              <Button type="submit" disabled={submitting || uploading}>
                {submitting ? "Saving…" : form.id ? "Save Changes" : "Create Category"}
              </Button>
              <Button type="button" variant="secondary" onClick={closeForm}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={!!reassign}
        onClose={closeReassign}
        title="Move products before deleting"
        titleClassName="!text-lg"
      >
        {reassign && (
          <div className="space-y-5">
            <p className="text-base text-foreground/70">
              <b>{reassign.category.name}</b> still has <b>{reassign.productCount}</b> product
              {reassign.productCount === 1 ? "" : "s"} (published or not) in it. Pick another category to move{" "}
              {reassign.productCount === 1 ? "it" : "them"} to, then this category can be deleted.
            </p>

            <div>
              <Label className="!text-base !font-bold">Move products to</Label>
              <Select
                className="w-full !text-base"
                value={reassign.targetId}
                onChange={(e) => setReassign((prev) => (prev ? { ...prev, targetId: e.target.value } : prev))}
              >
                <option value="">Select a category…</option>
                {(categories ?? [])
                  .filter((c) => c.id !== reassign.category.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </Select>
            </div>

            {reassignError && (
              <p className="rounded-lg bg-status-cancelled/10 px-3 py-2 text-base text-status-cancelled">
                {reassignError}
              </p>
            )}

            <div className="flex items-center gap-2">
              <Button
                type="button"
                onClick={confirmReassignAndDelete}
                disabled={reassigning || !reassign.targetId}
              >
                {reassigning ? "Moving & deleting…" : "Move products & delete category"}
              </Button>
              <Button type="button" variant="secondary" onClick={closeReassign}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
