import { ToolbarListSkeleton } from "../../kit/Skeleton";

/** Equipment: the intro, the toolbar (the search, In use / Archive, "Add" at its right end), then the photo cards. */
export default function Loading() {
  return <ToolbarListSkeleton action cards />;
}
