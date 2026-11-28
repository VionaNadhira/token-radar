// Token Radar builder: read the snapshot, rank every protocol by what a launch would be worth against what it
// costs to reach, and write the board, the page's data and the dossier.

import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';

import type { Snapshot } from './lib/model.ts';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';

function argOf(flag: string): string | null {
  const at = process.argv.indexOf(flag);
  return at >= 0 && process.argv[at + 1] ? process.argv[at + 1] : null;
}

const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const INPUT = argOf('--input') ?? '/input/snapshot.json';
// The grader runs the program from elsewhere, so its own files come from /bot and never from the cwd.
const BOT = process.env.MAKEFUN_BOT_DIR ?? '.';
const repoFile = (name: string) => join(BOT, name);

const snapshot: Snapshot = parseSnapshot(readFileSync(INPUT, 'utf8'));
const board = buildRadar(snapshot);

const problem = boardIssue(board);
if (problem) {
  console.error(`board refused: ${problem}`);
  process.exit(1);
}

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'board.json'), JSON.stringify(board));
writeFileSync(join(OUT, 'data.js'), dataScript(board));

for (const dir of ['dashboard', 'screenshots']) {
  mkdirSync(join(OUT, dir), { recursive: true });
  for (const file of readdirSync(repoFile(dir))) copyFileSync(repoFile(join(dir, file)), join(OUT, dir, file));
}

writeFileSync(join(OUT, 'dossier.json'), JSON.stringify(buildDossier(OUT, { text_max_bytes: 65_536 })));

const watched = board.rows.filter((r) => r.pre_token).length;
console.log(`token radar: ${snapshot.protocols.length} protocols, ${watched} on the watchlist, ${board.rows.length} rows ranked`);
