import { Suspense, type ReactNode } from "react";
import { Dialog } from "../../../../kit/Dialog";
import { Skeleton } from "../../../../kit/Skeleton";
import { PromotionTitle } from "../../PromotionEditor";

async function Title({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PromotionTitle id={id} />;
}

/**
 * A promotion's form in a dialog over the list, when it is opened from there (intercepts `/promotions/new` and
 * `/promotions/<id>`). The dialog is the layout, so it opens at once and stays open while its title and the form
 * stream in (loading.tsx below it); the page holds only the form. Nothing here goes to the top bar: the list keeps it.
 */
export default function PromotionDialogLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  return (
    <Dialog
      title={
        <Suspense fallback={<Skeleton className="inline-block h-5 w-48 max-w-full align-middle" />}>
          <Title params={params} />
        </Suspense>
      }
    >
      {children}
    </Dialog>
  );
}
