import { PageSkeleton } from "../../../kit/Skeleton";

/** A request: the order page's panels beside the status column. */
export default function Loading() {
  return <PageSkeleton layout="detail" width="detail" />;
}
