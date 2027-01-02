/**
 * Nintendo 3DS controls: the controls menu names and the touch-screen input fixes. The app's own pad draws the buttons
 * (`emulator-pad-layouts.ts`).
 */

/** Names for the controls menu, keyed by RetroPad input. A, B, X, Y, Select and Start already have the right ones. */
const N3DS_BUTTON_NAMES = `          10: "L", 11: "R", 12: "ZL", 13: "ZR", 14: "HOME AND SWAP SCREENS", 15: "TOUCH PRESS",
          16: "CIRCLE PAD RIGHT", 17: "CIRCLE PAD LEFT", 18: "CIRCLE PAD DOWN", 19: "CIRCLE PAD UP",
          20: "C-STICK RIGHT", 21: "C-STICK LEFT", 22: "C-STICK DOWN", 23: "C-STICK UP",`;

/** The touch screen is the picture, so the picture MUST take presses. EmulatorJS turns them off on a touch device. */
const N3DS_PICTURE_STYLE = `
      #game .ejs_canvas.ejs-canvas-no-pointer{pointer-events:auto}`;

/** Make the 3DS touch screen follow fingers and the mouse, and keys press buttons. MUST run before `loader.js`. */
const N3DS_INPUT = `
      (() => {
        const isPicture = (target) => !!target && !!target.classList && target.classList.contains("ejs_canvas");
        // RetroArch reads every finger on the page and makes the first finger it reads
        // the touch screen's. A held button then hides a tap on the picture. Its listeners on the picture get only the picture's own fingers.
        const ownFingers = (event) => {
          if (!isPicture(event.target)) return;
          Object.defineProperty(event, "touches", { configurable: true, value: event.targetTouches });
        };
        for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"]) {
          window.addEventListener(type, ownFingers, { capture: true, passive: true });
        }
        // RetroArch hears a release only on the picture. A drag that ends outside it would leave the screen pressed.
        let pressed = null;
        window.addEventListener("mousedown", (event) => {
          if (event.button === 0 && isPicture(event.target)) pressed = event.target;
        }, true);
        window.addEventListener("mouseup", (event) => {
          if (event.button !== 0) return;
          const picture = pressed;
          pressed = null;
          if (!picture || event.target === picture) return;
          picture.dispatchEvent(new MouseEvent("mouseup", { button: 0, clientX: event.clientX, clientY: event.clientY }));
        }, true);
        // EmulatorJS follows two hints in the core's build report that take controls away here. It locks the mouse on
        // a click. A locked mouse has no place on the touch screen. It sends keys to the core as a keyboard, not as
        // buttons. A 3DS has no keyboard. Neither setting is offered, and a stored choice does not count.
        // Rewind is not offered either. The 3DS state grows after launch, so its buffer holds only the launch state.
        window.EJS_hideSettings = [
          ...(window.EJS_hideSettings || []),
          "lockMouse",
          "keyboardInput",
          "rewindEnabled",
          "rewind-granularity",
        ];
        let emulator;
        const previous = Object.getOwnPropertyDescriptor(window, "EJS_emulator");
        Object.defineProperty(window, "EJS_emulator", {
          configurable: true,
          get: () => emulator,
          set: (value) => {
            emulator = value;
            if (previous && previous.set) previous.set(value);
            if (!value) return;
            Object.defineProperty(value, "enableMouseLock", { configurable: true, get: () => false, set: () => {} });
            // A stored choice reaches the core's config through this.
            Object.defineProperty(value, "rewindEnabled", { configurable: true, get: () => false, set: () => {} });
            const getSettingValue = value.getSettingValue;
            value.getSettingValue = function (name) {
              return name === "keyboardInput" ? "disabled" : getSettingValue.apply(this, arguments);
            };
          },
        });
      })();`;

export { N3DS_BUTTON_NAMES, N3DS_INPUT, N3DS_PICTURE_STYLE };
