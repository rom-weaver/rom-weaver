import assert from "node:assert/strict";
import test from "node:test";

import {
  CACHE_RULE_DESCRIPTION,
  CACHE_RULE_EXPRESSION,
  cacheRule,
  DISCOVERY_CACHE_RULE_EXPRESSION,
  discoveryCacheRule,
  pageCacheRules,
  PAGE_CACHE_RULE_DESCRIPTION,
  precacheCacheRule,
  PRECACHE_CACHE_RULE_EXPRESSION,
  ensureCacheRule,
} from "./ensure-cloudflare-assets-cache-rule.mjs";
import { MARKDOWN_ROUTES } from "../../packages/rom-weaver-webapp/functions/markdown-routes.js";

test("does not cache asset errors and replaces the old rule", async () => {
  const oldRule = {
    description: CACHE_RULE_DESCRIPTION,
    expression: CACHE_RULE_EXPRESSION,
    action: "set_cache_settings",
    action_parameters: { cache: true, edge_ttl: { mode: "respect_origin" } },
    enabled: true,
  };
  const requests = [];
  const fetchImpl = async (url, options = {}) => {
    requests.push({ url, options });
    return {
      status: 200,
      json: async () =>
        options.method === "PUT" ? { success: true } : { success: true, result: { rules: [oldRule] } },
    };
  };

  assert.equal(await ensureCacheRule({ zoneId: "zone", token: "token", fetchImpl }), "installed");
  assert.equal(requests[1].options.method, "PUT");
  assert.deepEqual(JSON.parse(requests[1].options.body).rules, [
    cacheRule(),
    ...pageCacheRules(),
    precacheCacheRule(),
    discoveryCacheRule(),
  ]);
  assert.deepEqual(cacheRule().action_parameters.edge_ttl.status_code_ttl, [
    { status_code_range: { from: 300, to: 599 }, value: -1 },
  ]);
});

test("retries a transient HTML server error before reading the rules", async () => {
  const waits = [];
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) return new Response("upstream unavailable", { status: 500 });
    return Response.json({
      success: true,
      result: { rules: [cacheRule(), ...pageCacheRules(), precacheCacheRule(), discoveryCacheRule()] },
    });
  };
  assert.equal(
    await ensureCacheRule({
      zoneId: "zone",
      token: "token",
      fetchImpl,
      sleep: async (ms) => waits.push(ms),
    }),
    "exists",
  );
  assert.equal(calls, 2);
  assert.deepEqual(waits, [1000]);
});

test("limits retries and retains the final server error", async () => {
  const waits = [];
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return Response.json({ success: false, errors: [{ message: "internal server error" }] }, { status: 500 });
  };
  await assert.rejects(
    ensureCacheRule({
      zoneId: "zone",
      token: "token",
      fetchImpl,
      sleep: async (ms) => waits.push(ms),
    }),
    /HTTP 500[\s\S]*internal server error/,
  );
  assert.equal(calls, 3);
  assert.deepEqual(waits, [1000, 2000]);
});

test("does not retry permanent read failures", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return Response.json({ success: false }, { status: 403 });
  };
  await assert.rejects(
    ensureCacheRule({
      zoneId: "zone",
      token: "token",
      fetchImpl,
      sleep: async () => assert.fail("unexpected retry"),
    }),
    /HTTP 403/,
  );
  assert.equal(calls, 1);
});

test("does not repeat writes after an ambiguous server error", async () => {
  const methods = [];
  const fetchImpl = async (_url, options = {}) => {
    methods.push(options.method || "GET");
    if (options.method === "PUT") return Response.json({ success: false }, { status: 500 });
    return Response.json({ success: true, result: { rules: [] } });
  };
  await assert.rejects(
    ensureCacheRule({
      zoneId: "zone",
      token: "token",
      fetchImpl,
      sleep: async () => assert.fail("unexpected retry"),
    }),
    /installing zone cache rule/,
  );
  assert.deepEqual(methods, ["GET", "PUT"]);
});

test("retries even when the failed response body has already errored", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) {
      const body = new ReadableStream({
        start(controller) {
          controller.error(new Error("upstream body terminated"));
        },
      });
      return new Response(body, { status: 503 });
    }
    return Response.json({
      success: true,
      result: { rules: [cacheRule(), ...pageCacheRules(), precacheCacheRule(), discoveryCacheRule()] },
    });
  };
  assert.equal(await ensureCacheRule({ zoneId: "zone", token: "token", fetchImpl, sleep: async () => {} }), "exists");
  assert.equal(calls, 2);
});

test("page rules cache only published negotiated pages with raw Accept variants", () => {
  const rules = pageCacheRules();
  assert.ok(rules.length >= 2);
  for (const route of MARKDOWN_ROUTES) {
    assert.ok(
      rules.some((rule) => rule.expression.includes(JSON.stringify(route.path))),
      `page cache rule covers ${route.path}`,
    );
  }
  for (const rule of rules) {
    assert.ok(!rule.expression.includes("starts_with"));
    assert.ok(!rule.expression.includes("request.method"));
    assert.ok(rule.expression.length <= 4096, `${rule.description} length ${rule.expression.length}`);
    assert.deepEqual(rule.action_parameters.vary, {
      default: { action: "bypass" },
      headers: { accept: { action: "passthrough" }, "accept-encoding": { action: "normalize" } },
    });
    assert.equal(rule.action_parameters.edge_ttl.mode, "respect_origin");
    assert.deepEqual(rule.action_parameters.browser_ttl, { mode: "respect_origin" });
  }
  assert.equal(new Set(rules.map((rule) => rule.description)).size, rules.length);
});

test("precache rule caches only header-marked directory pages and keeps origin no-cache for browsers", () => {
  const { action_parameters: params } = precacheCacheRule();
  assert.ok(PRECACHE_CACHE_RULE_EXPRESSION.includes('ends_with(http.request.uri.path, "/")'));
  assert.ok(PRECACHE_CACHE_RULE_EXPRESSION.includes('any(http.request.headers["x-rom-weaver-precache"][*] eq "1")'));
  assert.deepEqual(params.edge_ttl, {
    mode: "override_origin",
    default: 3600,
    status_code_ttl: [{ status_code_range: { from: 300, to: 599 }, value: -1 }],
  });
  assert.deepEqual(params.browser_ttl, { mode: "respect_origin" });
  assert.deepEqual(params.vary, {
    default: { action: "bypass" },
    headers: {
      "x-rom-weaver-precache": { action: "passthrough" },
      accept: { action: "passthrough" },
      "accept-encoding": { action: "normalize" },
    },
  });
});

test("discovery rule caches the discovery documents but not the MCP endpoint, and keeps their browser max-age", () => {
  for (const path of [
    "/.well-known/ard.json",
    "/.well-known/ai-catalog.json",
    "/.well-known/mcp/server-card.json",
    "/mcp/server-card",
  ]) {
    assert.ok(DISCOVERY_CACHE_RULE_EXPRESSION.includes(JSON.stringify(path)), path);
  }
  assert.ok(!DISCOVERY_CACHE_RULE_EXPRESSION.includes('"/mcp"'));
  const { action_parameters: params } = discoveryCacheRule();
  assert.deepEqual(params.edge_ttl, {
    mode: "respect_origin",
    status_code_ttl: [{ status_code_range: { from: 300, to: 599 }, value: -1 }],
  });
  assert.deepEqual(params.browser_ttl, { mode: "respect_origin" });
});

test("removes stale numbered page cache rules when the chunk count changes", async () => {
  const stale = {
    ...pageCacheRules()[1],
    description: `${PAGE_CACHE_RULE_DESCRIPTION} (2 of 3)`,
  };
  let installed;
  const fetchImpl = async (_url, options = {}) => {
    if (options.method === "PUT") {
      installed = JSON.parse(options.body).rules;
      return Response.json({ success: true });
    }
    return Response.json({
      success: true,
      result: {
        rules: [cacheRule(), ...pageCacheRules(), stale, precacheCacheRule(), discoveryCacheRule()],
      },
    });
  };
  assert.equal(await ensureCacheRule({ zoneId: "zone", token: "token", fetchImpl }), "installed");
  assert.deepEqual(installed, [cacheRule(), ...pageCacheRules(), precacheCacheRule(), discoveryCacheRule()]);
});

test("reinstalls when the precache rule is missing", async () => {
  const requests = [];
  const result = await ensureCacheRule({
    zoneId: "zone",
    token: "token",
    fetchImpl: async (_url, options = {}) => {
      requests.push(options.method);
      return Response.json({ success: true, result: { rules: [cacheRule(), ...pageCacheRules()] } });
    },
  });
  assert.equal(result, "installed");
  assert.deepEqual(requests, [undefined, "PUT"]);
});

test("preserves unrelated rules and skips absent zone configuration", async () => {
  assert.equal(await ensureCacheRule({ fetchImpl: () => assert.fail("unexpected fetch") }), "skipped");
  const unrelated = { description: "owner rule", action: "set_cache_settings" };
  await ensureCacheRule({
    zoneId: "zone",
    token: "token",
    fetchImpl: async (_url, options) => {
      if (options.method === "PUT") {
        assert.deepEqual(JSON.parse(options.body).rules, [
          unrelated,
          cacheRule(),
          ...pageCacheRules(),
          precacheCacheRule(),
          discoveryCacheRule(),
        ]);
        return Response.json({ success: true });
      }
      return Response.json({ success: true, result: { rules: [unrelated, cacheRule()] } });
    },
  });
});
