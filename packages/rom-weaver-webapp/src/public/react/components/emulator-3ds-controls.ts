/**
 * Nintendo 3DS controls. EmulatorJS has no 3DS scheme, so its generic touch gamepad has no circle pad, L, R, ZL, ZR or
 * C-stick, and labels A, B, X and Y as the buttons they are not. The numbers are the RetroPad inputs that the Azahar
 * core reads each 3DS control from.
 */

/** Rows of `EJS_VirtualGamepadSettings`. The circle pad is above the D-pad and the C-stick is below A, B, X and Y. */
const N3DS_GAMEPAD = `          { type: "button", text: "X", id: "x", location: "right", left: 40, top: 0, bold: true, input_value: 9 },
          { type: "button", text: "Y", id: "y", location: "right", left: 0, top: 40, bold: true, input_value: 1 },
          { type: "button", text: "A", id: "a", location: "right", left: 81, top: 40, bold: true, input_value: 8 },
          { type: "button", text: "B", id: "b", location: "right", left: 40, top: 80, bold: true, input_value: 0 },
          { type: "zone", id: "circle_pad", location: "left", left: "50%", top: "50%", joystickInput: true, inputValues: [16, 17, 18, 19] },
          { type: "dpad", id: "dpad", location: "left", joystickInput: false, inputValues: [4, 5, 6, 7] },
          { type: "zone", id: "c_stick", location: "right", left: "50%", top: "146%", joystickInput: true, inputValues: [20, 21, 22, 23] },
          { type: "button", text: "Select", id: "select", location: "center", left: 6, top: 0, fontSize: 15, block: true, input_value: 2 },
          { type: "button", text: "Start", id: "start", location: "center", left: 64, top: 0, fontSize: 15, block: true, input_value: 3 },
          { type: "button", text: "L", id: "l", location: "top", left: 10, fontSize: 20, bold: true, block: true, input_value: 10 },
          { type: "button", text: "ZL", id: "zl", location: "top", left: 51, fontSize: 20, bold: true, block: true, input_value: 12 },
          { type: "button", text: "R", id: "r", location: "top", right: 10, fontSize: 20, bold: true, block: true, input_value: 11 },
          { type: "button", text: "ZR", id: "zr", location: "top", right: 51, fontSize: 20, bold: true, block: true, input_value: 13 },`;

/** Names for the controls menu, keyed by RetroPad input. A, B, X, Y, Select and Start already have the right ones. */
const N3DS_BUTTON_NAMES = `          10: "L", 11: "R", 12: "ZL", 13: "ZR", 14: "HOME AND SWAP SCREENS", 15: "TOUCH PRESS",
          16: "CIRCLE PAD RIGHT", 17: "CIRCLE PAD LEFT", 18: "CIRCLE PAD DOWN", 19: "CIRCLE PAD UP",
          20: "C-STICK RIGHT", 21: "C-STICK LEFT", 22: "C-STICK DOWN", 23: "C-STICK UP",`;

/**
 * Keeps the touch controls within 300px of the player's bottom edge. Upright, the two screens end above that band. Sideways,
 * Select and Start sit beside the shoulder buttons so they stay off the bottom screen.
 */
const N3DS_CONTROLS_STYLE = `
      #game .ejs_virtualGamepad_parent{bottom:0}
      #game .ejs_virtualGamepad_left,#game .ejs_virtualGamepad_right{bottom:135px}
      #game .ejs_virtualGamepad_top{bottom:300px}
      #game .ejs_virtualGamepad_bottom{bottom:270px;pointer-events:none}
      #game .ejs_virtualGamepad_bottom .ejs_virtualGamepad_button{pointer-events:auto}
      #game .b_l,#game .b_zl,#game .b_r,#game .b_zr{width:38px}
      #game .b_select,#game .b_start{width:54px}
      #game .b_dpad .ejs_dpad_main{top:142px;left:12px;width:100px;height:100px}
      @media (orientation:portrait) and (pointer:coarse){html.rw-touch-pad #game .ejs_canvas{height:calc(100% - 300px)}}
      @media (orientation:landscape){#game .ejs_virtualGamepad_bottom{left:0;width:100%;margin:0}
      #game .b_select{left:93px!important}#game .b_start{left:auto!important;right:93px}}`;

/** The touch screen is the picture, so the picture MUST take presses. EmulatorJS turns them off on a touch device. */
const N3DS_PICTURE_STYLE = `
      #game .ejs_canvas.ejs-canvas-no-pointer{pointer-events:auto}`;

/** Make the 3DS touch screen follow fingers and the mouse, and keys press buttons. MUST run before `loader.js`. */
const N3DS_INPUT = `
      (() => {
        const isPicture = (target) => !!target && !!target.classList && target.classList.contains("ejs_canvas");
        // RetroArch reads every finger on the page and takes the first one as the touch screen's, so a held button
        // hides a tap on the picture. Its listeners on the picture get only the picture's own fingers.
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
        // a click, and a locked mouse has no place on the touch screen. It sends keys to the core as a keyboard instead
        // of as buttons, and a 3DS has no keyboard. Neither setting is offered, and a stored choice does not count.
        window.EJS_hideSettings = [...(window.EJS_hideSettings || []), "lockMouse", "keyboardInput"];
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
            const getSettingValue = value.getSettingValue;
            value.getSettingValue = function (name) {
              return name === "keyboardInput" ? "disabled" : getSettingValue.apply(this, arguments);
            };
          },
        });
      })();`;

export { N3DS_BUTTON_NAMES, N3DS_CONTROLS_STYLE, N3DS_GAMEPAD, N3DS_INPUT, N3DS_PICTURE_STYLE };
