import type { Metadata } from "next";
import { OrderDetail, orderDetailMetadata } from "../../orders/OrderDetail";

export async function generateMetadata({ params }: PageProps<"/admin/requests/[id]">): Promise<Metadata> {
  return orderDetailMetadata((await params).id, "request");
}

/**
 * A request's page (docs/plans/requests-and-save-state.md, slice 2): the order page's panels and actions under the
 * request's own address, title and back arrow. Once accepted (no longer status "new") it sends the person to the
 * order's page, /orders/[id].
 */
export default async function RequestPage({ params }: PageProps<"/admin/requests/[id]">) {
  return <OrderDetail id={(await params).id} view="request" />;
}
