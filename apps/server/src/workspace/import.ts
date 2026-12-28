import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync, rmSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { crc32 } from "node:zlib";
import { fromBufferPromise } from "yauzl";
import { parseManifest, type Manifest } from "@cobalt/core";
import { confine } from "./paths.js";
import { WorkspaceManager } from "./manager.js";

const MB = 1024 * 1024;
export const program = /\.(cbl|cob|cobol)$/i;
export const book = /\.(cpy|copy)$/i;
export type Files = Record<string, string>;
function checkPath(name: string) {
  const parts = name.split("/");
  if (
    name.length > 240 ||
    parts.length > 20 ||
    parts.some(
      (s) =>
        !/^[_a-z0-9][a-z0-9_. -]*$/i.test(s) ||
        /[. ]$/.test(s) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(s),
    )
  )
    throw Error(
      `Rename "${name.slice(0, 80)}" and import it again: use only letters, digits, spaces and . _ -`,
    );
}
function checkFile(name: string, size: number) {
  checkPath(name);
  if (
    size > 2 * MB ||
    !(
      program.test(name) ||
      book.test(name) ||
      /\.(txt|dat|md|csv|json|patch)$/i.test(name) ||
      /(^|\/)cobalt\.json$/.test(name)
    )
  )
    throw Error("Unsupported file or file too large: " + name);
}
export async function unzip(raw: Buffer): Promise<Files> {
  if (!Buffer.isBuffer(raw) || raw.length > 20 * MB) throw Error("Invalid archive size");
  const zip = await fromBufferPromise(raw, { strictFileNames: true, validateEntrySizes: true });
  const files: Files = Object.create(null);
  let total = 0;
  try {
    if (zip.entryCount > 1000) throw Error("Too many entries");
    for await (const e of zip.eachEntry()) {
      const path = e.fileName;
      const kind = (e.externalFileAttributes >>> 16) & 0xf000;
      const directory = path.endsWith("/");
      if (e.isEncrypted() || (kind && kind !== (directory ? 0x4000 : 0x8000)))
        throw Error("Links and special entries unsupported");
      if (directory) {
        checkPath(path.slice(0, -1));
        continue;
      }
      checkFile(path, e.uncompressedSize);
      if (Object.hasOwn(files, path) || (total += e.uncompressedSize) > 20 * MB)
        throw Error("Duplicate or oversized archive");
      const chunks: Buffer[] = [];
      let length = 0;
      for await (const part of await zip.openReadStreamPromise(e)) {
        if ((length += part.length) > e.uncompressedSize) throw Error("Invalid size");
        chunks.push(part);
      }
      const data = Buffer.concat(chunks);
      if (length !== e.uncompressedSize || crc32(data) !== e.crc32) throw Error("Corrupt file");
      files[path] = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
    }
    return files;
  } finally {
    zip.close();
  }
}

// Uploaded manifests remain data. Execution uses only explicit, bundled project definitions.
export function importFiles(home: string, files: Files) {
  const names = Object.keys(files);
  if (names.length > 1000 || !names.some((n) => program.test(n)))
    throw Error("Expected up to 1000 files including a COBOL program");
  let total = 0;
  const seen = new Set<string>();
  const first = names[0]!.split("/")[0] + "/";
  const prefix =
    names.every((n) => n.startsWith(first)) && !names.some((n) => n === "cobalt.json") ? first : "";
  const normalized: Files = Object.create(null);
  for (const n of names) {
    const data = files[n];
    if (typeof data !== "string" || data.includes("\0") || data.includes("\ufffd"))
      throw Error("Only UTF-8 text supported");
    const size = Buffer.byteLength(data);
    checkFile(n, size);
    const key = n.slice(prefix.length);
    if (seen.has(key.toLowerCase()) || (total += size) > 20 * MB)
      throw Error("Duplicate path or project too large");
    seen.add(key.toLowerCase());
    normalized[key] = data;
  }
  const id = randomUUID();
  const root = join(home, "workspaces", id);
  const tmp = root + ".tmp";
  const dirs = (re: RegExp) => [
    ...new Set(
      Object.keys(normalized)
        .filter((n) => re.test(n))
        .map((n) => dirname(n)),
    ),
  ];
  const suggested: Manifest = {
    name: "import-" + id.slice(0, 8),
    sourceFormat: "fixed",
    programDirs: dirs(program),
    copybookDirs: dirs(book),
    cobcFlags: [],
    executables: [],
    datasets: {},
    jobSteps: [],
  };
  const issues: string[] = [];
  let declared: Manifest | undefined;
  if (normalized["cobalt.json"] !== undefined) {
    try {
      declared = parseManifest(normalized["cobalt.json"]);
      suggested.name = declared.name;
    } catch {
      issues.push("Invalid or unsupported cobalt.json");
    }
  } else issues.push("Missing cobalt.json");
  if (!declared?.jobSteps.length) issues.push("Confirm job steps and entry point");
  if (!declared?.executables.length) issues.push("Missing build targets");
  if (declared)
    for (const exe of declared.executables)
      for (const n of [exe.main, ...exe.link])
        if (!Object.hasOwn(normalized, n)) issues.push("Missing source " + n);
  for (const [key, ds] of Object.entries(declared?.datasets ?? {}))
    if (ds.role === "input" && (!ds.path || !Object.hasOwn(normalized, ds.path)))
      issues.push("Missing input " + key);
  try {
    mkdirSync(tmp, { recursive: true });
    for (const side of ["baseline", "working"])
      for (const [name, content] of Object.entries(normalized)) {
        const p = confine(join(tmp, side), name);
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, content, { flag: "wx" });
      }
    writeFileSync(join(tmp, "analysis.json"), JSON.stringify({ suggested, issues, declared }));
    renameSync(tmp, root);
    return new WorkspaceManager(home).get(id);
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}
