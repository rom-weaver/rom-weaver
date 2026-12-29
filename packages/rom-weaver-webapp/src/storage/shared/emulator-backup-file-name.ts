const isStandaloneEmulatorSettingsFileName = (name: string): boolean =>
  /\.rw-emulator-settings(?: ?\(\d+\))?\.json$/i.test(name);

export { isStandaloneEmulatorSettingsFileName };
