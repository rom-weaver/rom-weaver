import { isWorkerEntryFile } from "./worker-chunks.mjs";

// Each tier of the app gets its own shared chunk, so a page does not fetch and
// compile what only a later tier imports. Left in the catch-all `shared` chunk,
// code two or more route chunks reach is modulepreloaded on every route; one
// chunk per tier still keeps the compression context of a single chunk (see the
// comment above `codeSplitting`).
//
// The first load is the entry and the home page. The docs page and the log and
// settings dialogs load later: on their own route, or idle-preloaded after boot.
// The rest are tool pages, listed from the most widely needed code to the least:
// a module belongs to the first tier that reaches it. A module's static imports
// are reached by every tier that reaches the module, so a chunk only imports
// chunks of earlier tiers and the chunks cannot form a cycle.
const FIRST_LOAD_ROOT_FILES = ["src/webapp/components/home-page.tsx"];
const SHARED_TIERS = [
  {
    name: "deferred-shared",
    roots: ["src/webapp/docs-page.tsx", "src/webapp/components/log-dialog.tsx", "src/webapp/webapp-settings.tsx"],
  },
  {
    name: "workflow-shared",
    roots: [
      "src/webapp/components/checksum-form.tsx",
      "src/webapp/components/compress-form.tsx",
      "src/webapp/components/convert-tool.tsx",
      "src/webapp/components/extract-form.tsx",
      "src/webapp/components/playlist-form.tsx",
      "src/webapp/components/ppf-undo-form.tsx",
      "src/public/react/trim-form.tsx",
    ],
  },
  {
    name: "player-shared",
    roots: ["src/public/react/emulator-test-view.tsx", "src/webapp/components/save-editor.tsx"],
  },
  { name: "identify-shared", roots: ["src/webapp/components/identify-form.tsx"] },
  { name: "weave-shared", roots: ["src/public/react/apply-patch-form.tsx", "src/public/react/create-patch-form.tsx"] },
];
/** Modules that only a dynamic import reaches. */
const ON_DEMAND_CHUNK_NAME = "engine-shared";

const normalizeId = (id) => id.split("?")[0].replace(/\\/g, "/");
const isRootFile = (id, files) => files.some((file) => normalizeId(id).endsWith(`/${file}`));

/** Memoized reachability per root list; the module graph is rebuilt per build. */
const reachability = new Map();

const memoFor = (key) => {
  const memo = reachability.get(key) ?? new Map();
  reachability.set(key, memo);
  return memo;
};

export const resetWorkflowChunks = () => ({
  apply: "build",
  buildStart() {
    reachability.clear();
  },
  // A renamed root would silently fall out of its tier and drag its
  // dependencies into another chunk, so fail the build instead. A failed
  // build keeps its own error.
  buildEnd(error) {
    if (error) return;
    const ids = [...this.getModuleIds()];
    for (const file of [...FIRST_LOAD_ROOT_FILES, ...SHARED_TIERS.flatMap((tier) => tier.roots)]) {
      if (!ids.some((id) => normalizeId(id).endsWith(`/${file}`))) {
        throw new Error(`rom-weaver-reset-workflow-chunks: shell root module not found in the build: ${file}`);
      }
    }
  },
  name: "rom-weaver-reset-workflow-chunks",
});

const isFirstLoadRoot = (id, info) => (info.isEntry && !isWorkerEntryFile(id)) || isRootFile(id, FIRST_LOAD_ROOT_FILES);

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
 * Names the shared chunk of a module outside the first load's static graph. A first-load module
 * returns null and falls through to the catch-all `shared` group.
 */
export const nameWorkflowSharedGroup = (moduleId, ctx) => {
  if (isReachableFrom(moduleId, ctx, isFirstLoadRoot, memoFor("first-load"))) return null;
  const tier = SHARED_TIERS.find(({ name, roots }) =>
    isReachableFrom(moduleId, ctx, (id) => isRootFile(id, roots), memoFor(name)),
  );
  return tier?.name ?? ON_DEMAND_CHUNK_NAME;
};
