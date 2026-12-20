import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const directory = resolve(process.argv[2] ?? "dist", "assets");
const names = (await readdir(directory)).filter((name) => name.endsWith(".js")).sort();
const chunks = await Promise.all(
  names.map(async (name) => {
    const bytes = await readFile(join(directory, name));
    return { name, bytes: bytes.length, gzip: gzipSync(bytes).length };
  }),
);
process.stdout.write(
  JSON.stringify(
    {
      total: chunks.reduce((total, chunk) => total + chunk.bytes, 0),
      gzip: chunks.reduce((total, chunk) => total + chunk.gzip, 0),
      entry: chunks.find((chunk) => chunk.name.startsWith("index-")),
      chunks,
    },
    null,
    2,
  ) + "\n",
);
