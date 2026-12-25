import { Download } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { n64OrderExtension, romHeaderActions, type RomHeaderAction } from "../../lib/rom-header/rom-header-actions.ts";
import { triggerBrowserDownload } from "../../platform/browser/browser-download.ts";
import { formatByteSize } from "../../presentation/workflow-presentation.ts";
import { SecondaryOutputJob } from "../../public/react/apply-output-fields.tsx";
import { ChecksumRow } from "../../public/react/components/ds/checksum-list.tsx";
import { Notice } from "../../public/react/components/ds/feedback.tsx";
import { useUiLocalizer } from "../../public/react/settings-context.tsx";
import type { RomHeaderInfo } from "../../wasm/generated/rom-weaver-rust-types.d.ts";

type RomHeaderFile = { file: File; id: number };

type HeaderState =
  | { status: "reading" }
  | { info: RomHeaderInfo; status: "ready" }
  | { error: string; status: "error" };

type ActionState = {
  busy: string;
  error: string;
  saved: { file: File; name: string } | null;
  warnings: readonly string[];
};

const IDLE_ACTION: ActionState = { busy: "", error: "", saved: null, warnings: [] };

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

type Localizer = ReturnType<typeof useUiLocalizer>;

/** The header's fields in reading order, each as a label and its value. Missing fields are left out. */
const headerRows = (info: RomHeaderInfo, localizer: Localizer): { label: string; value: string }[] => {
  const rows: { label: string; value: string | undefined }[] = [
    { label: localizer.message("ui.romHeader.system"), value: info.system_name },
    { label: localizer.message("ui.romHeader.gameTitle"), value: info.title },
    { label: localizer.message("ui.romHeader.gameCode"), value: info.game_code },
    { label: localizer.message("ui.romHeader.maker"), value: info.maker },
    { label: localizer.message("ui.romHeader.region"), value: info.region },
    { label: localizer.message("ui.romHeader.version"), value: info.version },
    { label: localizer.message("ui.romHeader.cartridge"), value: info.cartridge_type },
    {
      label: localizer.message("ui.romHeader.romSize"),
      value: info.rom_size_bytes === undefined ? undefined : formatByteSize(info.rom_size_bytes),
    },
    { label: localizer.message("ui.romHeader.saveType"), value: info.save_type },
    {
      label: localizer.message("ui.romHeader.saveSize"),
      value: info.save_size_bytes === undefined ? undefined : formatByteSize(info.save_size_bytes),
    },
    { label: localizer.message("ui.romHeader.byteOrder"), value: n64OrderExtension(info.byte_order) },
    {
      label: localizer.message("ui.romHeader.removableHeader"),
      value: info.removable_header
        ? localizer.message("ui.romHeader.removableHeaderValue", {
            bytes: info.removable_header.bytes,
            kind: info.removable_header.kind,
          })
        : undefined,
    },
    {
      label: localizer.message("ui.romHeader.checksum"),
      value: info.checksum
        ? info.checksum.valid
          ? localizer.message("ui.romHeader.checksumValid", { stored: info.checksum.stored })
          : localizer.message("ui.romHeader.checksumInvalid", {
              expected: info.checksum.expected ?? "?",
              stored: info.checksum.stored,
            })
        : undefined,
    },
    ...(info.fields ?? []).map((field) => ({ label: field.name, value: field.value })),
  ];
  return rows.filter((row): row is { label: string; value: string } => Boolean(row.value));
};

const actionLabel = (action: RomHeaderAction, info: RomHeaderInfo, localizer: Localizer) => {
  switch (action.edit.tool) {
    case "header-remove":
      return localizer.message("ui.romHeader.removeHeader", { bytes: info.removable_header?.bytes ?? 0 });
    case "header-add":
      return localizer.message("ui.romHeader.addHeader");
    case "repair-checksum":
      return localizer.message("ui.romHeader.repairChecksum");
    case "n64-byte-order":
      return localizer.message("ui.romHeader.byteOrderAction", { order: action.edit.to });
  }
};

const HeaderActions = ({ file, info }: { file: File; info: RomHeaderInfo }) => {
  const localizer = useUiLocalizer();
  const [state, setState] = useState<ActionState>(IDLE_ACTION);
  const actions = romHeaderActions(info, file.name);

  // Writing the copy takes a moment, so the tap's user activation is gone by then: the first save
  // is automatic, and the Download button saves it again from a fresh tap (an iOS share sheet needs one).
  const run = async (action: RomHeaderAction) => {
    setState({ ...IDLE_ACTION, busy: action.id });
    try {
      const { editRomHeader } = await import("../../platform/browser/browser-rom-header-api.ts");
      const edited = await editRomHeader({
        edit: action.edit,
        fileName: file.name,
        outputName: action.outputName,
        source: file,
      });
      setState({ ...IDLE_ACTION, saved: { file: edited.file, name: action.outputName }, warnings: edited.warnings });
      await triggerBrowserDownload(edited.file, action.outputName).catch(() => undefined);
    } catch (error) {
      setState({ ...IDLE_ACTION, error: errorMessage(error) });
    }
  };

  const downloadAgain = () => {
    const saved = state.saved;
    if (!saved) return;
    void triggerBrowserDownload(saved.file, saved.name, { interactive: true }).catch((error: unknown) =>
      setState((previous) => ({ ...previous, error: errorMessage(error) })),
    );
  };

  if (!actions.length) return <p className="pdesc">{localizer.message("ui.romHeader.nothingToFix")}</p>;
  return (
    <>
      <div className="rom-header-actions">
        {actions.map((action) => (
          <button
            className="btn slim"
            disabled={Boolean(state.busy)}
            id={`rom-weaver-rom-header-${action.id}`}
            key={action.id}
            onClick={() => void run(action)}
            type="button"
          >
            {state.busy === action.id
              ? localizer.message("ui.romHeader.working")
              : actionLabel(action, info, localizer)}
          </button>
        ))}
      </div>
      {state.error ? <Notice level="error">{state.error}</Notice> : null}
      {state.warnings.map((warning) => (
        <Notice key={warning} level="warn">
          {warning}
        </Notice>
      ))}
      {state.saved ? (
        <button className="btn primary slim weave-share" onClick={downloadAgain} type="button">
          <Download aria-hidden="true" />
          {localizer.message("ui.romHeader.download", { fileName: state.saved.name })}
        </button>
      ) : null}
    </>
  );
};

const HeaderReport = ({ file, showName, state }: { file: File; showName: boolean; state: HeaderState }) => {
  const localizer = useUiLocalizer();
  return (
    <div className="ck-group">
      {showName ? <div className="ck-group-head">{file.name}</div> : null}
      {state.status === "reading" ? <p role="status">{localizer.message("ui.romHeader.reading")}</p> : null}
      {state.status === "error" ? <Notice level="warn">{state.error}</Notice> : null}
      {state.status === "ready" ? (
        <>
          {headerRows(state.info, localizer).map((row) => (
            <ChecksumRow key={`${row.label}:${row.value}`} label={row.label} value={row.value} />
          ))}
          <HeaderActions file={file} info={state.info} />
        </>
      ) : null}
    </div>
  );
};

/**
 * The Identify page's job that shows each ROM's internal header and writes a copy with a header
 * edit: without its copier header, with a fixed checksum, or in another N64 byte order.
 */
export const IdentifyRomHeaderJob = ({ files }: { files: readonly RomHeaderFile[] }) => {
  const localizer = useUiLocalizer();
  const [opened, setOpened] = useState(false);
  const [headers, setHeaders] = useState<ReadonlyMap<number, HeaderState>>(new Map());
  const startedRef = useRef(new Map<number, AbortController>());
  const onOpen = useCallback(() => setOpened(true), []);

  useEffect(() => {
    if (!opened) return;
    const started = startedRef.current;
    for (const [id, abort] of started) {
      if (files.some((entry) => entry.id === id)) continue;
      abort.abort();
      started.delete(id);
    }
    for (const { file, id } of files) {
      if (started.has(id)) continue;
      const abort = new AbortController();
      started.set(id, abort);
      const settle = (state: HeaderState) => {
        if (!abort.signal.aborted) setHeaders((previous) => new Map(previous).set(id, state));
      };
      settle({ status: "reading" });
      void import("../../platform/browser/browser-rom-header-api.ts")
        .then(({ readRomHeader }) => readRomHeader({ fileName: file.name, signal: abort.signal, source: file }))
        .then(
          (info) => settle({ info, status: "ready" }),
          (error: unknown) => settle({ error: errorMessage(error), status: "error" }),
        );
    }
  }, [files, opened]);

  useEffect(() => {
    const started = startedRef.current;
    return () => {
      for (const abort of started.values()) abort.abort();
      started.clear();
    };
  }, []);

  return (
    <SecondaryOutputJob id="rom-weaver-rom-header-job" label={localizer.message("ui.romHeader.title")} onOpen={onOpen}>
      <p>{localizer.message("ui.romHeader.description")}</p>
      <div className="ckrows rom-header-fields">
        {files.map(({ file, id }) => (
          <HeaderReport
            file={file}
            key={id}
            showName={files.length > 1}
            state={headers.get(id) ?? { status: "reading" }}
          />
        ))}
      </div>
    </SecondaryOutputJob>
  );
};
