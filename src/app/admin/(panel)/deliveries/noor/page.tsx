import { PlugZap, Unplug } from "lucide-react";
import type { Metadata } from "next";
import { getAdminDictionary } from "@/i18n/admin";
import { requireOrdersAccess } from "@/lib/admin/auth";
import { sheetDate } from "@/lib/admin/kitchen";
import { noorConnection } from "@/lib/delivery/noor";
import { readNoorDay } from "@/lib/delivery/noor-day";
import { Badge } from "../../../kit/Badge";
import { Notice } from "../../../kit/Notice";
import { PageIntro } from "../../../kit/PageIntro";
import { Panel } from "../../../kit/Panel";
import { TopBarBack, TopBarTitle } from "../../../shell/TopBarSlot";
import { NoorTester } from "./NoorTester";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireOrdersAccess();
  return { title: getAdminDictionary(staff.locale).noor.title };
}

/**
 * Sales → Deliveries → Noor (docs/plans/noor-delivery.md, slice 1a): price and send one test order with the Noor
 * courier service, then check or cancel it. Owners and managers only, like the delivery sheet (its rows carry names,
 * phones and addresses). Talks only to Noor: nothing is written to the database.
 *
 * Without NOOR_API_TOKEN and NOOR_API_BASE (or with a base that is not https on noor.uz) the page says Noor is not
 * connected and shows no controls; the actions refuse as well. The variables' values never reach this page: only
 * whether they are set, and whether the base is Noor's test server.
 */
export default async function NoorPage() {
  const { supabase, staff } = await requireOrdersAccess();
  const { locale } = staff;
  const t = getAdminDictionary(locale);
  const n = t.noor;
  // After the session (a request-time read), so these are the request's own time and variables.
  const connection = noorConnection();
  const date = sheetDate(undefined, new Date());
  const initialDay = connection.connected ? await readNoorDay(supabase, date.tomorrow, t) : null;

  return (
    <div className="adm-page">
      <TopBarBack href="/deliveries" label={n.back} />
      <TopBarTitle>
        <span className="adm-truncate">{n.title}</span>
      </TopBarTitle>

      <PageIntro className="adm-muted max-w-3xl">{n.intro}</PageIntro>

      <Panel
        title={n.connection}
        actions={
          connection.connected ? (
            <Badge status tone={connection.server === "test" ? "info" : "warm"} icon={<PlugZap aria-hidden="true" className="size-4" />}>
              {n.connected} · {n.server[connection.server]}
            </Badge>
          ) : (
            <Badge status tone="neutral" icon={<Unplug aria-hidden="true" className="size-4" />}>
              {n.notConnected}
            </Badge>
          )
        }
      >
        {connection.connected ? (
          <p className="adm-caption">{n.serverHint[connection.server]}</p>
        ) : (
          <Notice tone="caution">
            <strong className="font-semibold">{n.notConnected}.</strong> {n.notConnectedText}
          </Notice>
        )}
      </Panel>

      {connection.connected && initialDay && (
        <NoorTester
          locale={locale}
          server={connection.server}
          initialDay={initialDay}
          today={date.today}
          tomorrow={date.tomorrow}
          min={date.min}
          max={date.max}
        />
      )}
    </div>
  );
}
