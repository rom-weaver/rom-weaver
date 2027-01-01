import { Archive, Disc3, ListChecks } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { PendingIdentifyDrawer } from "../../webapp/components/identify-drawer.tsx";
import { Drawer, DrawerReadout } from "./components/ds/drawer.tsx";
import { ExtractName } from "./components/ds/extraction-tree.tsx";
import { FileCard } from "./components/ds/file-card.tsx";
import { SampleTutorialStart } from "./components/ds/sample-tutorial.tsx";
import { resolveAssetUrl } from "./asset-url.ts";
import { resolveGuidedSampleHref } from "./guided-sample-start.ts";
import { StageStatus } from "./components/ds/staging-meta.tsx";
import { useRomWeaverAssetBaseUrl, useRomWeaverSettings, useUiLocalizer } from "./settings-context.tsx";
import type { PendingDrop } from "./use-unified-apply-drop.ts";
import { guideLink, localizeGuides, WORKFLOW_GUIDES } from "./workflow-guides.ts";

// Bare name, resolved against the app's base at fetch time: a root-absolute
// path breaks any deployment that is not served from the domain root.
export const FIRST_WEAVE_ASSET = "first-weave.zip";

export const usePendingCardMorph = (pendingCount: number, _resolvedCount: number) => {
  const knownCards = useRef(new WeakSet<Element>());
  const sourceRects = useRef<DOMRect[]>([]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: The count controls the intentional DOM animation lifecycle.
  useLayoutEffect(() => {
    const panel = document.getElementById("rom-weaver-container");
    if (!panel) return;
    const cards = Array.from(panel.querySelectorAll<HTMLElement>(".workflow-file-list > .card.file"));
    if (pendingCount > 0) {
      sourceRects.current = Array.from(panel.querySelectorAll<HTMLElement>(".rw-pending"), (row) =>
        row.getBoundingClientRect(),
      );
      return;
    }

    const sources = sourceRects.current;
    if (sources.length && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      cards
        .filter((card) => !knownCards.current.has(card))
        .forEach((card, index) => {
          const source = sources[Math.min(index, sources.length - 1)];
          if (!source) return;
          const target = card.getBoundingClientRect();
          card.animate(
            [
              {
                opacity: 0.35,
                transform: `translate(${source.left - target.left}px, ${source.top - target.top}px) scale(${source.width / target.width}, ${source.height / target.height})`,
                transformOrigin: "top left",
              },
              { offset: 0.78, opacity: 1, transform: "scale(1.012)", transformOrigin: "top left" },
              { opacity: 1, transform: "none", transformOrigin: "top left" },
            ],
            {
              delay: Math.min(index, 3) * 25,
              duration: 280,
              easing: "cubic-bezier(.2,.8,.2,1)",
              fill: "backwards",
            },
          );
        });
    }
    sourceRects.current = [];
    for (const card of cards) knownCards.current.add(card);
  }, [pendingCount]);
};

const PendingDropCard = ({ drop }: { drop: PendingDrop }) => {
  const localizer = useUiLocalizer();
  const { detailedViewEnabled = false } = useRomWeaverSettings();
  return (
    <FileCard
      className="pending-card"
      meta={
        <StageStatus
          id={`rom-weaver-progress-identify-${drop.id}`}
          label={
            drop.downloading
              ? localizer.message("ui.tutorial.loading")
              : drop.weave
                ? localizer.message("ui.apply.drop.readingWeave")
                : drop.entryCount === undefined
                  ? localizer.message("ui.apply.drop.identifying")
                  : localizer.message("ui.apply.drop.identified")
          }
          percent={null}
        />
      }
      name={<ExtractName fileName={drop.name} />}
      stageBar="indeterminate"
    >
      {drop.extracting && detailedViewEnabled ? (
        <Drawer
          bodyClassName="taskbody"
          className="extract-d"
          label={localizer.message("ui.apply.files")}
          labelIcon={<Archive aria-hidden="true" />}
          readouts={
            drop.entryCount === undefined ? undefined : (
              <DrawerReadout>{localizer.message("ui.apply.itemCount", { count: drop.entryCount })}</DrawerReadout>
            )
          }
        >
          <span />
        </Drawer>
      ) : null}
      {drop.kind === "rom" && drop.sheet ? (
        <Drawer className="cue rw-cue-section" label={drop.sheet} labelIcon={<Disc3 aria-hidden="true" />}>
          <span />
        </Drawer>
      ) : null}
      {/* Same drawer order the resolved ROM card uses: sheets, Identify, Properties. */}
      {drop.kind === "rom" ? <PendingIdentifyDrawer /> : null}
      {drop.kind === "rom" ? (
        <Drawer
          bodyClassName="ckrows"
          label={localizer.message("ui.apply.tutorial.checks")}
          labelIcon={<ListChecks aria-hidden="true" />}
        >
          <span />
        </Drawer>
      ) : null}
    </FileCard>
  );
};

const AWAITING_HANDOFF = "awaiting";

export const ApplyDropAfter = ({ pendingDrops }: { pendingDrops: PendingDrop[] }) => {
  // The real card that replaces a downloading practice card keeps its React key,
  // so it updates in place instead of remounting and replaying its entrance.
  const [handoff, setHandoff] = useState<string | null>(null);
  const first = pendingDrops[0];
  if (first?.downloading) {
    if (handoff !== AWAITING_HANDOFF) setHandoff(AWAITING_HANDOFF);
  } else if (handoff === AWAITING_HANDOFF) {
    setHandoff(first?.id ?? null);
  } else if (handoff && !pendingDrops.some((drop) => drop.id === handoff)) {
    setHandoff(null);
  }
  if (!pendingDrops.length) return null;
  return (
    <div className="cards workflow-file-list" id="rom-weaver-pending-drops">
      {pendingDrops.map((drop) => (
        <div className="rw-pending" key={drop.downloading || drop.id === handoff ? "practice-sample" : drop.id}>
          <PendingDropCard drop={drop} />
        </div>
      ))}
    </div>
  );
};

export const ApplySampleStart = ({
  weavePage,
  cheatsPage = false,
  downloadHref,
  onLoadApplySample,
  onLoadApplyCheatsSample,
  onLoadApplySampleNow,
  onLoadWeaveSample,
  sampleError,
  sampleLoading,
}: {
  weavePage: boolean;
  cheatsPage?: boolean;
  onLoadApplySample: () => void;
  onLoadApplyCheatsSample: () => void;
  onLoadApplySampleNow: () => void;
  onLoadWeaveSample: () => void;
  downloadHref: string;
  sampleError: string;
  sampleLoading: boolean;
}) => {
  const localizer = useUiLocalizer();
  const assetBaseUrl = useRomWeaverAssetBaseUrl();
  let guide: (typeof WORKFLOW_GUIDES)[keyof typeof WORKFLOW_GUIDES] = WORKFLOW_GUIDES.apply;
  if (cheatsPage) guide = WORKFLOW_GUIDES.cheats;
  if (weavePage) guide = WORKFLOW_GUIDES.weave;
  const guidePath = localizeGuides([guide], localizer.locale)[0]?.path ?? guide.path;
  return (
    <SampleTutorialStart
      chipLabel={localizer.message(weavePage ? "ui.tutorial.tryWeave" : "ui.tutorial.tryApply")}
      documentation={{
        href: resolveAssetUrl(assetBaseUrl, guidePath),
        label: guideLink(guidePath, localizer.message(guide.label), localizer).text,
      }}
      downloadHref={downloadHref}
      downloadLabel={localizer.message("ui.apply.tutorial.downloadTestWeave")}
      downloadName={FIRST_WEAVE_ASSET}
      error={sampleError}
      guideHref={resolveGuidedSampleHref(assetBaseUrl, weavePage ? "weave" : "apply")}
      label={localizer.message(weavePage ? "ui.apply.tutorial.createWeave" : "ui.apply.tutorial.startApply")}
      loading={sampleLoading}
      onStart={weavePage ? onLoadWeaveSample : onLoadApplySample}
      {...(weavePage
        ? {}
        : {
            instantSample: {
              href: resolveGuidedSampleHref(assetBaseUrl, "apply-sample"),
              label: localizer.message("ui.docs.trySample"),
              onStart: onLoadApplySampleNow,
            },
            onSecondaryStart: onLoadApplyCheatsSample,
            secondaryAction: "toggle" as const,
            secondaryHref: resolveGuidedSampleHref(assetBaseUrl, "apply-cheats"),
            secondaryLabel: "Apply cheats to a ROM",
          })}
      startAction={weavePage ? "weave" : "apply"}
    />
  );
};
