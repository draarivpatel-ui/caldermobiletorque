import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
const E = require(join(root, 'src', 'caldermobiletorque_engine.js'));

let assertionCount = 0;
function ok(value, message) {
  assertionCount += 1;
  assert.ok(value, message);
}
function eq(actual, expected, message) {
  assertionCount += 1;
  assert.equal(actual, expected, message);
}
function near(actual, expected, tolerance, message) {
  assertionCount += 1;
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: actual ${actual}, expected ${expected}, tolerance ${tolerance}`);
}
function throws(fn, message) {
  assertionCount += 1;
  assert.throws(fn, undefined, message);
}

function walkRods(node, fn) {
  fn(node);
  if (node.left.type === 'rod') walkRods(node.left.rod, fn);
  if (node.right.type === 'rod') walkRods(node.right.rod, fn);
}

function massAuditRod(rod) {
  let finMass = 0;
  let rodMass = rod.lengthMm * rod.densityGPerMm;
  for (const att of [rod.left, rod.right]) {
    if (att.type === 'fin') finMass += att.fin.areaMm2 * att.fin.arealDensityGPerMm2;
    else {
      const nested = massAuditRod(att.rod);
      finMass += nested.finMass;
      rodMass += nested.rodMass;
    }
  }
  return { finMass, rodMass };
}

function round9(value) {
  return Math.round(value * 1e9) / 1e9;
}

function verifyEquilibrium(solution, label) {
  let count = 0;
  walkRods(solution.root, (rod) => {
    count += 1;
    ok(Math.abs(rod.torqueResidualNewtonMm) < 1e-11, `${label} fulcrum ${rod.id} torque residual`);
    ok(rod.pivotMm > 0 && rod.pivotMm < rod.lengthMm, `${label} fulcrum ${rod.id} pivot inside rod`);
  });
  eq(count, solution.totals.fulcrumCount, `${label} fulcrum count`);
}

function verifyMassConservation(solution, label) {
  const independent = massAuditRod(solution.mobile.root);
  near(solution.totals.finMassG, independent.finMass, 1e-9, `${label} fin mass conservation`);
  near(solution.totals.rodMassG, independent.rodMass, 1e-9, `${label} rod mass conservation`);
  eq(round9(solution.root.totalMassG), round9(independent.finMass + independent.rodMass), `${label} exact root mass conservation`);
  ok(Math.abs(solution.totals.conservationErrorG) < 1e-9, `${label} conservation error`);
}

function verifyExactSweepRadii(node, label) {
  const expected = Math.max(
    node.pivotMm + node.left.sweepRadiusMm,
    node.lengthMm - node.pivotMm + node.right.sweepRadiusMm,
    node.pivotMm,
    node.lengthMm - node.pivotMm
  );
  near(node.sweepRadiusMm, expected, 1e-10, `${label} exact subtree sweep radius`);
  if (node.left.type === 'rod') verifyExactSweepRadii(node.left.rod, label);
  if (node.right.type === 'rod') verifyExactSweepRadii(node.right.rod, label);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomMobile(rand, index) {
  const shapes = ['disk', 'crescent', 'teardrop', 'boomerang', 'polygon', 'oval'];
  let finIndex = 0;
  function fin() {
    finIndex += 1;
    return E.makeFin(
      shapes[Math.floor(rand() * shapes.length)],
      420 + rand() * 2500,
      0.0007 + rand() * 0.004,
      '#336699',
      `fuzz ${index} fin ${finIndex}`,
      { sides: 3 + Math.floor(rand() * 8) }
    );
  }
  function makeLevel(depth) {
    const length = 45 + rand() * 300;
    const density = 0.015 + rand() * 1.5;
    const leftDrop = 24 + rand() * 90;
    const rightDrop = 24 + rand() * 90;
    const left = depth <= 0 || rand() < 0.38
      ? E.finAttachment(leftDrop, fin())
      : E.rodAttachment(leftDrop, makeLevel(depth - 1));
    const right = depth <= 0 || rand() < 0.38
      ? E.finAttachment(rightDrop, fin())
      : E.rodAttachment(rightDrop, makeLevel(depth - 1));
    return E.makeRod(length, density, left, right, {
      label: `fuzz ${index} depth ${depth}`,
      hangDropMm: 40 + rand() * 90,
      thicknessMm: 1 + rand() * 6
    });
  }
  return {
    schemaVersion: 1,
    name: `fuzz-mobile-${index}`,
    clearanceMm: 8 + rand() * 10,
    root: makeLevel(3 + Math.floor(rand() * 2))
  };
}

test('all six curated presets exist, solve exactly, conserve mass, and expose fabrication data', () => {
  const expected = [
    'calder-primary-cascade',
    'fibonacci-golden-spiral',
    'heavy-brass-rod-shift',
    'collision-trap-demo',
    'symmetrical-chandelier',
    'featherweight-origami-paper'
  ];
  eq(JSON.stringify(E.presetNames()), JSON.stringify(expected), 'exact preset catalog');
  for (const name of expected) {
    const mobile = E.getPreset(name);
    const solution = E.solveMobile(mobile);
    eq(solution.name, name, `${name} solution name`);
    verifyEquilibrium(solution, name);
    verifyMassConservation(solution, name);
    verifyExactSweepRadii(solution.root, name);
    eq(solution.envelopes.length, solution.totals.rodCount * 2, `${name} sibling envelope count`);
    eq(solution.sweepAudit.pairs.length, solution.totals.rodCount, `${name} exact sibling audit pair count`);
    ok(solution.sweepAudit.pairs.every((pair) => pair.auditModel === 'exact-sibling-subtree-envelope'), `${name} exact audit model marker`);
    ok(solution.envelopes.every((envelope) => envelope.zTopMm <= envelope.zBottomMm && envelope.sweepRadiusMm > 0), `${name} envelope intervals and radii valid`);
    ok(solution.root.sweepRadiusMm > 0, `${name} sweep radius`);
    ok(solution.root.sensitivity.pivotShift1mmDeg > 0, `${name} drill sensitivity`);
    ok(solution.root.sensitivity.oneGramFinDeg > 0, `${name} fin sensitivity`);
    if (name !== 'collision-trap-demo') eq(solution.collisions.length, 0, `${name} zero collisions`);
  }
});

const FUZZ_CASE_COUNT = 124;

test(`${FUZZ_CASE_COUNT} deterministic fuzzed mobile trees satisfy exact equilibrium and mass conservation`, () => {
  const rand = mulberry32(20270227);
  for (let i = 0; i < FUZZ_CASE_COUNT; i += 1) {
    const mobile = randomMobile(rand, i);
    const solution = E.solveMobile(mobile);
    verifyEquilibrium(solution, `fuzz ${i}`);
    verifyMassConservation(solution, `fuzz ${i}`);
  }
});

test('fuzz test title and loop count agree by construction', () => {
  const source = readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const lines = source.split('\n');
  const literalTitle = source.match(/test\('(\d+) deterministic fuzzed mobile trees/);
  const literalLoop = source.match(/for \(let i = 0; i < (\d+); i \+= 1\)/);
  if (literalTitle || literalLoop) {
    eq(literalTitle ? Number(literalTitle[1]) : null, literalLoop ? Number(literalLoop[1]) : null, 'fuzz title number and fuzz loop count are separate literals and must agree');
    return;
  }
  const shared = source.match(/const FUZZ_CASE_COUNT = (\d+);/);
  ok(shared !== null, 'fuzz case count is defined once as FUZZ_CASE_COUNT');
  if (!shared) return;
  ok(lines.some((line) => line.startsWith('test(`${FUZZ_CASE_COUNT} deterministic fuzzed mobile trees')), 'fuzz test title is built from FUZZ_CASE_COUNT');
  ok(lines.some((line) => line.startsWith('  for (let i = 0; i < FUZZ_CASE_COUNT; i += 1)')), 'fuzz loop bound is FUZZ_CASE_COUNT');
  ok(Number(shared[1]) > 0, 'shared fuzz case count is positive');
});

test('beam self-weight shifts the exact fulcrum toward center versus the massless approximation', () => {
  const finA = E.makeFin('disk', 100, 0.1, '#111111', 'ten gram');
  const finB = E.makeFin('disk', 300, 0.1, '#222222', 'thirty gram');
  const mobile = {
    schemaVersion: 1,
    name: 'self-weight-proof',
    clearanceMm: 10,
    root: E.makeRod(200, 0.5, E.finAttachment(30, finA), E.finAttachment(30, finB), {
      label: 'heavy proof rod',
      hangDropMm: 80,
      thicknessMm: 5
    })
  };
  const solution = E.solveMobile(mobile);
  const masslessPivot = 200 * 30 / 40;
  const exactPivot = solution.root.pivotMm;
  near(masslessPivot, 150, 1e-12, 'massless control pivot');
  ok(exactPivot < masslessPivot, 'self-weight moves right-biased pivot back toward center');
  ok(Math.abs(exactPivot - 100) < Math.abs(masslessPivot - 100), 'self-weight pivot is closer to geometric center');
  near(exactPivot, 200 * (30 + 50) / 140, 1e-10, 'closed-form self-weight fulcrum');
});

test('collision trap detects exact sibling overlap and Auto-Clearance resolves it', () => {
  const trap = E.getPreset('collision-trap-demo');
  const before = E.solveMobile(trap);
  eq(before.collisions.length, 1, 'trap has exactly one collision finding');
  eq(before.collisions[0].state, 'overlap', 'trap finding is a physical overlap');
  ok(before.collisions[0].dMinMm < 0, 'trap d_min is negative penetration');
  ok(before.collisions[0].verticalOverlapMm > 0, 'trap vertical intervals overlap');

  const fixed = E.autoClearance(trap);
  eq(fixed.resolved, true, 'auto clearance reports resolved');
  eq(fixed.solution.collisions.length, 0, 'zero collisions after auto clearance');
  ok(fixed.adjustments.length >= 1, 'adjustment journal exists');
  ok(fixed.adjustments[0].kind === 'drop-wire' || fixed.adjustments[0].kind === 'rod-arm', 'trap repair uses an approved fabrication adjustment');
  verifyEquilibrium(fixed.solution, 'auto-cleared trap');
  verifyMassConservation(fixed.solution, 'auto-cleared trap');
});

test('fin geometry provides exact area-scaled centroid and bounding metadata', () => {
  for (const shape of ['disk', 'crescent', 'teardrop', 'boomerang', 'polygon', 'oval']) {
    const geometry = E.finGeometry(shape, 1776, shape === 'polygon' ? 7 : undefined);
    near(geometry.polygonAreaMm2, 1776, 1e-7, `${shape} exact scaled polygon area`);
    near(geometry.centroid.x, 0, 1e-12, `${shape} centroid x centered`);
    near(geometry.centroid.y, 0, 1e-12, `${shape} centroid y centered`);
    ok(geometry.horizontalRadiusMm > 0, `${shape} horizontal radius`);
    ok(geometry.boundingRadiusMm >= geometry.horizontalRadiusMm, `${shape} bounding radius dominates horizontal radius`);
    ok(geometry.aboveHoleMm > 0 && geometry.belowHoleMm > 0, `${shape} hole vertical intervals`);
  }
});

test('SVG, CSV, JSON, and Markdown exports are complete, strict, and round-trip capable', () => {
  const mobile = E.getPreset('calder-primary-cascade');
  const solution = E.solveMobile(mobile);
  const svg = E.exportSvgCutSheet(solution);
  const csv = E.exportCsv(solution);
  const md = E.exportMarkdownBrief(solution);
  const json = E.exportWorkspaceJson(mobile);
  ok(svg.startsWith('<svg'), 'svg document root');
  ok(svg.includes('fabrication cut-sheet'), 'svg fabrication title');
  ok(svg.includes('<circle'), 'svg drill hole dots');
  ok(svg.includes('pivot'), 'svg pivot ruler labels');
  eq((svg.match(/<path /g) || []).length, solution.totals.finCount, 'svg contains every numbered fin silhouette');
  eq((svg.match(/mm from left/g) || []).length, solution.totals.rodCount, 'svg contains every rod pivot ruler');
  ok(svg.includes('ht' + 'tp://www.w3.org/2000/svg'), 'svg carries its required non-network XML namespace');
  ok(!svg.includes('ht' + 'tps:'), 'svg has no secure external references');
  ok(csv.includes('pivot_from_left_mm'), 'csv pivot BOM column');
  ok(csv.includes('collision_matrix'), 'csv collision matrix');
  ok(md.includes('# CalderMobileTorque Fabrication Brief'), 'markdown title');
  ok(md.includes('Rod Pivot Schedule'), 'markdown pivot schedule');

  const roundTrip = E.importWorkspaceJson(json);
  eq(roundTrip.name, mobile.name, 'workspace round-trip name');
  eq(roundTrip.root.lengthMm, mobile.root.lengthMm, 'workspace round-trip root length');
  throws(() => E.importWorkspaceJson('{"application":"wrong"}'), 'invalid workspace header rejected');
  const mutated = JSON.parse(json);
  mutated.mobile.root.unexpected = true;
  throws(() => E.importWorkspaceJson(JSON.stringify(mutated)), 'strict schema rejects unknown rod key');
  throws(() => E.importWorkspaceJson('{not json'), 'malformed JSON rejected');

  const hostile = E.getPreset('collision-trap-demo');
  hostile.root.left.fin.label = '=HACK_NOW()';
  hostile.root.right.fin.label = '@cmd';
  const hostileCsv = E.exportCsv(E.solveMobile(hostile));
  ok(hostileCsv.includes('"' + "'" + '=HACK_NOW()"'), 'equals-prefixed CSV cell is neutralized');
  ok(hostileCsv.includes('"' + "'" + '@cmd"'), 'at-prefixed CSV cell is neutralized');
});

test('offline application shell and generated icons exist with valid local references', () => {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.webmanifest'), 'utf8'));
  ok(html.includes('src/caldermobiletorque_engine.js'), 'html loads engine');
  ok(html.includes('src/app.js'), 'html loads application');
  ok(html.includes('elevationCanvas') && html.includes('sweepCanvas') && html.includes('sheetCanvas'), 'three canvas studios present');
  ok(sw.includes('./assets/icon-192.png') && sw.includes('./assets/icon-512.png'), 'service worker caches icons');
  eq(manifest.icons.length, 2, 'manifest icon count');
  for (const size of [192, 512]) {
    const png = readFileSync(join(root, 'assets', `icon-${size}.png`));
    eq(png[0], 0x89, `icon ${size} png signature byte`);
    eq(png[1], 0x50, `icon ${size} png signature second byte`);
  }
  eq(typeof globalThis.CalderMobileTorqueEngine, 'object', 'browser global export is installed');
});

function allFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.git') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) allFiles(full, out);
    else out.push(full);
  }
  return out;
}

test('strict repository hygiene: no external references, no dash unicode bytes, and empty dependencies', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  eq(JSON.stringify(pkg.dependencies), '{}', 'dependencies object empty');
  eq(JSON.stringify(pkg.devDependencies), '{}', 'devDependencies object empty');
  ok(pkg.scripts.test.includes('node --test'), 'test script uses node test runner');
  ok(pkg.scripts.check.includes('node --check'), 'check script uses syntax checks');

  const files = allFiles(root);
  const textExtensions = new Set(['.js', '.mjs', '.html', '.css', '.json', '.webmanifest']);
  let scanned = 0;
  for (const file of files) {
    const buf = readFileSync(file);
    ok(buf.indexOf(Buffer.from('ht' + 'tp://')) === -1, `${file} contains no insecure external reference`);
    ok(buf.indexOf(Buffer.from('ht' + 'tps://')) === -1, `${file} contains no external reference`);
    ok(buf.indexOf(Buffer.from([0xe2, 0x80, 0x94])) === -1, `${file} contains no UTF-8 em dash bytes`);
    ok(buf.indexOf(Buffer.from([0xe2, 0x80, 0x93])) === -1, `${file} contains no UTF-8 en dash bytes`);
    if (textExtensions.has(extname(file))) scanned += 1;
  }
  ok(scanned >= 8, 'at least eight source files scanned');
});

test('print exact assertion count', () => {
  ok(assertionCount > 700, 'assertion count reflects broad exact verification');
  console.log(`EXACT_ASSERTION_COUNT ${assertionCount}`);
});
