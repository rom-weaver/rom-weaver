import { createLogger, getLogLevel } from "../../../lib/logging.ts";
import type { LogLevel, LogRecord } from "../../../types/logging.ts";
import { PS2_CORE } from "./emulatorjs.ts";

type CoreLogHost = {
  /** Read as each core starts, so a new log level reaches the next game. */
  level: () => LogLevel;
  write: (core: string, level: LogRecord["level"], line: string) => void;
};

const writeCoreLine: CoreLogHost["write"] = (core, level, line) => createLogger(`emulator:${core}`)[level](line);

/** Lets the players on this page write their core's log to the app log. Call it before a player's frame loads. */
const installCoreLogHost = () => {
  const host = globalThis as typeof globalThis & { __romWeaverCoreLog?: CoreLogHost };
  host.__romWeaverCoreLog ??= { level: getLogLevel, write: writeCoreLine };
};

/** A player writes this many lines at once, then only as many as its refill allows. */
const LIVE_BURST_LINES = 800;
const DEBUG_LINES_PER_SECOND = 5;
const TRACE_LINES_PER_SECOND = 20;
/** Trace lines leave this much of the burst to the lines that matter more. */
const KEPT_FROM_TRACE_LINES = 200;
const MAX_LINE_CHARS = 1000;
/** Lines remembered to count repeats. */
const MAX_COUNTED_LINES = 500;
/** Warnings and errors kept below the debug level, for when the game fails: the first ones and the latest ones. */
const KEPT_PROBLEMS = 40;
const KEPT_FIRST_PROBLEMS = 10;

/** Script for a repeated line: its text for the 1st, 10th, 100th time and so on, and nothing for the others. */
const COUNTED_LINE = `(line, count) => (/^10*$/.test(count) ? line + (count > 1 ? " (" + count + " times)" : "") : "")`;

/**
 * The core option for how much a core prints, and its values. Cores that rom-weaver builds itself have one, except
 * PlayStation 2, which takes its level from the page.
 */
const CORE_LOG_OPTIONS: Record<string, { name: string; trace: string; debug: string; quiet: string }> = {
  // The 3DS player reads why a game did not start from the core's info lines.
  "3ds": { debug: "Info", name: "citra_log_level", quiet: "Info", trace: "Trace" },
  dolphin: { debug: "4", name: "dolphin_log_level", quiet: "3", trace: "5" },
};

/**
 * Lines that come with every game that runs well, many of them as warnings or errors. They would hide the cause of a
 * failure, so they count as trace lines.
 */
const EXPECTED_LINES = [
  // EmulatorJS
  "Built for EmulatorJS|Download a copy from|View the licence here",
  "invalid core option .* This is not an error",
  // RetroArch, which EmulatorJS builds without a menu, playlists, shaders, a microphone or a system folder.
  "none shader not supported",
  "Stock GLSL shaders will be used",
  "GLES implementation does not have BGRA8888",
  "Cannot push NULL or empty core path",
  "SYSTEM DIR is empty",
  "GET_VARIABLE: .* - Invalid value",
  "(Found|Linking|Using) GLSL|GL_OES_standard_derivatives",
  // Dolphin asks for each kind of OpenGL before the one that a browser has.
  "Requesting OpenGL.* context, but RetroArch is compiled",
  "SET_HW_RENDER - Dynamic request HW context failed",
  "failed to set hw renderer",
  // The name of each file that a game reads from the disc.
  "\\[FileMon\\]: ",
  "[Mm]icrophone interface",
  "VFS V4|GET_VFS_INTERFACE",
  "Missing OGL Extensions",
  "Failed to create shared context for shader compiling",
  "Failed to initialize shader compiler worker thread",
  // Azahar
  "core options (not supported|with any version)",
  "CPU JIT requested, but Dynarmic not available",
  "ClCertA file missing",
  "this might be a 3dsx file|Failed to find title id for ROM",
  "Network isn't initalized",
  "sysdata/.*(File not found|can't be open)|(File not found|Non-existing file) .*/sysdata/",
  // melonDS
  "Using FreeBIOS",
  // TabStationToo, the PlayStation 2 core
  "\\(MapController\\)",
  "VU[01] Int Reset",
  "Failed to inhibit screen saver",
  "Failed to open or read (NVRAM|MEC)",
  "patches\\.zip",
  "ELF changed",
  "Set GS CRTC configuration",
].join("|");

/**
 * Sends the core's own log to the app log: live at the debug and trace levels, and below them only the warnings and
 * errors of a game that failed.
 *
 * It MUST run before `loader.js`.
 */
const createCoreLogScript = ({ core, headless }: { core: string; headless?: boolean }) => `
      (() => {
        const host = window.parent !== window && window.parent.__romWeaverCoreLog;
        if (!host) return;
        const core = ${JSON.stringify(core).replaceAll("<", "\\u003c")};
        const logLevel = host.level();
        const trace = logLevel === "trace";
        const live = trace || logLevel === "debug";
        if (logLevel === "off"${headless ? " || !live" : ""}) return;
        window.__romWeaverLogsCore = true;
        const expected = new RegExp(${JSON.stringify(EXPECTED_LINES)});
        // The color of a line is the only sign of its level that TabStationToo gives.
        const colorLevels = { "\\x1b[31m": "error", "\\x1b[35m\\x1b[1m": "warn", "\\x1b[37m\\x1b[1m": "trace" };
        // Threads print at once, so a line can carry another line's tag or lack its own. These names stand in the text.
        const ownLevel = /<(Critical|Debug|Error|Info|Trace|Warning)> |:\\d+ ([DEINW])\\[[^\\]]+\\]: /;
        const ownLevels = { Critical: "error", D: "trace", Debug: "trace", E: "error", Error: "error", I: "debug", Info: "debug", N: "debug", Trace: "trace", W: "warn", Warning: "warn" };
        const tagLevels = { DEBUG: "trace", ERROR: "error", INFO: "debug", WARN: "warn" };
        const readLevel = (text) => {
          const own = ownLevel.exec(text);
          const tag = /^(?:\\[(?:libretro )?(DEBUG|ERROR|INFO|WARN)\\] )+/.exec(text);
          const color = /^(?:\\x1b\\[\\d+m)+/.exec(text);
          if (/^Aborted\\(|sent an error!|out of memory|Cannot enlarge memory/.test(text)) return "error";
          if (expected.test(text)) return "trace";
          // What the core asks RetroArch to show the player.
          if (/SET_MESSAGE(_EXT)?: /.test(text)) return "warn";
          if (own) return ownLevels[own[1] || own[2]];
          if (tag) return tagLevels[tag[1]];
          return (color && (colorLevels[color[0]] || colorLevels[color[0].slice(0, 5)])) || "debug";
        };
        // The app log has its own times. Without the core's, a repeated line is the same each time.
        const clean = (text) =>
          text
            .replace(/\\x1b\\[\\d*m/g, "")
            .replace(/^(?:\\[(?:libretro )?(?:DEBUG|ERROR|INFO|WARN)\\] )+(?=\\[(?:libretro )?(?:DEBUG|ERROR|INFO|WARN)\\] )/, "")
            .replace(/^(\\[libretro \\w+\\] )?(?:\\[ *\\d+\\.\\d+\\] |\\d+:\\d+:\\d+ )/, "$1")
            .split(window.parent.location.origin)
            .join("")
            .trim()
            .slice(0, ${MAX_LINE_CHARS});

        const counts = new Map();
        const countedLine = ${COUNTED_LINE};
        const countLine = (line) => {
          const count = (counts.get(line) || 0) + 1;
          if (counts.size >= ${MAX_COUNTED_LINES}) counts.clear();
          counts.set(line, count);
          return countedLine(line, count);
        };
        let credit = ${LIVE_BURST_LINES};
        let paidAt = performance.now();
        let leftOut = 0;
        const hasCredit = () => {
          const now = performance.now();
          credit = Math.min(${LIVE_BURST_LINES}, credit + ((now - paidAt) / 1000) * (trace ? ${TRACE_LINES_PER_SECOND} : ${DEBUG_LINES_PER_SECOND}));
          paidAt = now;
          return credit >= 1;
        };
        const writeLeftOut = () => {
          if (leftOut) host.write(core, "warn", "The core printed too much. The log leaves out " + leftOut + " lines.");
          leftOut = 0;
        };
        const writeLive = (text, failed) => {
          const level = readLevel(text);
          if (level === "trace" && !trace) return;
          // The line that says why the game failed is often the last one, so no limit applies to it.
          if (!failed && (!hasCredit() || (level === "trace" && credit < ${KEPT_FROM_TRACE_LINES}))) {
            leftOut += 1;
            return;
          }
          const line = clean(text);
          const counted = line && countLine(line);
          if (!counted) return;
          writeLeftOut();
          credit -= 1;
          host.write(core, level, counted);
        };

        // The app log drops a warning at the error level.
        const errorsOnly = logLevel === "error";
        let problems = [];
        const keepProblem = (text) => {
          const level = readLevel(text);
          if (level !== "error" && (errorsOnly || level !== "warn")) return;
          const line = clean(text);
          if (problems.includes(line)) return;
          problems.push(line);
          if (problems.length > ${KEPT_PROBLEMS}) problems.splice(${KEPT_FIRST_PROBLEMS}, 1);
        };
        /** The player calls this when the game did not start or has crashed. */
        const reportProblems = () => {
          writeLeftOut();
          if (!problems.length) return;
          const lines = problems;
          problems = [];
          const heading = errorsOnly ? "The core's errors" : "The core's warnings and errors";
          host.write(core, errorsOnly ? "error" : "warn", heading + " before the game failed:\\n" + lines.join("\\n"));
        };
        window.__romWeaverReportCoreProblems = reportProblems;

        // RetroArch goes on with an empty picture when a core refuses the game. TabStationToo opens the console's menu.
        const failure = /^Aborted\\(|\\[ERROR\\] \\[Content\\]:? Failed to load content|Failed to get ELF name/;
        const take = (text) => {
          // Logging MUST NOT stop the core.
          try {
            // RetroArch repeats this line every frame while the picture has no size.
            if (typeof text !== "string" || text.includes("Could not get screen dimensions")) return;
            const failed = failure.test(text);
            if (live) writeLive(text, failed);
            else keepProblem(text);
            if (failed) setTimeout(reportProblems, 0);
          } catch {}
        };
        // Offscreen pictures, such as Dolphin's, do not send this event to the page.
        document.addEventListener("webglcontextlost", () => console.warn("The browser took away the game's picture (WebGL context lost)."), true);
${
  core === PS2_CORE
    ? `        // The disc script hands this to the core, which prints its warnings and errors as information.
        window.__romWeaverPs2LogLevel = { trace: "debug", debug: "dev" }[logLevel] || "info";
        // This core prints straight to the console, all levels at once.
        const log = console.log;
        console.log = function (...args) {
          log.apply(console, args);
          if (typeof args[0] === "string" && args[0].startsWith("[tabstationtoo] ")) take(args[0].slice(16));
        };`
    : `        // 0 is debug, 1 is info and 2 is warnings. RetroArch prints a core's messages to the player as info.
        // The 3DS player reads why a game did not start from the core's info lines.
        const levels = { frontend_log_level: trace ? 0 : 1, libretro_log_level: trace ? 0 : live ? 1 : ${core === "3ds" ? 1 : 2} };
        const option = ${JSON.stringify(CORE_LOG_OPTIONS[core] ?? null)};
        // RetroArch asks for this file just before the core reads its options. Of two lines with one name, the first counts.
        const writeOption = (FS, callbacks) => {
          const setUp = option && callbacks && callbacks.setupCoreSettingFile;
          if (typeof setUp !== "function") return;
          callbacks.setupCoreSettingFile = (path) => {
            setUp(path);
            const value = { trace: option.trace, debug: option.debug }[logLevel] || option.quiet;
            FS.writeFile(path, option.name + ' = "' + value + '"\\n' + FS.readFile(path, { encoding: "utf8" }));
          };
        };
        const writeLevels = (FS) => {
          const path = "/home/web_user/.config/retroarch/retroarch.cfg";
          const lines = Object.entries(levels).map(([name, value]) => name + " = " + value + "\\n");
          FS.writeFile(path, FS.readFile(path, { encoding: "utf8" }) + lines.join(""));
        };
        const tap = (print) => (text) => {
          if (typeof print === "function") print(text);
          take(text);
        };
        const startCore = (start) => (options) => {
          options.print = tap(options.print);
          options.printErr = tap(options.printErr);
          return start(options).then((module) => {
            const callMain = module.callMain;
            // RetroArch prints nothing without this flag.
            module.callMain = (args) => {
              try {
                // EmulatorJS has written this file by now.
                writeLevels(module.FS);
                writeOption(module.FS, module.callbacks);
              } catch (error) {
                console.warn("Could not set the core's log level", error);
              }
              return callMain.call(module, args.includes("-v") ? args : ["-v", ...args]);
            };
            return module;
          });
        };
        let runtime;
        Object.defineProperty(window, "EJS_Runtime", {
          configurable: true,
          get: () => runtime,
          set: (value) => {
            runtime = typeof value === "function" ? startCore(value) : value;
          },
        });`
}
      })();`;

export { COUNTED_LINE, createCoreLogScript, installCoreLogHost };
