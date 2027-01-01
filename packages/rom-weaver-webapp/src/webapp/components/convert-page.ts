import { FileArchive, type LucideIcon, Repeat } from "lucide-react";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import type { WorkflowGuide } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { COMPRESS_FORMAT_GUIDES, CONVERT_FORMAT_GUIDES, WORKFLOW_GUIDES } from "../../public/react/workflow-guides.ts";

/**
 * The page that shows the form. Both pages write the same outputs. An archive added to Compress opens, to
 * choose the files inside. Convert keeps it whole, to extract all of it or convert it to another format.
 */
type ConvertPage = "compress" | "convert";

type ConvertPageCopy = {
  actions: { cancel: string; download: string; run: string };
  activityKey: string;
  extraGuides: readonly WorkflowGuide[];
  guide: WorkflowGuide;
  hero: { description: MessageId; drop: MessageId; info: MessageId; tap: MessageId; thesis: MessageId };
  run: MessageId;
  runDownload: MessageId;
  runIcon: LucideIcon;
  runId?: string;
  running: MessageId;
};

const CONVERT_PAGES: Record<ConvertPage, ConvertPageCopy> = {
  compress: {
    actions: {
      cancel: "Cancel the active compression or archive opening.",
      download: "Download the compressed output.",
      run: "Compress the staged files with the current options.",
    },
    activityKey: "compress-form",
    extraGuides: COMPRESS_FORMAT_GUIDES,
    guide: WORKFLOW_GUIDES.compress,
    hero: {
      description: "ui.hero.compressDescription",
      drop: "ui.compress.drop",
      info: "ui.compress.local",
      tap: "ui.compress.tap",
      thesis: "ui.hero.compressThesis",
    },
    run: "ui.compress.run",
    runDownload: "ui.compress.runDownload",
    runIcon: FileArchive,
    running: "ui.compress.running",
  },
  convert: {
    actions: {
      cancel: "Cancel the active conversion or download.",
      download: "Download the converted output; several extracted files download as one ZIP.",
      run: "Convert the staged files to the selected format in one step.",
    },
    activityKey: "convert-form",
    extraGuides: [WORKFLOW_GUIDES.compress, WORKFLOW_GUIDES.extract, ...CONVERT_FORMAT_GUIDES],
    guide: WORKFLOW_GUIDES.convert,
    hero: {
      description: "ui.hero.convertDescription",
      drop: "ui.convert.drop",
      info: "ui.convert.local",
      tap: "ui.convert.tap",
      thesis: "ui.hero.convertThesis",
    },
    run: "ui.convert.run",
    runDownload: "ui.convert.runDownload",
    runIcon: Repeat,
    runId: "convert-run",
    running: "ui.convert.running",
  },
};

export { CONVERT_PAGES, type ConvertPage };
