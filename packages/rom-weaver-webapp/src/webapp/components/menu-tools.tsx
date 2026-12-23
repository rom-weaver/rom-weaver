import { ChevronDown, Heart, Moon, Paintbrush, Settings, SunMedium } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { ACCENTS, useAccent } from "../accent.ts";
import type { Localizer } from "../../presentation/localization/index.ts";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import { runAppearanceTransition } from "../appearance-transition.ts";
import type { ThemePreference } from "../theme.ts";
import { useTheme } from "../theme.ts";
import { Github } from "./shell-common.tsx";
import { activateOnClick } from "./shell-nav.tsx";
import { guardExternalClick } from "./runtime-status.tsx";

/** Match system wears the button's auto look: the live sun or moon plus the badge. */
const ThemeAutoIcon = ({ localizer, theme }: { localizer: Localizer; theme: "dark" | "light" }) => (
  <span aria-hidden="true" className="theme-auto-icon">
    {theme === "dark" ? <Moon /> : <SunMedium />}
    <span className="theme-auto-badge" data-badge={localizer.message("ui.theme.autoBadge")} />
  </span>
);

const THEME_CHOICES: ReadonlyArray<{
  icon: (localizer: Localizer, theme: "dark" | "light") => ReactNode;
  label: MessageId;
  value: ThemePreference;
}> = [
  { icon: () => <SunMedium aria-hidden="true" />, label: "ui.theme.light", value: "light" },
  { icon: () => <Moon aria-hidden="true" />, label: "ui.theme.dark", value: "dark" },
  {
    icon: (localizer, theme) => <ThemeAutoIcon localizer={localizer} theme={theme} />,
    label: "ui.theme.matchSystem",
    value: "auto",
  },
];

/** Nav panels MUST enter the top layer so the scroll boxes cannot clip them. */
const useNavToolPopover = (
  open: boolean,
  navRow: boolean,
  buttonRef: RefObject<HTMLButtonElement | null>,
  panelRef: RefObject<HTMLDivElement | null>,
) => {
  useLayoutEffect(() => {
    const button = buttonRef.current;
    const panel = panelRef.current;
    if (!(open && navRow && button && panel)) return undefined;

    if (typeof panel.showPopover === "function") panel.showPopover();
    else panel.removeAttribute("popover");

    const position = () => {
      const trigger = button.getBoundingClientRect();
      const width = panel.offsetWidth;
      const height = panel.offsetHeight;
      const margin = 8;
      const gap = 4;
      const left = Math.max(margin, Math.min(trigger.left, window.innerWidth - width - margin));
      const below = trigger.bottom + gap;
      const above = trigger.top - height - gap;
      let top = below;
      if (below + height > window.innerHeight - margin) {
        top = above >= margin ? above : Math.max(margin, Math.min(below, window.innerHeight - height - margin));
      }
      const maxTop = Math.max(margin, window.innerHeight - height - margin);
      top = Math.max(margin, Math.min(top, maxTop));
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      if (typeof panel.hidePopover === "function" && panel.matches(":popover-open")) panel.hidePopover();
    };
  }, [open, navRow, buttonRef, panelRef]);
};

/**
 * Theme as a menu, not a cycle: three named choices, each showing which one is
 * on. A toggle could not say what "follow the system" was doing, and a second
 * click on a cycle was the control users read as broken.
 */
const ThemeTile = ({
  localizer,
  navRow = false,
  onToggle,
  open,
}: {
  localizer: Localizer;
  navRow?: boolean;
  onToggle: (button: HTMLButtonElement | null) => void;
  open: boolean;
}) => {
  const { preference, setPreference, theme } = useTheme();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  // Touch browsers can synthesize a click with detail=0, so capture the
  // pointer before the click and keep keyboard activation centered.
  const themePointerRef = useRef<{ x: number; y: number } | null>(null);
  useNavToolPopover(open, navRow, buttonRef, panelRef);
  const label = localizer.message("ui.tools.theme");
  const current = THEME_CHOICES.find((choice) => choice.value === preference);
  const currentName = localizer.message(current?.label ?? "ui.theme.matchSystem");
  return (
    <span className={navRow ? "tool-anchor nav-tool-anchor" : "tool-anchor"}>
      <button
        aria-expanded={open}
        aria-label={`${label}: ${currentName}`}
        className={navRow ? "tool theme-tool nav-row nav-tool" : "tool theme-tool"}
        onClick={() => onToggle(buttonRef.current)}
        ref={buttonRef}
        type="button"
      >
        {/* The badge is always rendered and html[data-theme-preference] shows
            it, so the prerendered shell is right before hydration. */}
        <span aria-hidden="true" className="theme-auto-icon">
          <Moon className="ico-moon" />
          <SunMedium className="ico-sun" />
          <span className="theme-auto-badge" data-badge={localizer.message("ui.theme.autoBadge")} />
        </span>
        {navRow ? (
          <span className="nav-row-label">{label}</span>
        ) : (
          <span aria-hidden="true" className="tip">
            {label}
          </span>
        )}
      </button>
      {open ? (
        <div
          className={navRow ? "tool-pop nav-tool-pop" : "tool-pop"}
          popover={navRow ? "manual" : undefined}
          ref={panelRef}
          role="menu"
        >
          <p className="tool-pop-head">{label}</p>
          {THEME_CHOICES.map((choice) => (
            <button
              aria-checked={choice.value === preference}
              className="tool-pop-item"
              data-theme-choice={choice.value}
              key={choice.value}
              onPointerCancel={() => {
                themePointerRef.current = null;
              }}
              onPointerDown={(event) => {
                themePointerRef.current = { x: event.clientX, y: event.clientY };
              }}
              onClick={(event) => {
                const pointer = themePointerRef.current;
                themePointerRef.current = null;
                runAppearanceTransition(
                  () => {
                    setPreference(choice.value);
                    onToggle(buttonRef.current);
                  },
                  "theme",
                  event.currentTarget,
                  pointer ?? (event.detail > 0 ? { x: event.clientX, y: event.clientY } : undefined),
                );
              }}
              onKeyDown={() => {
                themePointerRef.current = null;
              }}
              role="menuitemradio"
              type="button"
            >
              {choice.icon(localizer, theme)}
              {localizer.message(choice.label)}
              {choice.value === "auto" ? (
                <span className="tool-pop-note">
                  {localizer.message(theme === "dark" ? "ui.theme.dark" : "ui.theme.light")}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  );
};

/**
 * Accent quick picker: the button wears the live dye, and opening it drops the
 * six lots below it. Choosing one commits immediately - the picker exists
 * precisely to skip the settings panel's draft/Save round trip, and an accent
 * is self-evidently reversible. It stays open on pick so comparing two lots
 * does not cost a reopen.
 */
const AccentTile = ({
  localizer,
  name,
  navRow = false,
  onChange,
  onToggle,
  open,
}: {
  localizer: Localizer;
  /** Radio group name. Two pickers share the page, and one name would join them. */
  name: string;
  navRow?: boolean;
  onChange: (accent: string) => void;
  onToggle: (button: HTMLButtonElement | null) => void;
  open: boolean;
}) => {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const trayRef = useRef<HTMLDivElement | null>(null);
  useNavToolPopover(open, navRow, buttonRef, panelRef);
  const accent = useAccent();
  const label = localizer.message("ui.tools.accent");
  const currentLabel = ACCENTS.find((entry) => entry.value === accent)?.label ?? "";

  // Opening with the keyboard has to land somewhere; the current lot is the
  // only sensible anchor for the arrow keys that follow.
  useEffect(() => {
    if (!open) return;
    trayRef.current?.querySelector<HTMLInputElement>("input:checked")?.focus();
  }, [open]);

  return (
    <span className={navRow ? "tool-anchor nav-tool-anchor" : "tool-anchor"}>
      <button
        aria-expanded={open}
        aria-label={`${label}: ${currentLabel}`}
        className={navRow ? "tool accent-tool nav-row nav-tool" : "tool accent-tool"}
        onClick={() => onToggle(buttonRef.current)}
        ref={buttonRef}
        type="button"
      >
        <Paintbrush aria-hidden="true" />
        <span aria-hidden="true" className="accent-tool-dot" />
        {navRow ? (
          <span className="nav-row-label">{label}</span>
        ) : (
          <span aria-hidden="true" className="tip">
            {label}
          </span>
        )}
      </button>
      {open ? (
        <div
          className={navRow ? "tool-pop accent-pop nav-tool-pop" : "tool-pop accent-pop"}
          popover={navRow ? "manual" : undefined}
          ref={panelRef}
        >
          <p className="tool-pop-head">{`${label}: ${currentLabel}`}</p>
          <div aria-label={label} className="accent-tray" ref={trayRef} role="radiogroup">
            {ACCENTS.map((entry) => (
              <label className="accent-chip" key={entry.value} title={entry.label}>
                <input
                  aria-label={entry.label}
                  checked={entry.value === accent}
                  name={name}
                  onChange={() => {
                    runAppearanceTransition(() => onChange(entry.value), "accent");
                  }}
                  type="radio"
                  value={entry.value}
                />
                <span aria-hidden="true" className="accent-chip-dot" style={{ background: entry.swatch }} />
              </label>
            ))}
          </div>
        </div>
      ) : null}
    </span>
  );
};

/** Source and support: the project links shared by the desktop and phone chrome. */
const ProjectTiles = ({
  confirmExternalNavigation,
  githubHref,
  localizer,
  onOpenSupport,
  supportHref,
}: {
  confirmExternalNavigation?: (href: string) => Promise<boolean>;
  githubHref?: string;
  localizer: Localizer;
  onOpenSupport?: () => void;
  /** In-app support page, followed by modified clicks; a plain click opens the dialog. */
  supportHref?: string;
}) => {
  const githubLabel = localizer.message("ui.tools.github");
  const supportLabel = localizer.message("ui.footer.donate");
  return (
    <span className="nav-tool-anchor">
      {githubHref ? (
        <a
          aria-label={githubLabel}
          className="tool tool-project nav-row nav-tool"
          href={githubHref}
          onClick={(event) => guardExternalClick(event, githubHref, confirmExternalNavigation)}
          rel="noreferrer"
          target="_blank"
        >
          <Github aria-hidden="true" />
          <span className="nav-row-label">{localizer.message("ui.tools.githubShort")}</span>
        </a>
      ) : null}
      {supportHref ? (
        <a
          className="tool tool-project tool-support nav-row nav-tool"
          href={supportHref}
          onClick={(event) => {
            if (onOpenSupport) activateOnClick(event, onOpenSupport);
          }}
        >
          <Heart aria-hidden="true" />
          <span className="nav-row-label">{supportLabel}</span>
        </a>
      ) : null}
    </span>
  );
};

/** Desktop menu for the project links and appearance pickers, which each keep a named row. */
const MoreTile = ({
  children,
  localizer,
  onToggle,
  open,
}: {
  children: ReactNode;
  localizer: Localizer;
  onToggle: (button: HTMLButtonElement | null) => void;
  open: boolean;
}) => {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  return (
    <span className="tool-anchor">
      <button
        aria-controls="topbar-more"
        aria-expanded={open}
        className="tool tool-labelled more-tool"
        onClick={() => onToggle(buttonRef.current)}
        ref={buttonRef}
        type="button"
      >
        {localizer.message("ui.tools.more")}
        <ChevronDown aria-hidden="true" />
      </button>
      <div className="tool-pop" hidden={!open} id="topbar-more">
        {children}
      </div>
    </span>
  );
};

const SettingsTile = ({
  labelled = false,
  localizer,
  onOpenSettings,
}: {
  /** Shows the name beside the icon instead of in a tooltip. */
  labelled?: boolean;
  localizer: Localizer;
  onOpenSettings: () => void;
}) => {
  const label = localizer.message("ui.settings.title");
  if (labelled) {
    return (
      <button className="tool tool-labelled settings-tool" onClick={onOpenSettings} type="button">
        <Settings aria-hidden="true" />
        {label}
      </button>
    );
  }
  return (
    <button aria-label={label} className="tool settings-tool" onClick={onOpenSettings} type="button">
      <Settings aria-hidden="true" />
      <span aria-hidden="true" className="tip">
        {label}
      </span>
    </button>
  );
};

export { AccentTile, MoreTile, ProjectTiles, SettingsTile, THEME_CHOICES, ThemeTile };
