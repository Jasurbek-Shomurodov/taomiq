import { PageSkeleton } from "../../../kit/Skeleton";

/** The ration print: the view switches, then one table per day or the label grid. */
export default function Loading() {
  return <PageSkeleton layout="table" />;
}
