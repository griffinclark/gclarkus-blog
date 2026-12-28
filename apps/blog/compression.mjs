import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

export const compressedTypes = new Set(['.css', '.js']);
const COPIES = [
  ['br', '.br'],
  ['gzip', '.gz'],
];

/** Writes .br and .gz copies beside every script and style, for server.mjs to send. */
export async function precompress(directory) {
  const names = (await readdir(directory)).filter((name) => compressedTypes.has(extname(name)));

  await Promise.all(
    names.map(async (name) => {
      const path = `${directory}/${name}`;
      const source = await readFile(path);
      const [br, gz] = await Promise.all([
        promisify(brotliCompress)(source, {
          params: { [constants.BROTLI_PARAM_SIZE_HINT]: source.length },
        }),
        promisify(gzip)(source, { level: 9 }),
      ]);
      await Promise.all([writeFile(`${path}.br`, br), writeFile(`${path}.gz`, gz)]);
    }),
  );

  return names.length;
}

/** Picks the smallest copy of a file that the browser accepts. */
export async function resolveEncoding(file, acceptEncoding) {
  const accepted = new Map(
    String(acceptEncoding ?? '')
      .toLowerCase()
      .split(',')
      .map((entry) => {
        const [name, ...parameters] = entry.split(';').map((part) => part.trim());
        const quality = parameters.find((parameter) => parameter.startsWith('q='));
        return [name, quality ? Number(quality.slice(2)) : 1];
      }),
  );

  for (const [encoding, extension] of COPIES) {
    if (!(accepted.get(encoding) > 0)) continue;
    try {
      if ((await stat(file + extension)).isFile()) return { encoding, file: file + extension };
    } catch {
      // Fall back to the next encoding, then to the original file.
    }
  }

  return { file };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const count = await precompress(fileURLToPath(new URL('./dist/client/_assets', import.meta.url)));
  console.log(`Compressed ${count} scripts and styles.`);
}
