/**
 * Places a pad's controls in the player, in CSS pixels. `below` puts the whole pad in a band under the picture, for a
 * screen held upright. `sides` puts half of it each side of the picture.
 */

import { CLUSTER_WIDTH, L3, R3, type PadControl, type PadKey, type PadSpec } from "./emulator-pad-layouts.ts";

type PadMode = "below" | "sides";

type PadArea = {
  mode: PadMode;
  width: number;
  /** The player's height. Only `sides` reads it. */
  height: number;
  /** The player's size choice. The pad stays smaller where the screen has no room for it. */
  size?: number;
  leftHanded?: boolean;
};

type PlacedPad = {
  controls: PadControl[];
  /** The height the pad takes under the picture. */
  band: number;
  /** The width the pad takes each side of the picture. */
  gutter: number;
};

const EDGE = 4;
const SHOULDER_HEIGHT = 40;
const SHOULDER_GAP = 8;
const SHOULDER_ROW = 50;
const MIDDLE_HEIGHT = 32;
const MIDDLE_ROW = 40;
const MIDDLE_WIDTH = 68;
/** Narrower, to fit between the two lower controls. */
const STACKED_WIDTH = 62;
/** The narrowest pad, two clusters and their margins, before it is drawn smaller. */
const BELOW_MIN_WIDTH = 2 * CLUSTER_WIDTH + 2 * EDGE;

type Box = { x: number; y: number; width: number; height: number };

const keyButton = ({ input, name, text }: PadKey, { x, y, width, height }: Box): PadControl => ({
  height,
  input,
  kind: "button",
  name,
  text,
  width,
  x,
  y,
});

/** A row of keys centred on `centre`. */
type Row = { centre: number; y: number; height: number; widthOf: (key: PadKey) => number };

const keyRow = (keys: readonly PadKey[], { centre, y, height, widthOf }: Row) => {
  const total = keys.reduce((sum, key) => sum + widthOf(key), 0) + SHOULDER_GAP * Math.max(0, keys.length - 1);
  let left = centre - total / 2;
  return keys.map((key) => {
    const width = widthOf(key);
    const placed = keyButton(key, { height, width, x: left + width / 2, y });
    left += width + SHOULDER_GAP;
    return placed;
  });
};

/** Shoulder buttons along the top of a column, against its outer edge. */
const shoulderRow = (keys: readonly PadKey[], column: number, side: "left" | "right") => {
  const widthOf = (key: PadKey) => key.width ?? (keys.length > 1 ? 80 : 100);
  const total = keys.reduce((sum, key) => sum + widthOf(key), 0) + SHOULDER_GAP * Math.max(0, keys.length - 1);
  const centre = side === "left" ? column + EDGE + total / 2 : column + CLUSTER_WIDTH - EDGE - total / 2;
  return keyRow(keys, { centre, height: SHOULDER_HEIGHT, widthOf, y: SHOULDER_HEIGHT / 2 });
};

const move = (control: PadControl, x: number, y: number): PadControl => ({
  ...control,
  x: control.x + x,
  y: control.y + y,
});

const scale = (control: PadControl, factor: number, x: number, y: number): PadControl => {
  const at = { x: x + control.x * factor, y: y + control.y * factor };
  if (control.kind === "button")
    return { ...control, ...at, height: control.height * factor, width: control.width * factor };
  if (control.kind === "dpad") return { ...control, ...at, size: control.size * factor };
  return { ...control, ...at, radius: control.radius * factor };
};

/** A stick, a D-pad or a stick-click button on the other side of its cluster. Face buttons keep their order. */
const mirror = (control: PadControl): PadControl =>
  control.kind === "button" && control.input !== L3 && control.input !== R3
    ? control
    : { ...control, x: CLUSTER_WIDTH - control.x };

/** The two clusters in the order the player's thumbs take them. */
const clustersOf = ({ left, right }: PadSpec, leftHanded: boolean) =>
  leftHanded
    ? [right, left].map(({ controls, height }) => ({ controls: controls.map(mirror), height }))
    : [left, right];

const shoulderHeight = ({ shoulders }: PadSpec) => (shoulders.left.length || shoulders.right.length ? SHOULDER_ROW : 0);

const placeBelow = (spec: PadSpec, { width, size = 1, leftHanded = false }: PadArea): PlacedPad => {
  const factor = Math.min(size, width / BELOW_MIN_WIDTH);
  // A hidden player has no width. The pad is placed again when it shows.
  const span = width / (factor || 1);
  const top = shoulderHeight(spec);
  const [first, second] = clustersOf(spec, leftHanded);
  if (!(first && second)) return { band: 0, controls: [], gutter: 0 };
  const rightColumn = span - EDGE - CLUSTER_WIDTH;
  const height = Math.max(first.height, second.height);
  const controls: PadControl[] = [
    ...shoulderRow(spec.shoulders.left, EDGE, "left"),
    ...shoulderRow(spec.shoulders.right, rightColumn, "right"),
    ...first.controls.map((control) => move(control, EDGE, top)),
    ...second.controls.map((control) => move(control, rightColumn, top)),
  ];
  const tall = (cluster: PadSpec["left"]) => cluster.height > 200;
  const lower = top + 206;
  let used = top + height;
  if (tall(first) && tall(second)) {
    // Between the two lower controls, one above the other.
    spec.middle.forEach((key, index) => {
      const y = lower + (index - (spec.middle.length - 1) / 2) * 38;
      controls.push(keyButton(key, { height: MIDDLE_HEIGHT, width: STACKED_WIDTH, x: span / 2, y }));
    });
  } else if (tall(first) || tall(second)) {
    // Under the shorter cluster.
    const column = tall(first) ? rightColumn : EDGE;
    const centre = column + CLUSTER_WIDTH / 2;
    controls.push(...keyRow(spec.middle, { centre, height: MIDDLE_HEIGHT, widthOf: () => 52, y: lower }));
  } else {
    const y = used + MIDDLE_HEIGHT / 2;
    controls.push(...keyRow(spec.middle, { centre: span / 2, height: MIDDLE_HEIGHT, widthOf: () => MIDDLE_WIDTH, y }));
    used += MIDDLE_ROW;
  }
  return {
    band: Math.ceil((used + SHOULDER_GAP) * factor),
    controls: controls.map((control) => scale(control, factor, 0, 0)),
    gutter: 0,
  };
};

const placeSides = (spec: PadSpec, { width, height, size = 1, leftHanded = false }: PadArea): PlacedPad => {
  const room = Math.min(230, Math.max(160, width * 0.22));
  const top = shoulderHeight(spec);
  const [first, second] = clustersOf(spec, leftHanded);
  if (!(first && second)) return { band: 0, controls: [], gutter: 0 };
  const clusters = Math.max(first.height, second.height);
  const column = top + clusters + MIDDLE_ROW;
  const factor = Math.max(0.5, Math.min(size, (room - EDGE) / CLUSTER_WIDTH, (height - 2 * EDGE) / column));
  const spare = Math.max(0, height - column * factor - 2 * EDGE);
  const y = EDGE + spare * 0.6;
  const rightX = width - EDGE - CLUSTER_WIDTH * factor;
  const half = Math.ceil(spec.middle.length / 2);
  const middleY = top + clusters + MIDDLE_HEIGHT / 2;
  const under = (keys: readonly PadKey[]) =>
    keyRow(keys, { centre: CLUSTER_WIDTH / 2, height: MIDDLE_HEIGHT, widthOf: () => MIDDLE_WIDTH, y: middleY });
  const firstColumn = [
    ...shoulderRow(spec.shoulders.left, 0, "left"),
    ...first.controls.map((control) => move(control, 0, top)),
    ...under(spec.middle.slice(0, half)),
  ];
  const secondColumn = [
    ...shoulderRow(spec.shoulders.right, 0, "right"),
    ...second.controls.map((control) => move(control, 0, top)),
    ...under(spec.middle.slice(half)),
  ];
  return {
    band: 0,
    controls: [
      ...firstColumn.map((control) => scale(control, factor, EDGE, y)),
      ...secondColumn.map((control) => scale(control, factor, rightX, y)),
    ],
    gutter: Math.ceil(CLUSTER_WIDTH * factor + 2 * EDGE),
  };
};

const placePad = (spec: PadSpec, area: PadArea): PlacedPad =>
  area.mode === "below" ? placeBelow(spec, area) : placeSides(spec, area);

export type { PadArea, PadMode };
export { placePad };
