#!/usr/bin/env node
import { execFileSync } from 'node:child_process';

const UPSTREAMS = [
  { name: 'sculta', url: 'https://github.com/wrong-nebula/sculta.git', pinned: '6b63c235f32a2a57ebeb0b914f04cd6b4e669208', license: 'GPL-3.0' },
  { name: 'humanoit', url: 'https://github.com/azakhary/humanoit.git', pinned: 'b802c2a8429c640fa871c23e3491e76a5778f9f4', license: 'MIT' },
  { name: 'humanoit-character-studio', url: 'https://github.com/PopeyeP1ay/Humanoit-Character-Studio.git', pinned: '1ecb7b879eaf3edc23c484e1c8a2a2f9539196d9', license: 'Experimental Reference' },
  { name: 'stride', url: 'https://git.patch.gg/jakey/stride.git', pinned: '26beb5d3061a98e4934db0aeba6e97ba8f402299', license: 'MIT' },
  { name: 'mesh2motion', url: 'https://github.com/Mesh2Motion/mesh2motion-app.git', pinned: '342da14956893dab0d2a4687588c2ce09f423e01', license: 'MIT/CC0' },
  { name: 'pixelfx', url: 'https://github.com/patch-gg/pixelfx.git', pinned: '5294518ce7c72e48b6100a744596e0acf57f2826', license: 'MIT' },
  { name: 'procthreetree', url: 'https://github.com/SamG-Coder/ProcThreeTree.git', pinned: 'c7b5fd57b5a43af0daf56aab553f4e7918e08a28', license: 'MIT' },
  { name: 'weedsjs', url: 'https://github.com/maxliebscher/WeedsJS.git', pinned: '6cf989c3131a039754b7dd5dcbd6c72e21410951', license: 'MIT' },
  { name: 'threejs-worldgen', url: 'https://github.com/ahzs645/threejs-worldgen.git', pinned: 'b40c19e012558d97f04e07df0847774ebac2a4fd', license: 'Apache-2.0' }
];

let failed = 0;
for (const repo of UPSTREAMS) {
  try {
    const out = execFileSync('git', ['ls-remote', repo.url, 'HEAD'], { encoding: 'utf8', timeout: 15000 }).trim();
    const head = out.split(/\s+/)[0];
    const match = head === repo.pinned ? 'MATCH' : `DRIFT (head=${head.slice(0, 7)})`;
    console.log(`[OK] ${repo.name.padEnd(26)} ${repo.pinned.slice(0, 7)}  ${match}  (${repo.license})`);
  } catch (err) {
    failed++;
    console.error(`[FAIL] ${repo.name}: ${err.message}`);
  }
}

if (failed > 0) {
  process.exitCode = 1;
}
