import { useState } from "react";
import { areAlphaToolsEnabled } from "../../lib/alpha-tools.ts";
import {
  isRemoteServerAddress,
  isRemoteSourceKind,
  REMOTE_SERVER_FIELD_ID,
  readRemotePassword,
  readRemoteServer,
  saveRemoteServer,
  type RemoteServer,
} from "../../lib/remote/remote-server.ts";
import { SaveSyncSettings } from "./save-sync-settings.tsx";
import { useUiLocalizer } from "./settings-context.tsx";

type Fields = RemoteServer & { password: string };

const readFields = (): Fields => ({
  ...(readRemoteServer() ?? { kind: "webdav", rootUrl: "", username: "" }),
  password: readRemotePassword(),
});

/**
 * The Emulator's server. It saves as you type. The settings draft is the exception, so the
 * password never enters the stored settings. An unfinished address keeps the last saved one.
 */
const RemoteServerSettings = () => {
  const localizer = useUiLocalizer();
  const [fields, setFields] = useState(readFields);
  const [leftAddress, setLeftAddress] = useState(false);
  const signsIn = fields.kind !== "s3";
  const address = fields.rootUrl.trim();
  const invalid = leftAddress && address !== "" && !isRemoteServerAddress(address);

  const change = (patch: Partial<Fields>) => {
    const next = { ...fields, ...patch };
    setFields(next);
    const rootUrl = next.rootUrl.trim();
    if (!rootUrl) saveRemoteServer(null);
    else if (isRemoteServerAddress(rootUrl)) {
      const usesSignIn = next.kind !== "s3";
      saveRemoteServer(
        { kind: next.kind, rootUrl, username: usesSignIn ? next.username : "" },
        usesSignIn ? next.password : "",
      );
    }
  };

  const forget = () => {
    saveRemoteServer(null);
    setFields(readFields());
    setLeftAddress(false);
  };

  return (
    <div className="setgroup" id="settings-group-your-server">
      <div className="gtitle">{localizer.message("ui.remoteLibrary.title")}</div>
      <p className="identify-pack-note">{localizer.message("ui.remoteLibrary.settingsNote")}</p>
      {areAlphaToolsEnabled() && fields.kind === "webdav" ? (
        <p className="identify-pack-note">{localizer.message("ui.remoteSave.settingsNote")}</p>
      ) : null}
      <div className="setrow">
        <label className="slabel" htmlFor={REMOTE_SERVER_FIELD_ID}>
          {localizer.message("ui.remoteLibrary.kind")}
        </label>
        <span className="sctl">
          <select
            className="select"
            id={REMOTE_SERVER_FIELD_ID}
            value={fields.kind}
            onChange={(event) => {
              const kind = event.currentTarget.value;
              if (isRemoteSourceKind(kind)) change({ kind });
            }}
          >
            <option value="webdav">WebDAV</option>
            <option value="http-index">{localizer.message("ui.remoteLibrary.kindHttp")}</option>
            <option value="s3">{localizer.message("ui.remoteLibrary.kindS3")}</option>
          </select>
        </span>
      </div>
      <div className="setrow">
        <label className="slabel" htmlFor="remote-server-address">
          {localizer.message("ui.remoteLibrary.address")}
        </label>
        <span className="sctl">
          <input
            aria-invalid={invalid || undefined}
            className="input"
            id="remote-server-address"
            type="url"
            value={fields.rootUrl}
            onBlur={() => setLeftAddress(true)}
            onChange={(event) => change({ rootUrl: event.currentTarget.value })}
          />
        </span>
      </div>
      {signsIn ? (
        <>
          <div className="setrow">
            <label className="slabel" htmlFor="remote-server-username">
              {localizer.message("ui.remoteLibrary.username")}
            </label>
            <span className="sctl">
              <input
                autoCapitalize="none"
                autoComplete="username"
                className="input"
                id="remote-server-username"
                spellCheck={false}
                type="text"
                value={fields.username}
                onChange={(event) => change({ username: event.currentTarget.value })}
              />
            </span>
          </div>
          <div className="setrow">
            <label className="slabel" htmlFor="remote-server-password">
              {localizer.message("ui.remoteLibrary.password")}
            </label>
            <span className="sctl">
              <input
                autoComplete="current-password"
                className="input"
                id="remote-server-password"
                type="password"
                value={fields.password}
                onChange={(event) => change({ password: event.currentTarget.value })}
              />
            </span>
          </div>
        </>
      ) : null}
      {invalid ? (
        <span className="validation bad" role="alert">
          {localizer.message("ui.remoteLibrary.addressInvalid")}
        </span>
      ) : null}
      {areAlphaToolsEnabled() && fields.kind === "webdav" && isRemoteServerAddress(address) ? (
        <SaveSyncSettings server={{ kind: fields.kind, rootUrl: address, username: fields.username }} />
      ) : null}
      {address ? (
        <div className="emulator-saves-actions">
          <button className="btn slim ghost" type="button" onClick={forget}>
            {localizer.message("ui.remoteLibrary.forget")}
          </button>
        </div>
      ) : null}
    </div>
  );
};

export { RemoteServerSettings };
