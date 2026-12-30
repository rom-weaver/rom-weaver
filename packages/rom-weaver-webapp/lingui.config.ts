import type { LinguiConfig } from "@lingui/conf";
import { formatter } from "@lingui/format-po";

const config: LinguiConfig = {
  locales: ["en", "es", "de", "pt-br", "id", "fr"],
  sourceLocale: "en",
  // A message with no pt-br, id, or fr translation resolves to English at compile time.
  fallbackLocales: { "pt-br": "en", id: "en", fr: "en" },
  catalogs: [
    {
      path: "<rootDir>/src/presentation/localization/locales/{locale}",
      include: ["<rootDir>/src"],
    },
  ],
  format: formatter({ lineNumbers: false }),
  compileNamespace: "ts",
};

export default config;
