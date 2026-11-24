/*
 * Copyright © 2026 Bottlify Project
 * Licensed under the Mozilla Public License, version 2.0
 * See LICENSE for details
 */

import { Box, Button, Slider, Typography } from "@mui/material";
import { useLayoutEffect, useRef, useState } from "react";
import { useT } from "../i18n.js";
import {
  DPAD_KEYS, MOST_ELEMENTS, READY, SCALE_RANGE, STICK_KEYS, WORDS, freeSpot, newSchemeId, readSchemeFile, schemeFile,
} from "../engine/controls.js";
import { ARROWS } from "../engine/touch.js";
import { Segmented } from "./kit.jsx";

/*
 * The touch schemes a person picks from, looks at and builds: their picture,
 * drawn from the scheme's own data; the pick of ready and own ones; and the
 * editor, which moves, binds and sizes a copy's elements over a stage.
 */

/** An element's size at a scale of one, times the controls' unit. */
export const ELEMENT_SIZE = Object.freeze({ stick: 2.4, dpad: 3.3, button: 1.1, pad: 4 });

/**
 * A scheme's name and words, in the page's language for a ready one.
 *
 * @param {import("../engine/controls.js").Scheme} scheme @param {(key: string, values?: object) => string} t
 */
export const schemeName = (scheme, t) => scheme.name || t(`controls.ready.${scheme.id}`);
/** @param {import("../engine/controls.js").Scheme} scheme @param {(key: string) => string} t */
export const schemeAbout = (scheme, t) => scheme.about || t(`controls.about.${scheme.id}`);

/**
 * What a button shows: its label, a word in the page's language, or else
 * what it presses.
 *
 * @param {{ key: string, label: string }} button @param {(key: string) => string} t
 */
export function buttonText(button, t) {
  if (WORDS.includes(button.label)) return t(`touch.${button.label.toLowerCase()}`);
  if (button.label) return button.label;
  return bindingName(button.key, t);
}

/** A binding as a person reads it. @param {string} key @param {(key: string) => string} t */
export function bindingName(key, t) {
  if (/^(Mouse|Wheel)/.test(key)) return t(`controls.key.${key}`);
  const pad = /^Pad(\d+)$/.exec(key);
  if (pad) return ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "Back", "Start", "LS", "RS", "↑", "↓", "←", "→"][Number(pad[1])];
  const arrow = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" }[key];
  return arrow ?? key.replace(/^Key|^Digit/, "").replace(/(Left|Right)$/, "");
}

/** The keys a button may press, grouped as the chooser lists them. */
const KEY_CHOICES = {
  mouse: ["Mouse1", "Mouse2", "Mouse3", "WheelUp", "WheelDown"],
  keys: ["Space", "Enter", "Escape", "Tab", "Backspace", "ShiftLeft", "ControlLeft", "AltLeft",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
    ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((letter) => `Key${letter}`),
    ..."1234567890".split("").map((digit) => `Digit${digit}`),
    ...Array.from({ length: 12 }, (_, at) => `F${at + 1}`),
    "Comma", "Period", "Minus", "Equal", "Home", "End", "PageUp", "PageDown", "Delete", "Insert"],
  pad: Array.from({ length: 16 }, (_, at) => `Pad${at}`),
};

/**
 * A scheme's picture: a phone held sideways over a stand-in of a game, its
 * elements where the scheme puts them, and the finger's gesture on the picture.
 *
 * @param {{ scheme: import("../engine/controls.js").Scheme }} props
 */
export function SchemePicture({ scheme }) {
  const W = 195;
  const H = 90;
  // The elements at the size a phone of this shape shows them: its height is about 6.4 units.
  const unit = H / 6.4;
  return (
    <Box component="svg" viewBox={`0 0 ${W} ${H}`} aria-hidden sx={{ display: "block", width: "100%", height: "100%" }}>
      <rect width={W} height={H} fill="#26313a" />
      <rect x={W * 0.1} y={H * 0.15} width={W * 0.25} height={H * 0.3} fill="#2f3d47" />
      <rect x={W * 0.45} y={H * 0.45} width={W * 0.3} height={H * 0.35} fill="#34424c" />
      {scheme.surface === "point" && (<>
        <circle cx={W * 0.55} cy={H * 0.4} r={5} fill="none" stroke="#fff" strokeOpacity={0.7} strokeWidth={1.2} />
        <circle cx={W * 0.55} cy={H * 0.4} r={1.6} fill="#fff" fillOpacity={0.8} />
      </>)}
      {scheme.surface === "look" && (
        <path d={`M${W * 0.48} ${H * 0.38} h${W * 0.14} m-3 -3 l3 3 l-3 3`} fill="none" stroke="#fff"
          strokeOpacity={0.6} strokeWidth={1.2} />
      )}
      {scheme.els.map((element, at) => {
        const x = (element.x / 100) * W;
        const y = (element.y / 100) * H;
        const r = (ELEMENT_SIZE[element.t] * unit * element.s) / 2;
        const ring = { fill: "#000", fillOpacity: 0.3, stroke: "#fff", strokeOpacity: 0.55 };
        if (element.t === "stick") return (
          <g key={at}><circle cx={x} cy={y} r={r} {...ring} /><circle cx={x} cy={y} r={r * 0.42} fill="#fff" fillOpacity={0.4} /></g>
        );
        if (element.t === "button") return <circle key={at} cx={x} cy={y} r={r} {...ring} />;
        if (element.t === "pad") return (
          <rect key={at} x={x - r} y={y - r * 0.7} width={r * 2} height={r * 1.4} rx={3} {...ring} />
        );
        return (
          <g key={at}>{[[0, -1], [-1, 0], [1, 0], [0, 1]].map(([dx, dy]) => (
            <circle key={`${dx}${dy}`} cx={x + dx * r * 0.66} cy={y + dy * r * 0.66} r={r * 0.3} {...ring} />
          ))}</g>
        );
      })}
    </Box>
  );
}

/**
 * How an element looks, live or in the editor: its rings, its glyphs, its
 * word, at its size.
 *
 * @param {{ element: import("../engine/controls.js").ControlElement, unit: number,
 *     pressed?: boolean, knob?: { x: number, y: number } | null }} props
 */
export function ElementLook({ element, unit, pressed = false, knob = null }) {
  const t = useT();
  const size = ELEMENT_SIZE[element.t] * unit * element.s;
  const ring = { border: "2px solid rgba(255,255,255,0.4)", bgcolor: "rgba(0,0,0,0.25)" };
  if (element.t === "stick") return (
    <Box sx={{ width: size, height: size, borderRadius: "50%", position: "relative", ...ring,
      borderColor: "rgba(255,255,255,0.35)", bgcolor: "rgba(0,0,0,0.18)" }}>
      <Box sx={{ position: "absolute", left: "50%", top: "50%", width: size * 0.42, height: size * 0.42,
        borderRadius: "50%", bgcolor: knob ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.3)",
        transform: `translate(calc(-50% + ${knob?.x ?? 0}px), calc(-50% + ${knob?.y ?? 0}px))` }} />
    </Box>
  );
  if (element.t === "button") return (
    <Box sx={{ width: size, height: size, borderRadius: "50%", display: "flex", alignItems: "center",
      justifyContent: "center", fontSize: Math.max(11, size * 0.24), fontWeight: 700, overflow: "hidden",
      color: "rgba(255,255,255,0.9)", ...ring, bgcolor: pressed ? "rgba(255,255,255,0.35)" : "rgba(0,0,0,0.25)" }}>
      {buttonText(element, t)}
    </Box>
  );
  if (element.t === "pad") return (
    <Box sx={{ width: size, height: size * 0.7, borderRadius: `${unit * 0.25}px`, ...ring,
      borderColor: "rgba(255,255,255,0.35)", display: "flex", alignItems: "flex-end", justifyContent: "center",
      pb: `${unit * 0.1}px`, color: "rgba(255,255,255,0.4)", fontSize: unit * 0.2, fontWeight: 700 }}>
      {t("touch.mouse")}
    </Box>
  );
  return (
    <Box sx={{ width: size, height: size, display: "grid", gridTemplate: "repeat(3, 1fr) / repeat(3, 1fr)" }}>
      {ARROWS.map((arrow) => (
        <Box key={arrow.glyph} sx={{ gridColumn: arrow.column, gridRow: arrow.row, borderRadius: "50%", m: "6%",
          display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.1,
          color: "rgba(255,255,255,0.9)", ...ring }}>
          {arrow.glyph}
        </Box>
      ))}
    </Box>
  );
}

/**
 * The schemes to choose from: the ready ones with a card to build one's own,
 * and one's own with editing, deleting, a file out and a file in.
 *
 * @param {Object} props
 * @param {import("../engine/controls.js").Scheme} props.chosen  The bottle's scheme.
 * @param {import("../engine/controls.js").Scheme[]} props.library  The person's own.
 * @param {(scheme: import("../engine/controls.js").Scheme) => void} props.onChoose
 * @param {(scheme: import("../engine/controls.js").Scheme, own: boolean) => void} props.onEdit
 *   `own`: the scheme is one of the library's, edited in place; else a copy is made.
 * @param {(library: import("../engine/controls.js").Scheme[]) => void} props.onLibrary
 * @param {number} [props.min]  A card's least width.
 */
export function SchemePicker({ chosen, library, onChoose, onEdit, onLibrary, min = 220 }) {
  const t = useT();
  const [tab, setTab] = useState(library.some((scheme) => scheme.id === chosen.id) ? "mine" : "ready");
  const [problem, setProblem] = useState("");
  const file = useRef(/** @type {HTMLInputElement | null} */ (null));
  const card = (/** @type {import("../engine/controls.js").Scheme} */ scheme, /** @type {React.ReactNode} */ more = null) => (
    <Box key={scheme.id} role="button" tabIndex={0} data-scheme={scheme.id} aria-pressed={chosen.id === scheme.id}
      onClick={(event) => {
        if (/** @type {HTMLElement} */ (event.target).closest("[data-act]")) return;
        onChoose(scheme);
      }}
      onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && onChoose(scheme)}
      sx={{ border: 1, borderColor: chosen.id === scheme.id ? "text.primary" : "divider", borderRadius: 2,
        p: 1.5, display: "grid", gap: 1, alignContent: "start", cursor: "pointer", bgcolor: "background.paper",
        boxShadow: chosen.id === scheme.id ? (theme) => `inset 0 0 0 1px ${theme.palette.text.primary}` : "none",
        "&:hover": { borderColor: "text.secondary" } }}>
      <Box sx={{ aspectRatio: "19.5 / 9", borderRadius: 1.5, overflow: "hidden", border: 1, borderColor: "divider" }}>
        <SchemePicture scheme={scheme} />
      </Box>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 1 }}>
        <Typography fontWeight={600}>{schemeName(scheme, t)}</Typography>
        {chosen.id === scheme.id && (
          <Typography component="span" variant="caption" sx={{ bgcolor: "text.primary", color: "background.default",
            borderRadius: 99, px: 1, py: 0.25, whiteSpace: "nowrap" }}>{t("controls.chosen")}</Typography>
        )}
      </Box>
      <Typography variant="body2" color="text.secondary">{schemeAbout(scheme, t)}</Typography>
      {more}
    </Box>
  );
  const download = (/** @type {import("../engine/controls.js").Scheme} */ scheme) => {
    const url = URL.createObjectURL(new Blob([schemeFile(scheme)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${schemeName(scheme, t).replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "controls"}.bottlify-controls.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const grid = { display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))`, gap: 1.5 };
  return (
    <Box sx={{ display: "grid", gap: 2 }}>
      <Segmented value={tab} onChange={setTab}
        options={[{ value: "ready", label: t("controls.ready") }, { value: "mine", label: t("controls.mine") }]} />
      {tab === "ready" && (
        <Box sx={grid}>
          {READY.map((scheme) => card(scheme))}
          <Box role="button" tabIndex={0} data-scheme="own" onClick={() => onEdit(chosen, false)}
            onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && onEdit(chosen, false)}
            sx={{ border: 1, borderColor: "divider", borderRadius: 2, p: 1.5, display: "grid", gap: 1,
              alignContent: "start", cursor: "pointer", "&:hover": { borderColor: "text.secondary" } }}>
            <Box sx={{ aspectRatio: "19.5 / 9", borderRadius: 1.5, border: 1, borderColor: "divider",
              display: "grid", placeItems: "center", fontSize: 32, color: "text.secondary" }}>+</Box>
            <Typography fontWeight={600}>{t("controls.own")}</Typography>
            <Typography variant="body2" color="text.secondary">{t("controls.ownText")}</Typography>
          </Box>
        </Box>
      )}
      {tab === "mine" && (<>
        {library.length === 0 && <Typography color="text.secondary">{t("controls.mineEmpty")}</Typography>}
        <Box sx={grid}>
          {library.map((scheme) => card(scheme, (
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
              <Button size="small" data-act="edit" onClick={() => onEdit(scheme, true)}>{t("controls.edit")}</Button>
              <Button size="small" data-act="export" onClick={() => download(scheme)}>{t("controls.export")}</Button>
              <Button size="small" data-act="delete" color="error"
                onClick={() => onLibrary(library.filter((one) => one.id !== scheme.id))}>{t("controls.delete")}</Button>
            </Box>
          )))}
        </Box>
        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
          <Button variant="contained" onClick={() => onEdit(chosen, false)}>{t("controls.own")}</Button>
          <Button onClick={() => file.current?.click()}>{t("controls.import")}</Button>
          {problem && <Typography color="error" variant="body2">{problem}</Typography>}
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={async (event) => {
            const picked = event.target.files?.[0];
            event.target.value = "";
            if (!picked) return;
            const scheme = readSchemeFile(await picked.text(), newSchemeId);
            if (!scheme) {
              setProblem(t("controls.importBad"));
              return;
            }
            setProblem("");
            onLibrary([...library, scheme]);
          }} />
        </Box>
      </>)}
    </Box>
  );
}

/**
 * The editor: a copy of a scheme over a stage -- a phone's shape beside the
 * settings, or the game's own stage -- its elements dragged where a thumb
 * holds them, each tapped to bind and size, and what a finger on the picture
 * does. Saving hands the copy back.
 *
 * @param {Object} props
 * @param {import("../engine/controls.js").Scheme} props.scheme  What it starts from.
 * @param {boolean} props.own  Whether it is the library's own, saved in place.
 * @param {number} props.unit  The controls' unit on the stage, in CSS pixels.
 * @param {(scheme: import("../engine/controls.js").Scheme) => void} props.onSave
 * @param {() => void} props.onCancel
 * @param {boolean} [props.framed]  A phone's shape beside the panel; else over the whole stage.
 */
export function SchemeEditor({ scheme, own, unit, onSave, onCancel, framed = false }) {
  const t = useT();
  const [draft, setDraft] = useState(() => ({
    ...structuredClone(scheme),
    ...(own ? {} : { id: newSchemeId(), name: t("controls.ownName", { name: schemeName(scheme, t) }),
      about: t("controls.ownAbout") }),
    surface: scheme.surface === "native" ? "point" : scheme.surface,
  }));
  const [selected, setSelected] = useState(-1);
  const stage = useRef(/** @type {HTMLElement | null} */ (null));
  // In a phone's shape the unit is the phone's: its height holds about 6.4 of them, as a phone's does.
  const [framedUnit, setFramedUnit] = useState(unit);
  useLayoutEffect(() => {
    if (!framed || !stage.current) return undefined;
    const box = stage.current;
    const fit = () => setFramedUnit(box.clientHeight / 6.4);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    return () => watch.disconnect();
  }, [framed]);
  const shown = framed ? framedUnit : unit;
  const change = (/** @type {number} */ at, /** @type {object} */ patch) => setDraft((held) => ({
    ...held, els: held.els.map((element, index) => (index === at ? /** @type {any} */ ({ ...element, ...patch }) : element)),
  }));
  const full = draft.els.length >= MOST_ELEMENTS;
  const add = (/** @type {"stick" | "dpad" | "button" | "pad"} */ kind) => {
    if (full) return;
    // From the draft as it is then, so taps quicker than a render each find a place of their own.
    setDraft((held) => {
      if (held.els.length >= MOST_ELEMENTS) return held;
      const at = freeSpot(held.els);
      const fresh = { stick: { t: "stick", keys: "wasd", ...at, s: 1 }, dpad: { t: "dpad", keys: "arrows", ...at, s: 1 },
        button: { t: "button", key: "Space", label: "", ...at, s: 1 }, pad: { t: "pad", ...at, s: 1 } }[kind];
      setSelected(held.els.length);
      return { ...held, els: [...held.els, /** @type {any} */ (fresh)] };
    });
  };
  const element = selected >= 0 ? draft.els[selected] : null;

  const panel = (
    <Box data-control="scheme-editor" sx={{ display: "grid", gap: 1.5, p: 2, borderRadius: 2, border: 1, borderColor: "divider",
      bgcolor: framed ? "background.paper" : "rgba(20,21,23,0.94)", color: "text.primary", alignContent: "start",
      ...(framed ? {} : { position: "absolute", top: 8, right: 8, width: 300, maxWidth: "calc(100% - 16px)",
        maxHeight: "calc(100% - 16px)", overflow: "auto", zIndex: 5, pointerEvents: "auto" }) }}>
      <Box component="label" sx={{ display: "grid", gap: 0.5, fontSize: 13, color: "text.secondary" }}>
        {t("controls.name")}
        <Box component="input" value={draft.name} maxLength={60}
          onChange={(event) => setDraft((held) => ({ ...held, name: event.target.value }))}
          sx={{ font: "inherit", fontSize: 15, color: "text.primary", bgcolor: "background.default", border: 1,
            borderColor: "divider", borderRadius: 1, px: 1.25, py: 1 }} />
      </Box>
      <Typography variant="body2" fontWeight={600}>{t("controls.surface")}</Typography>
      <Segmented value={draft.surface} onChange={(surface) => setDraft((held) => ({ ...held, surface }))}
        options={["point", "look", "none"].map((value) => ({ value, label: t(`controls.surface.${value}`) }))} />
      <Typography variant="body2" color="text.secondary">{t(`controls.surfaceHint.${draft.surface}`)}</Typography>
      <Typography variant="body2" fontWeight={600}>{t("controls.add")}</Typography>
      <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1 }}>
        {(/** @type {const} */ (["stick", "dpad", "button", "pad"])).map((kind) => (
          <Button key={kind} data-add={kind} disabled={full} onClick={() => add(kind)}>{t(`controls.el.${kind}`)}</Button>
        ))}
      </Box>
      {element && (
        <Box sx={{ display: "grid", gap: 1.25, borderTop: 1, borderColor: "divider", pt: 1.5 }}>
          <Typography variant="body2" fontWeight={600}>{t(`controls.el.${element.t}`)}</Typography>
          {element.t === "stick" && (
            <Segmented value={element.keys} onChange={(keys) => change(selected, { keys })}
              options={STICK_KEYS.map((value) => ({ value, label: t(`controls.keys.${value}`) }))} />
          )}
          {element.t === "dpad" && (
            <Segmented value={element.keys} onChange={(keys) => change(selected, { keys })}
              options={DPAD_KEYS.map((value) => ({ value, label: t(`controls.keys.${value}`) }))} />
          )}
          {element.t === "button" && (<>
            <Box component="label" sx={{ display: "grid", gap: 0.5, fontSize: 13, color: "text.secondary" }}>
              {t("controls.binds")}
              <Box component="select" value={element.key} data-field="key"
                onChange={(event) => change(selected, { key: event.target.value })}
                sx={{ font: "inherit", fontSize: 15, color: "text.primary", bgcolor: "background.default", border: 1,
                  borderColor: "divider", borderRadius: 1, px: 1, py: 1 }}>
                {Object.entries(KEY_CHOICES).map(([group, keys]) => (
                  <optgroup key={group} label={t(`controls.keyGroup.${group}`)}>
                    {keys.map((key) => <option key={key} value={key}>{bindingName(key, t)}</option>)}
                  </optgroup>
                ))}
              </Box>
            </Box>
            <Box component="label" sx={{ display: "grid", gap: 0.5, fontSize: 13, color: "text.secondary" }}>
              {t("controls.label")}
              <Box component="input" value={element.label} maxLength={8} placeholder={bindingName(element.key, t)}
                onChange={(event) => change(selected, { label: event.target.value })}
                sx={{ font: "inherit", fontSize: 15, color: "text.primary", bgcolor: "background.default", border: 1,
                  borderColor: "divider", borderRadius: 1, px: 1.25, py: 1 }} />
            </Box>
          </>)}
          <Typography variant="body2" color="text.secondary">{`${t("controls.size")}: ${Math.round(element.s * 100)}%`}</Typography>
          <Slider size="small" value={element.s} min={SCALE_RANGE.least} max={SCALE_RANGE.most} step={SCALE_RANGE.step}
            aria-label={t("controls.size")} onChange={(_event, s) => change(selected, { s: Number(s) })}
            sx={{ color: "text.primary", mx: 1, width: "calc(100% - 16px)" }} />
          <Box><Button color="error" data-act="remove" onClick={() => {
            setDraft((held) => ({ ...held, els: held.els.filter((_, index) => index !== selected) }));
            setSelected(-1);
          }}>{t("controls.remove")}</Button></Box>
        </Box>
      )}
      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        <Button variant="contained" data-act="save" onClick={() => onSave(draft)}>{t("controls.save")}</Button>
        <Button data-act="cancel" onClick={onCancel}>{t("button.cancel")}</Button>
      </Box>
    </Box>
  );

  const surface = (
    <Box ref={stage} data-control="scheme-stage"
      onPointerDown={(event) => event.target === event.currentTarget && setSelected(-1)}
      sx={{ position: framed ? "relative" : "absolute", inset: framed ? undefined : 0, touchAction: "none",
        userSelect: "none", overflow: "hidden", pointerEvents: "auto",
        ...(framed ? { aspectRatio: "19.5 / 9", borderRadius: "28px", border: "10px solid #000", bgcolor: "#26313a" }
          : { bgcolor: "rgba(0,0,0,0.35)", zIndex: 4 }) }}>
      <Typography sx={{ position: "absolute", left: "50%", top: 12, transform: "translateX(-50%)", fontSize: 12,
        color: "#c8d0d6", bgcolor: "rgba(0,0,0,.45)", borderRadius: 99, px: 1.25, py: 0.5, whiteSpace: "nowrap",
        pointerEvents: "none" }}>
        {`${t("controls.surface")}: ${t(`controls.surface.${draft.surface}`).toLowerCase()}`}
      </Typography>
      {draft.els.map((one, at) => (
        <Box key={at} data-element={at}
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setSelected(at);
            const target = event.currentTarget;
            target.setPointerCapture?.(event.pointerId);
            const box = stage.current?.getBoundingClientRect();
            if (!box) return;
            /** @param {PointerEvent} move */
            const follow = (move) => change(at, {
              x: Math.round(Math.min(98, Math.max(2, ((move.clientX - box.left) / box.width) * 100)) * 10) / 10,
              y: Math.round(Math.min(98, Math.max(2, ((move.clientY - box.top) / box.height) * 100)) * 10) / 10,
            });
            const stop = () => {
              target.removeEventListener("pointermove", follow);
              target.removeEventListener("pointerup", stop);
              target.removeEventListener("pointercancel", stop);
            };
            target.addEventListener("pointermove", follow);
            target.addEventListener("pointerup", stop);
            target.addEventListener("pointercancel", stop);
          }}
          sx={{ position: "absolute", left: `${one.x}%`, top: `${one.y}%`, transform: "translate(-50%, -50%)",
            cursor: "grab", outline: at === selected ? "2px dashed #fff" : "none", outlineOffset: 4, borderRadius: 2 }}>
          <ElementLook element={one} unit={shown} />
        </Box>
      ))}
    </Box>
  );

  if (!framed) return (<>{surface}{panel}</>);
  return (
    <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1fr) 300px" }, alignItems: "start" }}>
      <Box sx={{ display: "grid", gap: 1 }}>
        {surface}
        <Typography variant="body2" color="text.secondary">{t("controls.editHint")}</Typography>
      </Box>
      {panel}
    </Box>
  );
}
