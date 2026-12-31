/** How long the loading text may stay the same, with the page visible, before startup counts as failed. */
const STARTUP_STALL_MS = 90_000;
const STARTUP_POLL_MS = 1_000;

/**
 * Player script that forwards the frame's errors to the app log and reports a start that fails or stops moving.
 * It MUST run before the EmulatorJS loader.
 */
const createStartupWatchScript = (gameName: string) => `
      (() => {
        const report = (...parts) => {
          try {
            window.parent.console.warn("[emulator-frame] " + parts.map((part) => String((part && part.stack) || part)).join(" "));
          } catch {}
        };
        window.addEventListener("error", (event) => report("error", event.message, event.filename, event.lineno));
        window.addEventListener("unhandledrejection", (event) => report("unhandled rejection", event.reason));
        const consoleError = console.error.bind(console);
        console.error = (...parts) => {
          consoleError(...parts);
          report(...parts);
        };
        let lastText = null;
        let stalledMs = 0;
        const timer = setInterval(() => {
          if (window.__romWeaverGameStarted) return clearInterval(timer);
          const element = document.querySelector(".ejs_loading_text");
          // On a touch device, a loaded EmulatorJS waits for Start. Without EmulatorJS, its scripts never ran.
          if (!element && lastText === null && window.EJS_emulator) return;
          const text = element ? element.textContent : "";
          if (text !== lastText) stalledMs = 0;
          else if (!document.hidden) stalledMs += ${STARTUP_POLL_MS};
          lastText = text;
          const failed = Boolean(window.EJS_emulator && window.EJS_emulator.failedToStart);
          if (!failed && stalledMs < ${STARTUP_STALL_MS}) return;
          clearInterval(timer);
          window.parent.postMessage({
            source: "rom-weaver-emulator",
            kind: "startup-failed",
            gameId: ${JSON.stringify(gameName).replaceAll("<", "\\u003c")},
            reason: failed ? "failed" : "stalled",
            loadingText: text,
          }, "*");
        }, ${STARTUP_POLL_MS});
      })();`;

export { createStartupWatchScript };
