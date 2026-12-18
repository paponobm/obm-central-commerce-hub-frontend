"use client";

import { WebOrdersList } from "@/components/orders/web-orders-list";

export default function WebOrdersPage() {
  return (
    <WebOrdersList
      source="WEBSITE"
      basePath="/web-orders"
      title="Web Orders"
      description="Orders placed on the online store, waiting to be approved."
      includeLeads
    />
  );
}
