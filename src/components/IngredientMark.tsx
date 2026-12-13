import { IngredientIcon, ingredientIconTone, type IngredientIconKey } from "@/lib/ingredient-icons";
import { INGREDIENT_TONE } from "./ingredient-styles";

const SIZES = {
  /** The strip on /order and /menu. */
  sm: { chip: "size-8", picture: 24, pictureClass: "size-6", icon: "size-4" },
  /** The program page's cards. */
  md: { chip: "size-10", picture: 30, pictureClass: "size-[1.875rem]", icon: "size-5" },
} as const;

/**
 * The round mark at the start of a public ingredient card (ProgramIngredients, IngredientStrip): the product's picture
 * on the neutral panel when it has one (src/lib/ingredient-images.ts, chosen on the server), else its line icon on the
 * tone's tint. Decorative: the name beside it says what the product is. No hooks, so server and client components
 * both render it.
 */
export function IngredientMark({
  icon,
  image,
  size,
}: {
  icon: IngredientIconKey;
  image: string | null;
  size: keyof typeof SIZES;
}) {
  const s = SIZES[size];
  if (image) {
    return (
      <span aria-hidden="true" className={`grid ${s.chip} shrink-0 place-items-center rounded-full bg-secondary`} data-ingredient-picture>
        {/*
         * A plain <img>, not next/image: the files are already 128 × 128 WebP of about 4 KB, made for this spot, so the
         * image optimizer would only re-encode them at the cost of a function call and a cache entry per width. Width
         * and height are set, so the card never shifts while the file loads.
         */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={image}
          alt=""
          width={s.picture}
          height={s.picture}
          loading="lazy"
          decoding="async"
          draggable={false}
          className={`${s.pictureClass} select-none object-contain`}
        />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`${INGREDIENT_TONE[ingredientIconTone(icon)]} grid ${s.chip} shrink-0 place-items-center rounded-full`}
      data-ingredient-icon
    >
      <IngredientIcon icon={icon} className={s.icon} />
    </span>
  );
}
