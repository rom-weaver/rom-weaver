import type { MessageId } from "../presentation/localization/catalog.ts";
import type { ConversionDestination } from "../public/react/drop-destination.ts";

/** A conversion guide's picker: which tool receives the file, and which files the picker offers. */
type GuideConversion = {
  accept: string;
  multiple: boolean;
  destination: ConversionDestination;
  labelId: MessageId;
};

const EXTRACT_DISC_GUIDE: GuideConversion = {
  accept: ".chd,.rvz",
  multiple: false,
  destination: "extract",
  labelId: "ui.docs.chooseCompressedDisc",
};

/** Keyed by docs slug, like `RELATED_LINKS`. */
const GUIDE_CONVERSIONS: Record<string, GuideConversion> = {
  "docs/convert-rvz-to-iso": EXTRACT_DISC_GUIDE,
  "docs/convert-to-chd": {
    accept: ".iso,.cue,.bin",
    multiple: true,
    destination: "compress",
    labelId: "ui.docs.chooseDiscImage",
  },
  "docs/extract-chd": EXTRACT_DISC_GUIDE,
};

export { GUIDE_CONVERSIONS };
