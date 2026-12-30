export const SHEET_NAME = /\.(?:cue|gdi)$/i;
export const RAW_TRACK_NAME = /\.(?:bin|raw|wav)$/i;
export const IMG_NAME = /\.img$/i;

export const needsDiscCompanions = (name: string) =>
  SHEET_NAME.test(name) || RAW_TRACK_NAME.test(name) || IMG_NAME.test(name);
