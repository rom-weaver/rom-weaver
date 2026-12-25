// axe's `target-size` accepts a short control when a 24px circle at its center
// touches nothing else, so its result depends on how wide the system font draws
// nearby labels. This measures the area that responds to a tap, including halos
// and labels, and gives no credit for empty space.

const MIN_TARGET_PX = 24;
const STEP_PX = 0.5;
// Each side can read up to one step short when a control sits between whole pixels.
const TOLERANCE_PX = 2 * STEP_PX;
// Far enough from the center to prove the minimum without walking a whole row.
const REACH_PX = 40;

const CONTROL_SELECTOR = [
  "a[href]",
  "button",
  "input:not([type=hidden])",
  "select",
  "summary",
  "textarea",
  "[role=button]",
  "[role=checkbox]",
  "[role=combobox]",
  "[role=link]",
  "[role=menuitem]",
  "[role=option]",
  "[role=radio]",
  "[role=slider]",
  "[role=switch]",
  "[role=tab]",
].join(",");

// The dialog is meant to sit on top of its backdrop; the area around it stays tappable.
const BACKDROP_SELECTOR = ".rw-modal-backdrop";

const describeControl = (control) => {
  const id = control.id ? `#${control.id}` : "";
  const classes = [...control.classList].map((name) => `.${name}`).join("");
  const label = control.getAttribute("aria-label") || control.textContent.trim().slice(0, 30);
  return `${control.localName}${id}${classes} "${label}"`;
};

const tapSurfaces = (control) =>
  [control, ...(control.labels ?? [])].filter((element) => getComputedStyle(element).pointerEvents !== "none");

const acceptsTaps = (control) =>
  !control.closest("[inert]") &&
  control.checkVisibility({ visibilityProperty: true }) &&
  tapSurfaces(control).length > 0;

/** WCAG 2.5.8 exempts a link whose height is set by the text around it. */
const isLinkInText = (control) => {
  if (control.localName !== "a" || getComputedStyle(control).display !== "inline") return false;
  let block = control.parentElement;
  while (getComputedStyle(block).display === "inline") block = block.parentElement;
  const surroundings = block.cloneNode(true);
  for (const link of surroundings.querySelectorAll("a")) link.remove();
  return /\p{L}/u.test(surroundings.textContent);
};

/** The control a tap at this point activates, following labels. */
const controlAt = (x, y) => {
  const target = document.elementFromPoint(x, y)?.closest(`${CONTROL_SELECTOR},label`);
  return target?.localName === "label" ? target.control : target;
};

const respondsAt = (control, x, y) => {
  const target = controlAt(x, y);
  return Boolean(target) && control.contains(target);
};

/** Distance from a point, along one axis direction, that still activates the control. */
const reach = (control, { x, y }, { dx, dy }) => {
  let distance = 0;
  while (distance < REACH_PX && respondsAt(control, x + dx * (distance + STEP_PX), y + dy * (distance + STEP_PX))) {
    distance += STEP_PX;
  }
  return distance;
};

const tapAreaAt = (control, box) => {
  const center = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  if (!respondsAt(control, center.x, center.y)) return { height: 0, middle: center, width: 0 };
  const up = reach(control, center, { dx: 0, dy: -1 });
  const down = reach(control, center, { dx: 0, dy: 1 });
  const left = reach(control, center, { dx: -1, dy: 0 });
  const right = reach(control, center, { dx: 1, dy: 0 });
  return {
    height: up + down,
    middle: { x: center.x + (right - left) / 2, y: center.y + (down - up) / 2 },
    width: left + right,
  };
};

const smallestSide = ({ height, width }) => Math.min(height, width);

/** Hidden inputs and off-screen links have no area to tap; a visible button or the keyboard reaches them. */
const isOutOfReach = ({ height, left, top, width }) => {
  const x = left + width / 2;
  const y = top + height / 2;
  const isInViewport = x >= 0 && x <= innerWidth && y >= 0 && y <= innerHeight;
  return Math.min(width, height) <= 1 || !isInViewport;
};

/** Another control that takes taps inside the 24px square at the middle of the tap area. */
const findIntruder = (control, { x, y }) => {
  const half = MIN_TARGET_PX / 2 - TOLERANCE_PX;
  return [-half, 0, half]
    .flatMap((dx) => [-half, 0, half].map((dy) => controlAt(x + dx, y + dy)))
    .find((other) => other && !control.contains(other) && !other.contains(control));
};

const findProblem = (control) => {
  control.scrollIntoView({ behavior: "instant", block: "center", inline: "center" });
  const boxes = tapSurfaces(control)
    .map((element) => element.getBoundingClientRect())
    .filter((box) => !isOutOfReach(box));
  if (boxes.length === 0) return null;
  const [largest] = boxes
    .map((box) => tapAreaAt(control, box))
    .sort((left, right) => smallestSide(right) - smallestSide(left));
  if (smallestSide(largest) < MIN_TARGET_PX - TOLERANCE_PX) {
    return `touch target ${largest.width}x${largest.height}px, needs ${MIN_TARGET_PX}px: ${describeControl(control)}`;
  }
  const intruder = findIntruder(control, largest.middle);
  return intruder ? `touch target of ${describeControl(control)} is covered by ${describeControl(intruder)}` : null;
};

/** One readable line per control in the document without a clear 24px square to tap. */
export const findTouchTargetProblems = () =>
  [...document.querySelectorAll(CONTROL_SELECTOR)]
    .filter((control) => acceptsTaps(control) && !isLinkInText(control) && !control.matches(BACKDROP_SELECTOR))
    .map(findProblem)
    .filter(Boolean);
