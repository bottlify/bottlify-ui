/*
 * Copyright © 2026 Bottlify Project
 * Licensed under the Mozilla Public License, version 2.0
 * See LICENSE for details
 */

/**
 * Bottles kept in this browser: a directory of the origin's file system with
 * one directory per bottle -- `bundle.btl`, `manifest.json` and `entry`, the
 * program it starts -- laid out as the bottle server keeps them, so the
 * library lists them beside the server's and a start reads them from here.
 */

import { blobRanges, cachedBottle, describedBundle, httpRanges, keptHere, readBundle } from "./btl.js";

/** The directory under the origin's file system the bottles are kept in. */
const FOLDER = "bottles";

/**
 * Where bottles are kept, made the first time it is asked for.
 *
 * @returns {Promise<FileSystemDirectoryHandle>}
 */
export async function bottlesFolder() {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(FOLDER, { create: true });
}

/**
 * Every bottle kept here, by id, with its manifest. A directory without a
 * readable manifest is a save that did not finish, and is not a bottle.
 *
 * @param {{ getDirectoryHandle: (name: string, options?: any) => Promise<any> } | null} [root]
 *        The origin's file system; the browser's own when absent.
 * @returns {Promise<{ id: string, manifest: Record<string, unknown> }[]>}
 */
export async function localBottles(root = null) {
  /** @type {{ id: string, manifest: Record<string, unknown> }[]} */
  const found = [];
  let folder;
  try {
    folder = root ? await root.getDirectoryHandle(FOLDER, { create: true }) : await bottlesFolder();
  } catch {
    // No origin file system -- an insecure page, a private window that
    // refuses it: no bottles are kept here, which is not an error.
    return found;
  }
  for await (const [id, handle] of folder.entries()) {
    if (handle.kind !== "directory") continue;
    try {
      const file = await (await handle.getFileHandle("manifest.json")).getFile();
      found.push({ id, manifest: JSON.parse(await file.text()) });
    } catch {
      // Unfinished, or not a bottle: skipped.
    }
  }
  return found;
}

/**
 * Removes a bottle kept here, its directory and all in it.
 *
 * @param {string} id
 * @param {{ getDirectoryHandle: (name: string, options?: any) => Promise<any> } | null} [root]
 *        The origin's file system; the browser's own when absent.
 * @returns {Promise<void>}
 */
export async function removeBottle(id, root = null) {
  const folder = root ? await root.getDirectoryHandle(FOLDER, { create: true }) : await bottlesFolder();
  await folder.removeEntry(id, { recursive: true });
}

/**
 * Changes what describes a bottle kept here -- its title, description and the
 * rest the library shows -- in its own manifest, as the server does for its.
 *
 * @param {string} id
 * @param {Record<string, unknown>} changes
 * @param {{ getDirectoryHandle: (name: string, options?: any) => Promise<any> } | null} [root]
 *        The origin's file system; the browser's own when absent.
 * @returns {Promise<Record<string, unknown>>}  The manifest as it now is.
 */
export async function saveLocalManifest(id, changes, root = null) {
  const folder = root ? await root.getDirectoryHandle(FOLDER, { create: true }) : await bottlesFolder();
  const handle = await (await folder.getDirectoryHandle(id)).getFileHandle("manifest.json");
  const manifest = { ...JSON.parse(await (await handle.getFile()).text()), ...changes };
  const writing = await handle.createWritable();
  await writing.write(JSON.stringify(manifest, null, 4));
  await writing.close();
  return manifest;
}

/**
 * One file of a bottle kept here.
 *
 * @param {string} id
 * @param {"bundle.btl" | "entry" | "manifest.json"} name
 * @returns {Promise<File>}
 */
export async function bottleFile(id, name) {
  const folder = await (await bottlesFolder()).getDirectoryHandle(id);
  return (await folder.getFileHandle(name)).getFile();
}

/**
 * A description a .btl carries, without what would make it a store's game: a
 * store's game is one GameHub installed in this browser, and only that one is
 * given the account's run data -- its Steam ID, its apps, an app's ownership
 * ticket -- which the program it starts can read. A file from anywhere that
 * said it was Steam's app of an id the account owns would otherwise have them.
 * Both forms go: `store: { id, game }`, and the older `<store>: { appId }`.
 *
 * @param {Record<string, unknown>} described
 * @returns {Record<string, unknown>}
 */
export function withoutStoreClaim(described) {
  return Object.fromEntries(Object.entries(described).filter(([key, value]) => key !== "store"
    && !(value !== null && typeof value === "object" && "appId" in value)));
}

/**
 * The program a bottle starts: the one its description names, else its
 * largest executable; null where it holds none.
 *
 * @param {Record<string, unknown>} described
 * @param {{ path: string, size: number }[]} files
 */
export function programOf(described, files) {
  const named = typeof described.entry === "string"
    ? files.find((one) => one.path.toLowerCase() === String(described.entry).toLowerCase())
    : null;
  return named ?? files.filter((one) => /\.exe$/i.test(one.path)).sort((a, b) => b.size - a.size)[0] ?? null;
}

/** A bottle's id from its name. @param {string} name */
export const bottleId = (name) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64) || "bottle";

/** Why a link was not taken as a bottle, for the page to say in its words. */
export class LinkError extends Error {
  /**
   * @param {"address" | "unreachable" | "ranges" | "bundle" | "program"} code
   *   address: not an https address; unreachable: the site gave this page nothing -- no
   *   CORS, or no answer; ranges: it sends the file only whole; bundle: what it sends is
   *   no .btl; program: the bottle holds nothing to start.
   * @param {string} detail
   */
  constructor(code, detail) {
    super(detail);
    this.code = code;
  }
}

/**
 * A linked bottle's manifest: what the bundle says of itself over what a
 * `manifest.json` beside it says, without a store's claim; the program it
 * starts; its art at addresses of their own, read against the link; and its
 * bundle where the link points.
 *
 * @param {string} url  The bundle's address.
 * @param {{ manifest: Record<string, unknown> | null, files: { path: string, size: number }[],
 *     blockSize: number }} read  The bundle's index.
 * @param {Record<string, unknown> | null} beside  A `manifest.json` beside the bundle, if any.
 * @returns {Record<string, unknown>}
 */
export function linkedManifest(url, read, beside) {
  const described = withoutStoreClaim({ ...beside ?? {}, ...read.manifest ?? {} });
  const program = programOf(described, read.files);
  if (!program) throw new LinkError("program", `${url} holds no program to start`);
  const file = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "").replace(/\.btl$/i, "");
  /** @type {Record<string, unknown>} */
  const art = {};
  for (const field of ["coverLarge", "coverSmall", "cover", "wallpaper"]) {
    const href = described[field];
    if (typeof href === "string" && href && !/^(data|blob):/i.test(href)) art[field] = new URL(href, url).href;
  }
  return {
    kind: "game",
    labels: [],
    ...described,
    ...art,
    title: typeof described.title === "string" && described.title ? described.title : file || "bottle",
    entry: program.path,
    linkedFrom: url,
    bundle: { file: url, blockSize: read.blockSize, files: read.files.length },
  };
}

/**
 * A .btl at an address, kept here as a bottle by its manifest alone: the
 * bundle stays where it is and is read a range at a time, as a library
 * bottle's is, each block kept once it is read -- nothing is downloaded first
 * and nothing passes through any server of ours. The site must let this page
 * read the file (CORS) and send it in ranges (206); its index says what the
 * bottle is, and a `manifest.json` beside it, where the site has one, says the
 * rest (a title, art, a touch scheme). The bottle gets an id no other one here
 * has, so a link never lands in an imported bottle's directory.
 *
 * @param {string} address
 * @returns {Promise<{ id: string, manifest: Record<string, unknown> }>}
 */
export async function linkBottle(address) {
  let url;
  try {
    url = new URL(address.trim());
  } catch {
    throw new LinkError("address", address);
  }
  if (url.protocol !== "https:") throw new LinkError("address", address);
  /** @type {Awaited<ReturnType<typeof readBundle>>} */
  let read;
  try {
    read = await readBundle(httpRanges(url.href));
  } catch (e) {
    const message = String(/** @type {any} */ (e)?.message ?? e);
    // A site that refuses this page, or never answers, is a TypeError and nothing more:
    // the browser does not say which, so neither can the page.
    if (e instanceof TypeError) throw new LinkError("unreachable", url.host);
    if (/not 206/.test(message)) throw new LinkError("ranges", url.host);
    throw new LinkError("bundle", message);
  }
  const beside = await fetch(new URL("manifest.json", url), { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : null))
    .then((value) => (value && typeof value === "object" && !Array.isArray(value) ? value : null))
    .catch(() => null);
  const manifest = linkedManifest(url.href, read, beside);
  await navigator.storage.persist?.().catch(() => false);
  const folder = await bottlesFolder();
  const base = bottleId(String(manifest.title));
  let id = base;
  for (let n = 2; await folder.getDirectoryHandle(id).then(() => true, () => false); n++) id = `${base}-${n}`;
  const writing = await (await (await folder.getDirectoryHandle(id, { create: true }))
    .getFileHandle("manifest.json", { create: true })).createWritable();
  await writing.write(JSON.stringify(manifest, null, 4));
  await writing.close();
  return { id, manifest };
}

/**
 * A .btl a person chose, kept here as a bottle: copied whole into its
 * directory, with the program it starts unpacked beside it. One exported from
 * a launcher carries its own description -- title, program, where it was
 * installed -- and is kept as it was; one packed without it is named after the
 * file, starts its largest executable and is mounted in a directory of its
 * own. The browser is asked first to keep the storage, which it may otherwise
 * clear when the disk runs low -- a bottle of gigabytes gone with it.
 *
 * @param {File} file
 * @param {(written: number, total: number) => void} [progress]
 * @returns {Promise<{ id: string, manifest: Record<string, unknown> }>}
 */
export async function importBottle(file, progress) {
  await navigator.storage.persist?.().catch(() => false);
  const bundle = await readBundle(blobRanges(file));
  const described = withoutStoreClaim(bundle.manifest ?? {});
  const program = programOf(described, bundle.files);
  if (!program) throw new Error(`${file.name} holds no program to start`);
  const entry = await bundle.read(program.path);

  const name = typeof described.title === "string" && described.title
    ? described.title : file.name.replace(/\.btl$/i, "");
  const id = bottleId(name);
  const folder = await (await bottlesFolder()).getDirectoryHandle(id, { create: true });
  /** @param {string} path @param {Blob | Uint8Array} data */
  const put = async (path, data) => {
    const writing = await (await folder.getFileHandle(path, { create: true })).createWritable();
    if (data instanceof Blob) {
      const reader = data.stream().getReader();
      let written = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        await writing.write(value);
        written += value.length;
        progress?.(written, data.size);
      }
    } else {
      await writing.write(data);
    }
    await writing.close();
  };
  const manifest = {
    kind: "game",
    labels: [],
    ...described,
    title: name,
    entry: program.path,
    installedFrom: file.name,
    bundle: { file: "bundle.btl", blockSize: bundle.blockSize, files: bundle.files.length,
      bytes: file.size },
  };
  await put("bundle.btl", file);
  await put("entry", entry);
  await put("manifest.json", new TextEncoder().encode(JSON.stringify(manifest, null, 4)));
  return { id, manifest };
}

/**
 * A bottle written out as one .btl that carries its description, for another
 * browser or another person to import as it is: one kept here from its file,
 * one from the library from the blocks this browser holds of it -- never
 * fetched from the server only to be saved, so until it is here whole there
 * is nothing to write. Where the browser
 * can save a file as it is written, the bytes go straight to disk in pieces --
 * a bottle of gigabytes never whole in memory; elsewhere the browser downloads
 * it from where it is kept.
 *
 * @param {{ id: string, title?: string, local?: boolean, bundle?: { file?: string } }} bottle
 * @param {(written: number, total: number) => void} [progress]
 * @returns {Promise<boolean>}  false when the person cancelled the save.
 */
export async function exportBottle(bottle, progress) {
  const { id } = bottle;
  const manifest = bottle.local
    ? JSON.parse(await (await bottleFile(id, "manifest.json")).text())
    : bottle;
  // Its sizes are this copy's, measured again by whoever imports it; a library
  // entry's art is an address on its server, which the bottle does not carry.
  const described = { ...manifest };
  for (const field of ["bundle", "local", ...bottle.local ? []
    : ["coverLarge", "coverSmall", "cover", "wallpaper"]]) delete described[field];
  const blob = keptHere(bottle)
    ? await describedBundle(await bottleFile(id, "bundle.btl"), described)
    : await cachedBottle(bottle, described);
  if (!blob) throw new Error("it is downloaded once the game is here whole -- start it first");
  const name = `${String(manifest.title ?? id).replace(/[\\/:*?"<>|]+/g, " ").trim() || id}.btl`;
  const save = /** @type {any} */ (window).showSaveFilePicker;
  if (typeof save === "function") {
    let handle;
    try {
      handle = await save({ suggestedName: name,
        types: [{ description: "Bottlify bottle", accept: { "application/octet-stream": [".btl"] } }] });
    } catch (error) {
      if (/** @type {any} */ (error)?.name === "AbortError") return false;
      throw error;
    }
    const writing = await handle.createWritable();
    const reader = blob.stream().getReader();
    let written = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      await writing.write(value);
      written += value.length;
      progress?.(written, blob.size);
    }
    await writing.close();
    return true;
  }
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
