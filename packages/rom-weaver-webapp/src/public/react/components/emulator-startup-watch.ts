/** How long the loading text may stay the same, with the page visible, before startup counts as failed. */
const STARTUP_STALL_MS = 90_000;
const STARTUP_POLL_MS = 1_000;

/**
 * Player script that reports a start that fails or stops moving once EmulatorJS shows its loading text. Failures
 * before that are reported by the player load script.
 */
const createStartupWatchScript = (gameName: string) => `
      (() => {
        let lastText = null;
        let stalledMs = 0;
        const timer = setInterval(() => {
          if (window.__romWeaverGameStarted) return clearInterval(timer);
          const element = document.querySelector(".ejs_loading_text");
          // No loading text exists while EmulatorJS itself loads, or while a touch device waits for Start.
          if (!element && lastText === null) return;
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
