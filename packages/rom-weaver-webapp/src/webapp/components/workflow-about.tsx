import type { MessageId } from "../../presentation/localization/catalog.ts";
import { resolveAssetUrl } from "../../public/react/asset-url.ts";
import type { WorkflowGuide } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { useRomWeaverAssetBaseUrl, useUiLocalizer } from "../../public/react/settings-context.tsx";
import {
  APPLY_FORMAT_GUIDES,
  CHECKSUM_EXTRA_GUIDES,
  COMPRESS_ABOUT_GUIDES,
  CONVERT_ABOUT_GUIDES,
  CREATE_EXTRA_GUIDES,
  EMULATOR_ABOUT_GUIDES,
  EXTRACT_FORMAT_GUIDES,
  IDENTIFY_EXTRA_GUIDES,
  SAVE_EDITOR_GUIDES,
  guideLink,
  localizeGuides,
} from "../../public/react/workflow-guides.ts";
import type { WORKFLOW_ENTRY_ROUTES } from "../workflow-seo.mjs";
import type { WebappView } from "../webapp-state-types.ts";

type AboutRouteKey = WebappView | keyof typeof WORKFLOW_ENTRY_ROUTES;

type AboutQuestion = { answer: MessageId; question: MessageId };

type AboutCopy = {
  body: readonly MessageId[];
  guides?: readonly WorkflowGuide[];
  questions: readonly AboutQuestion[];
  title: MessageId;
};

const UPLOAD_QUESTION: AboutQuestion = { answer: "ui.home.faqUploadAnswer", question: "ui.home.faqUploadQuestion" };
const DEFAULT_QUESTIONS: readonly AboutQuestion[] = [
  UPLOAD_QUESTION,
  { answer: "ui.home.faqOriginalAnswer", question: "ui.home.faqOriginalQuestion" },
];
const APPLY_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.about.mismatchAnswer", question: "ui.about.mismatchQuestion" },
  { answer: "ui.home.faqArchiveAnswer", question: "ui.home.faqArchiveQuestion" },
  ...DEFAULT_QUESTIONS,
];
const CONVERT_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.about.convertChainAnswer", question: "ui.about.convertChainQuestion" },
  { answer: "ui.about.convertSavesAnswer", question: "ui.about.convertSavesQuestion" },
  UPLOAD_QUESTION,
];
const COMPRESS_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.about.compressFormatsAnswer", question: "ui.about.compressFormatsQuestion" },
  { answer: "ui.about.compressUnpackAnswer", question: "ui.about.compressUnpackQuestion" },
  UPLOAD_QUESTION,
];
const EXTRACT_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.about.extractArchivesAnswer", question: "ui.about.extractArchivesQuestion" },
  { answer: "ui.about.extractDiscAnswer", question: "ui.about.extractDiscQuestion" },
  UPLOAD_QUESTION,
];
const SAVE_EDITOR_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.about.saveEditorGamesAnswer", question: "ui.about.saveEditorGamesQuestion" },
  { answer: "ui.about.saveEditorStatesAnswer", question: "ui.about.saveEditorStatesQuestion" },
  UPLOAD_QUESTION,
];
const TEST_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.about.testSystemsAnswer", question: "ui.about.testSystemsQuestion" },
  { answer: "ui.about.testChecksumAnswer", question: "ui.about.testChecksumQuestion" },
  UPLOAD_QUESTION,
];
const IDENTIFY_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.about.identifyLookupAnswer", question: "ui.about.identifyLookupQuestion" },
  { answer: "ui.about.identifyEditAnswer", question: "ui.about.identifyEditQuestion" },
  UPLOAD_QUESTION,
];
const CHECKSUM_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.about.checksumAlgorithmsAnswer", question: "ui.about.checksumAlgorithmsQuestion" },
  { answer: "ui.about.checksumArchiveAnswer", question: "ui.about.checksumArchiveQuestion" },
  UPLOAD_QUESTION,
];
const CREATOR_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.home.faqCreateAnswer", question: "ui.home.faqCreateQuestion" },
  { answer: "ui.about.createCheatsAnswer", question: "ui.about.createCheatsQuestion" },
  UPLOAD_QUESTION,
];
const TRIM_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.about.trimSystemsAnswer", question: "ui.about.trimSystemsQuestion" },
  { answer: "ui.about.trimRestoreAnswer", question: "ui.about.trimRestoreQuestion" },
  UPLOAD_QUESTION,
];
const CONVERT_SAVE_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.about.convertSaveFormatsAnswer", question: "ui.about.convertSaveFormatsQuestion" },
  { answer: "ui.about.convertSaveEditAnswer", question: "ui.about.convertSaveEditQuestion" },
  UPLOAD_QUESTION,
];
const APPLY_CHEATS_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.about.applyCheatsEngineAnswer", question: "ui.about.applyCheatsEngineQuestion" },
  { answer: "ui.about.applyCheatsManualAnswer", question: "ui.about.applyCheatsManualQuestion" },
  UPLOAD_QUESTION,
];
const CREATE_CHEATS_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.about.createCheatsCombineAnswer", question: "ui.about.createCheatsCombineQuestion" },
  { answer: "ui.about.createCheatsShareAnswer", question: "ui.about.createCheatsShareQuestion" },
  UPLOAD_QUESTION,
];
const WEAVE_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.about.weaveRomAnswer", question: "ui.about.weaveRomQuestion" },
  { answer: "ui.about.weaveChecksAnswer", question: "ui.about.weaveChecksQuestion" },
  UPLOAD_QUESTION,
];
const PPF_UNDO_QUESTIONS: readonly AboutQuestion[] = [
  { answer: "ui.about.ppfUndoDataAnswer", question: "ui.about.ppfUndoDataQuestion" },
  { answer: "ui.about.ppfUndoVerifyAnswer", question: "ui.about.ppfUndoVerifyQuestion" },
  UPLOAD_QUESTION,
];
const TRIM_ABOUT_GUIDES: readonly WorkflowGuide[] = [
  { path: "docs/compression-formats", label: "ui.hero.compressionFormatsGuide" },
];

/** Reads `ui.about.<key>Title` and `ui.about.<key>Body1` through `Body3`. */
const aboutCopy = (
  key: string,
  { guides, questions = DEFAULT_QUESTIONS }: Partial<Pick<AboutCopy, "guides" | "questions">> = {},
): AboutCopy => ({
  body: [`ui.about.${key}Body1`, `ui.about.${key}Body2`, `ui.about.${key}Body3`],
  ...(guides ? { guides } : {}),
  questions,
  title: `ui.about.${key}Title`,
});

/**
 * Each indexed tool page's own introduction, keyed by view or by the entry
 * route it opened on, so tool pages that share a view's chrome still differ.
 */
const WORKFLOW_ABOUT: Partial<Record<AboutRouteKey, AboutCopy>> = {
  "apply-cheats": aboutCopy("applyCheats", { questions: APPLY_CHEATS_QUESTIONS }),
  checksum: aboutCopy("checksum", { guides: CHECKSUM_EXTRA_GUIDES, questions: CHECKSUM_QUESTIONS }),
  compress: aboutCopy("compress", { guides: COMPRESS_ABOUT_GUIDES, questions: COMPRESS_QUESTIONS }),
  convert: aboutCopy("convert", { guides: CONVERT_ABOUT_GUIDES, questions: CONVERT_QUESTIONS }),
  "convert-save": aboutCopy("convertSave", { questions: CONVERT_SAVE_QUESTIONS }),
  "create-rom-cheat-patch": aboutCopy("createCheats", { questions: CREATE_CHEATS_QUESTIONS }),
  creator: aboutCopy("create", { guides: CREATE_EXTRA_GUIDES, questions: CREATOR_QUESTIONS }),
  extract: aboutCopy("extract", { guides: EXTRACT_FORMAT_GUIDES, questions: EXTRACT_QUESTIONS }),
  identify: aboutCopy("identify", { guides: IDENTIFY_EXTRA_GUIDES, questions: IDENTIFY_QUESTIONS }),
  patcher: aboutCopy("apply", { guides: APPLY_FORMAT_GUIDES, questions: APPLY_QUESTIONS }),
  // Renaming a game folder changes the original files, so the overwrite answer does not hold here.
  playlist: aboutCopy("playlist", { questions: [UPLOAD_QUESTION] }),
  "ppf-undo": aboutCopy("ppfUndo", { questions: PPF_UNDO_QUESTIONS }),
  "save-editor": aboutCopy("saveEditor", { guides: SAVE_EDITOR_GUIDES, questions: SAVE_EDITOR_QUESTIONS }),
  test: aboutCopy("test", { guides: EMULATOR_ABOUT_GUIDES, questions: TEST_QUESTIONS }),
  trim: aboutCopy("trim", { guides: TRIM_ABOUT_GUIDES, questions: TRIM_QUESTIONS }),
  weave: aboutCopy("weave", { questions: WEAVE_QUESTIONS }),
};

const WorkflowAbout = ({ routeKey }: { routeKey: AboutRouteKey }) => {
  const localizer = useUiLocalizer();
  const assetBaseUrl = useRomWeaverAssetBaseUrl();
  const copy = WORKFLOW_ABOUT[routeKey];
  if (!copy) return null;
  const formats = guideLink("docs/supported-formats", localizer.message("ui.about.supportedFormats"), localizer);
  return (
    <section className="workflow-about">
      <div>
        <h2>{localizer.message(copy.title)}</h2>
        {copy.body.map((id) => (
          <p key={id}>{localizer.message(id)}</p>
        ))}
        {copy.guides?.length ? (
          <ul className="workflow-about-guides">
            {localizeGuides(copy.guides, localizer.locale).map((guide) => {
              const { hrefLang, text } = guideLink(guide.path, localizer.message(guide.label), localizer);
              return (
                <li key={guide.label}>
                  <a href={resolveAssetUrl(assetBaseUrl, guide.path)} hrefLang={hrefLang}>
                    {text}
                  </a>
                </li>
              );
            })}
          </ul>
        ) : null}
        <p>
          <a href={resolveAssetUrl(assetBaseUrl, "docs/supported-formats")} hrefLang={formats.hrefLang}>
            {formats.text}
          </a>
        </p>
      </div>
      <dl>
        {copy.questions.map(({ answer, question }) => (
          <div key={question}>
            <dt>{localizer.message(question)}</dt>
            <dd>{localizer.message(answer)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
};

export { WorkflowAbout };
