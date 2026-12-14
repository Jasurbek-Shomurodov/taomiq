import { ListSkeleton } from "../../kit/Skeleton";

/** Orders: the toolbar (search and "New order") over the table; the status tabs are the bar's. */
export default function Loading() {
  return <ListSkeleton action />;
}
