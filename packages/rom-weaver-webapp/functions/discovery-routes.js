// The GET discovery documents that the Functions under `.well-known/` and `mcp/` serve,
// with the `discoveryResponse` kind each one answers with.
export const DISCOVERY_ROUTES = Object.freeze([
  { path: "/.well-known/ard.json", kind: "catalog" },
  { path: "/.well-known/ai-catalog.json", kind: "catalog" },
  { path: "/.well-known/mcp/server-card.json", kind: "legacy" },
  { path: "/mcp/server-card", kind: "card" },
]);
