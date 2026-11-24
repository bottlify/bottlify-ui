/*
 * Copyright © 2026 Bottlify Project
 * Licensed under the Mozilla Public License, version 2.0
 * See LICENSE for details
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FILE_KIND, MOST_ELEMENTS, READY, bindingEvents, checkLibrary, checkScheme, freeSpot, isBinding, readSchemeFile,
  schemeFile,
} from "./controls.js";

const own = (more = {}) => ({ id: "own-a", name: "Build", about: "Arrows and rotate", surface: "point",
  els: [{ t: "dpad", keys: "arrows", x: 12, y: 72, s: 1 },
    { t: "button", key: "Comma", label: "<", x: 80, y: 82, s: 0.8 }], ...more });

test("every ready scheme checks as it is", () => {
  for (const scheme of READY) assert.deepEqual(checkScheme(scheme), scheme, scheme.id);
  assert.equal(new Set(READY.map((scheme) => scheme.id)).size, READY.length, "each id once");
});

test("a scheme from storage or a file is checked field by field", () => {
  assert.deepEqual(checkScheme(own()), own());
  assert.equal(checkScheme(own({ id: "has space" })), null, "an id is a word");
  assert.equal(checkScheme(own({ surface: "everywhere" })), null);
  assert.equal(checkScheme(own({ els: "dpad" })), null);
  const odd = checkScheme(own({ name: "x".repeat(99), els: [
    { t: "stick", keys: "hjkl", x: -20, y: 400, s: 3 },
    { t: "button", key: "rm -rf", label: "no", x: 50, y: 50, s: 1 },
    { t: "laser", x: 1, y: 1, s: 1 },
    { t: "button", key: "Pad16", label: "", x: 1, y: 1, s: 1 },
  ] }));
  assert.equal(odd?.name.length, 60);
  assert.deepEqual(odd?.els, [{ t: "stick", keys: "wasd", x: 0, y: 100, s: 2 }],
    "kept on the stage at a size there is; a binding that is none, and no element, dropped");
  const many = checkScheme(own({ els: Array.from({ length: 40 }, () => ({ t: "pad", x: 50, y: 50, s: 1 })) }));
  assert.equal(many?.els.length, MOST_ELEMENTS);
});

test("an element's size is any step between the least and the most", () => {
  const sized = (s) => checkScheme(own({ els: [{ t: "pad", x: 50, y: 50, s }] }))?.els[0].s;
  assert.equal(sized(1.25), 1.25, "a step lands exactly");
  assert.equal(sized(1.33), 1.35);
  assert.equal(sized(0.1), 0.6);
  assert.equal(sized("big"), 1);
});

test("a library keeps each id once and never a ready scheme's", () => {
  const library = checkLibrary([own(), own({ name: "again" }), { ...READY[0] }, own({ id: "own-b" }), 7]);
  assert.deepEqual(library.map((scheme) => [scheme.id, scheme.name]), [["own-a", "Build"], ["own-b", "Build"]]);
  assert.deepEqual(checkLibrary("nope"), []);
});

test("a binding is a key, a mouse button, the wheel or a pad's button", () => {
  for (const key of ["KeyE", "Space", "ArrowUp", "Digit1", "F5", "Mouse1", "Mouse3", "WheelUp", "Pad0", "Pad15"]) {
    assert.ok(isBinding(key), key);
  }
  for (const key of ["", "Mouse4", "Pad16", "e", "Key E", 5]) assert.ok(!isBinding(key), String(key));
  assert.deepEqual(bindingEvents("KeyE", true), [{ kind: "key", code: "KeyE", down: true }]);
  assert.deepEqual(bindingEvents("Mouse2", false), [{ kind: "pointerButton", button: "right", down: false }]);
  assert.deepEqual(bindingEvents("Pad3", true), [{ kind: "padButton", index: 3, down: true }]);
  assert.deepEqual(bindingEvents("WheelDown", true), [{ kind: "wheel", delta: -120 }]);
  assert.deepEqual(bindingEvents("WheelDown", false), [], "the wheel turns on the press alone");
});

test("each element added goes where none is, so as many as are added are seen", () => {
  /** @type {{ x: number, y: number }[]} */
  const els = [];
  for (let n = 0; n < MOST_ELEMENTS; n++) {
    const at = freeSpot(els);
    assert.ok(els.every((one) => Math.hypot(one.x - at.x, one.y - at.y) >= 11), `the ${n + 1}th is on its own`);
    els.push(at);
  }
  assert.deepEqual(freeSpot([{ x: 70, y: 50 }]), { x: 90, y: 50 }, "beside the first, not on it");
});

test("a scheme goes to a file and comes back under an id of its own", () => {
  const file = schemeFile(own());
  assert.equal(JSON.parse(file).kind, FILE_KIND);
  assert.deepEqual(readSchemeFile(file, () => "own-new"), own({ id: "own-new" }));
  assert.equal(readSchemeFile("{\"kind\":\"other\",\"scheme\":{}}", () => "x"), null, "another file is none");
  assert.equal(readSchemeFile("not json", () => "x"), null);
});
