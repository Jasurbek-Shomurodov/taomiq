import { ListSkeleton } from "../../kit/Skeleton";

/** Customers: the four counts, the search box, then the table; the filter tabs are the bar's. */
export default function Loading() {
  return <ListSkeleton tiles={4} />;
}
