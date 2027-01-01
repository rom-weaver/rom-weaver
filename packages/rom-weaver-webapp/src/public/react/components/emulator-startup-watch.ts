/** How long the loading text may stay unchanged while visible before startup fails. */
const STARTUP_STALL_MS = 90_000;
const STARTUP_POLL_MS = 1_000;

/**
 * Player script that reports a failed or stalled start, once the loading text shows.
 * The player load script reports failures before that.
 */
const createStartupWatchScript = (saveId: string) => `
      (() => {
        let lastText = null;
        let stalledMs = 0;
        const timer = setInterval(() => {
          if (window.__romWeaverGameStarted || window.__romWeaverPlayerEnd) return clearInterval(timer);
          const element = document.querySelector(".ejs_loading_text");
          // No loading text exists while EmulatorJS loads, or while touch devices await Start.
          if (!element && lastText === null) return;
          const text = element ? element.textContent : "";
          if (text !== lastText) stalledMs = 0;
          else if (!document.hidden) stalledMs += ${STARTUP_POLL_MS};
          lastText = text;
          const failed = Boolean(window.EJS_emulator && window.EJS_emulator.failedToStart);
          if (!failed && stalledMs < ${STARTUP_STALL_MS}) return;
          clearInterval(timer);
          if (window.__romWeaverReportCoreProblems) window.__romWeaverReportCoreProblems();
          window.parent.postMessage({
            source: "rom-weaver-emulator",
            kind: "startup-failed",
            gameId: ${JSON.stringify(saveId).replaceAll("<", "\\u003c")},
            reason: failed ? "failed" : "stalled",
            loadingText: text,
          }, "*");
        }, ${STARTUP_POLL_MS});
      })();`;

export { createStartupWatchScript };
