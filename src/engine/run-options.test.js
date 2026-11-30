/*
 * Copyright © 2026 Bottlify Project
 * Licensed under the Mozilla Public License, version 2.0
 * See LICENSE for details
 */

// The options a launch hands createApp, held to core's own checks. The launcher
// once passed `mode`, an option core had removed, and every game stopped at "the
// engine did not start": nothing here ran the two together. Core is read from
// the checkout beside this one, the revision the launcher is built against
// (`npm run dev:link`).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withConcurrency } from "../../../bottlify/modules/core/src/concurrency.js";
import { withCpuSetup, withKnownRoutines } from "../../../bottlify/modules/core/src/app.js";
import { windowsVersion }
  from "../../../bottlify/modules/core/src/layers/win32/kernel32/versions.js";
import { bundleStart } from "./bottle.js";
import { runOptions } from "./run-options.js";
import { normalise } from "../settings.js";

const CORE = new URL("../../../bottlify/modules/core/src/", import.meta.url);

/**
 * The names a block of JSDoc declares: `@property {type} [name]` lines at the top level of a
 * typedef (a dotted name is a field of another), the type's braces balanced.
 *
 * @param {string} block
 * @returns {string[]}
 */
function propertyNames(block) {
  // A type may run over several lines: the block as one text, its comment stars gone.
  const text = block.split("\n").map((line) => line.replace(/^\s*\* ?/, "")).join("\n");
  const names = [];
  for (let at = text.indexOf("@property {"); at !== -1; at = text.indexOf("@property {", at + 1)) {
    let depth = 0;
    let end = at + "@property ".length;
    for (; end < text.length; end++) {
      if (text[end] === "{") depth++;
      if (text[end] === "}" && --depth === 0) break;
    }
    const name = /^\s*\[?([A-Za-z_$][\w$]*)\]?(\s|$)/.exec(text.slice(end + 1));
    if (name) names.push(name[1]);
  }
  return names;
}

/**
 * Every option core's `createApp` takes through the page's own entry: the engine's
 * (AppOptions), what crosses to its worker (StartOptions' own keys) and what the host
 * itself reads (CreateAppOptions).
 */
function coreOptions() {
  const app = readFileSync(new URL("app-options.js", CORE), "utf8");
  const appBlock = app.slice(app.indexOf("@typedef {Object} AppOptions"));
  const names = new Set(propertyNames(appBlock.slice(0, appBlock.indexOf("*/"))));
  const messages = readFileSync(new URL("host/messages.js", CORE), "utf8");
  const start = messages.slice(messages.indexOf("@typedef {Omit<"),
    messages.indexOf("} StartOptions"));
  const ownKeys = start.slice(start.indexOf("executable: Uint8Array"));
  for (const own of ownKeys.matchAll(/^ \* {5}(\w+)\??:/gm)) {
    names.add(own[1]);
  }
  const create = readFileSync(new URL("host/create.js", CORE), "utf8");
  const host = create.slice(create.indexOf("@typedef {import"), create.indexOf("`host` is where"));
  for (const own of host.matchAll(/^ \* {5}(\w+)\??:/gm)) names.add(own[1]);
  return names;
}

/** What a launch of a bundle hands the engine, from the address's query. */
function launch(search = "", extra = {}) {
  const settings = normalise(null);
  const bundle = { id: "game", entry: "game.exe" };
  const started = bundleStart(bundle, settings, null);
  return runOptions({
    audio: null, backdrop: null, bundle, canvas: {}, corkConfig: {}, cpuConfig: {},
    decoder: null, disc: null, executable: new Uint8Array(4), graphicsConfig: {}, hooks: [],
    imagePath: started.imagePath, installKey: null, installMachine: "x86", interpretRange: null,
    layerIds: [], layers: [], localStorage: { getItem: () => null, setItem() {} },
    location: new URL(`https://launcher.test/${search}`), memoryAsked: 0, needed: new Set(),
    networking: null, on32: false, patchFiles: undefined, prefix: null, prefixFiles: [],
    query: new URLSearchParams(search), report() {}, screen: undefined, settings,
    sidecarHooks: undefined, started, stopped: () => false, storeRun: {}, unattended: null,
    watched: [], ...extra,
  });
}

/** What createApp does with its options before it builds anything. */
function checked(options) {
  // `auto` is settled from the program's own imports first (autoWindows).
  if (options.windows !== "auto") windowsVersion(options.windows);
  return withConcurrency(withCpuSetup(withKnownRoutines(options), { node: false,
    processors: 8 }), true);
}

const RUNS = {
  "a bundle": () => launch(),
  "an installation": () => launch("", { prefix: {}, bundle: undefined, started: null,
    imagePath: String.raw`C:\Setup\setup.exe`, prefixFiles: [{ path: "a", bytes: new Uint8Array(1) }] }),
  "a bundle on the address's own switches": () => launch(
    "?concurrency=4&cores=3&gpu=sm3&adapter=software&graphicsWorker=pixels&translate=0"
    + "&translateWorker=0&corkTimings=1&checkReads=1&interpretRange=0x401000,0x2000"
    + "&mp3=off&fog=off&log=call.gpu&logSize=5000&memory=512"),
};

for (const [name, build] of Object.entries(RUNS)) {
  test(`${name}: every option is one core has, and core's own checks accept them`, () => {
    const options = build();
    const known = coreOptions();
    const unknown = Object.keys(options).filter((key) => !known.has(key));
    assert.deepEqual(unknown, [],
      `options core does not have: ${unknown.join(", ")} (a removed one stops every game at`
      + " \"the engine did not start\")");
    const settled = checked(options);
    assert.ok([1, 2, 4].includes(settled.concurrency));
  });
}

test("core refuses an option it removed, and the check this test makes would say so", () => {
  const removed = { ...launch(), mode: "worker" };
  assert.throws(() => checked(removed), /unknown option mode "worker": it was removed/);
  assert.ok(Object.keys(removed).some((key) => !coreOptions().has(key)));
});
