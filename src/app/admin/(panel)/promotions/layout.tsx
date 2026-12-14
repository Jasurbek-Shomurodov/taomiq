import type { ReactNode } from "react";

/**
 * Promotions and its `modal` slot: opened from the list, a promotion's form (`/promotions/new`, `/promotions/<id>`)
 * comes up in a dialog over the list (@modal/(.)[id], an intercepting route) while the list stays as it was under
 * it. A direct load or a reload of that address renders the full page ([id]/page.tsx) and leaves the slot empty.
 */
export default function PromotionsLayout({ children, modal }: { children: ReactNode; modal: ReactNode }) {
  return (
    <>
      {children}
      {modal}
    </>
  );
}
