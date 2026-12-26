/**
 * The workflow panel head is drawn over the first step's heading row, so its
 * labels can land on that step's title. Whether they do depends on the locale,
 * the workflow, the Detailed state, and the thread count together - too many
 * combinations for fixed breakpoints - so the head measures the room beside
 * the title and sheds labels one at a time until it fits: Reset's, then the
 * word after the thread count, then the view switch's other word, then its last.
 */

/** Gap kept between the title's last mark and the first heading control. */
const TITLE_CLEARANCE_PX = 8;
const MAX_FIT_LEVEL = 4;
const STEP_HEAD_SELECTOR = ".workflow-body .step > .step-head";

/** The first step on show. A form can keep its steps mounted while its sibling shows. */
const findStepHead = (panel: HTMLElement): HTMLElement | null =>
  [...panel.querySelectorAll<HTMLElement>(STEP_HEAD_SELECTOR)].find((head) => !head.closest("[hidden]")) ?? null;

/** Right edge of the first step's number, title text, and the info mark after it. */
const readTitleEnd = (panel: HTMLElement, head: HTMLElement): number | null => {
  const stepHead = findStepHead(panel);
  const title = stepHead?.querySelector<HTMLElement>(":scope > .step-title");
  if (!(stepHead && title)) return null;
  const headRect = head.getBoundingClientRect();
  // The title can be a block wider than its words; only the words can collide.
  const range = document.createRange();
  range.selectNodeContents(title);
  const marks = [range.getBoundingClientRect()];
  const next = title.nextElementSibling;
  if (next && !next.matches(".step-meta, .step-collapse, .step-head-action")) marks.push(next.getBoundingClientRect());
  let end: number | null = null;
  for (const rect of marks) {
    if (!rect.width || rect.bottom <= headRect.top || rect.top >= headRect.bottom) continue;
    end = Math.max(end ?? rect.right, rect.right);
  }
  return end;
};

/** Right edge of the last source tab, when the panel has tabs above its first step. */
const readTabsEnd = (panel: HTMLElement): number | null => {
  const tabs = [...panel.querySelectorAll<HTMLElement>(".save-editor-source-tabs .seg-btn")];
  return tabs.at(-1)?.getBoundingClientRect().right ?? null;
};

/**
 * Sheds labels one level at a time until the head clears what `readEnd`
 * measures. Reports whether it cleared.
 */
const shedLabelsUntilClear = (head: HTMLElement, readEnd: () => number | null): boolean => {
  let level = 0;
  head.dataset.fit = "0";
  let end = readEnd() ?? 0;
  while (level < MAX_FIT_LEVEL && head.getBoundingClientRect().left < end + TITLE_CLEARANCE_PX) {
    level += 1;
    head.dataset.fit = String(level);
    end = readEnd() ?? end;
  }
  return head.getBoundingClientRect().left >= end + TITLE_CLEARANCE_PX;
};

/**
 * Source tabs share the head's row. Labels shed first; when even the bare
 * controls would cover a tab, the head drops below the tabs, onto the first
 * step's title row, or just under the tabs when no step is mounted.
 */
const fitHeadToTabs = (panel: HTMLElement, head: HTMLElement) => {
  delete head.dataset.below;
  head.style.removeProperty("--head-below-shift");
  const body = panel.querySelector<HTMLElement>(".workflow-body");
  delete body?.dataset.headRoom;
  body?.style.removeProperty("--head-room");
  if (readTabsEnd(panel) === null || shedLabelsUntilClear(head, () => readTabsEnd(panel))) return;
  head.dataset.below = "";
  head.dataset.fit = "0";
  const tabs = panel.querySelector<HTMLElement>(".save-editor-source-tabs");
  const stepHead = findStepHead(panel);
  const below = stepHead?.getBoundingClientRect().top ?? tabs?.getBoundingClientRect().bottom;
  if (!(body && below !== undefined)) return;
  if (!stepHead) {
    // Find & browse mounts no step, so its content needs a row for the head.
    body.dataset.headRoom = "";
    body.style.setProperty("--head-room", `${Math.ceil(head.getBoundingClientRect().height + TITLE_CLEARANCE_PX)}px`);
  }
  const shift = below - body.getBoundingClientRect().top;
  head.style.setProperty("--head-below-shift", `${Math.max(0, Math.round(shift))}px`);
};

/** Step heads whose title this head has shortened, so a refit can restore them. */
const crowdedStepHeads = new WeakMap<HTMLElement, HTMLElement>();

/**
 * Sets `data-fit` on the head to the fewest shed labels that clear the title.
 * When even the bare controls do not fit, the title gives way instead: it is
 * shortened with an ellipsis rather than drawn under the controls. A hidden
 * panel has nothing to measure and keeps its last state.
 */
const fitPanelHead = (panel: HTMLElement, head: HTMLElement) => {
  if (!head.getBoundingClientRect().width) return;
  const crowded = crowdedStepHeads.get(head);
  if (crowded) {
    delete crowded.dataset.headCrowded;
    crowded.style.removeProperty("--panel-head-room");
    crowdedStepHeads.delete(head);
  }
  fitHeadToTabs(panel, head);
  if (readTitleEnd(panel, head) === null) return;
  if (shedLabelsUntilClear(head, () => readTitleEnd(panel, head))) return;
  const stepHead = findStepHead(panel);
  if (!stepHead) return;
  const room = stepHead.getBoundingClientRect().right - head.getBoundingClientRect().left + TITLE_CLEARANCE_PX;
  stepHead.style.setProperty("--panel-head-room", `${Math.ceil(room)}px`);
  stepHead.dataset.headCrowded = "";
  crowdedStepHeads.set(head, stepHead);
};

/**
 * Keeps the first step's header buttons (`.step-head-buttons`) out from under the head.
 * They stop short of it, or take their own row when the title row is full.
 */
const clearHeaderButtons = (panel: HTMLElement, head: HTMLElement) => {
  const stepHead = findStepHead(panel);
  const buttons = stepHead?.querySelector<HTMLElement>(":scope > .step-head-buttons");
  const headRect = head.getBoundingClientRect();
  if (!(stepHead && buttons && headRect.width)) return;
  stepHead.style.removeProperty("--panel-head-clear");
  delete stepHead.dataset.buttonsBelow;
  const reachesHead = () => {
    const rect = buttons.getBoundingClientRect();
    return rect.bottom > headRect.top && rect.top < headRect.bottom && rect.right > headRect.left - TITLE_CLEARANCE_PX;
  };
  if (!reachesHead()) return;
  stepHead.style.setProperty("--panel-head-clear", `${Math.ceil(headRect.width + TITLE_CLEARANCE_PX)}px`);
  if (buttons.getBoundingClientRect().top < headRect.bottom) return;
  stepHead.style.removeProperty("--panel-head-clear");
  stepHead.dataset.buttonsBelow = "";
};

/**
 * Refits whenever the panel, the head, or the mounted form changes size.
 * Without ResizeObserver the media-query floor in workbench.css stands alone.
 */
const observePanelHeadFit = (head: HTMLElement): (() => void) | undefined => {
  const panel = head.closest<HTMLElement>(".panel");
  if (!panel || typeof ResizeObserver === "undefined") return undefined;
  let frame = 0;
  const run = () => {
    frame = 0;
    fitPanelHead(panel, head);
    clearHeaderButtons(panel, head);
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(run);
  };
  const observer = new ResizeObserver(schedule);
  observer.observe(panel);
  observer.observe(head);
  const body = panel.querySelector(".workflow-body");
  if (body) observer.observe(body);
  // Web fonts swap in after first layout and change both rows' widths.
  void document.fonts?.ready.then(schedule);
  run();
  return () => {
    observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
  };
};

export { observePanelHeadFit };
