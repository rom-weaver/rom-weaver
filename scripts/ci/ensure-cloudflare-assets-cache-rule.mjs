#!/usr/bin/env node

import process from "node:process";
import { DISCOVERY_ROUTES } from "../../packages/rom-weaver-webapp/functions/discovery-routes.js";
import { MARKDOWN_ROUTES } from "../../packages/rom-weaver-webapp/functions/markdown-routes.js";
import { PRECACHE_REQUEST_HEADER } from "../../packages/rom-weaver-webapp/src/webapp/pwa/precache-request-header.mjs";
import { setTimeout } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const HOST_CLAUSE = '(http.host in {"rom-weaver.com" "beta.rom-weaver.com" "nightly.rom-weaver.com"})';
const PRECACHE_HEADER = PRECACHE_REQUEST_HEADER.toLowerCase();
// Error and redirect responses MUST NOT be cached.
const UNCACHED_ERROR_TTL = [{ status_code_range: { from: 300, to: 599 }, value: -1 }];
const pathIn = (routes) => `http.request.uri.path in {${routes.map(({ path }) => JSON.stringify(path)).join(" ")}}`;

export const CACHE_RULE_DESCRIPTION = "rom-weaver: cache immutable /assets (managed by ci.yml)";
export const CACHE_RULE_EXPRESSION =
  `${HOST_CLAUSE} and starts_with(http.request.uri.path, "/assets/")`;

export const PAGE_CACHE_RULE_DESCRIPTION = "rom-weaver: cache negotiated pages (managed by ci.yml)";
const MAX_EXPRESSION_LENGTH = 4096;
const PAGE_CACHE_ACTION_PARAMETERS = {
  cache: true,
  edge_ttl: {
    mode: "respect_origin",
    status_code_ttl: UNCACHED_ERROR_TTL,
  },
  // Browsers MUST revalidate stable page URLs because zone purges cannot clear browser caches.
  // https://developers.cloudflare.com/cache/how-to/cache-rules/settings/#browser-ttl
  browser_ttl: { mode: "respect_origin" },
  // Accept MUST remain unchanged because quality values select the representation.
  // https://developers.cloudflare.com/cache/concepts/vary/
  vary: {
    default: { action: "bypass" },
    headers: { accept: { action: "passthrough" }, "accept-encoding": { action: "normalize" } },
  },
};

// Cloudflare rejects a rule expression longer than 4,096 characters, so the exact
// published-page list is split across as many rules as fit within that limit.
const PAGE_CACHE_RULE_EXPRESSIONS = (() => {
  const chunks = [];
  let chunk = [];
  for (const route of MARKDOWN_ROUTES) {
    const candidate = [...chunk, route];
    if (chunk.length > 0 && `${HOST_CLAUSE} and ${pathIn(candidate)}`.length > MAX_EXPRESSION_LENGTH) {
      chunks.push(chunk);
      chunk = [route];
    } else {
      chunk = candidate;
    }
  }
  if (chunk.length > 0) chunks.push(chunk);
  return Object.freeze(chunks.map((routes) => `${HOST_CLAUSE} and ${pathIn(routes)}`));
})();

export const DISCOVERY_CACHE_RULE_DESCRIPTION = "rom-weaver: cache MCP discovery documents (managed by ci.yml)";
export const DISCOVERY_CACHE_RULE_EXPRESSION = `${HOST_CLAUSE} and ${pathIn(DISCOVERY_ROUTES)}`;

export const PRECACHE_CACHE_RULE_DESCRIPTION = "rom-weaver: cache offline-copy directory pages (managed by ci.yml)";
export const PRECACHE_CACHE_RULE_EXPRESSION =
  `${HOST_CLAUSE} and ends_with(http.request.uri.path, "/") and any(http.request.headers["${PRECACHE_HEADER}"][*] eq "1")`;

export function precacheCacheRule() {
  return {
    description: PRECACHE_CACHE_RULE_DESCRIPTION,
    expression: PRECACHE_CACHE_RULE_EXPRESSION,
    action: "set_cache_settings",
    action_parameters: {
      cache: true,
      // The origin answers "no-cache", so the edge time to live (TTL) MUST override it.
      edge_ttl: {
        mode: "override_origin",
        default: 3600,
        status_code_ttl: UNCACHED_ERROR_TTL,
      },
      // The service worker MUST still receive the origin's "no-cache".
      browser_ttl: { mode: "respect_origin" },
      // Unlisted Vary headers fall back to "bypass". The root page also matches the page rule and
      // varies on Accept, so this rule MUST keep it passed through.
      // https://developers.cloudflare.com/cache/concepts/vary/
      vary: {
        default: { action: "bypass" },
        headers: {
          [PRECACHE_HEADER]: { action: "passthrough" },
          accept: { action: "passthrough" },
          "accept-encoding": { action: "normalize" },
        },
      },
    },
    enabled: true,
  };
}

const isPageCacheRuleDescription = (description) =>
  description === PAGE_CACHE_RULE_DESCRIPTION ||
  (typeof description === "string" && description.startsWith(`${PAGE_CACHE_RULE_DESCRIPTION} (`));

export function pageCacheRules() {
  return PAGE_CACHE_RULE_EXPRESSIONS.map((expression, index) => ({
    description: index === 0 ? PAGE_CACHE_RULE_DESCRIPTION : `${PAGE_CACHE_RULE_DESCRIPTION} (${index + 1})`,
    expression,
    action: "set_cache_settings",
    action_parameters: PAGE_CACHE_ACTION_PARAMETERS,
    enabled: true,
  }));
}

export function cacheRule() {
  return {
    description: CACHE_RULE_DESCRIPTION,
    expression: CACHE_RULE_EXPRESSION,
    action: "set_cache_settings",
    action_parameters: {
      cache: true,
      edge_ttl: {
        mode: "respect_origin",
        status_code_ttl: UNCACHED_ERROR_TTL,
      },
    },
    enabled: true,
  };
}

export function discoveryCacheRule() {
  return {
    description: DISCOVERY_CACHE_RULE_DESCRIPTION,
    expression: DISCOVERY_CACHE_RULE_EXPRESSION,
    action: "set_cache_settings",
    action_parameters: {
      cache: true,
      edge_ttl: {
        mode: "respect_origin",
        status_code_ttl: UNCACHED_ERROR_TTL,
      },
      // The zone's Browser Cache TTL setting MUST NOT extend the documents' one-hour max-age.
      browser_ttl: { mode: "respect_origin" },
    },
    enabled: true,
  };
}

const managedRules = () => [cacheRule(), ...pageCacheRules(), precacheCacheRule(), discoveryCacheRule()];

export async function ensureCacheRule({ zoneId, token, fetchImpl = globalThis.fetch, sleep = setTimeout }) {
  if (!zoneId) return "skipped";
  const api = `https://api.cloudflare.com/client/v4/zones/${zoneId}/rulesets/phases/http_request_cache_settings/entrypoint`;
  const headers = { Authorization: `Bearer ${token}` };
  let read;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    read = await fetchImpl(api, { headers, signal: AbortSignal.timeout(30000) });
    if (read.status < 500 || read.status > 599 || attempt === 2) break;
    // Discarding a failed body MUST NOT prevent retrying after an upstream disconnect.
    await read.body?.cancel().catch(() => undefined);
    const delay = 1000 * (attempt + 1);
    process.stderr.write(`Cloudflare cache ruleset read returned HTTP ${read.status}; retrying in ${delay} ms\n`);
    await sleep(delay);
  }
  if (read.status === 404) return installRule(api, headers, [], fetchImpl);
  const body = await read.json();
  if (read.status !== 200)
    throw new Error(`Cloudflare cache ruleset read returned HTTP ${read.status}\n${JSON.stringify(body, null, 2)}`);
  if (!body.success)
    throw new Error(`Cloudflare cache ruleset read was not successful\n${JSON.stringify(body, null, 2)}`);
  const rules = body.result?.rules || [];
  const managed = managedRules();
  const managedDescriptions = new Set(managed.map(({ description }) => description));
  const hasStalePageRule = rules.some(
    (rule) => isPageCacheRuleDescription(rule.description) && !managedDescriptions.has(rule.description),
  );
  if (
    !hasStalePageRule &&
    managed.every((desired) =>
      rules.some(
        (rule) =>
          rule.description === desired.description &&
          rule.expression === desired.expression &&
          rule.action === desired.action &&
          rule.enabled === desired.enabled &&
          isDeepStrictEqual(rule.action_parameters, desired.action_parameters),
      ),
    )
  )
    return "exists";
  return installRule(api, headers, rules, fetchImpl);
}

async function installRule(api, headers, rules, fetchImpl) {
  const managed = managedRules();
  const managedDescriptions = new Set(managed.map(({ description }) => description));
  const merged = [
    ...rules.filter((rule) => !managedDescriptions.has(rule.description) && !isPageCacheRuleDescription(rule.description)),
    ...managed,
  ];
  const response = await fetchImpl(api, {
    method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ rules: merged }),
  });
  const body = await response.json();
  if (response.status < 200 || response.status >= 300 || !body.success)
    throw new Error(`unexpected response installing zone cache rule:\n${JSON.stringify(body, null, 2)}`);
  return "installed";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await ensureCacheRule({
      zoneId: process.env.CLOUDFLARE_ZONE_ID,
      token: process.env.CLOUDFLARE_API_TOKEN,
    });
    process.stdout.write(
      result === "skipped"
        ? "::notice::CLOUDFLARE_ZONE_ID not set; skipping zone cache rule\n"
        : `zone cache rule ${result}\n`,
    );
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
