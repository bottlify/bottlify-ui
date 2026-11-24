/*
 * Copyright © 2026 Bottlify Project
 * Licensed under the Mozilla Public License, version 2.0
 * See LICENSE for details
 */

import { Box } from "@mui/material";
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../i18n.js";
import {
  ARROWS, LONG_PRESS_MS, OPACITIES, SIZES, TAP_MS, TAP_SLOP, createDirectTouch, createLook,
  createTouchpad, frameScale, keyChanges, keyTap, stickAxes, stickKeys, stickVector, tapEvents,
} from "../engine/touch.js";
import { DPAD_CODES, bindingEvents } from "../engine/controls.js";
import { ELEMENT_SIZE, ElementLook, SchemeEditor, SchemePicker } from "./ControlsKit.jsx";

/**
 * @typedef {Object} TouchKeyboard
 * @property {() => boolean} show  Inside a tap's own handler only.
 * @property {() => void} hide
 * @property {() => boolean} shown
 */

/**
 * The controls a touch screen plays with, over the stage, as the bottle's
 * scheme lays them out (`engine/controls.js`): what a finger on the picture
 * does -- points, looks, or nothing -- and the sticks, arrow pads, buttons and
 * touchpads where the scheme puts them, every finger its own. Everything goes
 * to the engine as the input events its own keyboard, mouse and pad capture
 * sends.
 *
 * The gear in the top left corner opens the schemes to choose from and how
 * large and how see-through the controls are; a scheme is edited right over
 * the game, and a change is kept for the bottle.
 *
 * @param {Object} props
 * @param {(event: any) => void} props.send  The engine's `input.send`.
 * @param {ReturnType<typeof import("../engine/touch.js").touchLayout>} props.layout
 * @param {(patch: object) => void} props.onLayout  Changes and keeps the bottle's layout.
 * @param {import("../engine/controls.js").Scheme[]} props.library  The person's own schemes.
 * @param {(library: import("../engine/controls.js").Scheme[]) => void} props.onLibrary
 * @param {React.RefObject<HTMLCanvasElement>} props.canvas  Where taps land.
 * @param {{ width: number, height: number } | null} props.frame  The picture the program draws.
 * @param {TouchKeyboard} props.keyboard  The engine's on-screen keyboard.
 */
export function TouchControls({ send, layout, onLayout, library, onLibrary, canvas, frame, keyboard }) {
  const t = useT();
  const [shown, setShown] = useState(true);
  const [setting, setSetting] = useState(false);
  const [editing, setEditing] = useState(/** @type {{ scheme: any, own: boolean } | null} */ (null));
  const { scheme } = layout;
  const native = scheme.surface === "native";
  const active = shown && !native && !editing;
  const unit = 56 * layout.size;
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  }, [send]);
  const emit = useCallback((event) => sendRef.current(event), []);

  const scale = () => {
    const box = canvas.current?.getBoundingClientRect();
    return box && frame ? frameScale(box, frame) : { x: 1, y: 1 };
  };

  return (
    <Box sx={{ position: "absolute", inset: 0, zIndex: 3, pointerEvents: "none",
      userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" }}>
      {active && scheme.surface === "point" && <PointSurface emit={emit} scale={scale} canvas={canvas} />}
      {active && scheme.surface === "look" && <LookSurface emit={emit} scale={scale} canvas={canvas} />}
      {active && scheme.surface === "none" && (
        // The picture takes no touch: one reaching the canvas would be a click
        // where the finger is, the cursor jumping there from where it was.
        <Box data-control="still" onPointerDown={(event) => event.preventDefault()}
          sx={{ position: "absolute", inset: 0, pointerEvents: "auto", touchAction: "none" }} />
      )}
      {active && (
        // The elements, placed in the stage inside the screen's safe area.
        <Box sx={{ position: "absolute", top: "env(safe-area-inset-top)", right: "env(safe-area-inset-right)",
          bottom: "env(safe-area-inset-bottom)", left: "env(safe-area-inset-left)", opacity: layout.opacity,
          pointerEvents: "none" }}>
          {scheme.els.map((element, at) => (
            <Box key={`${scheme.id}-${at}`} sx={{ position: "absolute", left: `${element.x}%`, top: `${element.y}%`,
              transform: "translate(-50%, -50%)", pointerEvents: "none" }}>
              <LiveElement element={element} emit={emit} unit={unit} scale={scale} />
            </Box>
          ))}
        </Box>
      )}
      {editing && (
        <SchemeEditor scheme={editing.scheme} own={editing.own} unit={unit}
          onCancel={() => setEditing(null)}
          onSave={(saved) => {
            onLibrary([...library.filter((one) => one.id !== saved.id), saved]);
            onLayout({ scheme: saved });
            setEditing(null);
          }} />
      )}
      {!editing && (
        <Box sx={{ position: "absolute", top: `calc(env(safe-area-inset-top) + ${unit * 0.2}px)`,
          right: `calc(env(safe-area-inset-right) + ${unit * 0.2}px)`, display: "flex",
          gap: `${unit * 0.15}px`, pointerEvents: "none" }}>
          {active && <TapButton label="Esc" unit={unit} onTap={() => keyTap("Escape").forEach(emit)} />}
          {active && <TapButton label="Enter" unit={unit} onTap={() => keyTap("Enter").forEach(emit)} />}
          {active && <KeyboardButton unit={unit} keyboard={keyboard} />}
          {!native && (
            <TapButton label={shown ? t("touch.hide") : t("touch.show")} control={shown ? "Hide" : "Show"} unit={unit}
              onTap={() => setShown((on) => !on)} />
          )}
        </Box>
      )}
      {/* The gear alone in the other corner, away from the keys a game is played with. */}
      {!editing && (
        <Box sx={{ position: "absolute", top: `calc(env(safe-area-inset-top) + ${unit * 0.2}px)`,
          left: `calc(env(safe-area-inset-left) + ${unit * 0.2}px)`, pointerEvents: "none" }}>
          <TapButton label="⚙" control="Setup" unit={unit} onTap={() => setSetting((on) => !on)} />
        </Box>
      )}
      {setting && !editing && (
        <TouchSettings layout={layout} onLayout={onLayout} library={library} onLibrary={onLibrary} unit={unit}
          onEdit={(base, own) => { setSetting(false); setEditing({ scheme: base, own }); }}
          onClose={() => setSetting(false)} />
      )}
    </Box>
  );
}

/**
 * One element of the scheme, live: a stick, an arrow pad, a button or a
 * touchpad, each at its place and size.
 *
 * @param {{ element: import("../engine/controls.js").ControlElement, emit: (event: any) => void,
 *     unit: number, scale: () => { x: number, y: number } }} props
 */
function LiveElement({ element, emit, unit, scale }) {
  if (element.t === "stick") return <Stick element={element} emit={emit} unit={unit} />;
  if (element.t === "button") return <HoldButton element={element} emit={emit} unit={unit} />;
  if (element.t === "pad") return <Touchpad element={element} emit={emit} scale={scale} unit={unit} />;
  const size = ELEMENT_SIZE.dpad * unit * element.s;
  return (
    <Box data-control="arrows" sx={{ width: size, height: size, display: "grid",
      gridTemplate: "repeat(3, 1fr) / repeat(3, 1fr)" }}>
      {ARROWS.map((arrow, index) => (
        <Box key={arrow.glyph} sx={{ gridColumn: arrow.column, gridRow: arrow.row, display: "flex",
          alignItems: "center", justifyContent: "center" }}>
          <HoldButton element={{ t: "button", key: DPAD_CODES[element.keys][index], label: arrow.glyph,
            x: 0, y: 0, s: element.s * 0.95 }} emit={emit} unit={unit} />
        </Box>
      ))}
    </Box>
  );
}

/**
 * A stick: its centre where the scheme puts it, and an area around it a
 * thumb lands in without finding the ring. As keys it holds them eight ways;
 * as a pad's axis it moves the left stick.
 *
 * @param {{ element: import("../engine/controls.js").StickElement, emit: (event: any) => void, unit: number }} props
 */
function Stick({ element, emit, unit }) {
  const [knob, setKnob] = useState(/** @type {{ x: number, y: number } | null} */ (null));
  const held = useRef({ pointer: -1, cx: 0, cy: 0, keys: /** @type {string[]} */ ([]),
    axes: /** @type {[number, number]} */ ([0, 0]) });
  const size = ELEMENT_SIZE.stick * unit * element.s;
  const reach = size / 2;

  const apply = (/** @type {{ x: number, y: number }} */ vector) => {
    if (element.keys === "axis") {
      stickAxes(vector, held.current.axes).forEach(emit);
      return;
    }
    const keys = stickKeys(vector, element.keys);
    keyChanges(held.current.keys, keys).forEach(emit);
    held.current.keys = keys;
  };
  const release = () => {
    held.current.pointer = -1;
    apply({ x: 0, y: 0 });
    setKnob(null);
  };
  // Let go of whatever is held when the controls go away, and only then.
  const releaseRef = useRef(release);
  useEffect(() => {
    releaseRef.current = release;
  });
  useEffect(() => () => {
    if (held.current.pointer !== -1) releaseRef.current();
  }, []);
  /** @param {React.PointerEvent} event */
  const follow = (event) => {
    const vector = stickVector(event.clientX - held.current.cx, event.clientY - held.current.cy, reach);
    apply(vector);
    setKnob({ x: vector.x * reach, y: vector.y * reach });
  };

  return (
    <Box data-control="stick"
      onPointerDown={(event) => {
        if (held.current.pointer !== -1) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        const box = event.currentTarget.getBoundingClientRect();
        held.current.pointer = event.pointerId;
        held.current.cx = box.left + box.width / 2;
        held.current.cy = box.top + box.height / 2;
        follow(event);
      }}
      onPointerMove={(event) => event.pointerId === held.current.pointer && follow(event)}
      onPointerUp={(event) => event.pointerId === held.current.pointer && release()}
      onPointerCancel={(event) => event.pointerId === held.current.pointer && release()}
      sx={{ width: size * 1.6, height: size * 1.6, display: "flex", alignItems: "center", justifyContent: "center",
        pointerEvents: "auto", touchAction: "none" }}>
      <ElementLook element={element} unit={unit} knob={knob} />
    </Box>
  );
}

/**
 * A button held as a key, a mouse button or a pad's button; or one that turns
 * the wheel a notch per press (`bindingEvents`).
 *
 * @param {{ element: import("../engine/controls.js").ButtonElement, emit: (event: any) => void, unit: number }} props
 */
function HoldButton({ element, emit, unit }) {
  const pointer = useRef(-1);
  const [down, setDown] = useState(false);
  /** @param {React.PointerEvent} event */
  const press = (event) => {
    if (pointer.current !== -1) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pointer.current = event.pointerId;
    setDown(true);
    bindingEvents(element.key, true).forEach(emit);
  };
  /** @param {React.PointerEvent} event */
  const release = (event) => {
    if (event.pointerId !== pointer.current) return;
    pointer.current = -1;
    setDown(false);
    bindingEvents(element.key, false).forEach(emit);
  };
  // Let go when the controls go away, and only then.
  const letGo = useRef(() => {});
  useEffect(() => {
    letGo.current = () => {
      if (pointer.current !== -1) bindingEvents(element.key, false).forEach(emit);
    };
  });
  useEffect(() => () => letGo.current(), []);
  return (
    <Box data-control={element.key} onPointerDown={press} onPointerUp={release} onPointerCancel={release}
      sx={{ borderRadius: "50%", pointerEvents: "auto", touchAction: "none" }}>
      <ElementLook element={element} unit={unit} pressed={down} />
    </Box>
  );
}

/**
 * A small button that acts once per tap.
 *
 * @param {{ label: string, unit: number, onTap: () => void, control?: string, on?: boolean,
 *     disabled?: boolean }} props  `control`: its name where the label is a glyph; `on`: shown chosen.
 */
function TapButton({ label, unit, onTap, control = label, on = false, disabled = false }) {
  return (
    <Box component="button" type="button" data-control={control} aria-label={control} tabIndex={-1}
      aria-pressed={on} disabled={disabled}
      // Kept from taking the focus off the canvas, which the program would
      // hear as its window losing it; on mousedown, since a touch's pointerdown
      // prevented takes the click with it in WebKit, and the click is the
      // gesture a phone opens its keyboard in.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onTap}
      sx={{ minWidth: unit * 0.95, height: unit * 0.62, px: 1, borderRadius: 1, cursor: "pointer",
        fontFamily: "inherit", fontSize: unit * 0.22, fontWeight: 700, color: "rgba(255,255,255,0.9)",
        border: "1px solid rgba(255,255,255,0.4)",
        bgcolor: on ? "rgba(255,255,255,0.85)" : "rgba(0,0,0,0.35)",
        ...(on ? { color: "#000" } : {}), opacity: disabled ? 0.35 : 1,
        pointerEvents: "auto", touchAction: "manipulation" }}>
      {label}
    </Box>
  );
}

/**
 * A touchpad: motion moves the program's cursor from where it is, a tap
 * clicks there, two fingers scroll or right-click (`createTouchpad`).
 *
 * @param {{ element: import("../engine/controls.js").PadElement, emit: (event: any) => void,
 *     scale: () => { x: number, y: number }, unit: number }} props
 */
function Touchpad({ element, emit, scale, unit }) {
  const pad = useRef(createTouchpad());
  // A button held for a drag goes up when the pad goes away.
  useEffect(() => () => pad.current.cancel().forEach(emit), [emit]);
  return (
    <Box data-control="touchpad"
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        pad.current.down(event.pointerId, event.clientX, event.clientY, event.timeStamp).forEach(emit);
      }}
      onPointerMove={(event) => pad.current.move(event.pointerId, event.clientX, event.clientY,
        scale()).forEach(emit)}
      onPointerUp={(event) => pad.current.up(event.pointerId, event.timeStamp).forEach(emit)}
      onPointerCancel={() => pad.current.cancel().forEach(emit)}
      sx={{ pointerEvents: "auto", touchAction: "none" }}>
      <ElementLook element={element} unit={unit} />
    </Box>
  );
}

/**
 * The controls' settings, over the game: the schemes to choose from or edit,
 * how large and how see-through the controls are, and whether a cursor is
 * drawn even while the program hides its own (the virtual cursor a touchpad
 * is steered by, for a program that draws none). Each change is the bottle's
 * from then on.
 *
 * @param {{ layout: ReturnType<typeof import("../engine/touch.js").touchLayout>,
 *     onLayout: (patch: object) => void, library: import("../engine/controls.js").Scheme[],
 *     onLibrary: (library: import("../engine/controls.js").Scheme[]) => void, unit: number,
 *     onEdit: (scheme: import("../engine/controls.js").Scheme, own: boolean) => void,
 *     onClose: () => void }} props
 */
function TouchSettings({ layout, onLayout, library, onLibrary, unit, onEdit, onClose }) {
  const t = useT();
  const row = (/** @type {string} */ name, /** @type {React.ReactNode} */ choices) => (
    <Box sx={{ display: "flex", alignItems: "center", gap: `${unit * 0.15}px`, flexWrap: "wrap" }}>
      <Box sx={{ width: unit * 1.6, fontSize: unit * 0.22, color: "rgba(255,255,255,0.7)" }}>{name}</Box>
      {choices}
    </Box>
  );
  return (
    <Box data-control="touch-settings" sx={{ position: "absolute", left: "50%", top: "50%",
      transform: "translate(-50%, -50%)", zIndex: 4, display: "flex", flexDirection: "column",
      gap: `${unit * 0.18}px`, p: `${unit * 0.25}px`, borderRadius: `${unit * 0.2}px`,
      bgcolor: "rgba(20,21,23,0.96)", border: "1px solid rgba(255,255,255,0.2)", color: "#fff",
      width: "min(960px, calc(100% - 24px))", maxHeight: "calc(100% - 24px)", overflow: "auto",
      pointerEvents: "auto", touchAction: "pan-y" }}>
      <SchemePicker chosen={layout.scheme} library={library} min={170}
        onChoose={(scheme) => onLayout({ scheme })} onEdit={onEdit} onLibrary={onLibrary} />
      {row(t("gameSettings.size"), SIZES.map((size, index) => (
        <TapButton key={size} label={t(["touch.small", "touch.medium", "touch.large"][index])} control={`size-${size}`}
          unit={unit} on={layout.size === size} onTap={() => onLayout({ size })} />
      )))}
      {row(t("touch.cursor"), [["program", t("touch.cursorGame")], ["always", t("touch.cursorAlways")]].map(([value, label]) => (
        <TapButton key={value} label={label} control={`cursor-${value}`} unit={unit}
          on={layout.cursor === value} onTap={() => onLayout({ cursor: value })} />
      )))}
      {row(t("touch.opacity"), OPACITIES.map((opacity) => (
        <TapButton key={opacity} label={`${Math.round(opacity * 100)}%`} control={`opacity-${opacity}`}
          unit={unit} on={layout.opacity === opacity} onTap={() => onLayout({ opacity })} />
      )))}
      <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
        <TapButton label={t("touch.done")} control="Done" unit={unit} onTap={onClose} />
      </Box>
    </Box>
  );
}

/**
 * The phone's own keyboard, the engine's (`input.showKeyboard`): shown inside
 * the tap's own gesture, the only moment a phone shows it, and what is typed
 * reaches the program as the keys that type it. A second tap puts it away.
 *
 * @param {{ unit: number, keyboard: TouchKeyboard }} props
 */
function KeyboardButton({ unit, keyboard }) {
  const t = useT();
  return (
    <TapButton label={t("touch.keyboard")} control="Keys" unit={unit} onTap={() => {
      if (keyboard.shown()) keyboard.hide();
      else keyboard.show();
    }} />
  );
}

/**
 * The picture when looking: a finger dragged turns the view by mouse motion,
 * and one lifted without moving clicks where it came down. Taps off the
 * picture -- in the bars beside it -- click nothing.
 *
 * @param {{ emit: (event: any) => void, scale: () => { x: number, y: number },
 *     canvas: React.RefObject<HTMLCanvasElement> }} props
 */
function LookSurface({ emit, scale, canvas }) {
  const fingers = useRef(new Map());
  const look = useRef(createLook(1.5));
  return (
    <Box data-control="look"
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY,
          startX: event.clientX, startY: event.clientY, at: event.timeStamp, dragged: false });
      }}
      onPointerMove={(event) => {
        const finger = fingers.current.get(event.pointerId);
        if (!finger) return;
        const dx = event.clientX - finger.x;
        const dy = event.clientY - finger.y;
        finger.x = event.clientX;
        finger.y = event.clientY;
        if (!finger.dragged && Math.hypot(event.clientX - finger.startX, event.clientY - finger.startY) > TAP_SLOP) {
          finger.dragged = true;
        }
        if (finger.dragged) {
          const motion = look.current.move(dx, dy, scale());
          if (motion) emit(motion);
        }
      }}
      onPointerUp={(event) => {
        const finger = fingers.current.get(event.pointerId);
        fingers.current.delete(event.pointerId);
        if (!finger || finger.dragged || event.timeStamp - finger.at > TAP_MS) return;
        const box = canvas.current?.getBoundingClientRect();
        if (!box) return;
        const x = finger.startX - box.left;
        const y = finger.startY - box.top;
        if (x < 0 || y < 0 || x > box.width || y > box.height) return;
        tapEvents(x, y, scale()).forEach(emit);
      }}
      onPointerCancel={(event) => fingers.current.delete(event.pointerId)}
      sx={{ position: "absolute", inset: 0, pointerEvents: "auto", touchAction: "none" }} />
  );
}

/**
 * The picture when pointing: one finger is the mouse where it touches
 * (`createDirectTouch`), its long press timed here. A finger coming down off
 * the picture -- in the bars beside it -- is nothing.
 *
 * @param {{ emit: (event: any) => void, scale: () => { x: number, y: number },
 *     canvas: React.RefObject<HTMLCanvasElement> }} props
 */
function PointSurface({ emit, scale, canvas }) {
  const touch = useRef(createDirectTouch());
  const owner = useRef(-1);
  const timer = useRef(/** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined));
  // A drag held goes up when the controls go away.
  useEffect(() => () => {
    clearTimeout(timer.current);
    touch.current.cancel().forEach(emit);
  }, [emit]);
  const where = (/** @type {React.PointerEvent} */ event) => {
    const box = canvas.current?.getBoundingClientRect();
    return box ? { x: event.clientX - box.left, y: event.clientY - box.top, box } : null;
  };
  const end = (/** @type {any[]} */ events) => {
    clearTimeout(timer.current);
    owner.current = -1;
    events.forEach(emit);
  };
  return (
    <Box data-control="point"
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        event.preventDefault();
        const at = where(event);
        if (owner.current !== -1 || !at || at.x < 0 || at.y < 0 || at.x > at.box.width
          || at.y > at.box.height) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        const id = event.pointerId;
        owner.current = id;
        touch.current.down(id, at.x, at.y, scale()).forEach(emit);
        timer.current = setTimeout(() => touch.current.hold(id).forEach(emit), LONG_PRESS_MS);
      }}
      onPointerMove={(event) => {
        if (event.pointerId !== owner.current) return;
        const at = where(event);
        if (at) touch.current.move(event.pointerId, at.x, at.y, scale()).forEach(emit);
      }}
      onPointerUp={(event) => event.pointerId === owner.current && end(touch.current.up(event.pointerId))}
      onPointerCancel={(event) => event.pointerId === owner.current && end(touch.current.cancel())}
      sx={{ position: "absolute", inset: 0, pointerEvents: "auto", touchAction: "none",
        WebkitTouchCallout: "none" }} />
  );
}
