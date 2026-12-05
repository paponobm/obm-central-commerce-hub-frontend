"use client";

import { useState } from "react";
import { Input } from "./input";

export const ORIGIN_COUNTRIES = [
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

// Free-text "Select or type a country" field with its own suggestion list —
// replaces the native <input list="..."><datalist> pattern, whose popup the
// browser positions itself (and was opening upward, covering the fields
// above it, whenever this field sat near the bottom of a long scrolled
// form). This version always opens directly below the field and scrolls
// internally once the list runs past its max height, instead of the browser
// flipping or overflowing it.
export function OriginInput({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const term = value.trim().toLowerCase();
  const matches = ORIGIN_COUNTRIES.filter((c) => !term || c.toLowerCase().includes(term));

  return (
    <div className="relative">
      <Input
        className={className ?? "w-full !text-base"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setOpen(true)}
        // Delayed so a click on a suggestion below (which blurs this input
        // first) still has time to register before the list disappears —
        // same pattern as the Problem tab's product picker.
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Select or type a country"
      />
      {open && matches.length > 0 && (
        // z-40: above the New/Edit Product page's fixed bottom publish bar
        // (z-30, see PublishFooter in product-form-tabs.tsx), which otherwise
        // overlaps the lower part of this panel and hides the last options.
        <div className="absolute left-0 right-0 top-full z-40 mt-1 max-h-56 overflow-y-auto rounded-lg border border-black/10 bg-white shadow-lg">
          {matches.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                onChange(c);
                setOpen(false);
              }}
              className="block w-full px-3 py-2 text-left text-sm hover:bg-black/5"
            >
              {c}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
