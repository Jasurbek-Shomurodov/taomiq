import { PageSkeleton } from "../../../kit/Skeleton";

/** Finance → Records: the form, then the history rows. */
export default function Loading() {
  return <PageSkeleton layout="table" width="form" />;
}
