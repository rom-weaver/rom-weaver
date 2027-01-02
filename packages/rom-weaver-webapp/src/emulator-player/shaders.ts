import type { CoreFileSystem } from "./types.ts";

type ShaderPreset = {
  /** The GLSL source under `shaders/`. */
  file: string;
  label: string;
  /** The RetroArch preset. */
  preset: string;
};

const onePass = (file: string, isSmooth = false) =>
  `shaders = 1\n\nshader0 = "${file}"\nfilter_linear0 = ${isSmooth}\n`;
const scaleHq = (file: string) => `${onePass(file)}scale_type_0 = source\n`;

/** RetroArch shaders that a player can pick, by the name that saved settings hold. */
const SHADERS: Readonly<Record<string, ShaderPreset>> = {
  "2xScaleHQ.glslp": { file: "2xScaleHQ.glsl", label: "2xScaleHQ", preset: scaleHq("2xScaleHQ.glsl") },
  "4xScaleHQ.glslp": { file: "4xScaleHQ.glsl", label: "4xScaleHQ", preset: scaleHq("4xScaleHQ.glsl") },
  sabr: { file: "sabr-v3.0.glsl", label: "SABR", preset: onePass("sabr-v3.0.glsl") },
  "crt-aperture.glslp": { file: "crt-aperture.glsl", label: "CRT aperture", preset: onePass("crt-aperture.glsl") },
  "crt-easymode.glslp": { file: "crt-easymode.glsl", label: "CRT easymode", preset: onePass("crt-easymode.glsl") },
  "crt-geom.glslp": { file: "crt-geom.glsl", label: "CRT geom", preset: onePass("crt-geom.glsl") },
  "crt-mattias.glslp": { file: "crt-mattias.glsl", label: "CRT mattias", preset: onePass("crt-mattias.glsl") },
  "crt-beam": {
    file: "CRT-Beam.glsl",
    label: "CRT beam",
    preset: `${onePass("CRT-Beam.glsl", true)}wrap_mode0 = "clamp_to_border"\n`,
  },
  "crt-caligari": { file: "crt-caligari.glsl", label: "CRT caligari", preset: onePass("crt-caligari.glsl") },
  "crt-lottes": { file: "crt-lottes.glsl", label: "CRT lottes", preset: onePass("crt-lottes.glsl") },
  "crt-zfast": { file: "zfast_crt.glsl", label: "CRT zfast", preset: onePass("zfast_crt.glsl", true) },
  "crt-yeetron": { file: "yeetron.glsl", label: "CRT yeetron", preset: onePass("yeetron.glsl") },
  bicubic: { file: "bicubic.glsl", label: "Bicubic", preset: onePass("bicubic.glsl") },
  "mix-frames": { file: "mix_frames.glsl", label: "Mix frames", preset: onePass("mix_frames.glsl") },
};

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
