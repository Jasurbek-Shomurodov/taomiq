import type { Metadata } from "next";
import { OrderEdit, orderEditMetadata } from "../../../orders/OrderEdit";

export async function generateMetadata(): Promise<Metadata> {
  return orderEditMetadata("request");
}

/**
 * Edit a request (docs/plans/requests-and-save-state.md): the order's edit form in the request's words, back to the
 * request. Once accepted (no longer status "new") it sends the person to the order's edit, /orders/[id]/edit.
 */
export default async function EditRequestPage({ params }: PageProps<"/admin/requests/[id]/edit">) {
  return <OrderEdit id={(await params).id} view="request" />;
}
