"use client";

import { WebOrdersList } from "@/components/orders/web-orders-list";

// Same list/tabs/design as Web Orders (see components/orders/web-orders-list.tsx),
// just pointed at the Talkfuze source — orders Talkfuze's own API creates
// directly (land straight in Processing, no incomplete-checkout step, so
// Incomplete always reads 0 here — see `includeLeads={false}` below).
export default function TalkfuzeOrdersPage() {
  return (
    <WebOrdersList
      source="TALKFUZE"
      basePath="/talkfuze-orders"
      title="Talkfuze"
      description="Orders received via Talkfuze, waiting to be approved."
      includeLeads={false}
    />
  );
}
