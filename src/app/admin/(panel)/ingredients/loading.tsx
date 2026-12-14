import { ToolbarListSkeleton } from "../../kit/Skeleton";

/** Ingredients: the intro, the tiles, the toolbar with its two buttons at the right end, the category chips, then rows. */
export default function Loading() {
  return <ToolbarListSkeleton tiles={3} action chips />;
}
