import { type ReactNode, useState } from "react";
import { createLogger } from "../../lib/logging.ts";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import { Modal } from "../../public/react/components/ds/modal.tsx";
import { SelectionCheckList, SelectionTree } from "../../public/react/components/ds/selection.tsx";
import {
  type ConversionDestination,
  countDropEntries,
  type DropCounts,
  type DropEntry,
  isUsableDropFile,
  planDropDestinations,
  planDropRedirect,
} from "../../public/react/drop-destination.ts";
import { planRomChoices } from "../../public/react/drop-choices.ts";
import { isPlayableFileName } from "../../public/react/remote-search.ts";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import type { WebappView } from "../webapp-state-types.ts";

/**
 * Asks where a drop goes and, when that page cannot use every file, which files
 * to bring, in one dialog built from the candidate picker's own pieces: a
 * SelectionTree when only the page is in question, otherwise the page as a
 * segmented choice above a SelectionCheckList that pre-checks what it uses.
 */

const logger = createLogger("drop-route-dialog");

type DropRouteRequest = {
  chooseDestination?: boolean;
  /** Set when the files are one disc that converts, such as a cue sheet with its tracks. */
  conversion?: ConversionDestination;
  /** Listed names for `files`, index for index; without them each file is judged by name. */
  entries?: DropEntry[];
  files: File[];
  /** The view the files were dropped on; workflows can offer a redirect. */
  from: WebappView;
  /** Distinguishes requests so each one opens on its first step. */
  id: number;
  /** `files` stands for one file still on the visitor's server, so only its name is known. */
  serverFile?: boolean;
  /** `from` can use none of the files, so its page is the last choice rather than one of the jobs. */
  wrongPage?: boolean;
};

/** `label` names the row; `page` names the destination on the file step that may follow. */
type RouteOption = { label: string; note: string; page: string; view: WebappView };
type RouteQuestion = { options: RouteOption[]; subtitle: string; title: string };

type DropRouteDialogProps = {
  /** The workflow's navigation icon, shown beside its choice. */
  iconFor?: (view: WebappView) => ReactNode;
  /** The nav label of a workflow that has no route-specific name here. */
  labelFor: (view: WebappView, localizer: Localizer) => string;
  onCancel: () => void;
  onDeliver: (view: WebappView, files: File[]) => void;
  request: DropRouteRequest;
};

type Localizer = ReturnType<typeof useUiLocalizer>;

/** Builders bound to the active language and the request's origin page. */
type QuestionBuilders = {
  ask: (title: MessageId, subtitle: string, options: RouteOption[]) => RouteQuestion;
  message: (...args: Parameters<Localizer["message"]>) => string;
  option: (view: WebappView, note: MessageId, label?: string) => RouteOption;
  page: (view: WebappView) => string;
  stay: (note: MessageId) => RouteOption;
};

const PAGE_NAMES: Partial<Record<WebappView, MessageId>> = {
  creator: "ui.drop.routeCreate",
  patcher: "ui.home.applyPatchCta",
  test: "ui.drop.routeTest",
  weave: "ui.find.weavesApplyPatch",
};

// One ROM: every job that works for it, each naming what the file ends up as.
const askAboutRom = (names: string[], conversion: ConversionDestination | undefined, build: QuestionBuilders) => {
  const isDisc = !!conversion;
  return build.ask(
    isDisc ? "ui.drop.routeDiscTitle" : "ui.drop.routeRomTitle",
    build.message("ui.drop.routeRomBody"),
    planRomChoices(names, isDisc).map(({ label, note, view }) => build.option(view, note, build.message(label))),
  );
};

const askDestination = (
  counts: DropCounts,
  names: string[],
  conversion: ConversionDestination | undefined,
  build: QuestionBuilders,
): RouteQuestion => {
  const { ask, message, option, page } = build;
  const plan = planDropDestinations(counts);
  if (counts.weaves > 0) {
    return ask("ui.drop.routeWeaveTitle", message("ui.drop.routeWeaveBody"), [
      option("patcher", "ui.drop.noteApplyWeave"),
      option("test", "ui.drop.notePlayWeave"),
      option("weave", "ui.drop.noteEditWeave"),
    ]);
  }
  if (plan.mixed) {
    return ask("ui.drop.routeMixedTitle", message("ui.drop.routeMixedBody"), [
      option("creator", "ui.drop.noteCreateMixed"),
      option("patcher", "ui.drop.noteApplyMixed"),
    ]);
  }
  if (plan.destinations.includes("save-editor")) {
    return ask("ui.drop.routeSaveTitle", message("ui.drop.routeSaveBody"), [
      option("save-editor", "ui.drop.noteEditSave", message("ui.drop.choiceEditSave")),
      option("convert", "ui.drop.noteConvertSave", message("ui.drop.choiceConvertSave")),
      option("test", "ui.drop.notePlaySave", message("ui.drop.choicePlaySave")),
    ]);
  }
  if (plan.destinations.includes("playlist")) {
    return ask("ui.drop.routeDiscsTitle", message("ui.drop.routeDiscsBody"), [
      option("playlist", "ui.drop.notePlaylist", message("ui.drop.choicePlaylist")),
      option("creator", "ui.drop.noteCreateRoms", message("ui.drop.choiceCreate")),
    ]);
  }
  if (plan.destinations.length > 1) return askAboutRom(names, conversion, build);
  const [only = "patcher"] = plan.destinations;
  return {
    options: [{ label: page(only), note: "", page: page(only), view: only }],
    subtitle: message("ui.drop.chooseFilesHint", { page: page(only) }),
    title: page(only),
  };
};

const askRedirect = (from: WebappView, counts: DropCounts, build: QuestionBuilders): RouteQuestion => {
  const { ask, message, option, page, stay } = build;
  const redirect = planDropRedirect(from, counts);
  const keepsRoms = counts.roms + counts.unknown > 0;
  if (redirect?.reason === "applyBeforeTest") {
    return ask("ui.drop.applyBeforeTestTitle", message("ui.drop.applyBeforeTestBody"), [
      option("patcher", "ui.drop.noteApplyFirst"),
      ...(keepsRoms ? [stay("ui.drop.noteTestUnpatched")] : []),
    ]);
  }
  if (redirect?.reason === "romsMakePatch") {
    return ask("ui.drop.romsMakePatchTitle", message("ui.drop.romsMakePatchBody"), [
      option("creator", "ui.drop.noteCreateRoms"),
      stay("ui.drop.noteStayApply"),
    ]);
  }
  return ask("ui.drop.patchesNeedApplyTitle", message("ui.drop.patchesNeedApplyBody", { page: page(from) }), [
    option("patcher", "ui.drop.noteApplyFiles"),
    ...(keepsRoms ? [stay("ui.drop.noteStayRomOnly")] : []),
  ]);
};

/** Notes for a workflow offered alone, which the landing page opens without asking. */
const ONLY_NOTES: Partial<Record<WebappView, MessageId>> = {
  creator: "ui.drop.noteCreateRoms",
  patcher: "ui.drop.noteApplyFiles",
  test: "ui.drop.noteTestRom",
};

// The landing page's question, asked on a page that can use none of the files.
const askFromWrongPage = (
  question: RouteQuestion,
  from: WebappView,
  subtitle: string,
  build: QuestionBuilders,
): RouteQuestion => {
  const jobs = question.options.filter((choice) => choice.view !== from);
  const [only] = jobs;
  const onlyNote = jobs.length === 1 && only && !only.note ? ONLY_NOTES[only.view] : undefined;
  const options = only && onlyNote ? [build.option(only.view, onlyNote, only.label)] : jobs;
  return {
    options: [...options, build.stay("ui.drop.noteStayAnyway")],
    subtitle,
    title: onlyNote ? build.message("ui.drop.routeMixedTitle") : question.title,
  };
};

/**
 * The question for a server file, which names it: a lone patch can also start a weave, and a file the player can
 * start offers that first.
 */
const askAboutServerFile = (
  question: RouteQuestion,
  { counts: { patches, weaves }, name }: { counts: DropCounts; name: string },
  build: QuestionBuilders,
): RouteQuestion => {
  if (patches && !weaves) {
    return build.ask("ui.drop.routePatchTitle", name, [
      build.option("patcher", "ui.drop.notePatchApply"),
      build.option("weave", "ui.drop.notePatchWeave"),
    ]);
  }
  const plays = weaves > 0 || isPlayableFileName(name);
  const play = question.options.filter((choice) => choice.view === "test" && plays);
  const rest = question.options.filter((choice) => choice.view !== "test");
  return { ...question, options: [...play, ...rest], subtitle: name };
};

const DropRouteDialog = ({ iconFor, labelFor, onCancel, onDeliver, request }: DropRouteDialogProps) => {
  const localizer = useUiLocalizer();
  const page = (view: WebappView) => {
    const id = PAGE_NAMES[view];
    return id ? localizer.message(id) : labelFor(view, localizer);
  };
  const option = (view: WebappView, note: MessageId, label = page(view)): RouteOption => ({
    label,
    note: localizer.message(note),
    page: page(view),
    view,
  });
  const build: QuestionBuilders = {
    ask: (title, subtitle, options) => ({ options, subtitle, title: localizer.message(title) }),
    message: (...args) => localizer.message(...args),
    option,
    page,
    stay: (note) => option(request.from, note, localizer.message("ui.drop.stayOn", { page: page(request.from) })),
  };

  const entries: DropEntry[] = request.entries ?? request.files.map((file) => ({ name: file.name }));
  const counts = countDropEntries(entries);
  const usable = (view: WebappView, index: number) =>
    (request.wrongPage && view === request.from) ||
    // Playing a weave sends all of its files through Apply first.
    (view === "test" && counts.weaves > 0) ||
    isUsableDropFile(view, entries[index]?.name ?? "", entries[index]?.archiveBucket);

  const asksDestination = request.chooseDestination || request.from === "home";
  const question = ((): RouteQuestion => {
    if (!asksDestination) return askRedirect(request.from, counts, build);
    const question = askDestination(
      counts,
      entries.map((entry) => entry.name),
      request.conversion,
      build,
    );
    if (request.serverFile) return askAboutServerFile(question, { counts, name: entries[0]?.name ?? "" }, build);
    if (!request.wrongPage) return question;
    const subtitle = localizer.messageCount("ui.drop.wrongPageBody", entries.length);
    return askFromWrongPage(question, request.from, subtitle, build);
  })();

  const [picked, setPicked] = useState<RouteOption | undefined>(question.options[0]);
  const fitsEvery = (choice: RouteOption) => request.files.every((_file, index) => usable(choice.view, index));

  // When every page can use every file, the only question is where to go.
  if (question.options.every(fitsEvery)) {
    return (
      <Modal
        onClose={onCancel}
        open
        subtitle={question.subtitle}
        title={question.title}
        variant="select-modal route-modal"
      >
        <SelectionTree
          items={question.options.map((choice) => ({
            icon: iconFor?.(choice.view),
            id: choice.view,
            name: choice.label,
            note: choice.note,
            selectable: true,
          }))}
          onSelect={(id) => {
            logger.debug("drop routed with every file", { count: request.files.length, view: id });
            onDeliver(id as WebappView, request.files);
          }}
        />
      </Modal>
    );
  }
  if (!picked) return null;
  // Otherwise the page and its files are one choice: switching page re-checks the files it uses
  // (the checklist re-seeds when its defaults change), and any file can still be brought along.
  return (
    <Modal onClose={onCancel} open subtitle={question.subtitle} title={question.title} variant="select-modal">
      {question.options.length > 1 ? (
        <fieldset className="seg seg-fit">
          <legend className="sr-only">{question.title}</legend>
          {question.options.map((choice) => (
            <button
              aria-pressed={choice.view === picked.view}
              className="seg-btn"
              key={choice.view}
              onClick={() => setPicked(choice)}
              type="button"
            >
              {choice.label}
            </button>
          ))}
        </fieldset>
      ) : null}
      {picked.note ? <p className="pdesc">{picked.note}</p> : null}
      <SelectionCheckList
        items={request.files.map((file, index) => {
          const fits = usable(picked.view, index);
          return {
            defaultSelected: fits || undefined,
            id: String(index),
            name: file.name,
            note: fits ? undefined : localizer.message("ui.drop.notUsedHere", { page: picked.page }),
            selectable: true,
          };
        })}
        onCancel={onCancel}
        onSubmit={(ids) => {
          const files = ids.map((id) => request.files[Number(id)]).filter((file): file is File => !!file);
          logger.debug("drop routed with chosen files", {
            chosen: files.length,
            dropped: request.files.length,
            view: picked.view,
          });
          onDeliver(picked.view, files);
        }}
        submitLabel={(count) => localizer.messageCount("ui.drop.openFiles", count, { page: picked.page })}
      />
    </Modal>
  );
};

export { DropRouteDialog, type DropRouteRequest };
