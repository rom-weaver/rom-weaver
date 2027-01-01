import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatter } from "@lingui/format-po";
import { describe, expect, it } from "vitest";

const read = (relativePath: string) => readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8");

/**
 * Source messages as `messages.ts` writes them. The file is oxfmt-formatted, so
 * every call is `msg({ id: "...", message: "..." })`, on one line or split
 * across lines, with a single-quoted message where the text holds double
 * quotes. Calls this pattern misses are counted, not skipped, so a new shape
 * fails the test instead of quietly escaping it.
 */
const STRING = String.raw`"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'`;
const MESSAGE_CALL = new RegExp(String.raw`\bmsg\(\{\s*id: (${STRING}),\s*message:\s*(${STRING}),?\s*\}\)`, "gu");

/** A JS string literal's value; a single-quoted one is rewritten as JSON first. */
const literalValue = (literal: string) =>
  JSON.parse(
    literal.startsWith("'") ? `"${literal.slice(1, -1).replaceAll("\\'", "'").replaceAll('"', '\\"')}"` : literal,
  ) as string;

const readSourceMessages = () => {
  const source = read("../../src/presentation/localization/messages.ts");
  const calls = source.match(/\bmsg\(\{/gu)?.length ?? 0;
  const messages = new Map<string, string>();
  for (const match of source.matchAll(MESSAGE_CALL)) {
    messages.set(literalValue(match[1] as string), literalValue(match[2] as string));
  }
  return { calls, messages };
};

const readEnglishCatalog = async () => {
  const catalog = await formatter({ lineNumbers: false }).parse(
    read("../../src/presentation/localization/locales/en.po"),
    {
      filename: "en.po",
      locale: "en",
      sourceLocale: "en",
    },
  );
  return catalog ?? {};
};

/** Source and build scripts, without tests and the message catalogs. */
const readCode = () =>
  ["../../src", "../../scripts"]
    .flatMap((folder) => {
      const root = fileURLToPath(new URL(folder, import.meta.url));
      return readdirSync(root, { recursive: true, encoding: "utf8" })
        .filter((file) => /\.(?:mjs|tsx?)$/u.test(file) && !/\.test\.|[\\/]locales[\\/]|messages\.ts$/u.test(file))
        .map((file) => readFileSync(join(root, file), "utf8"));
    })
    .join("\n");

/** Messages that only `localization-ui.test.ts` reads. */
const TEST_ONLY_IDS = new Set(["ui.theme.toDark", "ui.theme.toLight", "ui.tools.log"]);

describe("English source catalog", () => {
  // Knip sees `messages.ts` as one export, so it misses messages that lost their last reader.
  it("holds no message that the code never names", () => {
    const code = readCode();
    // A template such as `ui.about.${key}Title` counts as a reader of every `ui.about.` message.
    // `${string}` is a type, which reads nothing.
    // `settings.${key}` and `error.${code}` cover their whole groups, so a dead message there passes.
    const builtPrefixes = [...code.matchAll(/`((?:ui|settings|error)\.(?:[\w.-]*\.)?)\$\{(?!string\})/gu)].map(
      (match) => match[1] ?? "",
    );
    // Any quoted dotted name counts as a reader, such as "ui.log.tabStorage".
    const quotedIds = new Set([...code.matchAll(/["'`]([\w-]+(?:\.[\w-]+)+)["'`]/gu)].map((match) => match[1]));
    const unused = [...readSourceMessages().messages.keys()].filter(
      (id) => !(quotedIds.has(id) || TEST_ONLY_IDS.has(id) || builtPrefixes.some((prefix) => id.startsWith(prefix))),
    );
    expect(unused).toEqual([]);
  });

  it("reads every message call in messages.ts", () => {
    const { calls, messages } = readSourceMessages();
    expect(calls).toBeGreaterThan(0);
    expect(messages.size).toBe(calls);
  });

  // `en.po` is what ships: the app renders compiled catalogs, never messages.ts.
  // `lingui extract` keeps an existing English translation unless it runs with
  // --overwrite, so rewording a message without that flag leaves the old copy
  // live while the source reads as fixed.
  it("ships each English message as messages.ts writes it", async () => {
    const { messages } = readSourceMessages();
    const catalog = await readEnglishCatalog();
    const stale = [...messages]
      .filter(([id, message]) => catalog[id]?.translation !== message)
      .map(([id, message]) => ({ catalog: catalog[id]?.translation, id, source: message }));
    expect(stale).toEqual([]);
  });
});
