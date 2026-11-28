// Token Radar: the sealed snapshot in, a ranked board and its page out.
//
// Usage, inside the grader's container:
//   node main.ts                       reads /input/snapshot.json, writes /output
//   node main.ts --input <file|dir>    another snapshot, or a directory holding snapshot.json
//   MAKEFUN_OUTPUT_DIR=out             stand in for /output outside the container
//
// The board is lib/model.ts: watchlist first, then implied value. This file only does the plumbing that is
// not the model: read the snapshot, check the board, write board.json and data.js, copy the page and the
// screenshots, and write the dossier last so the scorer can rebuild it byte for byte.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const MESSAGE_NAMES = { 2: 'snapshot', 1: 'gate', 0: 'ok' } as const;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const hits = process.argv.filter((a) => a.startsWith(`--${name}=`));
  return hits.length ? hits[hits.length - 1]! .slice(name.length + 3) : fallback;
}

/** Print a failure in the gate's words and leave with its code. */
function stop(code: 1 | 2, message: string): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) stop(2, `no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input`);
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const board = buildRadar(snapshot);
const issue = boardIssue(board);
if (issue !== null) stop(1, `the model wrote a board the gate refuses: ${issue}`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board.rows })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(board));

/** Copy one directory's regular files into `to`, skipping dot names; say how many came. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names = readdirSync(from).filter((n) => !n.startsWith('.') && statSync(join(from, n)).isFile());
  for (const n of names) copyFileSync(join(from, n), join(to, n));
  return names;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) stop(1, `screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`);
const badName = shots.find((n) => !IMAGE_NAME.test(n));
if (badName) stop(1, `screenshots/${badName}: a name is letters, digits and . _ -, 1 to 128 characters`);

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } })
);

const watched = board.rows.filter((r) => r.pre_token).length;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${watched} on the watchlist, ${board.rows.length} rows ranked\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (3 files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`
);
