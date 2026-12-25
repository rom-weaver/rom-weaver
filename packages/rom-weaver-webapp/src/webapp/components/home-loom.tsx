import { Check, FileText } from "lucide-react";
import { useEffect, useRef } from "react";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";

/**
 * The hero illustration: the original ROM is the warp, and each patch is a weft
 * woven across it in order. The labels are the real file names an Apply run
 * reads, so the figure doubles as a worked example of a patch chain.
 *
 * Few DOM nodes: the warp and the over/under crossings are CSS gradients, the
 * three threads are one SVG, and the weave is a CSS animation. The prerendered
 * page therefore has the full loom markup. The stylesheet holds the weave from
 * first paint, and the one script starts it once the figure is in view.
 */

const LOOM_PATCHES = [
  { extension: ".bps.rar", stem: "translation" },
  { extension: ".ips.zip", stem: "bugfix" },
  { extension: ".xdelta.7z", stem: "undub" },
] as const;

/** Centre of each patch chip in the 100x172 thread viewBox; the weft bands sit at 44, 86 and 128. */
const LOOM_THREADS = ["M0 26C55 26 45 44 100 44", "M0 86L100 86", "M0 146C55 146 45 128 100 128"] as const;

/** Share of the figure that must be on screen before the weave starts, so it does not play below the fold. */
const LOOM_IN_VIEW_RATIO = 0.5;

const HomeLoom = (): React.ReactElement => {
  const localizer = useUiLocalizer();
  const figure = useRef<HTMLElement>(null);
  // The stylesheet pauses the weave until data-weave is "play". With scripting
  // off, the CSS animation simply runs on load; reduced motion is handled there too.
  useEffect(() => {
    const node = figure.current;
    if (!node) return undefined;
    if (typeof IntersectionObserver !== "function") {
      node.dataset.weave = "play";
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.intersectionRatio >= LOOM_IN_VIEW_RATIO)) return;
        node.dataset.weave = "play";
        observer.disconnect();
      },
      { threshold: LOOM_IN_VIEW_RATIO },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <figure className="home-loom" ref={figure}>
      <div className="home-loom-frame">
        <p className="home-loom-key home-loom-patches-key">{localizer.message("ui.home.patches")}</p>
        <p className="home-loom-beam home-loom-top">
          <span>{localizer.message("ui.home.loomOriginal")}</span>
          <code>game.chd</code>
        </p>
        <div aria-hidden="true" className="home-loom-bed" />
        <svg
          aria-hidden="true"
          className="home-loom-threads"
          fill="none"
          preserveAspectRatio="none"
          viewBox="0 0 100 172"
        >
          {LOOM_THREADS.map((path, index) => (
            <path className={`home-loom-thread home-loom-row-${index + 1}`} d={path} key={path} />
          ))}
        </svg>
        {LOOM_PATCHES.map((patch, index) => (
          <p className={`home-loom-chip home-loom-row-${index + 1}`} key={patch.stem}>
            <b>{index + 1}</b>
            <FileText aria-hidden="true" />
            <code>
              <span>{patch.stem}</span>
              <span>{patch.extension}</span>
            </code>
          </p>
        ))}
        {LOOM_PATCHES.map((patch, index) => (
          <div aria-hidden="true" className={`home-loom-band home-loom-row-${index + 1}`} key={patch.stem} />
        ))}
        <p className="home-loom-beam home-loom-bottom">
          <span>{localizer.message("ui.home.loomPatched")}</span>
          <code>patched-game.chd</code>
          <span className="home-loom-sum">
            <Check aria-hidden="true" />
            {localizer.message("ui.home.loomChecked")}
          </span>
        </p>
      </div>
      <figcaption className="home-loom-caption">{localizer.message("ui.home.loomCaption")}</figcaption>
    </figure>
  );
};

export { HomeLoom };
