import { TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import type { WrongRomAllowance, WrongRomRecovery } from "./apply-wrong-rom.ts";
import { resolveAssetUrl } from "./asset-url.ts";
import { useRomWeaverAssetBaseUrl, useUiLocalizer } from "./settings-context.tsx";
import { guideLink } from "./workflow-guides.ts";

const FIX_CHECKSUM_GUIDE = "docs/fix-checksum-errors";

type Phase = "idle" | "confirming" | "accepted";

const getRecoveryNote = (phase: Phase, recovery: WrongRomRecovery): MessageId | undefined => {
  if (phase === "confirming") return "ui.wrongRom.anywayRisk";
  return phase === "accepted" || recovery.usedInLastRun ? "ui.wrongRom.anywayOn" : undefined;
};

const RecoveryNote = ({ phase, recovery }: { phase: Phase; recovery: WrongRomRecovery }) => {
  const localizer = useUiLocalizer();
  const note = getRecoveryNote(phase, recovery);
  const messages: MessageId[] = note ? [note] : [];
  if (note && recovery.includesDamagedPatch) messages.push("ui.apply.validation.damagedPatchWarning");
  return (
    <p aria-live="polite" className="pfault-risk" hidden={!note} id="rom-weaver-patch-anyway-risk">
      {messages.map((message) => localizer.message(message)).join(" ")}
    </p>
  );
};

/** The two-step choice to patch anyway. Focus moves to the button that replaces the pressed one. */
const usePatchAnywayChoice = (recovery: WrongRomRecovery) => {
  const [confirming, setConfirming] = useState(false);
  const [always, setAlways] = useState(false);
  const phase: Phase = recovery.accepted ? "accepted" : confirming ? "confirming" : "idle";
  const focusAfterChangeRef = useRef(false);
  const anywayRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!focusAfterChangeRef.current) return;
    focusAfterChangeRef.current = false;
    (phase === "idle" ? anywayRef : backRef).current?.focus();
  }, [phase]);

  const open = () => {
    focusAfterChangeRef.current = true;
    setAlways(false);
    setConfirming(true);
  };
  const goBack = () => {
    focusAfterChangeRef.current = true;
    setConfirming(false);
    if (recovery.accepted) recovery.onAcceptedChange(false);
  };
  const confirm = () => {
    focusAfterChangeRef.current = true;
    setConfirming(false);
    if (always && recovery.onAlwaysPatchAnyway) recovery.onAlwaysPatchAnyway();
    else recovery.onAcceptedChange(true);
  };
  return { always, anywayRef, backRef, confirm, goBack, open, phase, setAlways };
};

/** "Choose another ROM" first, and a two-step way past the check for a person who means it. */
const WrongRomActions = ({ recovery }: { recovery: WrongRomRecovery }) => {
  const localizer = useUiLocalizer();
  const assetBaseUrl = useRomWeaverAssetBaseUrl();
  const { always, anywayRef, backRef, confirm, goBack, open, phase, setAlways } = usePatchAnywayChoice(recovery);
  const help = guideLink(FIX_CHECKSUM_GUIDE, localizer.message("ui.wrongRom.help"), localizer);
  return (
    <>
      <RecoveryNote phase={phase} recovery={recovery} />
      {phase === "confirming" && recovery.onAlwaysPatchAnyway ? (
        <label className="checkrow">
          <input
            checked={always}
            disabled={recovery.disabled}
            id="rom-weaver-checkbox-always-patch-anyway"
            onChange={(event) => setAlways(event.currentTarget.checked)}
            type="checkbox"
          />
          <span>{localizer.message("ui.wrongRom.always")}</span>
        </label>
      ) : null}
      <div className="pfault-actions">
        {phase === "confirming" ? null : (
          <button
            className="btn primary"
            disabled={recovery.disabled}
            id="rom-weaver-button-choose-another-rom"
            onClick={recovery.onChooseRom}
            type="button"
          >
            {localizer.message("ui.wrongRom.choose")}
          </button>
        )}
        {phase === "idle" && recovery.available ? (
          <button
            className="btn ghost"
            disabled={recovery.disabled}
            id="rom-weaver-button-patch-anyway"
            onClick={open}
            ref={anywayRef}
            type="button"
          >
            {localizer.message("ui.wrongRom.anyway")}
          </button>
        ) : null}
        {phase === "idle" ? null : (
          <button
            aria-describedby="rom-weaver-patch-anyway-risk"
            className="btn"
            disabled={recovery.disabled}
            id="rom-weaver-button-patch-anyway-back"
            onClick={goBack}
            ref={backRef}
            type="button"
          >
            {localizer.message(phase === "accepted" ? "ui.wrongRom.undo" : "ui.wrongRom.goBack")}
          </button>
        )}
        {phase === "confirming" ? (
          <button
            aria-describedby="rom-weaver-patch-anyway-risk"
            className="btn danger"
            disabled={recovery.disabled}
            id="rom-weaver-button-patch-anyway-confirm"
            onClick={confirm}
            type="button"
          >
            {localizer.message("ui.wrongRom.anyway")}
          </button>
        ) : null}
      </div>
      <a
        className="pfault-help"
        href={resolveAssetUrl(assetBaseUrl, FIX_CHECKSUM_GUIDE)}
        hrefLang={help.hrefLang}
        rel="noreferrer"
        target="_blank"
      >
        {help.text}
      </a>
    </>
  );
};

/** Saved settings already allow the mismatch. One line says why the patch still runs. */
const AllowedBySettingWell = ({
  focusOnMount,
  includesDamagedPatch,
}: {
  focusOnMount: boolean;
  includesDamagedPatch: boolean;
}) => {
  const localizer = useUiLocalizer();
  const wellRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusOnMount) wellRef.current?.focus();
  }, [focusOnMount]);
  return (
    <div className="pverdict pfault is-allowed is-brief" ref={wellRef} tabIndex={-1}>
      <div className="pfault-title">
        <TriangleAlert aria-hidden="true" />
        <span>{localizer.message("ui.wrongRom.allowedBySetting")}</span>
      </div>
      {includesDamagedPatch ? (
        <p className="pfault-risk">{localizer.message("ui.apply.validation.damagedPatchWarning")}</p>
      ) : null}
    </div>
  );
};

/** The patch was made for another ROM: which one it needs, which one it got, and the way on. */
export const WrongRomWell = ({
  added,
  allowance,
  detail,
  needs,
  recovery,
}: {
  added: string;
  /** Set when the patch runs despite the mismatch. The card then warns instead of reporting a fault. */
  allowance?: WrongRomAllowance;
  /** The engine's own message, shown when the patch does not say which ROM it needs. */
  detail: string;
  needs: string;
  /** Left out on every wrong-ROM card after the first. */
  recovery?: WrongRomRecovery;
}) => {
  const localizer = useUiLocalizer();
  // The pressed button leaves with the full card, so the short one takes the focus.
  const [choseAlways, setChoseAlways] = useState(false);
  if (allowance === "setting") {
    return (
      <AllowedBySettingWell focusOnMount={choseAlways} includesDamagedPatch={recovery?.includesDamagedPatch === true} />
    );
  }
  const onAlwaysPatchAnyway = recovery?.onAlwaysPatchAnyway;
  const chooseAlways = () => {
    setChoseAlways(true);
    onAlwaysPatchAnyway?.();
  };
  return (
    <div className={allowance ? "pverdict pfault is-allowed" : "pverdict pfault"}>
      <div className="pfault-title">
        {allowance ? <TriangleAlert aria-hidden="true" /> : <X aria-hidden="true" />}
        <span>{localizer.message(allowance ? "ui.wrongRom.allowedTitle" : "ui.wrongRom.title")}</span>
      </div>
      <dl className="pfault-facts">
        <div>
          <dt>{localizer.message("ui.wrongRom.needs")}</dt>
          <dd>{needs || localizer.message("ui.wrongRom.needsUnknown")}</dd>
        </div>
        {added ? (
          <div>
            <dt>{localizer.message("ui.wrongRom.added")}</dt>
            <dd>{added}</dd>
          </div>
        ) : null}
      </dl>
      {needs || !detail ? null : <p className="pfault-detail">{detail}</p>}
      {recovery ? (
        <WrongRomActions
          recovery={{ ...recovery, onAlwaysPatchAnyway: onAlwaysPatchAnyway ? chooseAlways : undefined }}
        />
      ) : null}
    </div>
  );
};
