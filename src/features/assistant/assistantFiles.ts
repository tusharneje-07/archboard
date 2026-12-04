// A small file system in the browser's own storage (IndexedDB), for pi-durable's JSONL storage
// (JsonlStorage only needs files it appends to, reads at start, truncates, replaces and lists).
//
// All files live in memory too; every change is first written to the volume in one atomic
// IndexedDB transaction, then applied in memory. Appends add a chunk instead of rewriting the
// file, so a long chat does not get slower to save; a file with many chunks is rewritten as one.
//
// One page owns the files at a time (tutor.js takes a Web Lock). claim() makes this page the
// owner; a page that has lost ownership (another tab took over) fails every later write, so two
// pages can never interleave commits.
// IndexedDB JSONL filesystem adapted from mitsuhiko/dungeon-crawler learn/tutor/files.js.
// The original tutor is MIT-licensed. This adapter keeps its atomic, owner-checked storage pattern.

import type { Context } from "@earendil-works/chord";
import type { FileInfo, FileSystem, Result } from "@earendil-works/pi-durable/env";
import { err, FileError, ok } from "@earendil-works/pi-durable/env";

const MAX_CHUNKS = 64;
const now = () => Date.now();
const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const bytes = (content: string | Uint8Array) =>
  typeof content === "string" ? new TextEncoder().encode(content) : new Uint8Array(content);
const norm = (path: string) => {
  const out = [];
  for (const part of String(path).split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return `/${out.join("/")}`;
};
const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/")) || "/";
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
type FileMeta = { kind: "file" | "directory"; mtimeMs: number; chunks: number };
type Change = {
  files: Map<string, (Omit<FileMeta, "chunks"> & { chunks: number }) | null>;
  chunks: Array<{ path: string; n: number; data: Uint8Array }>;
  drop: Array<{ path: string; from: number }>;
};
type LoadedFile = { kind: "file" | "directory"; mtimeMs: number; chunks: Uint8Array[]; count?: number };
type Volume = {
  claim(): Promise<void>;
  load(): Promise<Map<string, LoadedFile>>;
  write(change: Change): Promise<void>;
  close?(): void;
};
const fileOk = <T>(value: T): Result<T, FileError> => ok<T, FileError>(value);
const fileErr = <T = never>(error: FileError): Result<T, FileError> => err<T, FileError>(error);

// ---- volumes: where the files are kept --------------------------------------------------------------
// load() -> Map path -> { kind, mtimeMs, chunks: [Uint8Array] }
// write({ files: Map path -> meta | null, chunks: [{ path, n, data }], drop: [{ path, from }] })
//   stores all of it or nothing; meta is { kind, size, chunks, mtimeMs }

// IndexedDB: store "files" (path -> meta), "chunks" ([path, n] -> bytes), "meta" ("owner" -> token)
// When another tab deletes the database ("Forget everything"), this page lets go of it at once and
// calls onGone: an open connection blocks the delete, and a blocked delete holds every later open
// (in every tab) forever.
export async function idbVolume(
  name: string,
  { onGone = () => {}, timeoutMs = 10_000 }: { onGone?: () => void; timeoutMs?: number } = {},
): Promise<Volume & { close(): void; destroy(): Promise<void> }> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Assistant storage did not open. Close other Archboard tabs and try again.")),
      timeoutMs,
    );
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore("files");
      d.createObjectStore("chunks");
      d.createObjectStore("meta");
    };
    req.onsuccess = () => {
      clearTimeout(timer);
      const d = req.result;
      d.onversionchange = () => {
        d.close();
        onGone();
      };
      resolve(d);
    };
    req.onerror = () => {
      clearTimeout(timer);
      reject(req.error);
    };
    req.onblocked = () => {
      clearTimeout(timer);
      reject(new Error("Assistant storage is busy in another Archboard tab."));
    };
  });
  // randomUUID only exists in secure contexts (not on plain http over a LAN IP)
  const token =
    crypto.randomUUID?.() ??
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  const done = (tx: IDBTransaction) =>
    new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () =>
        reject(tx.error ?? new FileError("permission_denied", "The assistant was opened in another tab"));
    });
  const all = <T>(req: IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  return {
    async claim() {
      const tx = db.transaction("meta", "readwrite");
      tx.objectStore("meta").put(token, "owner");
      await done(tx);
    },
    async load(): Promise<Map<string, LoadedFile>> {
      const tx = db.transaction(["files", "chunks"], "readonly");
      const [paths, metas, keys, datas] = await Promise.all([
        all<string[]>(tx.objectStore("files").getAllKeys() as IDBRequest<string[]>),
        all<FileMeta[]>(tx.objectStore("files").getAll()),
        all<Array<[string, number]>>(
          tx.objectStore("chunks").getAllKeys() as unknown as IDBRequest<Array<[string, number]>>,
        ),
        all<Uint8Array[]>(tx.objectStore("chunks").getAll()),
      ]);
      const files = new Map<string, LoadedFile>();
      paths.forEach((path, index) => {
        const meta = metas[index];
        if (meta) files.set(path, { kind: meta.kind, mtimeMs: meta.mtimeMs, chunks: [], count: meta.chunks });
      });
      // keys come sorted by [path, n]
      keys.forEach(([p, n], i) => {
        const f = files.get(p);
        const data = datas[i];
        if (f && data && n < (f.count ?? 0)) f.chunks.push(data);
      });
      for (const f of files.values()) delete f.count;
      return files;
    },
    async write(change: Change) {
      const tx = db.transaction(["files", "chunks", "meta"], "readwrite");
      const result = done(tx);
      const req = tx.objectStore("meta").get("owner");
      req.onsuccess = () => {
        if (req.result !== token) {
          tx.abort();
          return;
        }
        const files = tx.objectStore("files"),
          chunks = tx.objectStore("chunks");
        for (const { path, from } of change.drop) chunks.delete(IDBKeyRange.bound([path, from], [path, Infinity]));
        for (const { path, n, data } of change.chunks) chunks.put(data, [path, n]);
        for (const [path, meta] of change.files)
          if (meta) files.put(meta, path);
          else files.delete(path);
      };
      return result;
    },
    async destroy(): Promise<void> {
      db.close();
      // other pages close their connections when asked (onversionchange), so this finishes; if
      // one does not, do not hang on it
      await new Promise((resolve, reject) => {
        const r = indexedDB.deleteDatabase(name);
        r.onsuccess = resolve;
        r.onerror = () => reject(r.error);
        r.onblocked = () => setTimeout(resolve, 3000);
      });
    },
    close() {
      db.close();
    },
  };
}

// in memory, for tests: memoryStore().volume() is one page's view of the same storage, with
// the same ownership rule as IndexedDB (the last to claim it may write)
export function memoryStore() {
  const files = new Map<string, FileMeta>(),
    chunks = new Map<string, Uint8Array>();
  let owner: object | null = null;
  return {
    files,
    volume: () =>
      memoryVolume(
        files,
        chunks,
        () => owner,
        (t) => {
          owner = t;
        },
      ),
  };
}
function memoryVolume(
  files: Map<string, Omit<FileMeta, "chunks"> & { chunks: number }>,
  chunks: Map<string, Uint8Array>,
  getOwner: () => object | null,
  setOwner: (owner: object) => void,
): Volume {
  const token = {};
  return {
    async claim() {
      setOwner(token);
    },
    async load() {
      const out = new Map<string, LoadedFile>();
      for (const [path, meta] of files)
        out.set(path, {
          kind: meta.kind,
          mtimeMs: meta.mtimeMs,
          chunks: [...Array(meta.chunks).keys()]
            .map((n) => chunks.get(`${path}\0${n}`))
            .filter((chunk): chunk is Uint8Array => chunk !== undefined),
        });
      return out;
    },
    async write(change) {
      if (getOwner() !== token) throw new FileError("permission_denied", "The assistant was opened in another tab");
      for (const { path, from } of change.drop)
        for (const k of [...chunks.keys()]) {
          const [p, n] = k.split("\0");
          if (p === path && n !== undefined && Number(n) >= from) chunks.delete(k);
        }
      for (const { path, n, data } of change.chunks) chunks.set(`${path}\0${n}`, data);
      for (const [path, meta] of change.files)
        if (meta) files.set(path, meta);
        else files.delete(path);
    },
  };
}

// ---- the file system pi-durable sees ------------------------------------------------------------
export async function openFiles(volume: Awaited<ReturnType<typeof idbVolume>>): Promise<FileSystem> {
  await volume.claim();
  const files = await volume.load();
  if (!files.has("/")) files.set("/", { kind: "directory", mtimeMs: now(), chunks: [] });
  return new VolumeFs(volume, files) as FileSystem;
}

class VolumeFs implements FileSystem {
  id = "archboard-assistant";
  cwd = "/";
  #volume: Volume;
  #files: Map<string, LoadedFile>;
  #queue: Promise<unknown> = Promise.resolve();
  constructor(volume: Volume, files: Map<string, LoadedFile>) {
    this.#volume = volume;
    this.#files = files;
  }

  // one change at a time, in order, each stored before it shows in memory
  #change(build: (change: Change, apply: Array<() => void>) => FileError | undefined) {
    const run = this.#queue.then(async () => {
      const change: Change = { files: new Map(), chunks: [], drop: [] },
        apply: Array<() => void> = [];
      const failure = build(change, apply);
      if (failure) return fileErr(failure);
      try {
        await this.#volume.write(change);
      } catch (e) {
        return fileErr(
          e instanceof FileError ? e : new FileError("unknown", e instanceof Error ? e.message : String(e)),
        );
      }
      for (const f of apply) f();
      return fileOk(undefined);
    });
    this.#queue = run.catch(() => {});
    return run;
  }
  #meta(f: LoadedFile): FileMeta & { size: number } {
    return {
      kind: f.kind,
      chunks: f.chunks.length,
      size: f.chunks.reduce((n, c) => n + c.length, 0),
      mtimeMs: f.mtimeMs,
    };
  }
  // set a file's whole content
  #put(change: Change, apply: Array<() => void>, path: string, data: Uint8Array, kind: "file" | "directory" = "file") {
    const f = { kind, mtimeMs: now(), chunks: data.length ? [data] : [] };
    change.drop.push({ path, from: 0 });
    if (data.length) change.chunks.push({ path, n: 0, data });
    change.files.set(path, this.#meta(f));
    apply.push(() => this.#files.set(path, f));
  }
  #parentMissing(path: string) {
    const p = this.#files.get(parentOf(path));
    if (!p) return new FileError("not_found", `No such directory: ${parentOf(path)}`, path);
    if (p.kind !== "directory") return new FileError("not_directory", `Not a directory: ${parentOf(path)}`, path);
  }
  #file(path: string) {
    const f = this.#files.get(norm(path));
    if (!f) return fileErr(new FileError("not_found", `No such file: ${path}`, path));
    if (f.kind !== "file") return fileErr(new FileError("is_directory", `Is a directory: ${path}`, path));
    return fileOk(f);
  }

  async absolutePath(path: string, _context: Context) {
    return fileOk(norm(String(path).startsWith("/") ? path : `${this.cwd}/${path}`));
  }
  async canonicalPath(path: string, context: Context) {
    return this.absolutePath(path, context);
  }
  async joinPath(parts: string[], _context: Context) {
    return fileOk(norm(parts.join("/")));
  }
  async exists(path: string, _context: Context) {
    return fileOk(this.#files.has(norm(path)));
  }

  async fileInfo(path: string, _context: Context) {
    const p = norm(path),
      f = this.#files.get(p);
    if (!f) return fileErr(new FileError("not_found", `No such file: ${path}`, path));
    return fileOk({ name: nameOf(p), path: p, kind: f.kind, size: this.#meta(f).size, mtimeMs: f.mtimeMs });
  }
  async listDir(path: string, _context: Context) {
    const dir = norm(path),
      d = this.#files.get(dir);
    if (!d) return fileErr(new FileError("not_found", `No such directory: ${path}`, path));
    if (d.kind !== "directory") return fileErr(new FileError("not_directory", `Not a directory: ${path}`, path));
    const out: FileInfo[] = [];
    for (const [p, f] of this.#files)
      if (p !== "/" && parentOf(p) === dir)
        out.push({ name: nameOf(p), path: p, kind: f.kind, size: this.#meta(f).size, mtimeMs: f.mtimeMs });
    return fileOk(out);
  }

  async readBinaryFile(path: string, _context: Context) {
    const f = this.#file(path);
    if (!f.ok) return f;
    const data = concat(f.value.chunks);
    // read at start: a file that grew from many appends is stored again as one piece
    if (f.value.chunks.length > 1)
      await this.#change((change, apply) => {
        this.#put(change, apply, norm(path), data);
        return undefined;
      });
    return fileOk(data);
  }
  async readTextFile(path: string, context: Context) {
    const r = await this.readBinaryFile(path, context);
    return r.ok ? fileOk(new TextDecoder().decode(r.value)) : r;
  }
  async readTextLines(path: string, options: { maxLines?: number } | undefined, context: Context) {
    const r = await this.readTextFile(path, context);
    if (!r.ok) return r;
    const lines = r.value.split("\n");
    return fileOk(options?.maxLines ? lines.slice(0, options.maxLines) : lines);
  }

  writeFile(path: string, content: string | Uint8Array, _context: Context) {
    const p = norm(path),
      data = bytes(content);
    return this.#change((change, apply) => {
      if (this.#files.get(p)?.kind === "directory")
        return new FileError("is_directory", `Is a directory: ${path}`, path);
      const missing = this.#parentMissing(p);
      if (missing) return missing;
      this.#put(change, apply, p, data);
      return undefined;
    });
  }
  appendFile(path: string, content: string | Uint8Array, _context: Context) {
    const p = norm(path),
      data = bytes(content);
    return this.#change((change, apply) => {
      const f = this.#files.get(p);
      if (!f) {
        const missing = this.#parentMissing(p);
        if (missing) return missing;
        this.#put(change, apply, p, data);
        return undefined;
      }
      if (f.kind !== "file") return new FileError("is_directory", `Is a directory: ${path}`, path);
      if (!data.length) return undefined;
      if (f.chunks.length + 1 >= MAX_CHUNKS) {
        this.#put(change, apply, p, concat([...f.chunks, data]));
        return undefined;
      }
      const next: LoadedFile = { kind: "file", mtimeMs: now(), chunks: [...f.chunks, data] };
      change.chunks.push({ path: p, n: f.chunks.length, data });
      change.files.set(p, this.#meta(next));
      apply.push(() => this.#files.set(p, next));
      return undefined;
    });
  }
  truncateFile(path: string, size: number, _context: Context) {
    const p = norm(path);
    return this.#change((change, apply) => {
      const f = this.#files.get(p);
      if (!f) return new FileError("not_found", `No such file: ${path}`, path);
      if (f.kind !== "file") return new FileError("is_directory", `Is a directory: ${path}`, path);
      const data = concat(f.chunks),
        out = new Uint8Array(size);
      out.set(data.subarray(0, Math.min(size, data.length)));
      this.#put(change, apply, p, out);
      return undefined;
    });
  }
  // every change is a finished IndexedDB transaction already
  async flushFile(path: string, _context: Context) {
    return this.#files.has(norm(path))
      ? fileOk(undefined)
      : fileErr(new FileError("not_found", `No such file: ${path}`, path));
  }

  renameFile(from: string, to: string, _context: Context) {
    const a = norm(from),
      b = norm(to);
    return this.#change((change, apply) => {
      const f = this.#files.get(a);
      if (!f) return new FileError("not_found", `No such file: ${from}`, from);
      if (f.kind !== "file") return new FileError("not_supported", "Only files can be renamed", from);
      const missing = this.#parentMissing(b);
      if (missing) return missing;
      change.drop.push({ path: a, from: 0 });
      change.files.set(a, null);
      this.#put(change, apply, b, concat(f.chunks));
      apply.push(() => this.#files.delete(a));
      return undefined;
    });
  }
  createDir(path: string, options: { recursive?: boolean } | undefined, _context: Context) {
    const p = norm(path);
    return this.#change((change, apply) => {
      const chain = [];
      for (let q = p; q !== "/"; q = parentOf(q)) chain.unshift(q);
      for (const [i, q] of chain.entries()) {
        const f = this.#files.get(q);
        if (f?.kind === "directory") continue;
        if (f) return new FileError("not_directory", `Not a directory: ${q}`, q);
        if (i < chain.length - 1 && !options?.recursive)
          return new FileError("not_found", `No such directory: ${parentOf(p)}`, path);
        this.#put(change, apply, q, new Uint8Array(0), "directory");
      }
      return undefined;
    });
  }
  remove(path: string, options: { recursive?: boolean; force?: boolean } | undefined, _context: Context) {
    const p = norm(path);
    return this.#change((change, apply) => {
      const f = this.#files.get(p);
      if (!f) return options?.force ? undefined : new FileError("not_found", `No such file: ${path}`, path);
      const below = [...this.#files.keys()].filter((q) => q.startsWith(p === "/" ? "/" : `${p}/`) && q !== p);
      if (below.length && !options?.recursive) return new FileError("invalid", `Directory not empty: ${path}`, path);
      for (const q of [p, ...below]) {
        change.drop.push({ path: q, from: 0 });
        change.files.set(q, null);
        apply.push(() => this.#files.delete(q));
      }
      return undefined;
    });
  }

  // Required by Pi Durable's FileSystem contract. JSONL storage does not use streaming readers.
  async #unsupported<T>(what: string) {
    return fileErr<T>(new FileError("not_supported", `${what} is not available in the browser`));
  }
  openTextLineReader(_path: string, _context: Context) {
    return this.#unsupported<never>("openTextLineReader");
  }
  openBinaryReader(_path: string, _options: { noFollow?: boolean } | undefined, _context: Context) {
    return this.#unsupported<never>("openBinaryReader");
  }
  openDirReader(_path: string, _context: Context) {
    return this.#unsupported<never>("openDirReader");
  }
  watch(
    _targets: Parameters<FileSystem["watch"]>[0],
    _onChange: Parameters<FileSystem["watch"]>[1],
    _context: Context,
  ) {
    return this.#unsupported<never>("watch");
  }
  createTempDir(_prefix: string | undefined, _context: Context) {
    return this.#unsupported<string>("createTempDir");
  }
  createTempFile(_options: { prefix?: string; suffix?: string } | undefined, _context: Context) {
    return this.#unsupported<string>("createTempFile");
  }
  async cleanup(_context: Context) {}
}
