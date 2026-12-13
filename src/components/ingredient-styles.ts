import type { IngredientIconTone } from "@/lib/ingredient-icons";

/**
 * The round icon chip of an ingredient card without a picture (IngredientMark), per tone: fresh produce on the success
 * tint, proteins on the warm tint, the rest on the neutral panel; the icon in the matching ink (contrast:
 * scripts/check-contrast.mjs). Shared by the program page's cards (ProgramIngredients) and the strip on /order and
 * /menu (IngredientStrip). Plain module: server and client components both import it.
 */
export const INGREDIENT_TONE: Record<IngredientIconTone, string> = {
  produce: "bg-success-tint text-success",
  protein: "bg-warm-tint text-warm-ink",
  neutral: "bg-secondary text-foreground",
};
