/*
 * Copyright © 2026 Bottlify Project
 * Licensed under the Mozilla Public License, version 2.0
 * See LICENSE for details
 */

/**
 * The settings are the one part of the launcher that outlives the page, so they
 * are the one part that has to survive being wrong: a value hand-edited in
 * developer tools, a browser that keeps nothing, a key left behind by an older
 * shape of this file. Every one of those has to come back as a launcher that
 * runs rather than an engine handed a width of null.
 *
 * Each case takes its own copy of the module, because the settings are cached
 * after the first read -- which is the behaviour being tested in the last two.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

/**
 * A copy of the module with nothing remembered from another case.
 *
 * @param {number} nth
 */
function fresh(nth) {
  return import(`./settings.js?case=${nth}`);
}

/** @param {Record<string, string>} store */
function fakeStorage(store) {
  return {
    /** @param {string} key */
    getItem: (key) => (key in store ? store[key] : null),
    /** @param {string} key @param {string} value */
    setItem: (key, value) => { store[key] = value; },
    /** @param {string} key */
    removeItem: (key) => { delete store[key]; },
  };
}

/**
 * A stand-in for the window `saveSettings` dispatches on: Node's `globalThis`
 * has no `addEventListener`/`dispatchEvent` of its own, unlike the page this
 * module actually runs on.
 */
function fakeWindow() {
  const handlers = new Set();
  return {
    /** @param {string} _type @param {() => void} fn */
    addEventListener: (_type, fn) => handlers.add(fn),
    /** @param {string} _type @param {() => void} fn */
    removeEventListener: (_type, fn) => handlers.delete(fn),
    dispatchEvent: () => handlers.forEach((fn) => fn()),
  };
}

test("nothing stored is the launcher as it was before there was a panel", async () => {
  const { normalise, DEFAULTS } = await fresh(1);
  assert.deepEqual(normalise(null), DEFAULTS);
  assert.deepEqual(normalise("not an object"), DEFAULTS);
  assert.deepEqual(normalise({}), DEFAULTS);
});

test("a value the engine could not be handed is replaced, not passed on", async () => {
  const { normalise, DEFAULTS } = await fresh(2);

  // The shape a half-typed field or a hand-edited key leaves behind. None of
  // these may reach `createApp`: a width of null is a surface nobody can
  // allocate, and it would fail a long way from the panel that wrote it.
  const wrong = normalise({
    screen: { width: null, height: "tall", bitsPerPixel: 24 },
    maxFps: -1,
    quantum: 0,
    logCapacity: Number.NaN,
    logLevel: "shout",
    logAreas: "call.gpu",
    sound: "yes",
  });
  assert.deepEqual(wrong.screen, DEFAULTS.screen);
  assert.equal(wrong.maxFps, DEFAULTS.maxFps);
  assert.equal(wrong.quantum, DEFAULTS.quantum);
  assert.equal(wrong.logCapacity, DEFAULTS.logCapacity);
  assert.equal(wrong.logLevel, DEFAULTS.logLevel);
  assert.deepEqual(wrong.logAreas, []);
  assert.equal(wrong.sound, DEFAULTS.sound);
});

test("what a person actually chose is kept as chosen", async () => {
  const { normalise } = await fresh(3);
  const chosen = normalise({
    screen: { width: 1024, height: 768, bitsPerPixel: 16 },
    // Zero is a real answer here and must not read as absent: it means every
    // frame the guest presents.
    maxFps: 0,
    quantum: 20000,
    video: false,
    sound: false,
    traceStrings: false,
    cacheBundle: true,
    logLevel: "trace",
    logAreas: ["call.gpu", "call.com"],
    logCapacity: 40000,
    logOpen: true,
    logSection: "files",
  });
  assert.deepEqual(chosen.screen, { width: 1024, height: 768, bitsPerPixel: 32 },
    "the screen is not among what a person chooses");
  assert.equal(chosen.maxFps, 0);
  assert.equal(chosen.quantum, 20000);
  assert.equal(/** @type {any} */ (normalise({ engine: "emulator" })).engine, undefined,
    "the engine is not a choice any more: an old stored one is dropped");
  assert.equal(chosen.video, false);
  assert.equal(chosen.cacheBundle, true);
  assert.equal(chosen.logLevel, "trace");
  assert.deepEqual(chosen.logAreas, ["call.gpu", "call.com"]);
  assert.equal(chosen.logOpen, true);
  assert.equal(chosen.logSection, "files");
  assert.equal(normalise({ logSection: "nowhere" }).logSection, null,
    "a section the panel does not have is its list");
});

test("a saved setting is what the next visit reads back", async () => {
  const store = {};
  globalThis.localStorage = /** @type {any} */ (fakeStorage(store));

  const first = await fresh(4);
  first.saveSettings({ maxFps: 30, logAreas: ["call.gpu"] });

  // A second copy of the module is a second visit: it has nothing in memory and
  // has to find the choice in storage or it was never really saved.
  const second = await fresh(5);
  const held = second.loadSettings();
  assert.equal(held.maxFps, 30);
  assert.deepEqual(held.logAreas, ["call.gpu"]);
  assert.equal(held.quantum, second.DEFAULTS.quantum, "and everything else is untouched");

  delete globalThis.localStorage;
});

test("the language is the one the switch chose, or none until it is used", async () => {
  const { normalise, DEFAULTS, saveSettings } = await fresh(30);
  assert.equal(DEFAULTS.language, "");
  assert.equal(normalise({ language: "ru" }).language, "ru");
  assert.equal(normalise({ language: "de" }).language, "", "a language the interface lacks is none");

  const store = {};
  globalThis.localStorage = /** @type {any} */ (fakeStorage(store));
  saveSettings({ language: "en", developer: true });
  const next = await fresh(31);
  assert.equal(next.loadSettings().language, "en");
  assert.equal(next.loadSettings().developer, true);
  delete globalThis.localStorage;
});

test("developer mode and pausing behind another tab are off until chosen", async () => {
  const { normalise } = await fresh(32);
  assert.equal(normalise({}).developer, false);
  assert.equal(normalise({}).pauseWhenHidden, false);
  assert.equal(normalise({ developer: "yes" }).developer, false);
  assert.equal(normalise({ pauseWhenHidden: true }).pauseWhenHidden, true);
});

test("a bottle's last start is kept only as a moment, and the filters kept before are dropped", async () => {
  const { normalise } = await fresh(33);
  assert.deepEqual(normalise({ lastRun: { a: 1700000000000, b: "yesterday", c: -1, d: null } }).lastRun,
    { a: 1700000000000 });
  assert.deepEqual(normalise({ lastRun: "now" }).lastRun, {});
  const read = normalise({ libraryFilters: ["demo"], librarySort: "year-desc" });
  assert.equal("libraryFilters" in read, false);
  assert.equal("librarySort" in read, false);
});

test("a browser that keeps nothing still launches", async () => {
  globalThis.localStorage = /** @type {any} */ ({
    getItem: () => { throw new Error("site data is blocked"); },
    setItem: () => { throw new Error("site data is blocked"); },
    removeItem: () => { throw new Error("site data is blocked"); },
  });

  const { loadSettings, saveSettings, storagePersists, DEFAULTS } = await fresh(6);
  assert.deepEqual(loadSettings(), DEFAULTS, "reading through a refusal is the defaults");
  assert.equal(storagePersists(), false, "and the panel is told so, so it can say so");

  // The change still takes effect for this visit: refusing to apply it because
  // it cannot be remembered would make a private window a launcher whose
  // settings do nothing.
  assert.equal(saveSettings({ maxFps: 24 }).maxFps, 24);
  assert.equal(loadSettings().maxFps, 24);

  delete globalThis.localStorage;
});

test("a stored blob that is not settings at all is ignored", async () => {
  globalThis.localStorage = /** @type {any} */ (fakeStorage({ "bottlify.settings": "{ not json" }));
  const { loadSettings, DEFAULTS } = await fresh(7);
  assert.deepEqual(loadSettings(), DEFAULTS);
  delete globalThis.localStorage;
});

test("every bottle starts on 1024x768 at 32 bits, and no screen is written down", async () => {
  const store = {};
  globalThis.localStorage = /** @type {any} */ (fakeStorage(store));

  const first = await fresh(8);
  const screen = { width: 1024, height: 768, bitsPerPixel: 32 };
  assert.deepEqual(first.loadSettings().screen, screen);
  // A screen an earlier launcher stored is not one any more.
  const saved = first.saveSettings({ screen: { width: 1920, height: 1080, bitsPerPixel: 16 } });
  assert.deepEqual(saved.screen, screen);
  assert.equal(JSON.parse(store["bottlify.settings"]).screen, undefined);

  const second = await fresh(9);
  assert.deepEqual(second.loadSettings().screen, screen);

  delete globalThis.localStorage;
});

test("volume is kept only inside [0, 1], and mute is its own flag", async () => {
  const { normalise, DEFAULTS } = await fresh(11);
  assert.equal(normalise({ volume: 0.3 }).volume, 0.3);
  assert.equal(normalise({ volume: -1 }).volume, DEFAULTS.volume, "out of range falls back");
  assert.equal(normalise({ volume: 2 }).volume, DEFAULTS.volume);
  assert.equal(normalise({ volume: "loud" }).volume, DEFAULTS.volume);
  assert.equal(normalise({ muted: true, volume: 0.8 }).volume, 0.8,
    "muted does not touch the volume it would return to");
});

test("saving a setting tells whoever is reading the store live", async () => {
  globalThis.localStorage = /** @type {any} */ (fakeStorage({}));
  Object.assign(globalThis, fakeWindow());
  const { CHANGED, saveSettings } = await fresh(12);
  let heard = 0;
  globalThis.addEventListener(CHANGED, () => { heard += 1; });
  saveSettings({ muted: true });
  assert.equal(heard, 1, "a running session's speaker has nothing else telling it to reread the store");
  delete globalThis.localStorage;
  delete globalThis.addEventListener;
  delete globalThis.removeEventListener;
  delete globalThis.dispatchEvent;
});

test("an earlier launcher's file edits are kept by bundle until the patch takes them", async () => {
  // The patch over a bottle (engine/patches.js) adopts these the first time
  // it is opened; until then they are read as they were written.
  const { normalise } = await fresh(9);
  const settings = normalise({
    bottleFiles: {
      "world-of-warcraft-classic": { "realmlist.wtf": "set realmlist play.example", "": "dropped" },
      "other": "not an object",
      "empty": {},
    },
  });
  assert.deepEqual(settings.bottleFiles, {
    "world-of-warcraft-classic": { "realmlist.wtf": "set realmlist play.example" },
  });
});

test("a bottle's Windows and graphics are the person's, else its manifest's, else the defaults", async () => {
  const { normalise, bottleConfigFor } = await fresh(10);
  const settings = normalise({
    bottleConfig: {
      benchmark: { windows: "win98", graphics: "directx7" },
      game: { graphics: "all" },
      other: "not an object",
      unknown: { graphics: "d3d8" },
    },
  });
  assert.deepEqual(settings.bottleConfig, {
    benchmark: { graphics: "directx7" },
    game: { graphics: "all" },
  }, "only names the engine knows are kept");
  assert.deepEqual(bottleConfigFor(settings, { id: "benchmark", windows: "win2000" }),
    { windows: "win2000", graphicsApi: "directx7", gpuProfile: "host", machine: "x86" });
  assert.deepEqual(bottleConfigFor(settings, { id: "game", graphics: "directx8" }),
    { windows: "auto", gpuProfile: "host", machine: "x86" }, "every API chosen over the manifest's one passes none");
  assert.deepEqual(bottleConfigFor(settings, { id: "plain", graphics: "directx9" }),
    { windows: "auto", graphicsApi: "directx9", gpuProfile: "host", machine: "x86" },
    "the manifest's own when the person chose nothing");
  assert.deepEqual(bottleConfigFor(settings, { id: "plain" }), { windows: "auto", gpuProfile: "host", machine: "x86" },
    "the Windows the program was made for (the engine reads it) and the browser's GPU, unless chosen");
  assert.equal(bottleConfigFor(settings, { id: "steam-70", windows: "winxp", steam: { appId: 70 } })
    .windows, "winxp", "a manifest's own over automatic");
  assert.equal(bottleConfigFor(normalise({ bottleConfig: { mine: { windows: "win10" } } }), { id: "mine" })
    .windows, "win10", "a person's own choice over automatic");
  const chosen = normalise({ bottleConfig: { mine: { shaders: "sm1" }, junk: { shaders: "sm9" } } });
  assert.deepEqual(chosen.bottleConfig, { mine: { shaders: "sm1" } });
  assert.equal(bottleConfigFor(chosen, { id: "mine", shaders: "sm3" }).gpuProfile, "sm1",
    "the person's profile over the manifest's");
  assert.equal(bottleConfigFor(chosen, { id: "theirs", shaders: "sm3" }).gpuProfile, "sm3");
});

test("a bottle's memory is its own, else the general setting's, and only a size offered", async () => {
  const { normalise, memorySizeFor, DEFAULTS } = await fresh(11);
  assert.equal(DEFAULTS.memory, 2048, "a 32-bit machine's: all a 32-bit Windows gives a program");
  const settings = normalise({
    memory: 1024,
    bottleConfig: { small: { memory: 512 }, odd: { memory: 3000 } },
  });
  assert.equal(memorySizeFor(settings, { id: "small" }), 512 * 1024 * 1024);
  assert.equal(memorySizeFor(settings, { id: "odd" }), 1024 * 1024 * 1024,
    "a size not offered is not kept");
  assert.equal(memorySizeFor(settings, { id: "plain" }), 1024 * 1024 * 1024);
  assert.equal(normalise({ memory: 999 }).memory, 2048);
});

test("a bottle's machine is the one it was installed on, and nothing here changes it", async () => {
  const { normalise, memorySizeFor, machineFor, bottleConfigFor, DEFAULTS } = await fresh(11);
  const settings = normalise({
    memory: 1536,
    memory64: 8192,
    bottleConfig: { old: { memory: 4096, machine: "amd64" }, wide: { memory: 2048 },
      big: { memory: 8192, machine: "x86" } },
  });
  // A bottle that says nothing was installed on a 32-bit machine: every one before the field.
  assert.equal(machineFor(settings, { id: "old" }), "x86", "a choice stored here does not widen it");
  assert.equal(machineFor(settings, { id: "big", machine: "amd64" }), "amd64",
    "nor narrow it");
  assert.equal(bottleConfigFor(settings, { id: "big", machine: "amd64" }).machine, "amd64",
    "the engine is told it rather than working it out from the memory");
  assert.equal(bottleConfigFor(settings, { id: "old" }).machine, "x86");
  // Memory of the machine's own: up to 2 GB on x86, 4 or 8 GB on x64.
  assert.equal(memorySizeFor(settings, { id: "old" }), 1536 * 1024 * 1024,
    "four gigabytes is no 32-bit machine's: the general setting");
  assert.equal(memorySizeFor(settings, { id: "big", machine: "amd64" }), 8192 * 1024 * 1024);
  assert.equal(memorySizeFor(settings, { id: "wide", machine: "amd64" }), 8192 * 1024 * 1024,
    "two gigabytes is no 64-bit machine's: the general setting for one");
  assert.equal(DEFAULTS.memory64, 4096);
  assert.equal(normalise({ memory: 4096 }).memory, 2048, "a 32-bit machine has 2 GB at most");
  assert.equal(normalise({ memory64: 2048 }).memory64, 4096);
  assert.equal(normalise({ bottleConfig: { a: { machine: "amd64" } } }).bottleConfig.a, undefined,
    "a machine is not a choice kept for a bottle");
});

test("a bottle starts a game's 32-bit build unless its settings say 64-bit, which only a 64-bit"
  + " machine runs", async () => {
  const { normalise, buildFor } = await fresh(11);
  const settings = normalise({ bottleConfig: { wide: { build: "amd64" }, odd: { build: "arm" } } });
  assert.deepEqual(settings.bottleConfig, { wide: { build: "amd64" } }, "only a build there is");
  assert.equal(buildFor(settings, { id: "plain", machine: "amd64" }), "x86",
    "the 32-bit build where the game ships one");
  assert.equal(buildFor(settings, { id: "wide", machine: "amd64" }), "amd64", "as the person said");
  assert.equal(buildFor(settings, { id: "wide" }), "x86", "a 32-bit machine runs no 64-bit build");
});

test("a bottle's driver rules are kept only as legacy, and read back as legacy or current", async () => {
  const { normalise, driverRulesFor } = await fresh(10);
  const settings = normalise({
    bottleConfig: { water: { driverRules: "current" }, fog: { driverRules: "legacy" },
      junk: { driverRules: "newest" } },
  });
  assert.deepEqual(settings.bottleConfig, { fog: { driverRules: "legacy" } },
    "current is the default and is not kept");
  assert.equal(driverRulesFor(settings, { id: "water" }), "current");
  assert.equal(driverRulesFor(settings, { id: "fog" }), "legacy");
  assert.equal(driverRulesFor(settings, { id: "junk" }), "current");
});

test("a bottle's multithreading is what is said, here or in its manifest, and on when nothing is", async () => {
  const { normalise, multithreadingFor } = await fresh(11);
  const settings = normalise({
    bottleConfig: { on: { multithreading: true }, off: { multithreading: false },
      junk: { multithreading: "yes" } },
  });
  assert.deepEqual(settings.bottleConfig, { on: { multithreading: true }, off: { multithreading: false } },
    "a boolean is kept, anything else dropped");
  assert.equal(multithreadingFor(settings, { id: "on" }), true);
  assert.equal(multithreadingFor(settings, { id: "off", multithreading: true }), false,
    "the browser's word over the manifest's");
  assert.equal(multithreadingFor(settings, { id: "manifest", multithreading: true }), true);
  assert.equal(multithreadingFor(settings, { id: "silent" }), true, "nothing said: several cores");
  assert.equal(multithreadingFor(settings, { id: "junk", multithreading: "yes" }), true);
});

test("the desktop is the chosen shape, or the screen's own for auto", async () => {
  const { displayScreen, normalise } = await import("./settings.js");
  const size = (/** @type {string} */ choice, /** @type {number} */ aspect) => {
    const { width, height } = displayScreen(choice, aspect);
    return `${width}x${height}`;
  };
  assert.equal(size("auto", 2560 / 1440), "1920x1080");
  assert.equal(size("auto", 1440 / 900), "1920x1200", "a MacBook's 16:10");
  assert.equal(size("auto", 1024 / 768), "1600x1200");
  assert.equal(size("auto", 3440 / 1440), "1920x1080", "an ultrawide takes the widest");
  assert.equal(size("4:3", 16 / 9), "1600x1200", "a choice is kept whatever the screen");
  assert.equal(normalise({ display: "21:9" }).display, "auto", "an unknown shape is auto");
  assert.equal(normalise({ display: "16:10" }).display, "16:10");
});

test("a bottle's program and arguments are this browser's, over its manifest's, and stay inside it", async () => {
  const { normalise, launchFor } = await fresh(11);
  const settings = normalise({
    bottleConfig: {
      game: { entry: " SH.exe ", args: "-screen-fullscreen 0" },
      sub: { entry: "bin/game.exe" },
      out: { entry: "..\\other.exe", args: "  " },
      drive: { entry: "C:\\WINDOWS\\notepad.exe" },
    },
  });
  assert.deepEqual(settings.bottleConfig, {
    game: { entry: "SH.exe", args: "-screen-fullscreen 0" },
    sub: { entry: "bin\\game.exe" },
  }, "a path above the folder or on a drive, or empty arguments, are dropped");
  const manifest = { id: "game", entry: "SUPERHOT.exe", commandLine: "-launcher", title: "t" };
  assert.deepEqual(launchFor(settings, manifest),
    { id: "game", entry: "SH.exe", commandLine: "-screen-fullscreen 0", title: "t" });
  assert.deepEqual(launchFor(settings, { id: "plain", entry: "a.exe" }), { id: "plain", entry: "a.exe" });
});

test("a bottle's touch scheme is the browser's choice, else the one its manifest brings, else the default", async () => {
  const { normalise, touchLayoutFor } = await fresh(12);
  const brought = { surface: "point", els: [{ t: "button", key: "KeyP", label: "P", x: 90, y: 60, s: 1 }] };
  const none = normalise({});
  assert.deepEqual(touchLayoutFor(none, { id: "game", touch: brought }).scheme,
    { id: "bottle", name: "", about: "", ...brought }, "the maker's scheme");
  assert.equal(touchLayoutFor(none, { id: "game" }).scheme.id, "point-arrows", "the default");
  assert.equal(touchLayoutFor(none, { id: "game", touch: { surface: "everywhere" } }).scheme.id, "point-arrows",
    "a scheme that does not check is none");
  const chosen = normalise({ bottleConfig: { game: { touch: { scheme: { id: "shooter", name: "", about: "",
    surface: "look", els: [] } } } } });
  assert.equal(touchLayoutFor(chosen, { id: "game", touch: brought }).scheme.id, "shooter", "the person's choice wins");
});
