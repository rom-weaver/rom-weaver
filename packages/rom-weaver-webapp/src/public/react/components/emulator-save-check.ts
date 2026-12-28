/**
 * The frame half of the once-a-second save check. The core keeps a new save in memory. EmulatorJS writes it only every
 * few minutes. The frame reads it and posts it when its bytes change.
 */

/**
 * Declares `createSaveCheck(getManager, settle)` inside the player bridge script. `settle` gets a posted save that the
 * next check finds unchanged. That keeps half-written saves off the list of recent saves.
 */
const SAVE_CHECK_SCRIPT = `
        const CHECK_INTERVAL_MS = 1000;
        const CHECK_INTERVALS_PER_COST = 200;
        const MAX_CHANGING_INTERVAL_MS = 30000;
        const createSaveCheck = (getManager, settle, liveSave) => {
          let posted = null;
          let holdsSave = false;
          let unsettled = false;
          let replaces = false;
          let postedReplaces = false;
          let changes = 0;
          let running = false;
          const isBlank = (bytes) => bytes.every((value) => value === bytes[0]);
          const isPosted = (bytes) =>
            !!posted && posted.length === bytes.length && posted.every((value, index) => value === bytes[index]);
          // Reads the save without an event or a write to the browser's storage.
          const peek = () => {
            const manager = getManager();
            if (liveSave) return liveSave.read(manager);
            const idbfs = manager.FS.filesystems.IDBFS;
            const queuePersist = idbfs.queuePersist;
            idbfs.queuePersist = () => {};
            try {
              manager.functions.saveSaveFiles();
              return manager.getSaveFile(false);
            } finally {
              idbfs.queuePersist = queuePersist;
            }
          };
          const saveIfChanged = () => {
            const bytes = peek();
            // Loading an old state brings back the blank memory of its time. That MUST NOT replace a save.
            if (!bytes || isBlank(bytes)) return false;
            if (!isPosted(bytes)) {
              if (liveSave) liveSave.post(bytes);
              else getManager().saveSaveFiles();
              return true;
            }
            if (unsettled) {
              unsettled = false;
              settle(bytes);
            }
            return false;
          };
          const check = () => {
            const started = performance.now();
            let changed = false;
            try {
              changed = saveIfChanged();
            } catch (error) {
              console.warn("Could not check the in-game save", error);
            }
            changes = changed ? changes + 1 : 0;
            const changingMs = Math.min(CHECK_INTERVAL_MS * 2 ** Math.max(changes - 1, 0), MAX_CHANGING_INTERVAL_MS);
            setTimeout(check, Math.max(changingMs, (performance.now() - started) * CHECK_INTERVALS_PER_COST));
          };
          return {
            /** The core holds the stored save, or \`null\` when the game has none. */
            loaded: (stored) => {
              posted = stored || peek();
              holdsSave = !!stored && !isBlank(stored);
              unsettled = false;
              if (running) return;
              running = true;
              setTimeout(check, CHECK_INTERVAL_MS);
            },
            /** What to add to the message that posts these bytes, or \`null\` to post nothing. */
            accept: (bytes, always) => {
              if (isBlank(bytes) && (holdsSave || !always)) return null;
              const isNew = !isPosted(bytes);
              if (!(isNew || always)) return null;
              posted = bytes;
              holdsSave = holdsSave || !isBlank(bytes);
              if (!isNew) return {};
              unsettled = true;
              postedReplaces = replaces;
              replaces = false;
              return postedReplaces ? { replaced: true } : {};
            },
            /** Like \`accept\`, for a player being removed: nothing is remembered, as no later message follows. */
            acceptFinal: (bytes) => {
              if (holdsSave && isBlank(bytes)) return null;
              return replaces && !isPosted(bytes) ? { replaced: true } : {};
            },
            stateLoaded: () => {
              replaces = true;
            },
            /** The page could not store the last post. The next check sends the save again. */
            failed: () => {
              posted = null;
              unsettled = false;
              replaces = replaces || postedReplaces;
            },
          };
        };`;

export { SAVE_CHECK_SCRIPT };
