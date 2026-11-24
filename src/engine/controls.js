/*
 * Copyright © 2026 Bottlify Project
 * Licensed under the Mozilla Public License, version 2.0
 * See LICENSE for details
 */

/**
 * A touch screen's controls as data: a scheme says what a finger on the
 * picture does (`surface`) and which elements sit over it -- sticks, arrow
 * pads, buttons, touchpads -- each placed in per cent of the stage and bound
 * to keys, mouse buttons or a pad's. The ready schemes are data too, and a
 * person's own (the library, `RunSettings.controls`) and a bottle's copy are
 * the same shape, so one drawing and one renderer serve them all, and a
 * scheme travels as a file.
 */

/**
 * @typedef {"point" | "look" | "none" | "native"} Surface
 *   point: a tap clicks where it lands, a hold right-clicks, a drag holds the left button;
 *   look: a drag turns the view by mouse motion, a tap clicks; none: the picture takes no
 *   finger; native: no controls at all, the picture's touches go to the program as they are.
 * @typedef {{ t: "stick", keys: "wasd" | "arrows" | "axis", x: number, y: number, s: number }} StickElement
 * @typedef {{ t: "dpad", keys: "wasd" | "arrows", x: number, y: number, s: number }} DpadElement
 * @typedef {{ t: "button", key: string, label: string, x: number, y: number, s: number }} ButtonElement
 * @typedef {{ t: "pad", x: number, y: number, s: number }} PadElement
 * @typedef {StickElement | DpadElement | ButtonElement | PadElement} ControlElement
 * @typedef {{ id: string, name: string, about: string, surface: Surface,
 *     els: ControlElement[] }} Scheme
 */

export const SURFACES = Object.freeze(["point", "look", "none", "native"]);
export const STICK_KEYS = Object.freeze(["wasd", "arrows", "axis"]);
export const DPAD_KEYS = Object.freeze(["arrows", "wasd"]);
/** How small and how large an element may be, times its own size at the controls' unit. */
export const SCALE_RANGE = Object.freeze({ least: 0.6, most: 2, step: 0.05 });
/** How many elements a scheme holds at most: more is no layout a thumb can use. */
export const MOST_ELEMENTS = 24;
/** How many schemes a person's library keeps. */
export const MOST_SCHEMES = 100;

/** What a file of one scheme says it is, so another JSON file is not taken for one. */
export const FILE_KIND = "bottlify-controls";

/** The keys an arrow pad holds, by its binding, in up, left, right, down order. */
export const DPAD_CODES = Object.freeze({
  arrows: Object.freeze(["ArrowUp", "ArrowLeft", "ArrowRight", "ArrowDown"]),
  wasd: Object.freeze(["KeyW", "KeyA", "KeyD", "KeyS"]),
});

/**
 * The ready schemes. No game is named in them: each says what kind of play
 * it is for, its name and its words the page's language's (`controls.ready.<id>`,
 * `controls.about.<id>`); a button's label among `WORDS` is said in it too.
 *
 * @type {readonly Scheme[]}
 */
export const READY = Object.freeze([
  { id: "point-arrows", name: "", about: "", surface: "point",
    els: [{ t: "dpad", keys: "arrows", x: 12, y: 72, s: 1 }] },
  { id: "point-stick", name: "", about: "", surface: "point",
    els: [{ t: "stick", keys: "wasd", x: 13, y: 70, s: 1 }] },
  { id: "shooter", name: "", about: "", surface: "look",
    els: [{ t: "stick", keys: "wasd", x: 13, y: 70, s: 1 },
      { t: "button", key: "Mouse1", label: "Fire", x: 87, y: 72, s: 1.25 },
      { t: "button", key: "Space", label: "Jump", x: 76, y: 84, s: 1 },
      { t: "button", key: "KeyC", label: "Crouch", x: 90, y: 50, s: 1 },
      { t: "button", key: "WheelDown", label: "Next", x: 78, y: 60, s: 0.8 }] },
  { id: "mouse", name: "", about: "", surface: "none",
    els: [{ t: "stick", keys: "wasd", x: 13, y: 70, s: 1 }, { t: "pad", x: 80, y: 60, s: 1 },
      { t: "button", key: "Mouse1", label: "L", x: 72, y: 90, s: 0.8 },
      { t: "button", key: "Mouse2", label: "R", x: 88, y: 90, s: 0.8 }] },
  { id: "gamepad", name: "", about: "", surface: "none",
    els: [{ t: "stick", keys: "axis", x: 13, y: 70, s: 1 },
      { t: "button", key: "Pad0", label: "A", x: 87, y: 82, s: 1 },
      { t: "button", key: "Pad1", label: "B", x: 94, y: 64, s: 1 },
      { t: "button", key: "Pad2", label: "X", x: 80, y: 64, s: 1 },
      { t: "button", key: "Pad3", label: "Y", x: 87, y: 46, s: 1 }] },
  { id: "off", name: "", about: "", surface: "native", els: [] },
].map((scheme) => Object.freeze(scheme)));

/** The button labels that are words, said in the page's language (`touch.<word>`). */
export const WORDS = Object.freeze(["Fire", "Jump", "Crouch", "Next"]);

/** A ready scheme by its id. @param {string} id */
export const readyScheme = (id) => READY.find((scheme) => scheme.id === id) ?? null;

/** The scheme a bottle plays with when nothing is said: pointing, with arrows beside it. */
export const DEFAULT_SCHEME = /** @type {Scheme} */ (readyScheme("point-arrows"));

/** @param {any} value @param {number} low @param {number} high @param {number} fallback */
const within = (value, low, high, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(high, Math.max(low, number)) : fallback;
};

/** @param {any} value @param {number} most */
const text = (value, most) => (typeof value === "string" ? value.slice(0, most) : "");

/**
 * What a button may be bound to: a key by its `KeyboardEvent.code`, a mouse
 * button (`Mouse1` left, `Mouse2` right, `Mouse3` middle), the wheel a notch
 * up or down, or a pad's button by its standard index (`Pad0`..`Pad15`).
 *
 * @param {any} key
 */
export function isBinding(key) {
  if (typeof key !== "string") return false;
  if (/^(Mouse|Wheel|Pad)/.test(key)) {
    return /^Mouse[123]$/.test(key) || /^Wheel(Up|Down)$/.test(key) || /^Pad([0-9]|1[0-5])$/.test(key);
  }
  // No key's code begins with those three, so they never shadow one.
  return /^[A-Z][A-Za-z0-9]{1,24}$/.test(key);
}

/**
 * One element as stored or as a file has it, checked: null where it is no
 * element; numbers kept on the stage and at a size there is.
 *
 * @param {any} raw
 * @returns {ControlElement | null}
 */
function checkElement(raw) {
  if (!raw || typeof raw !== "object") return null;
  const x = within(raw.x, 0, 100, 50);
  const y = within(raw.y, 0, 100, 50);
  const { least, most, step } = SCALE_RANGE;
  // Divided rather than multiplied back, so a step lands exactly (1.25, not 1.2500000000000002).
  const s = Math.round(within(raw.s, least, most, 1) / step) / Math.round(1 / step);
  if (raw.t === "stick") return { t: "stick", keys: STICK_KEYS.includes(raw.keys) ? raw.keys : "wasd", x, y, s };
  if (raw.t === "dpad") return { t: "dpad", keys: DPAD_KEYS.includes(raw.keys) ? raw.keys : "arrows", x, y, s };
  if (raw.t === "pad") return { t: "pad", x, y, s };
  if (raw.t === "button" && isBinding(raw.key)) return { t: "button", key: raw.key, label: text(raw.label, 8), x, y, s };
  return null;
}

/**
 * A scheme as stored or as a file has it, every field checked -- it is a
 * string a person can edit, or a file someone sent: null where it is none.
 *
 * @param {any} raw
 * @returns {Scheme | null}
 */
export function checkScheme(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !/^[\w-]{1,64}$/.test(raw.id)) return null;
  if (!SURFACES.includes(raw.surface) || !Array.isArray(raw.els)) return null;
  const els = raw.els.slice(0, MOST_ELEMENTS).map(checkElement)
    .filter((element) => element !== null);
  return { id: raw.id, name: text(raw.name, 60), about: text(raw.about, 200), surface: raw.surface,
    els: /** @type {ControlElement[]} */ (els) };
}

/**
 * A person's library as stored: the schemes that check, each id once.
 *
 * @param {any} raw
 * @returns {Scheme[]}
 */
export function checkLibrary(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const kept = [];
  for (const entry of raw) {
    const scheme = checkScheme(entry);
    if (!scheme || seen.has(scheme.id) || readyScheme(scheme.id)) continue;
    seen.add(scheme.id);
    kept.push(scheme);
    if (kept.length === MOST_SCHEMES) break;
  }
  return kept;
}

/**
 * The scheme a bottle's controls stored before schemes were: its mode, the
 * keys its stick pressed and the side its stick was on, as the ready scheme
 * of that mode with those.
 *
 * @param {any} source  The stored `touch`.
 * @returns {Scheme}
 */
export function schemeOfMode(source) {
  const mode = source?.controls;
  const id = { keys: "shooter", mouse: "mouse", tap: "point-arrows", pad: "gamepad", off: "off" }[mode];
  const base = id ? /** @type {Scheme} */ (readyScheme(id)) : DEFAULT_SCHEME;
  const arrows = source?.move === "arrows";
  const mirrored = source?.hand === "left";
  return { ...base, els: base.els.map((element) => ({
    ...element,
    ...(element.t === "stick" && element.keys === "wasd" && arrows ? { keys: "arrows" } : {}),
    ...(mirrored ? { x: 100 - element.x } : {}),
  })) };
}

/**
 * The input events a button sends, pressed or let go: a key, a mouse button,
 * a pad's button; the wheel turns a notch on the press alone.
 *
 * @param {string} key  The button's binding (`isBinding`).
 * @param {boolean} down
 * @returns {import("./touch.js").InputEvent[]}
 */
export function bindingEvents(key, down) {
  const mouse = /^Mouse([123])$/.exec(key);
  if (mouse) return [{ kind: "pointerButton", button: ["left", "right", "middle"][Number(mouse[1]) - 1], down }];
  const wheel = /^Wheel(Up|Down)$/.exec(key);
  if (wheel) return down ? [{ kind: "wheel", delta: wheel[1] === "Up" ? 120 : -120 }] : [];
  const pad = /^Pad(\d+)$/.exec(key);
  if (pad) return [{ kind: "padButton", index: Number(pad[1]), down }];
  return [{ kind: "key", code: key, down }];
}

/**
 * A scheme as a file: its kind, its version, the scheme.
 *
 * @param {Scheme} scheme
 */
export function schemeFile(scheme) {
  return JSON.stringify({ kind: FILE_KIND, version: 1, scheme }, null, 1);
}

/**
 * A file's scheme, given an id of its own so it never replaces one the
 * library holds: null when the file is no scheme.
 *
 * @param {string} contents
 * @param {() => string} newId
 * @returns {Scheme | null}
 */
export function readSchemeFile(contents, newId) {
  let parsed;
  try {
    parsed = JSON.parse(contents);
  } catch {
    return null;
  }
  if (parsed?.kind !== FILE_KIND) return null;
  const scheme = checkScheme({ ...parsed.scheme, id: newId() });
  return scheme;
}

/**
 * Where an element added to a scheme goes: the first place on a grid over the
 * stage, rows from the middle out, with no element within `room` per cent of
 * it -- so each one added is seen, not stacked on the last. The middle when
 * the stage is full.
 *
 * @param {readonly { x: number, y: number }[]} els
 * @param {number} [room]
 * @returns {{ x: number, y: number }}
 */
export function freeSpot(els, room = 11) {
  for (const y of [50, 35, 65, 20, 80]) {
    for (const x of [70, 80, 60, 90, 50, 40, 30, 20, 10]) {
      if (els.every((element) => Math.hypot(element.x - x, element.y - y) >= room)) return { x, y };
    }
  }
  return { x: 50, y: 50 };
}

/** A new scheme's id: unique enough for one person's library. */
export const newSchemeId = () => `own-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
