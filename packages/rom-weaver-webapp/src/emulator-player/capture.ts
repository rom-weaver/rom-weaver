import type { Player } from "./player.ts";

type Picture = { format: string; screenshot: Uint8Array<ArrayBuffer> };

const isTurned = (player: Player): boolean => Number(player.getSettingValue("videoRotation") ?? 0) % 2 === 1;

const gameAspect = (player: Player): number => {
  const aspect = player.gameManager?.getVideoDimensions("aspect") || 4 / 3;
  return isTurned(player) ? 1 / aspect : aspect;
};

/** The game's own part of the canvas, without the black bars. RetroArch draws it at the top of a tall canvas. */
const gameArea = (canvas: HTMLCanvasElement, aspect: number) => {
  const width = Math.min(canvas.width, canvas.height * aspect);
  const height = width / aspect;
  const top = canvas.height > canvas.width ? 0 : (canvas.height - height) / 2;
  return { height, left: (canvas.width - width) / 2, top, width };
};

const encode = (canvas: HTMLCanvasElement, format: string): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("The picture could not be encoded"));
      },
      `image/${format}`,
      1,
    );
  });

const enlarge = async (picture: Blob, scale: number, format: string, player: Player): Promise<Blob> => {
  const { height, width } = gameArea(player.frontend.canvas, gameAspect(player));
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("The picture could not be drawn");
  context.imageSmoothingEnabled = false;
  const image = await createImageBitmap(picture);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return encode(canvas, format);
};

/** The picture that RetroArch takes of the game, without the player's own scaling. */
const takeCorePicture = async (player: Player): Promise<Picture> => {
  if (!player.gameManager) throw new Error("No game is running");
  const blob = new Blob([await player.gameManager.screenshot()], { type: "image/png" });
  const scale = Number(player.getSettingValue("screenshotUpscale") ?? player.capture.photo.upscale);
  if (scale <= 1) return { format: "png", screenshot: new Uint8Array(await blob.arrayBuffer()) };
  const format = player.getSettingValue("screenshotFormat") ?? player.capture.photo.format;
  const large = await enlarge(blob, scale, format, player);
  return { format, screenshot: new Uint8Array(await large.arrayBuffer()) };
};

const gameSound = (player: Player): MediaStreamTrack[] => {
  const sound = player.Module?.AL?.currentCtx;
  if (!sound?.audioCtx) return [];
  const gains = Object.values(sound.sources ?? {}).map(({ gain }) => gain);
  const destination = sound.audioCtx.createMediaStreamDestination();
  for (const gain of gains) gain.connect(destination);
  return destination.stream.getAudioTracks();
};

const saveVideo = (parts: Blob[], name: string) => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(parts));
  link.download = name;
  link.click();
};

const fileStamp = (date: Date): string =>
  date
    .toISOString()
    .replaceAll(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");

/** Records the game until the recorder is stopped, which downloads the video. */
const recordGame = (player: Player, baseName: string): MediaRecorder => {
  const { video } = player.capture;
  const chosen = (id: string, fallback: number) => Number(player.getSettingValue(id) ?? fallback);
  const format = player.getSettingValue("screenRecordFormat") ?? video.format;
  const scale = chosen("screenRecordUpscale", video.upscale);
  const source = player.frontend.canvas;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("The recording could not be drawn");
  let isRecording = true;
  const draw = () => {
    const { height, left, top, width } = gameArea(source, gameAspect(player));
    const size = { height: Math.round(height * scale), width: Math.round(width * scale) };
    // Setting a size clears the canvas, even when it stays the same.
    if (canvas.width !== size.width) canvas.width = size.width;
    if (canvas.height !== size.height) canvas.height = size.height;
    context.imageSmoothingEnabled = false;
    context.drawImage(source, left, top, width, height, 0, 0, canvas.width, canvas.height);
    if (isRecording) requestAnimationFrame(draw);
  };
  draw();
  const stream = canvas.captureStream(chosen("screenRecordFPS", video.fps));
  for (const track of gameSound(player)) stream.addTrack(track);
  const recorder = new MediaRecorder(stream, {
    audioBitsPerSecond: chosen("screenRecordAudioBitrate", video.audioBitrate),
    mimeType: `video/${format}`,
    videoBitsPerSecond: chosen("screenRecordVideoBitrate", video.videoBitrate),
  });
  const parts: Blob[] = [];
  recorder.addEventListener("dataavailable", ({ data }) => {
    parts.push(data);
  });
  recorder.addEventListener("stop", () => {
    isRecording = false;
    saveVideo(parts, `${baseName}-${fileStamp(new Date())}.${format}`);
  });
  recorder.start();
  return recorder;
};

export type { Picture };
export { recordGame, takeCorePicture };
