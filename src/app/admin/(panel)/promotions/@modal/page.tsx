/**
 * The list itself has no dialog. Without this, a client-side move back to `/promotions` (the save's redirect, the
 * full page's back link) would keep whatever dialog the slot held last.
 */
export default function NoDialog() {
  return null;
}
