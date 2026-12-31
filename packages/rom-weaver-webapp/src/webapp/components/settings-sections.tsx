import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Localizer } from "../../presentation/localization/index.ts";
import { prefersReducedMotion } from "../../public/react/components/ds/flat-transition.ts";

type SettingsSection = { id: string; title: string };

const HAND_SCROLL_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** Slack below the pane's top edge within which a group already counts as the one being read. */
const CURRENT_SLACK_PX = 32;

const sectionGroups = (body: HTMLElement) =>
  [...body.querySelectorAll<HTMLElement>(".settings-panel > .setgroup[id]")].filter((group) =>
    group.querySelector(":scope > .gtitle"),
  );

const readSections = (body: HTMLElement): SettingsSection[] =>
  sectionGroups(body).map((group) => ({
    id: group.id,
    title: group.querySelector(":scope > .gtitle")?.textContent ?? "",
  }));

const readCurrent = (body: HTMLElement, selected: string | null): string => {
  const groups = sectionGroups(body);
  const top = body.getBoundingClientRect().top + CURRENT_SLACK_PX;
  // The last groups can be too short to reach the top, so the end of the panel means the last one,
  // or the selected one while it is still in view.
  if (body.scrollTop > 0 && body.scrollTop + body.clientHeight >= body.scrollHeight - 1) {
    const chosen = groups.find((group) => group.id === selected);
    const isInView = chosen && chosen.getBoundingClientRect().top >= body.getBoundingClientRect().top;
    return (isInView ? chosen : groups.at(-1))?.id ?? "";
  }
  return groups.findLast((group) => group.getBoundingClientRect().top <= top)?.id ?? groups[0]?.id ?? "";
};

const sameSections = (left: readonly SettingsSection[], right: readonly SettingsSection[]) =>
  left.length === right.length &&
  left.every((section, index) => section.id === right[index]?.id && section.title === right[index]?.title);

/**
 * The groups on the settings panel and the one being read. Read from the page:
 * the panel loads late, Advanced adds groups, and some groups arrive with their data.
 */
const useSettingsSections = (bodyRef: RefObject<HTMLElement | null>, active: boolean) => {
  const [sections, setSections] = useState<SettingsSection[]>([]);
  const [current, setCurrent] = useState("");
  const selectedRef = useRef<string | null>(null);
  useEffect(() => {
    const body = bodyRef.current;
    if (!(active && body)) {
      setSections([]);
      return undefined;
    }
    const updateCurrent = () => setCurrent(readCurrent(body, selectedRef.current));
    // Scrolling by hand ends the selection.
    const forget = () => {
      selectedRef.current = null;
    };
    const update = () => {
      const next = readSections(body);
      setSections((previous) => (sameSections(previous, next) ? previous : next));
      updateCurrent();
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(body, { characterData: true, childList: true, subtree: true });
    // The console opens after this runs, so the panel has no size to measure until then.
    const size = typeof ResizeObserver === "function" ? new ResizeObserver(updateCurrent) : undefined;
    size?.observe(body);
    body.addEventListener("scroll", updateCurrent, { passive: true });
    for (const type of HAND_SCROLL_EVENTS) body.addEventListener(type, forget, { passive: true });
    return () => {
      observer.disconnect();
      size?.disconnect();
      body.removeEventListener("scroll", updateCurrent);
      for (const type of HAND_SCROLL_EVENTS) body.removeEventListener(type, forget);
      forget();
    };
  }, [active, bodyRef]);
  const select = useCallback((id: string) => {
    selectedRef.current = id;
    // Already at the end, selecting a group there scrolls nothing.
    setCurrent(id);
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  }, []);
  return { current, sections, select };
};

/** Links to the settings groups: beside them on a computer, along the top on a phone. */
const SettingsSectionList = ({
  className,
  current,
  localizer,
  sections,
  select,
}: {
  className: string;
  current: string;
  localizer: Localizer;
  sections: readonly SettingsSection[];
  select: (id: string) => void;
}) => {
  const listRef = useRef<HTMLUListElement | null>(null);
  // Along the top of a phone the list scrolls sideways, so the current link has to follow.
  useEffect(() => {
    const list = listRef.current;
    const link = list?.querySelector<HTMLElement>(`[data-section="${current}"]`);
    if (list && link) list.scrollLeft = link.offsetLeft - (list.clientWidth - link.offsetWidth) / 2;
  }, [current]);
  if (sections.length < 2) return null;
  return (
    <ul aria-label={localizer.message("ui.settings.sections")} className={className} ref={listRef}>
      {sections.map((section) => (
        <li key={section.id}>
          <button
            aria-current={section.id === current ? "true" : undefined}
            className="settings-section-link"
            data-section={section.id}
            onClick={() => select(section.id)}
            type="button"
          >
            {section.title}
          </button>
        </li>
      ))}
    </ul>
  );
};

export { SettingsSectionList, useSettingsSections };
