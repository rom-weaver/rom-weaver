import type { Localizer } from "../../presentation/localization/index.ts";
import { useClipboardCopy } from "./components/ds/use-clipboard-copy.ts";
import type { NetplayStatus } from "./netplay-session.ts";
import { useUiLocalizer } from "./settings-context.tsx";
import type { NetplayHosting } from "./use-netplay-host.ts";

type MessageId = Parameters<Localizer["message"]>[0];

const HOST_MESSAGES = {
  connected: "ui.netplay.host.connected",
  full: "ui.netplay.host.waiting",
  lost: "ui.netplay.host.lost",
  offline: "ui.netplay.offline",
  unreachable: "ui.netplay.unreachable",
  waiting: "ui.netplay.host.waiting",
} as const satisfies Record<NetplayStatus, MessageId>;

const InviteLink = ({ invite }: { invite: string }) => {
  const localizer = useUiLocalizer();
  const { copied, copy } = useClipboardCopy(invite);
  return (
    <div className="netplay-invite">
      <input
        aria-label={localizer.message("ui.netplay.link")}
        className="input mono"
        onFocus={(event) => event.currentTarget.select()}
        readOnly
        value={invite}
      />
      <button className="btn slim primary" onClick={copy} type="button">
        {localizer.message(copied ? "ui.player.copied" : "ui.netplay.copy")}
      </button>
      {typeof navigator.share === "function" ? (
        <button
          className="btn slim"
          // Closing the share sheet rejects, which needs no word.
          onClick={() => void navigator.share({ url: invite }).catch(() => undefined)}
          type="button"
        >
          {localizer.message("ui.netplay.share")}
        </button>
      ) : null}
    </div>
  );
};

/** Under the player while its game is shared: the link to send, whether the friend is there, and the way out. */
const NetplayHostPanel = ({ hosting, onEnd }: { hosting: NetplayHosting | undefined; onEnd: () => void }) => {
  const localizer = useUiLocalizer();
  if (!hosting) return null;
  return (
    <section aria-label={localizer.message("ui.netplay.title")} className="netplay-panel">
      <p role="status">{localizer.message(HOST_MESSAGES[hosting.status])}</p>
      {hosting.status === "connected" ? null : <InviteLink invite={hosting.invite} />}
      <p className="netplay-note">{localizer.message("ui.netplay.privacy")}</p>
      <button className="btn slim" onClick={onEnd} type="button">
        {localizer.message("ui.netplay.end")}
      </button>
    </section>
  );
};

export { NetplayHostPanel };
