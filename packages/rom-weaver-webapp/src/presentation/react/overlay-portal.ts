/**
 * Native modal siblings are inert regardless of z-index, and nothing outside the fullscreen element is drawn. An owner
 * scopes the modal lookup to its ancestors.
 */
const getOverlayPortalTarget = (owner?: Element | null): Element =>
  (owner === undefined
    ? (document.activeElement?.closest("dialog:modal") ??
      document.fullscreenElement ??
      document.querySelector("dialog:modal"))
    : owner?.closest("dialog:modal")) ??
  document.querySelector(".rw-app") ??
  document.body;

export { getOverlayPortalTarget };
