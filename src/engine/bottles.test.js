/*
 * Copyright © 2026 Bottlify Project
 * Licensed under the Mozilla Public License, version 2.0
 * See LICENSE for details
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LinkError, linkBottle, linkedManifest, removeBottle, saveLocalManifest, withoutStoreClaim,
} from "./bottles.js";
import { isLinked, keptHere } from "./btl.js";
import { storeOf } from "../stores/providers.js";

const FILES = [{ path: "Game\\setup.exe", size: 10 }, { path: "Game\\game.exe", size: 900 },
  { path: "Game\\data.pak", size: 5000 }];

test("a linked bottle's manifest is its bundle's over the one beside it, its art read against the link", () => {
  const manifest = linkedManifest("https://example.org/bottles/My%20Game.btl",
    { manifest: { title: "From the bundle", store: { id: "steam", game: "1" } }, files: FILES, blockSize: 65536 },
    { title: "Beside", description: "Said beside", coverLarge: "art/cover.jpg", wallpaper: "data:image/png;base64,x",
      touch: { surface: "point", els: [] } });
  assert.equal(manifest.title, "From the bundle", "what the bundle says wins");
  assert.equal(manifest.description, "Said beside");
  assert.equal(manifest.coverLarge, "https://example.org/bottles/art/cover.jpg");
  assert.equal(manifest.wallpaper, "data:image/png;base64,x", "a picture written in is kept as it is");
  assert.deepEqual(manifest.touch, { surface: "point", els: [] }, "a touch scheme travels with it");
  assert.equal(manifest.entry, "Game\\game.exe", "the largest program, none being named");
  assert.equal(storeOf(manifest), null, "no store's claim");
  assert.deepEqual(manifest.bundle, { file: "https://example.org/bottles/My%20Game.btl", blockSize: 65536, files: 3 });
  assert.equal(linkedManifest("https://example.org/x/My%20Game.btl", { manifest: null, files: FILES, blockSize: 1 },
    null).title, "My Game", "named after the file when nothing names it");
  assert.throws(() => linkedManifest("https://example.org/a.btl",
    { manifest: null, files: [{ path: "a.txt", size: 1 }], blockSize: 1 }, null), (e) => e.code === "program");
});

test("a linked bottle keeps only its manifest here; its bundle is read where the link points", () => {
  const linked = { local: true, bundle: { file: "https://example.org/a.btl" } };
  assert.ok(isLinked(linked));
  assert.ok(!keptHere(linked));
  assert.ok(keptHere({ local: true, bundle: { file: "bundle.btl" } }));
  assert.ok(!keptHere({ local: false }), "a library bottle is not kept here");
});

test("a link a site will not serve in ranges is refused with the reason the page can say", async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  /** @param {string} address */
  const code = (address) => linkBottle(address).then(() => "taken", (e) => (e instanceof LinkError ? e.code : e.message));
  assert.equal(await code("ftp://example.org/a.btl"), "address");
  assert.equal(await code("http://example.org/a.btl"), "address", "a page over TLS reads none over plain HTTP");
  assert.equal(await code("not a link"), "address");
  globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
  assert.equal(await code("https://example.org/a.btl"), "unreachable", "no CORS, or no answer");
  globalThis.fetch = async () => new Response("whole", { status: 200 });
  assert.equal(await code("https://example.org/a.btl"), "ranges", "the whole file, not a range");
  globalThis.fetch = async () => new Response(new Uint8Array(64), { status: 206 });
  assert.equal(await code("https://example.org/a.btl"), "bundle", "ranges of something that is no .btl");
});

/** A directory of the origin's file system, in memory: what the bottle store calls. */
function memoryDirectory() {
  /** @type {Map<string, any>} */
  const entries = new Map();
  return {
    entries,
    async getDirectoryHandle(/** @type {string} */ name, { create = false } = {}) {
      if (!entries.has(name)) {
        if (!create) throw new Error(`no directory ${name}`);
        entries.set(name, memoryDirectory());
      }
      return entries.get(name);
    },
    async removeEntry(/** @type {string} */ name, { recursive = false } = {}) {
      const entry = entries.get(name);
      if (entry === undefined) throw new Error(`no entry ${name}`);
      if (typeof entry !== "string" && entry.entries.size > 0 && !recursive) {
        throw new Error(`${name} is not empty`);
      }
      entries.delete(name);
    },
    async getFileHandle(/** @type {string} */ name) {
      if (typeof entries.get(name) !== "string") throw new Error(`no file ${name}`);
      return {
        getFile: async () => ({ text: async () => entries.get(name) }),
        createWritable: async () => {
          let text = "";
          return {
            write: async (/** @type {string} */ chunk) => { text += chunk; },
            close: async () => { entries.set(name, text); },
          };
        },
      };
    },
  };
}

test("a bottle kept in this browser is removed with all its files, and the others stay", async () => {
  // Deleting one from the library went to the server, which has no such
  // bottle, and the one in this browser stayed.
  const root = memoryDirectory();
  const bottles = await root.getDirectoryHandle("bottles", { create: true });
  for (const id of ["painkiller-demo", "pariah-demo"]) {
    const folder = await bottles.getDirectoryHandle(id, { create: true });
    folder.entries.set("manifest.json", JSON.stringify({ title: id }));
    folder.entries.set("bundle.btl", "...");
  }
  await removeBottle("pariah-demo", root);
  assert.deepEqual([...bottles.entries.keys()], ["painkiller-demo"]);
  await assert.rejects(removeBottle("pariah-demo", root), "a bottle that is not here is an error");
});

test("a bottle kept in this browser is renamed in its own manifest, the rest of it kept", async () => {
  const root = memoryDirectory();
  const bottles = await root.getDirectoryHandle("bottles", { create: true });
  const folder = await bottles.getDirectoryHandle("pariah-demo", { create: true });
  folder.entries.set("manifest.json", JSON.stringify({ title: "pariah", entry: "C:\\App\\pariah.exe" }));
  const saved = await saveLocalManifest("pariah-demo", { title: "Pariah", labels: ["demo"] }, root);
  const expected = { title: "Pariah", entry: "C:\\App\\pariah.exe", labels: ["demo"] };
  assert.deepEqual(saved, expected);
  assert.deepEqual(JSON.parse(folder.entries.get("manifest.json")), expected, "and written back");
  await assert.rejects(saveLocalManifest("painkiller-demo", { title: "x" }, root),
    "a bottle that is not here is an error");
});

test("a bottle imported from a file is no store's game, whatever its description says", () => {
  // Only a bottle GameHub installed here is given the account's run data: a
  // file that said it was Steam's app of an id the account owns would hand
  // the account's Steam ID, its apps and that app's ticket to its program.
  for (const described of [
    { title: "Game", entry: "game.exe", store: { id: "steam", game: "70" } },
    { title: "Game", entry: "game.exe", steam: { appId: 70 } },
  ]) {
    const kept = withoutStoreClaim(described);
    assert.equal(storeOf(kept), null);
    assert.deepEqual(kept, { title: "Game", entry: "game.exe" }, "the rest of it kept");
  }
});
