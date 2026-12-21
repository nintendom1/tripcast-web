/** Dev-only overlay that paints the fold band (see foldPoses.css). Hidden unless `?foldBand=1` is in the URL,
 * `<html data-fold-band>` is set, or `force` is passed (Storybook). Only visible in book/laptop pose. */
export function isFoldBandEnabled(search: string, root: Pick<HTMLElement, "hasAttribute">): boolean {
  return new URLSearchParams(search).get("foldBand") === "1" || root.hasAttribute("data-fold-band");
}

export function FoldBand({ force = false }: { force?: boolean }) {
  if (typeof document === "undefined") return null;
  if (!force && !isFoldBandEnabled(window.location.search, document.documentElement)) return null;
  return <div className="fold-band" data-testid="fold-band" aria-hidden="true" />;
}
