import { isWorkerEntryFile } from "./worker-chunks.mjs";

// The shell has two tiers. The first load is the entry and the home page. The
// docs page and the log and settings dialogs load later: on their own route, or
// idle-preloaded after boot. Each tier gets its own shared chunk, so the first
// load does not fetch and compile what only a later tier imports. Everything
// else two or more route chunks reach (the Apply and Create forms, input
// staging, cheat database, output build services) is workflow code; left in the
// catch-all `shared` chunk it is modulepreloaded on every route. Grouping it
// into its own chunk keeps the compression context of a single chunk (see the
// comment above `codeSplitting`) while Home and docs stop fetching it. The
// chunk is only reached through dynamic imports, so it loads with the workflow
// route chunks.
const FIRST_LOAD_ROOT_FILES = ["src/webapp/components/home-page.tsx"];
const DEFERRED_ROOT_FILES = [
  "src/webapp/docs-page.tsx",
  "src/webapp/components/log-dialog.tsx",
  "src/webapp/webapp-settings.tsx",
];

const normalizeId = (id) => id.split("?")[0].replace(/\\/g, "/");
const isRootFile = (id, files) => files.some((file) => normalizeId(id).endsWith(`/${file}`));

/** Memoized shell reachability; the module graph is rebuilt per build. */
const firstLoadModules = new Map();
const deferredModules = new Map();

export const resetWorkflowChunks = () => ({
  apply: "build",
  buildStart() {
    firstLoadModules.clear();
    deferredModules.clear();
  },
  // A renamed shell root would silently fall out of the shell and drag its
  // dependencies into the workflow chunk, so fail the build instead. A failed
  // build keeps its own error.
  buildEnd(error) {
    if (error) return;
    const ids = [...this.getModuleIds()];
    for (const file of [...FIRST_LOAD_ROOT_FILES, ...DEFERRED_ROOT_FILES]) {
      if (!ids.some((id) => normalizeId(id).endsWith(`/${file}`))) {
        throw new Error(`rom-weaver-reset-workflow-chunks: shell root module not found in the build: ${file}`);
      }
    }
  },
  name: "rom-weaver-reset-workflow-chunks",
});

const isFirstLoadRoot = (id, info) => (info.isEntry && !isWorkerEntryFile(id)) || isRootFile(id, FIRST_LOAD_ROOT_FILES);
const isDeferredRoot = (id) => isRootFile(id, DEFERRED_ROOT_FILES);

/** True when a chain of static imports leads from a root to the module. */
const isReachableFrom = (moduleId, ctx, isRoot, memo) => {
  const cached = memo.get(moduleId);
  if (cached !== undefined) return cached;
  const visited = new Set([moduleId]);
  const pending = [moduleId];
  let reachable = false;
  while (pending.length > 0 && !reachable) {
    const id = pending.pop();
    const info = ctx.getModuleInfo(id);
    if (!info) continue;
    if (isRoot(id, info)) {
      reachable = true;
      break;
    }
    for (const importer of info.importers) {
      if (visited.has(importer)) continue;
      visited.add(importer);
      pending.push(importer);
    }
  }
  memo.set(moduleId, reachable);
  return reachable;
};

/**
 * Names modules outside the first load's static graph: those the docs page or a dialog reaches share
 * one deferred chunk, and the rest share one workflow chunk. A first-load module returns null and
 * falls through to the catch-all `shared` group.
 */
export const nameWorkflowSharedGroup = (moduleId, ctx) => {
  if (isReachableFrom(moduleId, ctx, isFirstLoadRoot, firstLoadModules)) return null;
  return isReachableFrom(moduleId, ctx, isDeferredRoot, deferredModules) ? "deferred-shared" : "workflow-shared";
};
