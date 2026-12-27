import type { MessageId } from "../../presentation/localization/catalog.ts";
import { resolveAssetUrl } from "../../public/react/asset-url.ts";
import type { WorkflowGuide } from "../../public/react/components/ds/unified-drop-zone.tsx";
import { useRomWeaverAssetBaseUrl, useUiLocalizer } from "../../public/react/settings-context.tsx";
import {
  APPLY_FORMAT_GUIDES,
  COMPRESS_ABOUT_GUIDES,
  CONVERT_FORMAT_GUIDES,
  EXTRACT_FORMAT_GUIDES,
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
  "apply-cheats": aboutCopy("applyCheats"),
  checksum: aboutCopy("checksum"),
  compress: aboutCopy("compress", { guides: COMPRESS_ABOUT_GUIDES }),
  convert: aboutCopy("convert", { guides: CONVERT_FORMAT_GUIDES }),
  "convert-save": aboutCopy("convertSave"),
  "create-rom-cheat-patch": aboutCopy("createCheats"),
  creator: aboutCopy("create"),
  extract: aboutCopy("extract", { guides: EXTRACT_FORMAT_GUIDES }),
  identify: aboutCopy("identify"),
  patcher: aboutCopy("apply", { guides: APPLY_FORMAT_GUIDES, questions: APPLY_QUESTIONS }),
  // Renaming a game folder changes the original files, so the overwrite answer does not hold here.
  playlist: aboutCopy("playlist", { questions: [UPLOAD_QUESTION] }),
  "ppf-undo": aboutCopy("ppfUndo"),
  "save-editor": aboutCopy("saveEditor"),
  test: aboutCopy("test"),
  trim: aboutCopy("trim"),
  weave: aboutCopy("weave"),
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
