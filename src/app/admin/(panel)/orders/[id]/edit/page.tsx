import type { Metadata } from "next";
import { OrderEdit, orderEditMetadata } from "../../OrderEdit";

export async function generateMetadata(): Promise<Metadata> {
  return orderEditMetadata("order");
}

/** Edit an open order. A request (status "new") opened here goes to its own edit, /requests/[id]/edit (OrderEdit). */
export default async function EditOrderPage({ params }: PageProps<"/admin/orders/[id]/edit">) {
  return <OrderEdit id={(await params).id} view="order" />;
}
