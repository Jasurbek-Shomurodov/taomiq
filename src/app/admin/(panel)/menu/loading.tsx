import { PageSkeleton } from "../../kit/Skeleton";

/** 30-day menu: the day grid, then a card per program. */
export default function Loading() {
  return <PageSkeleton layout="cards" />;
}
