/**
 * The source files that decide the channel icons and social cards, relative to this package.
 * Every module `generate-channel-icons.mjs` reaches through local imports MUST be listed here and
 * in the lefthook `channel-icons` glob, or renders can go stale.
 */
export const CHANNEL_ICON_SOURCE_INPUTS = [
  "scripts/channel-icon-render-inputs.mjs",
  "scripts/generate-channel-icons.mjs",
  "scripts/optimize-png.mjs",
  "scripts/route-social-cards.mjs",
  "scripts/social-preview-encoders.mjs",
  "src/webapp/accent-palette.mjs",
  "src/webapp/app-route-path.mjs",
  "src/webapp/brand-mark-assets.mjs",
  "src/webapp/docs-routing.mjs",
  "src/webapp/escape-html.mjs",
  "src/webapp/workflow-seo-locales.mjs",
  "src/webapp/workflow-seo.mjs",
];
