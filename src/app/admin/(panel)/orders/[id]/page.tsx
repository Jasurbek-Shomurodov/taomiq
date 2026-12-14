import type { Metadata } from "next";
import { OrderDetail, orderDetailMetadata } from "../OrderDetail";

export async function generateMetadata({ params }: PageProps<"/admin/orders/[id]">): Promise<Metadata> {
  return orderDetailMetadata((await params).id, "order");
}

/** An order's page. A request (status "new") opened here goes to its own page, /requests/[id] (OrderDetail). */
export default async function OrderPage({ params }: PageProps<"/admin/orders/[id]">) {
  return <OrderDetail id={(await params).id} view="order" />;
}
