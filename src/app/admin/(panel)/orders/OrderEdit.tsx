import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getAdminDictionary } from "@/i18n/admin";
import { requireOrdersAccess, requireStaff } from "@/lib/admin/auth";
import { orderWords, type OrderView } from "@/lib/admin/order-words";
import { REQUEST_STATUS, canEdit, canEditSchedule, type Order } from "@/lib/admin/orders";
import { getOrder } from "@/lib/admin/queries";
import { loadBusinessSettings } from "@/lib/admin/settings-queries";
import { tashkentDay } from "@/lib/admin/stats";
import { Notice } from "../../kit/Notice";
import { TopBarBack, TopBarTitle } from "../../shell/TopBarSlot";
import { EditOrderForm } from "./OrderForm";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BASE: Record<OrderView, string> = { order: "/orders", request: "/requests" };

/** The <title> of the edit page: "Edit" for an order (as before), "Edit request" for a request. */
export async function orderEditMetadata(view: OrderView): Promise<Metadata> {
  const { staff } = await requireStaff();
  const t = getAdminDictionary(staff.locale);
  return { title: view === "request" ? t.requests.editTitle : t.order.edit };
}

/**
 * Edit an open order (docs/plans/zarkebab-feature-port.md, slice 2): contact and delivery fields in any open status,
 * the schedule only before the order starts. Program, days and price never change here. Owners and managers.
 * A request's edit is the same form at /requests/[id]/edit, in the request's words and back to the request
 * (docs/plans/requests-and-save-state.md); a row opened under the other address is sent to its own.
 */
export async function OrderEdit({ id, view }: { id: string; view: OrderView }) {
  const { supabase, staff } = await requireOrdersAccess();
  const { locale } = staff;
  const t = getAdminDictionary(locale);
  const f = orderWords(t, view).orderForm;
  if (!UUID_RE.test(id)) notFound();
  const base = BASE[view];
  // Read the clock only after the session (a request-time read).
  const today = tashkentDay(new Date())!;

  let loaded: { order: Order | null; windows: string[] } | null = null;
  try {
    const [order, settings] = await Promise.all([getOrder(supabase, id), loadBusinessSettings(supabase)]);
    loaded = { order, windows: settings.deliveryWindows };
  } catch (error) {
    console.error("order edit: read failed", error instanceof Error ? error.message : error);
  }

  const back = <TopBarBack href={`${base}/${id}`} label={f.backToOrder} />;
  if (!loaded) {
    return (
      <div className="adm-page adm-page-form">
        {back}
        <Notice tone="negative" retry={{ href: `${base}/${id}/edit`, label: t.common.retry }}>
          {view === "request" ? t.requests.detailLoadFailed : t.order.loadFailed}
        </Notice>
      </div>
    );
  }
  const { order, windows } = loaded;
  if (!order) notFound();
  const isRequest = order.status === REQUEST_STATUS;
  if (view === "order" && isRequest) redirect(`/requests/${id}/edit`);
  if (view === "request" && !isRequest) redirect(`/orders/${id}/edit`);

  return (
    <div className="adm-page adm-page-form">
      {back}
      <TopBarTitle>
        <span className="adm-truncate">{f.editTitle(order.number)}</span>
      </TopBarTitle>
      {canEdit(order.status) ? (
        <EditOrderForm
          order={{
            id: order.id,
            number: order.number,
            updated_at: order.updated_at,
            customer_name: order.customer_name,
            phone: order.phone,
            address: order.address,
            delivery_window: order.delivery_window,
            comment: order.comment,
            exclusions: order.exclusions,
            start_date: order.start_date,
            weekdays_only: order.weekdays_only,
            linked: order.user_id !== null,
          }}
          windows={windows}
          today={today}
          scheduleEditable={canEditSchedule(order, today)}
          view={view}
          locale={locale}
        />
      ) : (
        <Notice tone="info">
          {f.errors.notEditable}{" "}
          <Link href={`${base}/${order.id}`} className="underline underline-offset-4">
            {f.backToOrder}
          </Link>
        </Notice>
      )}
    </div>
  );
}
