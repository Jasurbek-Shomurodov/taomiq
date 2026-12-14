import { PromotionEditor } from "../../PromotionEditor";

/** The form in the dialog over the list (the dialog itself is layout.tsx). */
export default async function PromotionDialogPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PromotionEditor id={id} variant="dialog" />;
}
