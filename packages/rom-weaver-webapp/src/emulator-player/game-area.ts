/**
 * The game's own part of the canvas, without the black bars. RetroArch draws it at the top of a tall canvas. The page's
 * frame script embeds this function's source, so it MUST NOT use anything outside itself.
 */
const gameArea = (canvas: { height: number; width: number }, coreAspect: number | undefined, rotation: number) => {
  const landscapeAspect = coreAspect || 4 / 3;
  const aspect = rotation % 2 === 1 ? 1 / landscapeAspect : landscapeAspect;
  const width = Math.min(canvas.width, canvas.height * aspect);
  const height = width / aspect;
  const top = canvas.height > canvas.width ? 0 : (canvas.height - height) / 2;
  return { height, left: (canvas.width - width) / 2, top, width };
};

export { gameArea };
