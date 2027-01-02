import type { EMULATOR_SHADERS } from "../storage/browser/emulator-settings-schema.ts";
import type { CoreFileSystem } from "./types.ts";

type ShaderPreset = {
  /** The GLSL source under `shaders/`. */
  file: string;
  /** The RetroArch preset. */
  preset: string;
};

const onePass = (file: string, isSmooth = false) =>
  `shaders = 1\n\nshader0 = "${file}"\nfilter_linear0 = ${isSmooth}\n`;
const scaleHq = (file: string) => `${onePass(file)}scale_type_0 = source\n`;

type ShaderName = Exclude<(typeof EMULATOR_SHADERS)[number]["value"], "disabled">;

/** RetroArch shaders that a player can pick, by the name that saved settings hold. */
const SHADERS: Readonly<Record<string, ShaderPreset>> = {
  "2xScaleHQ.glslp": { file: "2xScaleHQ.glsl", preset: scaleHq("2xScaleHQ.glsl") },
  "4xScaleHQ.glslp": { file: "4xScaleHQ.glsl", preset: scaleHq("4xScaleHQ.glsl") },
  sabr: { file: "sabr-v3.0.glsl", preset: onePass("sabr-v3.0.glsl") },
  "crt-aperture.glslp": { file: "crt-aperture.glsl", preset: onePass("crt-aperture.glsl") },
  "crt-easymode.glslp": { file: "crt-easymode.glsl", preset: onePass("crt-easymode.glsl") },
  "crt-geom.glslp": { file: "crt-geom.glsl", preset: onePass("crt-geom.glsl") },
  "crt-mattias.glslp": { file: "crt-mattias.glsl", preset: onePass("crt-mattias.glsl") },
  "crt-beam": {
    file: "CRT-Beam.glsl",
    preset: `${onePass("CRT-Beam.glsl", true)}wrap_mode0 = "clamp_to_border"\n`,
  },
  "crt-caligari": { file: "crt-caligari.glsl", preset: onePass("crt-caligari.glsl") },
  "crt-lottes": { file: "crt-lottes.glsl", preset: onePass("crt-lottes.glsl") },
  "crt-zfast": { file: "zfast_crt.glsl", preset: onePass("zfast_crt.glsl", true) },
  "crt-yeetron": { file: "yeetron.glsl", preset: onePass("yeetron.glsl") },
  bicubic: { file: "bicubic.glsl", preset: onePass("bicubic.glsl") },
  "mix-frames": { file: "mix_frames.glsl", preset: onePass("mix_frames.glsl") },
} satisfies Record<ShaderName, ShaderPreset>;

/** The core compiles this preset when the shader is turned on. */
const PRESET_PATH = "/shader/shader.glslp";

/** Put a shader in the core's file system. The core reads the source beside the preset. */
const writeShader = async (FS: CoreFileSystem, { file, preset }: ShaderPreset, dataUrl: string) => {
  const sourcePath = `/shader/${file}`;
  if (!FS.analyzePath(sourcePath).exists) {
    const response = await fetch(`${dataUrl}shaders/${file}.txt`);
    if (!response.ok) throw new Error(`Could not download the shader ${file}: HTTP ${response.status}`);
    const source = new Uint8Array(await response.arrayBuffer());
    if (!FS.analyzePath("/shader").exists) FS.mkdir("/shader");
    FS.writeFile(sourcePath, source);
  }
  FS.writeFile(PRESET_PATH, preset);
};

export { SHADERS, writeShader };
