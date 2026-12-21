/** Dev-only overlay that paints the fold band (see foldPoses.css). URL/attribute activation (`?foldBand=1`,
 * `<html data-fold-band>`) works only in development builds; production ignores both. `force` (Storybook) always
 * shows it. Only visible in book/laptop pose. */
export function isFoldBandEnabled(
  search: string,
  root: Pick<HTMLElement, "hasAttribute">,
  dev: boolean = import.meta.env.DEV,
): boolean {
  if (!dev) return false;
  return new URLSearchParams(search).get("foldBand") === "1" || root.hasAttribute("data-fold-band");
}

export function FoldBand({ force = false }: { force?: boolean }) {
  if (typeof document === "undefined") return null;
  if (!force && !isFoldBandEnabled(window.location.search, document.documentElement)) return null;
  return <div className="fold-band" data-testid="fold-band" aria-hidden="true" />;
}
