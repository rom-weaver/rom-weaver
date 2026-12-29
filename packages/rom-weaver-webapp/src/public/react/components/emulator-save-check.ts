/**
 * The frame half of the once-a-second save check. The core keeps a new save in memory. EmulatorJS writes it only every
 * few minutes. The frame reads it and posts it when its bytes change.
 */

/**
 * Declares `createSaveCheck(getManager, settle, liveSave, untouchedKey)` inside the player bridge script. `settle` gets
 * a posted save that the next check finds unchanged. That keeps half-written saves off the list of recent saves.
 * Save memory that no game has changed is never posted, because some cores format it before a game saves.
 */
const SAVE_CHECK_SCRIPT = `
        const CHECK_INTERVAL_MS = 1000;
        const CHECK_INTERVALS_PER_COST = 200;
        const MAX_CHANGING_INTERVAL_MS = 30000;
        const createSaveCheck = (getManager, settle, liveSave, untouchedKey) => {
          let posted = null;
          let holdsSave = false;
          let unsettled = false;
          let replaces = false;
          let postedReplaces = false;
          let changes = 0;
          let running = false;
          let untouched = null;
          const isBlank = (bytes) => bytes.every((value) => value === bytes[0]);
          const isSame = (bytes, other) =>
            !!other && other.length === bytes.length && other.every((value, index) => value === bytes[index]);
          const isPosted = (bytes) => isSame(bytes, posted);
          // A later run finds the core's own memory in EmulatorJS's copy of the save, so the mark outlasts this run.
          const markUntouched = (isUntouched) => {
            try {
              if (isUntouched) window.localStorage.setItem(untouchedKey, "1");
              else window.localStorage.removeItem(untouchedKey);
            } catch (error) {
              console.warn("Could not mark the save memory", error);
            }
          };
          const isMarkedUntouched = () => {
            try {
              return !!window.localStorage.getItem(untouchedKey);
            } catch {
              return false;
            }
          };
          const forgetUntouched = () => {
            untouched = null;
            markUntouched(false);
          };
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
            /** Call as the game starts, before the game can save. */
            started: () => {
              try {
                // A live save is read from the core's state, which holds no memory that the core formatted itself.
                if (liveSave) return;
                const manager = getManager();
                // A save file from an earlier run can hold a real save that the page does not have.
                if (manager.FS.analyzePath(manager.getSaveFilePath()).exists && !isMarkedUntouched()) return;
                untouched = peek();
                if (untouched) markUntouched(true);
              } catch (error) {
                console.warn("Could not read the new save memory", error);
              }
            },
            /** The core holds the stored save, or \`null\` when the game has none. */
            loaded: (stored) => {
              if (stored) forgetUntouched();
              posted = stored || untouched || peek();
              holdsSave = !!stored && !isBlank(stored);
              unsettled = false;
              if (running) return;
              running = true;
              setTimeout(check, CHECK_INTERVAL_MS);
            },
            /** What to add to the message that posts these bytes, or \`null\` to post nothing. */
            accept: (bytes, always) => {
              if (isSame(bytes, untouched)) return null;
              forgetUntouched();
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
              if (isSame(bytes, untouched)) return null;
              forgetUntouched();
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
