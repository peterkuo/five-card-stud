// Gate 4: Isolated Targeted Mutation Testing (12 P0/P1 Mutants -> Require 100% KILLED)
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = resolve('.');
const mutants = [
  { id: 'M01', file: 'stud-core.js', find: 'if (allowA8910J && (mask & 0x4f00) === 0x4f00) return 11;', replace: 'if (false) return 11;' },
  { id: 'M02', file: 'stud-core.js', find: 'const flushCat = (flags & 4) ? 6 : 5;', replace: 'const flushCat = 5;' },
  { id: 'M03', file: 'stud-core.js', find: 'return suit === 3 ? 3 : suit === 2 ? 2 : suit === 0 ? 1 : 0;', replace: 'return suit === 3 ? 3 : suit === 2 ? 2 : 0;' },
  { id: 'M04', file: 'stud-core.js', find: 'if (isClassic52 && (mask & 0x403c) === 0x403c) return 5;', replace: 'if (false) return 5;' },
  { id: 'M05', file: 'stud-core.js', find: 'const potLimitMax = state.currentBet + (pot + callAmt);', replace: 'const potLimitMax = state.currentBet + callAmt + (pot + callAmt);' },
  { id: 'M06', file: 'stud-core.js', find: 'deck: [], // Strictly hidden!', replace: 'deck: state.deck.slice(), // MUTANT LEAK' },
  { id: 'M07', file: 'stud-core.js', find: 'hole: showHole && Array.isArray(p.hole) ? p.hole.slice() : [],', replace: 'hole: p.hole.slice(),' },
  { id: 'M08', file: 'stud-core.js', find: 'if (players[i].folded && Array.isArray(players[i].up)) {', replace: 'if (false) {' },
  { id: 'M09', file: 'stud-core.js', find: 'const refund = top.p.totalContrib - secondContrib;', replace: 'const refund = 0;' },
  { id: 'M10', file: 'stud-core.js', find: 'bringInSeat = lowestUpcardSeat(players, rules);', replace: 'bringInSeat = firstToActHighest(players, rules);' },
  { id: 'M11', file: 'mental-poker.js', find: "if (msg.type === 'mp_card_key' && msg.scope !== 'public') return null;", replace: 'if (false) return null;' },
  { id: 'M12', file: 'p2p-net.js', find: "clone.hole = [];", replace: 'clone.hole = holeArr.slice();' }
];

let killed = 0;
const work = mkdtempSync(join(tmpdir(), 'fcs-mut-'));
try {
  cpSync(root, work, { recursive: true, filter: p => !p.includes('.git') });
  for (const m of mutants) {
    const fp = join(work, m.file);
    const orig = readFileSync(fp, 'utf8');
    assert.ok(orig.includes(m.find), `Mutant ${m.id} pattern not found in ${m.file}`);
    writeFileSync(fp, orig.replace(m.find, m.replace), 'utf8');
    let survived = true;
    for (const suite of ['tools/test-differential.mjs', 'tools/test-properties.mjs', 'tools/test-crypto-p2p.mjs']) {
      try {
        execFileSync(process.execPath, [suite], { cwd: work, stdio: 'pipe' });
      } catch {
        survived = false;
        break;
      }
    }
    writeFileSync(fp, orig, 'utf8');
    if (!survived) killed++;
    else throw new Error(`Mutant ${m.id} SURVIVED!`);
  }
  console.log(`PASS test-mutation: ${killed}/${mutants.length} KILLED (100%)`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
