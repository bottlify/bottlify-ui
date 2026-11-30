/*
 * Copyright © 2026 Bottlify Project
 * Licensed under the Mozilla Public License, version 2.0
 * See LICENSE for details
 */

/**
 * The options a launch hands the engine's `createApp`, built from what the
 * launcher decided (the settings, the address, the bottle, the layers) and
 * nothing it does itself, so a test can build them for a run and hold them
 * to the engine's own checks: an option the engine no longer has fails there,
 * not as "the engine did not start" in a person's browser.
 */

import { noteLayerNeeded } from "./layers.js";
import {
  GPU_JOURNAL, SHADER_CHOICES, bottleConfigFor, driverRulesFor, memorySizeFor,
  multithreadingFor,
} from "../settings.js";

/**
 * Guest RAM for an installation, by its machine: two gigabytes, the whole of a
 * 32-bit user space; four on a 64-bit machine.
 */
export const INSTALLER_MEMORY = { x86: 2 * 1024 * 1024 * 1024, amd64: 4 * 1024 * 1024 * 1024 };

/** @param {number} bytes */
export function megabytes(bytes) {
  return `${(bytes / (1 << 20)).toFixed(1)} MB`;
}

/**
 * The virtual cores a page asks for, `?cores=N` (or `?executors=N`, its older
 * name), one or more; undefined when it names none and the engine chooses.
 * One is a choice like any other: the machine is told of one processor and
 * every thread runs on the process's own.
 *
 * @param {URLSearchParams} query
 * @returns {number | undefined}
 */
export const coresAsked = (query) => {
  const named = query.get("cores") ?? query.get("executors");
  const cores = Math.floor(Number(named));
  return named !== null && cores >= 1 ? cores : undefined;
};

/**
 * What is recorded from the first instruction, and how much of it is kept.
 *
 * The saved settings are the base; the address bar adds to them and wins on the
 * ring's size. A harness driving this page asks for exactly the areas its
 * scenario is about and cannot know what the person at this browser last chose,
 * so an explicit `?log=` is never narrowed by a stored preference -- and a run
 * asking for areas that way still gets the big ring it always got.
 *
 * @param {import("../settings.js").RunSettings} settings
 * @param {URLSearchParams} asked  the address's query
 * @returns {{ categories: Record<string, string>, capacity?: number, bytes?: number,
 *     shaders: boolean }}
 */
export function requestedLog(settings, asked) {
  const areas = (asked.get("log") ?? "").split(",").map((name) => name.trim()).filter(Boolean);
  const all = settings.logAreas.concat(areas);
  // The ring is sized for a capture of a few heavy frames of `call.gpu` only
  // where a capture is asked for at launch (an area on, or a size asked): the
  // 32 MiB it takes is the tab's memory, against the bottle's limit, in every
  // other run. An area switched on while a title runs cannot grow the ring
  // after the fact, so a capture needs its area on at launch.
  const capturing = all.length > 0 || asked.has("logSize") || asked.has("logBytes");
  if (!capturing) {
    return { categories: {}, shaders: settings.logShaders };
  }
  return {
    categories: Object.fromEntries(all.map((area) => [area, "trace"])),
    capacity: Number(asked.get("logSize") ?? 0) || GPU_JOURNAL.capacity,
    // The bytes the records' text takes grow with the count asked for -- a
    // ring of millions held a quarter of a million at the default bytes --
    // or are asked for themselves (`logBytes`, in MiB).
    bytes: Number(asked.get("logBytes") ?? 0) * (1 << 20)
      || Math.max(GPU_JOURNAL.bytes, Number(asked.get("logSize") ?? 0) * 256),
    // A line for each shader compiled, with its defines; a failed one is
    // written with its source either way.
    shaders: settings.logShaders,
  };
}

/**
 * The options of one run.
 *
 * `stopped()` says whether the run was stopped since, which the engine's own
 * callbacks ask when they fire late. `patchFiles` and `prefixFiles` are what
 * the person's patch and an installation's seeded files read as, read first
 * because this builds nothing asynchronously.
 *
 * @param {Record<string, any>} input
 * @returns {Record<string, any>}
 */
export function runOptions(input) {
  const {
    audio, backdrop, bundle, canvas, corkConfig, cpuConfig, decoder, disc, executable,
    graphicsConfig, hooks, imagePath, installKey, installMachine, interpretRange, layerIds,
    layers, localStorage, location, memoryAsked, needed, networking, on32, patchFiles,
    prefix, prefixFiles, query, report, screen, settings, sidecarHooks, started, stopped,
    storeRun, unattended, watched,
  } = input;
  return {
    // Where the engine runs: a worker of its own unless asked otherwise.
    host: query.get("host") === "thread" ? "thread" : "worker",
    // `?watchBuffers=1`: every buffer of 1 MiB or more listed with its owner in
    // the run's report - for a run under observation only.
    ...(query.get("watchBuffers") === "1" ? { watchBuffers: true } : {}),
    // Every process in a worker of its own, the engine's thread the system
    // alone, wherever the page can share memory: each process's memory and
    // its machine's objects are counted against its own worker, and a
    // launcher that started its game and went takes its memory with it. With
    // one at a time a child ran in its parent's place, the parent's memory
    // held on the engine's thread beside the child's for the whole game, and
    // that thread collected whole for half a second at a time. `?concurrency=`
    // 1, 2 or 4 asks for that many.
    ...(["1", "2", "4"].includes(query.get("concurrency") ?? "")
      ? { concurrency: Number(query.get("concurrency")) }
      : globalThis.crossOriginIsolated === true
        ? { concurrency: 2 } : {}),
    // `?guestCode=off`: Direct3D 8 and 9 trap every call rather than record
    // and answer in the guest, for telling a fault in that guest code apart.
    // `?guestTraps=getters,ring` keeps those parts of it, or methods named, as
    // traps while the rest stays in the guest.
    graphics: {
      // The deployment's own settings (`config.json`'s `graphics`), under
      // what the address asks for.
      ...graphicsConfig,
      // `?vram=2048`: the megabytes of video memory the card reports, over
      // what the bottle's graphics choice gives it.
      ...(Number(query.get("vram")) > 0 ? { videoMemory: Number(query.get("vram")) } : {}),
      ...(query.get("guestCode") === "off" ? { guestCode: false } : {}),
      ...(query.get("guestTraps") ? { guestTraps: (query.get("guestTraps") ?? "").split(",") } : {}),
      // `?lendMemory=off`: what a Direct3D 8 or 9 program unlocks is copied
      // to the graphics worker rather than read in place.
      ...(query.get("lendMemory") === "off" ? { lendMemory: false } : {}),
      // `?bc=on`: block-compressed textures go to the GPU as BC blocks where
      // the adapter samples them, rather than decoded into RGBA first.
      ...(query.get("bc") === "on" ? { compressedTextures: true } : {}),
      // `?keepMemory=1`: what a released Direct3D resource held is never
      // given back to the guest's heap.
      ...(query.get("keepMemory") === "1" ? { keepMemory: true } : {}),
      // `?rereadBuffers=1`: every Direct3D draw reads the vertices it reaches
      // from guest memory again (with `graphicsWorker=off`).
      ...(query.get("rereadBuffers") === "1" ? { rereadBuffers: true } : {}),
      // `?driverRules=legacy`: where Direct3D left a behaviour to the driver,
      // the shader-model-1 era's answer rather than later drivers' and Wine's.
      driverRules: (query.get("driverRules") ?? (bundle ? driverRulesFor(settings, bundle) : null))
        === "legacy" ? "legacy" : "current",
    },
    // `?blockProfile=SECONDS`: the translator counts every block it runs from
    // that many seconds into the run (0 from the start), and a report names
    // the hottest -- where the guest's own time goes, past a long load. Asked
    // for, never by default: counted code is kept in no store, so such a run
    // translates everything again and plays slower for it.
    // `?checkReads=1`: a read of a page reserved without access faults in
    // translated code too, for a program that pages its data in from its
    // own exception handler.
    // `?traceStore=1`: every translation-store key put and missed, with the
    // region's entry and blocks, in the cpu diagnostics (`cork.storeTrace`) --
    // two runs' lists say whether a miss was never put, put and lost, or put
    // under another key.
    // The deployment's own settings for the translator (`config.json`'s
    // `cork`), under what the address asks for.
    // `?translate=0`: every instruction interpreted, nothing compiled to wasm;
    // `?translateWorker=0`: translated on the engine's own thread, no worker.
    // `?translationStore=0`: no translation store - nothing read from the bottle's
    // cache of translations, nothing kept in it; whether a cached translation is
    // what a run does wrong, or what fills its memory.
    // `?interpretRange=0x401000,0x2000000`: the code in that range interpreted, the
    // rest translated -- halved run by run, it finds the code a translation gets wrong.
    ...(query.has("blockProfile") || query.get("checkReads") === "1" || interpretRange
      || query.get("traceStore") === "1" || query.get("translate") === "0"
      || query.get("translateWorker") === "0" || query.get("translationStore") === "0"
      || query.get("corkTimings") === "1" || Object.keys(corkConfig).length > 0
      ? { cork: { config: {
        ...corkConfig,
        ...(query.has("blockProfile")
          ? { blockProfile: true, blockProfileFrom: Number(query.get("blockProfile")) || 0 } : {}),
        ...(query.get("checkReads") === "1" ? { checkReads: true } : {}),
        // `?corkTimings=1`: the translator times its own parts (forming,
        // emitting, compiling, relinking), where a stall in a game is looked for.
        ...(query.get("corkTimings") === "1" ? { timings: true } : {}),
        ...(query.get("traceStore") === "1" ? { traceStore: true } : {}),
        ...(query.get("translate") === "0" ? { translate: false } : {}),
        ...(query.get("translateWorker") === "0" ? { worker: false } : {}),
        ...(query.get("translationStore") === "0" ? { store: null } : {}),
        ...(interpretRange ? { interpretRange } : {}),
      } } }
      : {}),
    // `?cores=3` (`?executors=3` of old): the virtual cores the machine has,
    // its threads that are ready together running at once on that many; one
    // is asked for as plainly as three. They share memory, so a page that is
    // not cross-origin isolated runs on one and the engine's diagnostics say
    // why. Named none, the engine chooses.
    // Without it, the bottle's `multithreading`: false -- also when it says
    // nothing -- runs on one core; true leaves the cores to the engine.
    // The deployment's own settings (`config.json`'s `cpu`), under the cores
    // the address or the title's settings ask for.
    ...(coresAsked(query) !== undefined ? { cpu: { ...cpuConfig, cores: coresAsked(query) } }
      : bundle && multithreadingFor(settings, bundle)
        ? Object.keys(cpuConfig).length > 0 ? { cpu: cpuConfig } : {}
        : { cpu: { ...cpuConfig, cores: 1 } }),
    canvas,
    // Handed over rather than copied: the binary is megabytes nothing on this
    // side reads again.
    transfer: decoder ? [decoder.buffer] : [],
    executable,
    media: decoder ? { wasmBytes: decoder.buffer } : undefined,
    imagePath,
    // The relay on this page's own origin, where the configuration says there
    // is one: the client module served from the repository, the socket beside
    // the page, and the bundle as the room -- two tabs playing the same title
    // are on one LAN, and a host outside it is reached only if the server was
    // started allowing it. Without it the program has no network.
    ...storeRun,
    ...(networking ? { network: {
      module: new URL("/networking/client/index.js", location.href).href,
      url: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/networking/relay`,
      room: bundle?.id ?? "installer",
    } } : {}),
    // An unattended install answers for itself, and a disc says what its
    // program is started with; otherwise a bundle's own manifest may carry the
    // arguments its program is started with, appended after the quoted image
    // path the same way createApp's own default is built.
    // `?args=` adds to them, for a run that wants a setting the program takes
    // on its command line (`?args=+set r_fastSkin 0`).
    commandLine: unattended
      ? unattended.commandLine
      : disc
        ? disc.commandLine
        : bundle?.commandLine || query.get("args")
          ? `"${imagePath}" ${[bundle?.commandLine, query.get("args")].filter(Boolean).join(" ")}`
          : undefined,
    // The disc image as the file the person chose: it crosses to the worker
    // by reference, and the engine mounts it as D:, read-only. A bottle whose
    // program reads its disc while it plays keeps the image beside its bundle,
    // read a range at a time from there.
    discs: disc?.discs ?? bundle?.discs?.map((name) => ({
      image: { url: new URL(`/bundles/${encodeURIComponent(bundle.id)}/`
        + `${name.split("/").map(encodeURIComponent).join("/")}`, location.href).href },
    })),
    // A disc's program starts in the disc's root, as AutoPlay starts it.
    startDirectory: disc?.startDirectory,
    traceStrings: settings.traceStrings,
    // `?profile=calls`: every host call timed as a phase of its own, for a
    // cost per API; it costs two clock readings a call, so only when asked.
    profileCalls: query.get("profile") === "calls" || settings.profileCalls,
    // `?drive=0`: host calls written as steps go through promises, a turn
    // a guest call, rather than in the slice they came in (`driveGuestCalls`).
    ...(query.get("drive") === "0" ? { driveGuestCalls: false } : {}),
    // What the program is told its display is. Handed over even when it is the
    // default, because the default here and the engine's are the same number
    // and a screen the person chose has to reach every layer that answers for
    // one, not only the ones a launch happens to mention.
    screen,
    maxFps: settings.maxFps,
    quantum: settings.quantum,
    // The Windows and the graphics API the bottle runs as (`bottleConfigFor`).
    ...(prefix || !bundle ? {} : bottleConfigFor(settings, bundle)),
    ...(on32 ? { machine: "x86", layout: "amd64" } : {}),
    // An install's machine, chosen before it starts and kept by the bottle it makes.
    ...(prefix ? { machine: installMachine } : {}),
    // `?gpu=sm1` .. `sm4` or `host`: the video adapter's profile, over the bottle's.
    ...(SHADER_CHOICES.some((one) => one.value === query.get("gpu"))
      ? { gpuProfile: query.get("gpu") } : {}),
    // `?adapter=software`: the browser's software adapter (SwiftShader) in
    // place of the GPU, for judging a picture no driver distorted.
    ...(query.get("adapter") === "software" ? { gpuAdapter: "software" } : {}),
    // The saved areas, plus whatever `?log=call.audio,call.com&logSize=40000`
    // on the launcher's own address asks for. Everything a program decides
    // about a device it decides while starting up, and a category switched on
    // once the engine exists is switched on after all of that has happened --
    // which is why this is a setting rather than only a row of chips.
    log: requestedLog(settings, query),
    watch: watched.length > 0
      ? {
        libraries: Object.fromEntries(watched),
        strings: (query.get("watchStrings") ?? "").split(",").filter(Boolean).map(Number),
      }
      : undefined,
    hooks,
    sidecarHooks,
    audio: {
      // Something drains the ring, at the device's own rate so nothing between
      // the mixer and the speakers resamples, and the port for the mix where
      // memory is not shared.
      ...(audio ? audio.audioOptions() : { drained: false }),
      // A run without the hosted MPEG provider, for comparison: the program
      // then decodes with the library it ships.
      mp3: query.get("mp3") !== "off",
    },
    // Diagnostic knobs, from the page's own query so a run can be made
    // without one texture's draws or without fog: two runs then differ by
    // that and nothing else, which is how one draw's contribution is seen.
    device: {
      skipTexture: query.get("skipTexture") ?? null,
      probeTexture: query.get("probeTexture") ?? null,
      fog: query.get("fog") !== "off",
      mips: query.get("mips") !== "off",
      // `?nanProbe=1`: a pixel a shader made NaN or infinite is drawn magenta.
      nanProbe: query.get("nanProbe") === "1",
      dumpDraws: query.get("dumpDraws") === "1",
      // The same account for every this-many-th frame, the last of them kept:
      // what is wrong in one frame of a few is caught with its draws.
      dumpEvery: Number(query.get("dumpEvery") ?? 0) || 0,
      maxDraws: Number(query.get("maxDraws") ?? -1),
      // `?graphicsWorker=off` draws on the engine's own thread, `=pixels`
      // brings each frame back as read-back bytes rather than a bitmap: the
      // same title three ways, for where a frame's time goes.
      graphicsWorker: query.get("graphicsWorker") === "off" ? false
        : query.get("graphicsWorker") === "pixels" ? "pixels" : undefined,
    },
    // No bundle under a prefix: the writable layer is the whole volume, so
    // everything in it afterwards is what the installer produced.
    bundle: prefix ? undefined : started.bundle,
    ...prefix && layers.length > 0 ? { layers } : {},
    // What the engine tells while it starts, before there is an app to ask.
    on: {
      // Asked while the program is loaded, before it runs: a bottle that did
      // not know it needs the layer is started again with it, once.
      "layer-needed": ({ layer }) => {
        needed.add(layer);
        if (stopped() || layerIds.includes(layer)) return;
        const key = started ? bundle.id : installKey;
        if (key && noteLayerNeeded(localStorage, key, layer)) report({ again: true });
      },
      "bundle-preload": (state) => {
        if (stopped()) return;
        if (state.unbacked) {
          report({ off: `The game could not be kept on this device (${state.unbacked}); `
            + "it loads while you play." });
          return;
        }
        report({
          detail: `downloading the game: ${megabytes(state.bytes)} of ${megabytes(state.total)}`,
          progress: { label: "download", read: state.bytes, total: state.total },
        });
      },
    },
    // A bundle's session -- saves, settings, the registry -- stays on this
    // machine, in the origin's file system where it is not capped, named by
    // the bundle so two games never read each other's. A distribution is
    // seeded with its own file and nothing beneath it.
    storage: prefix
      ? { files: [...prefixFiles, ...(unattended ? unattended.seeded : [])] }
      : "opfs",
    id: prefix ? undefined : bundle.id,
    // The person's own patch over the title's files, over the session's, at
    // every start: the bundle stays as it shipped. It follows the game below,
    // or what the game saved into a patched file would be put back at the next
    // start.
    files: patchFiles,
    // What the desktop shows where no window is.
    ...(backdrop ? { desktop: { picture: backdrop.picture } } : {}),
    // What an installer left on the volume is the whole point of having run
    // it, so it comes back with the exit.
    collectOnExit: Boolean(prefix),
    // An installer checks the machine's memory before it starts, and some ask
    // for more than the gigabyte a game gets. Reserved, not committed: only
    // what it touches costs anything.
    // A game, as much as the person gave it or its bottle.
    ...(prefix ? { memorySize: INSTALLER_MEMORY[installMachine] }
      : memoryAsked > 0 ? { memorySize: memoryAsked }
        : bundle ? { memorySize: memorySizeFor(settings, bundle) } : {}),
  };
}
