/* CalderMobileTorque exact statics and fabrication engine.
 * Zero dependency CommonJS and browser-global module.
 * Units: mm, grams, degrees, and N mm for torque residual output.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.CalderMobileTorqueEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SCHEMA_VERSION = 1;
  const G_N_PER_G = 0.00980665;
  const DEFAULT_CLEARANCE_MM = 12;
  const SVG_XMLNS = 'ht' + 'tp://www.w3.org/2000/svg';
  const EPS = 1e-12;

  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function positiveNumber(value) {
    return isFiniteNumber(value) && value > 0;
  }

  function nonnegativeNumber(value) {
    return isFiniteNumber(value) && value >= 0;
  }

  function assertKeys(obj, allowed, label) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      throw new Error(label + ' must be an object');
    }
    const allowedSet = new Set(allowed);
    for (const key of Object.keys(obj)) {
      if (!allowedSet.has(key)) throw new Error(label + ' has unsupported key ' + key);
    }
  }

  function assertString(value, label, allowEmpty) {
    if (typeof value !== 'string' || (!allowEmpty && value.trim() === '')) {
      throw new Error(label + ' must be a non-empty string');
    }
  }

  function round3(value) {
    return Math.round(value * 1000) / 1000;
  }

  function round6(value) {
    return Math.round(value * 1000000) / 1000000;
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function polygonMetrics(points) {
    let twiceArea = 0;
    let cxTerm = 0;
    let cyTerm = 0;
    for (let i = 0; i < points.length; i += 1) {
      const p = points[i];
      const q = points[(i + 1) % points.length];
      const cross = p.x * q.y - q.x * p.y;
      twiceArea += cross;
      cxTerm += (p.x + q.x) * cross;
      cyTerm += (p.y + q.y) * cross;
    }
    const signedArea = twiceArea / 2;
    const area = Math.abs(signedArea);
    if (!(area > EPS)) throw new Error('shape polygon has zero area');
    const cx = cxTerm / (6 * signedArea);
    const cy = cyTerm / (6 * signedArea);
    return { area, cx, cy };
  }

  function regularPolygon(sides, radius, phase) {
    const out = [];
    const n = Math.max(3, Math.floor(sides));
    const start = typeof phase === 'number' ? phase : Math.PI / 2;
    for (let i = 0; i < n; i += 1) {
      const a = start + (Math.PI * 2 * i) / n;
      out.push({ x: radius * Math.cos(a), y: radius * Math.sin(a) });
    }
    return out;
  }

  function ellipsePolygon(a, b, count) {
    const out = [];
    const n = count || 96;
    for (let i = 0; i < n; i += 1) {
      const t = (Math.PI * 2 * i) / n;
      out.push({ x: a * Math.cos(t), y: b * Math.sin(t) });
    }
    return out;
  }

  function baseShapePoints(shape, sides) {
    if (shape === 'disk') return ellipsePolygon(1, 1, 96);
    if (shape === 'oval') return ellipsePolygon(1.55, 1, 96);
    if (shape === 'polygon') return regularPolygon(sides || 6, 1);
    if (shape === 'crescent') {
      return [
        { x: 0.02, y: -1.0 }, { x: 0.38, y: -0.9 }, { x: 0.7, y: -0.64 },
        { x: 0.91, y: -0.28 }, { x: 0.94, y: 0.12 }, { x: 0.79, y: 0.52 },
        { x: 0.49, y: 0.85 }, { x: 0.08, y: 1.0 }, { x: -0.16, y: 0.7 },
        { x: -0.05, y: 0.39 }, { x: -0.13, y: 0.04 }, { x: -0.06, y: -0.34 },
        { x: -0.18, y: -0.68 }
      ];
    }
    if (shape === 'teardrop') {
      return [
        { x: 0, y: 1.15 }, { x: 0.24, y: 0.7 }, { x: 0.53, y: 0.37 },
        { x: 0.72, y: 0.03 }, { x: 0.67, y: -0.35 }, { x: 0.43, y: -0.66 },
        { x: 0.08, y: -0.78 }, { x: -0.3, y: -0.7 }, { x: -0.58, y: -0.43 },
        { x: -0.65, y: -0.08 }, { x: -0.5, y: 0.28 }, { x: -0.24, y: 0.67 }
      ];
    }
    if (shape === 'boomerang') {
      return [
        { x: -1.05, y: -0.45 }, { x: -0.55, y: -0.18 }, { x: -0.06, y: 0.05 },
        { x: 0.49, y: 0.38 }, { x: 1.02, y: 0.83 }, { x: 0.84, y: 0.98 },
        { x: 0.25, y: 0.56 }, { x: -0.22, y: 0.28 }, { x: -0.67, y: 0.08 },
        { x: -1.1, y: -0.2 }
      ];
    }
    throw new Error('unsupported fin shape ' + shape);
  }

  function finGeometry(shape, areaMm2, sides) {
    const base = baseShapePoints(shape, sides);
    const metrics = polygonMetrics(base);
    const scale = Math.sqrt(areaMm2 / metrics.area);
    const centered = base.map(function (p) {
      return { x: (p.x - metrics.cx) * scale, y: (p.y - metrics.cy) * scale };
    });
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let boundingRadius = 0;
    for (const p of centered) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
      boundingRadius = Math.max(boundingRadius, Math.hypot(p.x, p.y));
    }
    const holeY = maxY * 0.86;
    return {
      points: centered,
      polygonAreaMm2: polygonMetrics(centered).area,
      minX,
      maxX,
      minY,
      maxY,
      widthMm: maxX - minX,
      heightMm: maxY - minY,
      horizontalRadiusMm: Math.max(Math.abs(minX), Math.abs(maxX)),
      boundingRadiusMm: boundingRadius,
      hole: { x: 0, y: holeY },
      centroid: { x: 0, y: 0 },
      centroidBelowHoleMm: holeY,
      aboveHoleMm: maxY - holeY,
      belowHoleMm: holeY - minY
    };
  }

  function makeFin(shape, areaMm2, arealDensityGPerMm2, color, label, extra) {
    return Object.assign({
      shape,
      areaMm2,
      arealDensityGPerMm2,
      thicknessMm: 0.8,
      color: color || '#d64032',
      label: label || shape
    }, extra || {});
  }

  function makeRod(lengthMm, densityGPerMm, left, right, extra) {
    return Object.assign({
      lengthMm,
      densityGPerMm,
      thicknessMm: 3,
      hangDropMm: 70,
      left,
      right
    }, extra || {});
  }

  function finAttachment(dropLengthMm, fin, extra) {
    return Object.assign({ type: 'fin', dropLengthMm, fin }, extra || {});
  }

  function rodAttachment(dropLengthMm, rod, extra) {
    return Object.assign({ type: 'rod', dropLengthMm, rod }, extra || {});
  }

  function validateFin(fin, label) {
    assertKeys(fin, ['id', 'label', 'shape', 'areaMm2', 'arealDensityGPerMm2', 'thicknessMm', 'color', 'sides'], label);
    if (fin.id !== undefined) assertString(fin.id, label + '.id');
    assertString(fin.label, label + '.label');
    if (!['disk', 'crescent', 'teardrop', 'boomerang', 'polygon', 'oval'].includes(fin.shape)) {
      throw new Error(label + '.shape is unsupported');
    }
    if (!positiveNumber(fin.areaMm2)) throw new Error(label + '.areaMm2 must be positive');
    if (!positiveNumber(fin.arealDensityGPerMm2)) throw new Error(label + '.arealDensityGPerMm2 must be positive');
    if (!positiveNumber(fin.thicknessMm)) throw new Error(label + '.thicknessMm must be positive');
    assertString(fin.color, label + '.color');
    if (fin.sides !== undefined && (!Number.isInteger(fin.sides) || fin.sides < 3 || fin.sides > 24)) {
      throw new Error(label + '.sides must be an integer from 3 to 24');
    }
  }

  function validateRod(rod, label) {
    assertKeys(rod, ['id', 'label', 'lengthMm', 'densityGPerMm', 'thicknessMm', 'hangDropMm', 'left', 'right', 'color'], label);
    if (rod.id !== undefined) assertString(rod.id, label + '.id');
    if (rod.label !== undefined) assertString(rod.label, label + '.label');
    if (!positiveNumber(rod.lengthMm)) throw new Error(label + '.lengthMm must be positive');
    if (!positiveNumber(rod.densityGPerMm)) throw new Error(label + '.densityGPerMm must be positive');
    if (!positiveNumber(rod.thicknessMm)) throw new Error(label + '.thicknessMm must be positive');
    if (!positiveNumber(rod.hangDropMm)) throw new Error(label + '.hangDropMm must be positive');
    validateAttachment(rod.left, label + '.left');
    validateAttachment(rod.right, label + '.right');
  }

  function validateAttachment(att, label) {
    assertKeys(att, ['id', 'type', 'dropLengthMm', 'fin', 'rod'], label);
    if (att.id !== undefined) assertString(att.id, label + '.id');
    if (att.type !== 'fin' && att.type !== 'rod') throw new Error(label + '.type must be fin or rod');
    if (!positiveNumber(att.dropLengthMm)) throw new Error(label + '.dropLengthMm must be positive');
    if (att.type === 'fin') {
      if (att.rod !== undefined) throw new Error(label + ' cannot contain rod');
      validateFin(att.fin, label + '.fin');
    } else {
      if (att.fin !== undefined) throw new Error(label + ' cannot contain fin');
      validateRod(att.rod, label + '.rod');
    }
  }

  function validateMobile(mobile) {
    assertKeys(mobile, ['schemaVersion', 'name', 'clearanceMm', 'root', 'notes'], 'mobile');
    if (mobile.schemaVersion !== undefined && mobile.schemaVersion !== SCHEMA_VERSION) {
      throw new Error('mobile.schemaVersion must be ' + SCHEMA_VERSION);
    }
    assertString(mobile.name, 'mobile.name');
    if (!positiveNumber(mobile.clearanceMm)) throw new Error('mobile.clearanceMm must be positive');
    if (mobile.notes !== undefined && typeof mobile.notes !== 'string') throw new Error('mobile.notes must be a string');
    validateRod(mobile.root, 'mobile.root');
    return true;
  }

  function normalizeMobile(input) {
    validateMobile(input);
    const mobile = clone(input);
    mobile.schemaVersion = SCHEMA_VERSION;
    let rodCount = 0;
    let attCount = 0;
    let finCount = 0;
    function normRod(rod) {
      rodCount += 1;
      if (!rod.id) rod.id = 'rod-' + rodCount;
      if (!rod.label) rod.label = 'Rod ' + rodCount;
      if (!rod.color) rod.color = '#30343b';
      normAttachment(rod.left, 'L');
      normAttachment(rod.right, 'R');
      return rod;
    }
    function normAttachment(att) {
      attCount += 1;
      if (!att.id) att.id = 'att-' + attCount;
      if (att.type === 'fin') {
        finCount += 1;
        if (!att.fin.id) att.fin.id = 'fin-' + finCount;
      } else {
        normRod(att.rod);
      }
    }
    normRod(mobile.root);
    return mobile;
  }

  function massOfFin(fin) {
    return fin.areaMm2 * fin.arealDensityGPerMm2;
  }

  function massOnlyRod(rod) {
    return rod.lengthMm * rod.densityGPerMm + massOnlyAttachment(rod.left) + massOnlyAttachment(rod.right);
  }

  function massOnlyAttachment(att) {
    return att.type === 'fin' ? massOfFin(att.fin) : massOnlyRod(att.rod);
  }

  function attachmentLabel(attSolution) {
    return attSolution.type === 'fin' ? attSolution.fin.label : attSolution.rod.label;
  }

  function makeSubtreeEnvelope(attSolution, parentRod, side, xEndMm, path) {
    return {
      id: attSolution.id + ':envelope',
      kind: 'subtree-envelope',
      attachmentType: attSolution.type,
      label: attachmentLabel(attSolution),
      attachmentId: attSolution.id,
      controlAttachmentId: attSolution.id,
      controlParentRodId: parentRod.id,
      controlSide: side,
      parentRodId: parentRod.id,
      side,
      path,
      centerXMm: xEndMm,
      zTopMm: attSolution.zTopMm,
      zBottomMm: attSolution.zBottomMm,
      sweepRadiusMm: attSolution.sweepRadiusMm,
      massG: attSolution.massG,
      dropLengthMm: attSolution.dropLengthMm
    };
  }

  function solveRod(rod, xCenterMm, zPivotMm, path, context) {
    const leftMass = massOnlyAttachment(rod.left);
    const rightMass = massOnlyAttachment(rod.right);
    const rodMass = rod.lengthMm * rod.densityGPerMm;
    const totalMass = leftMass + rightMass + rodMass;
    const lengthMm = rod.lengthMm;
    const pivotMm = lengthMm * (rightMass + 0.5 * rodMass) / totalMass;

    const xLeft = xCenterMm - pivotMm;
    const xRight = xCenterMm + (lengthMm - pivotMm);
    const left = solveAttachment(rod.left, xLeft, zPivotMm, path + '/L', context, rod, 'left', pivotMm);
    const right = solveAttachment(rod.right, xRight, zPivotMm, path + '/R', context, rod, 'right', lengthMm - pivotMm);

    const momentLeftGramMm = leftMass * pivotMm + rod.densityGPerMm * pivotMm * pivotMm / 2;
    const rightArm = lengthMm - pivotMm;
    const momentRightGramMm = rightMass * rightArm + rod.densityGPerMm * rightArm * rightArm / 2;
    const residualGramMm = momentLeftGramMm - momentRightGramMm;
    const torqueResidualNewtonMm = residualGramMm * G_N_PER_G;

    const leftCg = left.cgBelowPlaneMm;
    const rightCg = right.cgBelowPlaneMm;
    const cgBelowPivotMm = (leftMass * leftCg + rightMass * rightCg) / totalMass;
    const effectivePendulumMm = Math.max(1, rod.hangDropMm + cgBelowPivotMm);
    const maxFinLeverMm = Math.max(left.maxFinLeverMm, right.maxFinLeverMm);
    const oneGramOffsetMm = maxFinLeverMm / totalMass;

    const zTop = Math.min(zPivotMm - rod.thicknessMm / 2, left.zTopMm, right.zTopMm);
    const zBottom = Math.max(zPivotMm + rod.thicknessMm / 2, left.zBottomMm, right.zBottomMm);
    const sweepRadiusMm = Math.max(
      pivotMm + left.sweepRadiusMm,
      lengthMm - pivotMm + right.sweepRadiusMm,
      pivotMm,
      lengthMm - pivotMm
    );

    const leftEnvelope = makeSubtreeEnvelope(left, rod, 'left', xLeft, path + '/L');
    const rightEnvelope = makeSubtreeEnvelope(right, rod, 'right', xRight, path + '/R');
    context.envelopes.push(leftEnvelope, rightEnvelope);
    const siblingMetrics = separationMetrics(leftEnvelope, rightEnvelope);
    context.subtreePairs.push(Object.assign({
      aId: leftEnvelope.id,
      bId: rightEnvelope.id,
      aLabel: leftEnvelope.label,
      bLabel: rightEnvelope.label,
      aKind: leftEnvelope.kind,
      bKind: rightEnvelope.kind,
      aControlAttachmentId: leftEnvelope.controlAttachmentId,
      bControlAttachmentId: rightEnvelope.controlAttachmentId,
      aControlParentRodId: leftEnvelope.controlParentRodId,
      bControlParentRodId: rightEnvelope.controlParentRodId,
      aControlSide: leftEnvelope.controlSide,
      bControlSide: rightEnvelope.controlSide,
      aPath: leftEnvelope.path,
      bPath: rightEnvelope.path,
      parentRodId: rod.id,
      parentRodLabel: rod.label,
      auditModel: 'exact-sibling-subtree-envelope'
    }, siblingMetrics));

    const object = {
      id: rod.id + ':body',
      kind: 'rod',
      label: rod.label,
      rodId: rod.id,
      controlAttachmentId: context.controlByRod[rod.id] || null,
      controlParentRodId: context.controlParentByRod[rod.id] || null,
      controlSide: context.controlSideByRod[rod.id] || null,
      path,
      centerXMm: xCenterMm,
      zTopMm: zPivotMm - rod.thicknessMm / 2,
      zBottomMm: zPivotMm + rod.thicknessMm / 2,
      sweepRadiusMm: Math.max(pivotMm, lengthMm - pivotMm),
      massG: rodMass,
      thicknessMm: rod.thicknessMm
    };
    context.objects.push(object);

    return {
      type: 'rod',
      id: rod.id,
      label: rod.label,
      lengthMm,
      densityGPerMm: rod.densityGPerMm,
      thicknessMm: rod.thicknessMm,
      hangDropMm: rod.hangDropMm,
      rodMassG: rodMass,
      leftMassG: leftMass,
      rightMassG: rightMass,
      totalMassG: totalMass,
      pivotMm,
      pivotFromLeftMm: pivotMm,
      torqueResidualGramMm: residualGramMm,
      torqueResidualNewtonMm,
      cgBelowPivotMm,
      sensitivity: {
        effectivePendulumMm,
        pivotShift1mmDeg: Math.atan(1 / effectivePendulumMm) * 180 / Math.PI,
        oneGramFinDeg: Math.atan(oneGramOffsetMm / effectivePendulumMm) * 180 / Math.PI,
        oneGramEquivalentOffsetMm: oneGramOffsetMm,
        maxFinLeverMm
      },
      xCenterMm,
      zPivotMm,
      xLeftMm: xLeft,
      xRightMm: xRight,
      zTopMm: zTop,
      zBottomMm: zBottom,
      sweepRadiusMm,
      left,
      right,
      source: rod
    };
  }

  function solveAttachment(att, xEndMm, zEndMm, path, context, parentRod, side, leverBaseMm) {
    if (att.type === 'fin') {
      const geometry = finGeometry(att.fin.shape, att.fin.areaMm2, att.fin.sides);
      const massG = massOfFin(att.fin);
      const holeZ = zEndMm + att.dropLengthMm;
      const zTop = holeZ - geometry.aboveHoleMm;
      const zBottom = holeZ + geometry.belowHoleMm;
      const object = {
        id: att.fin.id + ':body',
        kind: 'fin',
        label: att.fin.label,
        finId: att.fin.id,
        attachmentId: att.id,
        controlAttachmentId: att.id,
        controlParentRodId: parentRod.id,
        controlSide: side,
        parentRodId: parentRod.id,
        side,
        path,
        centerXMm: xEndMm,
        zTopMm: zTop,
        zBottomMm: zBottom,
        sweepRadiusMm: geometry.horizontalRadiusMm,
        massG,
        thicknessMm: att.fin.thicknessMm
      };
      context.objects.push(object);
      return {
        type: 'fin',
        id: att.id,
        dropLengthMm: att.dropLengthMm,
        fin: Object.assign({}, att.fin, {
          massG,
          geometry
        }),
        massG,
        sweepRadiusMm: geometry.horizontalRadiusMm,
        centerXMm: xEndMm,
        zEndMm,
        zHoleMm: holeZ,
        zTopMm: zTop,
        zBottomMm: zBottom,
        cgBelowPlaneMm: att.dropLengthMm + geometry.centroidBelowHoleMm,
        maxFinLeverMm: leverBaseMm,
        path
      };
    }

    context.controlByRod[att.rod.id] = att.id;
    context.controlParentByRod[att.rod.id] = parentRod.id;
    context.controlSideByRod[att.rod.id] = side;
    const childZ = zEndMm + att.dropLengthMm;
    const child = solveRod(att.rod, xEndMm, childZ, path, context);
    return {
      type: 'rod',
      id: att.id,
      dropLengthMm: att.dropLengthMm,
      rod: child,
      massG: child.totalMassG,
      sweepRadiusMm: child.sweepRadiusMm,
      centerXMm: xEndMm,
      zEndMm,
      zTopMm: child.zTopMm,
      zBottomMm: child.zBottomMm,
      cgBelowPlaneMm: att.dropLengthMm + child.cgBelowPivotMm,
      maxFinLeverMm: leverBaseMm + child.sensitivity.maxFinLeverMm,
      path
    };
  }

  function separationMetrics(a, b) {
    const centerDistanceMm = Math.abs(a.centerXMm - b.centerXMm);
    const horizontalGapMm = centerDistanceMm - a.sweepRadiusMm - b.sweepRadiusMm;
    let verticalGapMm;
    let verticalOverlapMm = 0;
    if (a.zBottomMm < b.zTopMm) verticalGapMm = b.zTopMm - a.zBottomMm;
    else if (b.zBottomMm < a.zTopMm) verticalGapMm = a.zTopMm - b.zBottomMm;
    else {
      verticalOverlapMm = Math.min(a.zBottomMm, b.zBottomMm) - Math.max(a.zTopMm, b.zTopMm);
      verticalGapMm = -verticalOverlapMm;
    }

    let dMinMm;
    let state;
    if (horizontalGapMm < 0 && verticalGapMm < 0) {
      dMinMm = -Math.min(-horizontalGapMm, -verticalGapMm);
      state = 'overlap';
    } else if (horizontalGapMm < 0) {
      dMinMm = verticalGapMm;
      state = 'vertically-separated';
    } else if (verticalGapMm < 0) {
      dMinMm = horizontalGapMm;
      state = 'horizontally-separated';
    } else {
      dMinMm = Math.hypot(horizontalGapMm, verticalGapMm);
      state = 'separated';
    }
    return {
      centerDistanceMm,
      horizontalGapMm,
      verticalGapMm,
      verticalOverlapMm,
      dMinMm,
      state
    };
  }

  function pathsNested(a, b) {
    return a.path === b.path || a.path.indexOf(b.path + '/') === 0 || b.path.indexOf(a.path + '/') === 0;
  }

  function auditCollisions(objects, clearanceMm) {
    const pairs = [];
    for (let i = 0; i < objects.length; i += 1) {
      for (let j = i + 1; j < objects.length; j += 1) {
        const a = objects[i];
        const b = objects[j];
        if (pathsNested(a, b)) continue;
        if (a.kind === 'rod' && b.kind === 'rod' && a.rodId === b.rodId) continue;
        const metrics = separationMetrics(a, b);
        const pair = Object.assign({
          aId: a.id,
          bId: b.id,
          aLabel: a.label,
          bLabel: b.label,
          aKind: a.kind,
          bKind: b.kind,
          aControlAttachmentId: a.controlAttachmentId,
          bControlAttachmentId: b.controlAttachmentId,
          aControlParentRodId: a.controlParentRodId,
          bControlParentRodId: b.controlParentRodId,
          aControlSide: a.controlSide,
          bControlSide: b.controlSide,
          aPath: a.path,
          bPath: b.path,
          targetClearanceMm: clearanceMm,
          collision: metrics.dMinMm < clearanceMm
        }, metrics);
        pairs.push(pair);
      }
    }
    pairs.sort(function (a, b) { return a.dMinMm - b.dMinMm; });
    return {
      targetClearanceMm: clearanceMm,
      pairs,
      collisions: pairs.filter(function (p) { return p.collision; })
    };
  }

  function auditSubtreePairs(subtreePairs, clearanceMm) {
    const pairs = subtreePairs.map(function (pair) {
      return Object.assign({}, pair, {
        targetClearanceMm: clearanceMm,
        collision: pair.dMinMm < clearanceMm
      });
    });
    pairs.sort(function (a, b) { return a.dMinMm - b.dMinMm; });
    return {
      targetClearanceMm: clearanceMm,
      pairs,
      collisions: pairs.filter(function (p) { return p.collision; })
    };
  }

  function solveMobile(input) {
    const mobile = normalizeMobile(input);
    const context = {
      objects: [],
      envelopes: [],
      subtreePairs: [],
      controlByRod: Object.create(null),
      controlParentByRod: Object.create(null),
      controlSideByRod: Object.create(null)
    };
    const rootZ = mobile.root.hangDropMm;
    const rootSolved = solveRod(mobile.root, 0, rootZ, '/root', context);
    const audit = auditSubtreePairs(context.subtreePairs, mobile.clearanceMm);
    const objectAudit = auditCollisions(context.objects, mobile.clearanceMm);

    let finMass = 0;
    let rodMass = 0;
    let finCount = 0;
    let rodCount = 0;
    function walkRod(rod) {
      rodCount += 1;
      rodMass += rod.lengthMm * rod.densityGPerMm;
      walkAtt(rod.left);
      walkAtt(rod.right);
    }
    function walkAtt(att) {
      if (att.type === 'fin') {
        finCount += 1;
        finMass += massOfFin(att.fin);
      } else walkRod(att.rod);
    }
    walkRod(mobile.root);

    let maxResidual = 0;
    let fulcrumCount = 0;
    function walkSolvedRod(node) {
      fulcrumCount += 1;
      maxResidual = Math.max(maxResidual, Math.abs(node.torqueResidualNewtonMm));
      if (node.left.type === 'rod') walkSolvedRod(node.left.rod);
      if (node.right.type === 'rod') walkSolvedRod(node.right.rod);
    }
    walkSolvedRod(rootSolved);

    return {
      schemaVersion: SCHEMA_VERSION,
      name: mobile.name,
      clearanceMm: mobile.clearanceMm,
      mobile,
      root: rootSolved,
      objects: context.objects,
      envelopes: context.envelopes,
      sweepAudit: audit,
      objectAudit,
      collisions: audit.collisions,
      totals: {
        finMassG: finMass,
        rodMassG: rodMass,
        totalMassG: finMass + rodMass,
        rootMassG: rootSolved.totalMassG,
        finCount,
        rodCount,
        fulcrumCount,
        maxTorqueResidualNewtonMm: maxResidual,
        conservationErrorG: rootSolved.totalMassG - (finMass + rodMass)
      }
    };
  }

  function findAttachmentInRod(rod, id) {
    if (rod.left.id === id) return rod.left;
    if (rod.right.id === id) return rod.right;
    const leftNested = rod.left.type === 'rod' ? findAttachmentInRod(rod.left.rod, id) : null;
    if (leftNested) return leftNested;
    return rod.right.type === 'rod' ? findAttachmentInRod(rod.right.rod, id) : null;
  }

  function findRodInRod(rod, id) {
    if (rod.id === id) return rod;
    const left = rod.left.type === 'rod' ? findRodInRod(rod.left.rod, id) : null;
    if (left) return left;
    return rod.right.type === 'rod' ? findRodInRod(rod.right.rod, id) : null;
  }

  function autoClearance(input, options) {
    const opts = options || {};
    const marginMm = positiveNumber(opts.marginMm) ? opts.marginMm : 2;
    const working = normalizeMobile(input);
    const adjustments = [];
    let solution = solveMobile(working);
    let iterations = 0;
    while (solution.collisions.length > 0 && iterations < 60) {
      iterations += 1;
      const hit = solution.collisions[0];
      let adjusted = false;

      if (hit.verticalOverlapMm > 0) {
        const a = solution.envelopes.find(function (o) { return o.id === hit.aId; }) || solution.objects.find(function (o) { return o.id === hit.aId; });
        const b = solution.envelopes.find(function (o) { return o.id === hit.bId; }) || solution.objects.find(function (o) { return o.id === hit.bId; });
        if (!a || !b) break;
        const upper = a.zTopMm <= b.zTopMm ? a : b;
        const lower = upper === a ? b : a;
        const lowerControl = lower.controlAttachmentId;
        if (lowerControl) {
          const att = findAttachmentInRod(working.root, lowerControl);
          if (att) {
            const needed = upper.zBottomMm + hit.targetClearanceMm + marginMm - lower.zTopMm;
            const canLengthenArm = hit.aControlParentRodId && hit.aControlParentRodId === hit.bControlParentRodId && hit.aControlSide !== hit.bControlSide;
            const armNeeded = canLengthenArm ? Math.max(marginMm, hit.targetClearanceMm + marginMm - hit.horizontalGapMm) : Infinity;
            if (needed > 0 && needed < armNeeded) {
              att.dropLengthMm += needed;
              adjustments.push({
                kind: 'drop-wire',
                attachmentId: lowerControl,
                addedMm: needed,
                reason: hit.aLabel + ' / ' + hit.bLabel
              });
              adjusted = true;
            }
          }
        }
      }

      if (!adjusted && hit.aControlParentRodId && hit.aControlParentRodId === hit.bControlParentRodId && hit.aControlSide !== hit.bControlSide) {
        const parent = findRodInRod(working.root, hit.aControlParentRodId);
        if (parent) {
          const needed = Math.max(marginMm, hit.targetClearanceMm + marginMm - hit.horizontalGapMm);
          parent.lengthMm += needed;
          adjustments.push({
            kind: 'rod-arm',
            rodId: parent.id,
            addedMm: needed,
            reason: hit.aLabel + ' / ' + hit.bLabel
          });
          adjusted = true;
        }
      }

      if (!adjusted) {
        const control = hit.aControlAttachmentId || hit.bControlAttachmentId;
        const att = control ? findAttachmentInRod(working.root, control) : null;
        if (!att) break;
        const added = hit.targetClearanceMm + marginMm + Math.max(0, -hit.dMinMm);
        att.dropLengthMm += added;
        adjustments.push({
          kind: 'drop-wire',
          attachmentId: control,
          addedMm: added,
          reason: hit.aLabel + ' / ' + hit.bLabel
        });
      }
      solution = solveMobile(working);
    }
    return {
      mobile: working,
      solution,
      iterations,
      adjustments,
      resolved: solution.collisions.length === 0
    };
  }

  function escapeXml(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[ch];
    });
  }

  function fmt(value, digits) {
    const n = typeof digits === 'number' ? digits : 3;
    return Number(value).toFixed(n).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
  }

  function collectFinNodes(node, out) {
    if (node.left.type === 'fin') out.push(node.left);
    else collectFinNodes(node.left.rod, out);
    if (node.right.type === 'fin') out.push(node.right);
    else collectFinNodes(node.right.rod, out);
    return out;
  }

  function collectRodNodes(node, out) {
    out.push(node);
    if (node.left.type === 'rod') collectRodNodes(node.left.rod, out);
    if (node.right.type === 'rod') collectRodNodes(node.right.rod, out);
    return out;
  }

  function pathFromPoints(points, dx, dy) {
    return points.map(function (p, i) {
      return (i === 0 ? 'M' : 'L') + fmt(p.x + dx, 3) + ' ' + fmt(-p.y + dy, 3);
    }).join(' ') + ' Z';
  }

  function exportSvgCutSheet(solution) {
    const fins = collectFinNodes(solution.root, []);
    const rods = collectRodNodes(solution.root, []);
    const margin = 18;
    const gutter = 14;
    let x = margin;
    let y = 42;
    let rowHeight = 0;
    const maxRodMm = rods.reduce(function (max, rod) { return Math.max(max, rod.lengthMm); }, 0);
    const width = Math.max(794, Math.ceil(maxRodMm + 270));
    const finStackHeight = fins.reduce(function (sum, item) { return sum + item.fin.geometry.heightMm + 34; }, 0);
    const height = Math.max(1123, Math.ceil(140 + finStackHeight * 2 + rods.length * 18));
    const parts = [];
    parts.push('<svg xmlns="' + SVG_XMLNS + '" version="1.1" width="' + width + 'mm" height="' + height + 'mm" viewBox="0 0 ' + width + ' ' + height + '">');
    parts.push('<rect x="0" y="0" width="' + width + '" height="' + height + '" fill="#ffffff"/>');
    parts.push('<text x="18" y="18" font-family="Arial, sans-serif" font-size="12" font-weight="bold">CalderMobileTorque fabrication cut-sheet - ' + escapeXml(solution.name) + '</text>');
    parts.push('<text x="18" y="30" font-family="Arial, sans-serif" font-size="7">Scale 1:1 mm. Drill holes are red dots. Pivot dimensions are measured from the left end of each rod.</text>');

    fins.forEach(function (item, index) {
      const fin = item.fin;
      const geom = fin.geometry;
      const w = geom.widthMm;
      const h = geom.heightMm;
      if (x + w + margin > width) {
        x = margin;
        y += rowHeight + gutter + 12;
        rowHeight = 0;
      }
      const dx = x - geom.minX;
      const dy = y + geom.maxY;
      parts.push('<path d="' + pathFromPoints(geom.points, dx, dy) + '" fill="none" stroke="#111111" stroke-width="0.45"/>');
      const hx = dx + geom.hole.x;
      const hy = dy - geom.hole.y;
      parts.push('<circle cx="' + fmt(hx, 3) + '" cy="' + fmt(hy, 3) + '" r="1.2" fill="#d00000"/>');
      parts.push('<text x="' + fmt(x, 2) + '" y="' + fmt(y + h + 7, 2) + '" font-family="Arial, sans-serif" font-size="5">F' + (index + 1) + ' ' + escapeXml(fin.label) + ' - ' + fmt(fin.massG, 3) + ' g - drop ' + fmt(item.dropLengthMm, 2) + ' mm</text>');
      x += w + gutter;
      rowHeight = Math.max(rowHeight, h + 11);
    });

    let ry = y + rowHeight + 34;
    parts.push('<text x="18" y="' + fmt(ry - 12, 2) + '" font-family="Arial, sans-serif" font-size="10" font-weight="bold">Wire-rod pivot rulers</text>');
    rods.forEach(function (rod, index) {
      const len = rod.lengthMm;
      parts.push('<line x1="30" y1="' + fmt(ry, 2) + '" x2="' + fmt(30 + len, 2) + '" y2="' + fmt(ry, 2) + '" stroke="#111111" stroke-width="1.1"/>');
      parts.push('<line x1="30" y1="' + fmt(ry - 3, 2) + '" x2="30" y2="' + fmt(ry + 3, 2) + '" stroke="#111111" stroke-width="0.7"/>');
      parts.push('<line x1="' + fmt(30 + len, 2) + '" y1="' + fmt(ry - 3, 2) + '" x2="' + fmt(30 + len, 2) + '" y2="' + fmt(ry + 3, 2) + '" stroke="#111111" stroke-width="0.7"/>');
      parts.push('<line x1="' + fmt(30 + rod.pivotMm, 2) + '" y1="' + fmt(ry - 6, 2) + '" x2="' + fmt(30 + rod.pivotMm, 2) + '" y2="' + fmt(ry + 6, 2) + '" stroke="#d00000" stroke-width="0.8"/>');
      parts.push('<circle cx="' + fmt(30 + rod.pivotMm, 2) + '" cy="' + fmt(ry, 2) + '" r="1.1" fill="#d00000"/>');
      parts.push('<text x="' + fmt(34 + len, 2) + '" y="' + fmt(ry + 2, 2) + '" font-family="Arial, sans-serif" font-size="5">R' + (index + 1) + ' ' + escapeXml(rod.label) + ' - L ' + fmt(len, 2) + ' mm, pivot ' + fmt(rod.pivotMm, 3) + ' mm from left, mass ' + fmt(rod.rodMassG, 2) + ' g</text>');
      ry += 15;
    });
    parts.push('</svg>');
    return parts.join('\n');
  }

  function csvCell(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? String(round6(value)) : '';
    const s = String(value == null ? '' : value);
    const safe = /^[=+\-@]/.test(s) ? "'" + s : s;
    return '"' + safe.replace(/"/g, '""') + '"';
  }

  function csvRows(rows) {
    return rows.map(function (row) { return row.map(csvCell).join(','); }).join('\n') + '\n';
  }

  function exportCsv(solution) {
    const rods = collectRodNodes(solution.root, []);
    const rows = [
      ['section', 'id', 'label', 'length_mm', 'pivot_from_left_mm', 'rod_mass_g', 'subtree_mass_g', 'torque_residual_nmm', 'pivot_shift_1mm_deg', 'one_gram_fin_deg']
    ];
    rods.forEach(function (rod) {
      rows.push(['rod', rod.id, rod.label, rod.lengthMm, rod.pivotMm, rod.rodMassG, rod.totalMassG, rod.torqueResidualNewtonMm, rod.sensitivity.pivotShift1mmDeg, rod.sensitivity.oneGramFinDeg]);
    });
    rows.push(['section', 'collision_matrix']);
    rows.push(['pair', 'a', 'b', 'center_distance_mm', 'horizontal_gap_mm', 'vertical_gap_mm', 'd_min_mm', 'state', 'target_mm']);
    solution.sweepAudit.pairs.forEach(function (p) {
      rows.push(['pair', p.aLabel, p.bLabel, p.centerDistanceMm, p.horizontalGapMm, p.verticalGapMm, p.dMinMm, p.state, p.targetClearanceMm]);
    });
    return csvRows(rows);
  }

  function exportWorkspaceJson(input) {
    const mobile = normalizeMobile(input);
    return JSON.stringify({ schemaVersion: SCHEMA_VERSION, application: 'CalderMobileTorque', mobile }, null, 2) + '\n';
  }

  function importWorkspaceJson(text) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      throw new Error('workspace JSON is not valid JSON');
    }
    if (!parsed || parsed.application !== 'CalderMobileTorque' || parsed.schemaVersion !== SCHEMA_VERSION) {
      throw new Error('workspace JSON header is invalid');
    }
    validateMobile(parsed.mobile);
    return normalizeMobile(parsed.mobile);
  }

  function exportMarkdownBrief(solution) {
    const rods = collectRodNodes(solution.root, []);
    const fins = collectFinNodes(solution.root, []);
    const lines = [];
    lines.push('# CalderMobileTorque Fabrication Brief');
    lines.push('');
    lines.push('Project: ' + solution.name);
    lines.push('Units: millimeters and grams. Target sweep clearance: ' + fmt(solution.clearanceMm, 2) + ' mm.');
    lines.push('');
    lines.push('## Mass Account');
    lines.push('');
    lines.push('- Total mass: ' + fmt(solution.totals.totalMassG, 3) + ' g');
    lines.push('- Fin mass: ' + fmt(solution.totals.finMassG, 3) + ' g across ' + solution.totals.finCount + ' fins');
    lines.push('- Rod mass: ' + fmt(solution.totals.rodMassG, 3) + ' g across ' + solution.totals.rodCount + ' rods');
    lines.push('- Maximum fulcrum torque residual: ' + solution.totals.maxTorqueResidualNewtonMm.toExponential(4) + ' N mm');
    lines.push('- Collision findings at target clearance: ' + solution.collisions.length);
    lines.push('');
    lines.push('## Rod Pivot Schedule');
    lines.push('');
    lines.push('| Rod | Length mm | Pivot from left mm | Rod mass g | Subtree mass g |');
    lines.push('| --- | ---: | ---: | ---: | ---: |');
    rods.forEach(function (rod) {
      lines.push('| ' + rod.label.replace(/\|/g, '-') + ' | ' + fmt(rod.lengthMm, 3) + ' | ' + fmt(rod.pivotMm, 4) + ' | ' + fmt(rod.rodMassG, 3) + ' | ' + fmt(rod.totalMassG, 3) + ' |');
    });
    lines.push('');
    lines.push('## Fin Cut List');
    lines.push('');
    lines.push('| Fin | Shape | Area mm2 | Mass g | Drop mm | Horizontal radius mm |');
    lines.push('| --- | --- | ---: | ---: | ---: | ---: |');
    fins.forEach(function (item) {
      lines.push('| ' + item.fin.label.replace(/\|/g, '-') + ' | ' + item.fin.shape + ' | ' + fmt(item.fin.areaMm2, 2) + ' | ' + fmt(item.fin.massG, 3) + ' | ' + fmt(item.dropLengthMm, 2) + ' | ' + fmt(item.fin.geometry.horizontalRadiusMm, 3) + ' |');
    });
    lines.push('');
    lines.push('## Fabrication Notes');
    lines.push('');
    lines.push('1. Print the SVG at 100 percent scale and verify the ruler with a metal scale before cutting.');
    lines.push('2. Drill each red fin hole and each red rod pivot mark. Deburr wire holes before assembly.');
    lines.push('3. Assemble from the lowest tier upward. Verify each rod rests level before adding the next tier.');
    lines.push('4. Pivot sensitivity values estimate angular displacement from a 1 mm drilling error or a 1 g fin mass error using the effective pendulum length of the suspended subtree.');
    lines.push('5. The sweep audit uses rotational envelopes around each suspension axis and checks vertical overlap intervals at the target clearance.');
    return lines.join('\n') + '\n';
  }

  function buildCascade() {
    const steel = 0.115;
    const sheet = 0.0022;
    const t5 = makeRod(132, steel,
      finAttachment(42, makeFin('disk', 1250, sheet, '#d92f27', 'red dot')),
      finAttachment(54, makeFin('teardrop', 980, sheet, '#111111', 'black drop')),
      { label: 'tier 5', hangDropMm: 46, thicknessMm: 2.4 }
    );
    const t4 = makeRod(168, steel,
      rodAttachment(50, t5),
      finAttachment(44, makeFin('crescent', 1580, sheet, '#f1c40f', 'yellow moon')),
      { label: 'tier 4', hangDropMm: 48, thicknessMm: 2.5 }
    );
    const t3 = makeRod(205, steel,
      finAttachment(52, makeFin('oval', 1780, sheet, '#2468c9', 'blue oval')),
      rodAttachment(50, t4),
      { label: 'tier 3', hangDropMm: 52, thicknessMm: 2.7 }
    );
    const t2 = makeRod(264, steel,
      rodAttachment(56, t3),
      finAttachment(46, makeFin('boomerang', 1980, sheet, '#111111', 'black wing')),
      { label: 'tier 2', hangDropMm: 56, thicknessMm: 2.9 }
    );
    const root = makeRod(315, steel,
      finAttachment(44, makeFin('teardrop', 2450, sheet, '#d92f27', 'large red')),
      rodAttachment(58, t2),
      { label: 'primary suspension', hangDropMm: 95, thicknessMm: 3.2 }
    );
    return {
      schemaVersion: 1,
      name: 'calder-primary-cascade',
      clearanceMm: DEFAULT_CLEARANCE_MM,
      root,
      notes: 'Classic asymmetric primary-color cascade.'
    };
  }

  function buildFibonacci() {
    const fib = [3, 5, 8, 13, 21, 34];
    const sheet = 0.0018;
    const colors = ['#cf3d32', '#f0c538', '#2459b8', '#1f1f1f', '#e67e22', '#f4f0df'];
    function terminalRod() {
      return makeRod(fib[0] * 12, 0.09,
        finAttachment(44, makeFin('polygon', 520 + fib[0] * 34, sheet, colors[0], 'fibonacci leaf 1', { sides: 5 })),
        finAttachment(94, makeFin('oval', 470 + fib[0] * 31, sheet, colors[1], 'fibonacci leaf 2')),
        { label: 'fibonacci tier 1', hangDropMm: 40, thicknessMm: 2 }
      );
    }
    function level(depth) {
      if (depth === 1) return terminalRod();
      const idx = depth - 1;
      const child = level(depth - 1);
      const finArea = 520 + fib[idx] * 34;
      const fin = makeFin(depth % 2 ? 'oval' : 'teardrop', finArea, sheet, colors[idx], 'fibonacci fin ' + depth);
      const childDrop = 46 + fib[idx] * 2.4;
      const finDrop = 54 + fib[idx] * 2.1;
      if (depth % 2 === 0) {
        return makeRod(fib[idx] * 12 + (depth === 2 ? 5 : 0), 0.09,
          rodAttachment(childDrop, child),
          finAttachment(finDrop, fin),
          { label: 'fibonacci tier ' + depth, hangDropMm: 42 + fib[idx], thicknessMm: 2.1 }
        );
      }
      return makeRod(fib[idx] * 12 + (depth === 2 ? 5 : 0), 0.09,
        finAttachment(finDrop, fin),
        rodAttachment(childDrop, child),
        { label: 'fibonacci tier ' + depth, hangDropMm: 42 + fib[idx], thicknessMm: 2.1 }
      );
    }
    return {
      schemaVersion: 1,
      name: 'fibonacci-golden-spiral',
      clearanceMm: DEFAULT_CLEARANCE_MM,
      root: level(6),
      notes: 'Six-level alternating binary tree using Fibonacci arm and fin proportions.'
    };
  }
  function buildHeavyBrass() {
    const brass = 1.65;
    const sheet = 0.0048;
    const lower = makeRod(150, brass,
      finAttachment(58, makeFin('disk', 1800, sheet, '#141414', 'black brass counterweight')),
      finAttachment(70, makeFin('crescent', 1220, sheet, '#b8860b', 'brass crescent')),
      { label: 'heavy lower brass', hangDropMm: 58, thicknessMm: 6 }
    );
    const root = makeRod(280, brass,
      finAttachment(62, makeFin('teardrop', 2350, sheet, '#8d1f1f', 'heavy red')),
      rodAttachment(65, lower),
      { label: 'heavy brass primary', hangDropMm: 100, thicknessMm: 7 }
    );
    return {
      schemaVersion: 1,
      name: 'heavy-brass-rod-shift',
      clearanceMm: DEFAULT_CLEARANCE_MM,
      root,
      notes: 'High linear density makes beam self-weight visibly shift the fulcrum.'
    };
  }

  function buildCollisionTrap() {
    const steel = 0.105;
    const sheet = 0.0021;
    const root = makeRod(50, steel,
      finAttachment(36, makeFin('disk', 2200, sheet, '#df3131', 'left collision disk')),
      finAttachment(38, makeFin('disk', 2200, sheet, '#285ec9', 'right collision disk')),
      { label: 'collision trap rod', hangDropMm: 82, thicknessMm: 2.8 }
    );
    return {
      schemaVersion: 1,
      name: 'collision-trap-demo',
      clearanceMm: 12,
      root,
      notes: 'Tight drops intentionally trigger a sibling rotational sweep collision.'
    };
  }

  function buildChandelier() {
    const steel = 0.14;
    const sheet = 0.003;
    function wing(name, color) {
      const low = makeRod(190, steel,
        finAttachment(68, makeFin('oval', 1850, sheet, color, name + ' low inner')),
        finAttachment(76, makeFin('oval', 1850, sheet, color, name + ' low outer')),
        { label: name + ' lower wing', hangDropMm: 72, thicknessMm: 3.4 }
      );
      return makeRod(285, steel,
        finAttachment(66, makeFin('crescent', 2250, sheet, '#f4f0df', name + ' alabaster')),
        rodAttachment(98, low),
        { label: name + ' upper wing', hangDropMm: 78, thicknessMm: 3.8 }
      );
    }
    const root = makeRod(455, steel,
      rodAttachment(82, wing('west', '#254f9c')),
      rodAttachment(82, wing('east', '#254f9c')),
      { label: 'atrium crown', hangDropMm: 125, thicknessMm: 4.2 }
    );
    return {
      schemaVersion: 1,
      name: 'symmetrical-chandelier',
      clearanceMm: 14,
      root,
      notes: 'Twin-wing balanced architectural atrium composition.'
    };
  }

  function buildFeatherweight() {
    const pianoWire = 0.018;
    const cardstock = 0.00072;
    const lower = makeRod(165, pianoWire,
      finAttachment(88, makeFin('teardrop', 1550, cardstock, '#f3efe1', 'paper tear')),
      finAttachment(94, makeFin('crescent', 1240, cardstock, '#e4ad32', 'paper moon')),
      { label: 'paper lower mobile', hangDropMm: 82, thicknessMm: 1.1 }
    );
    const root = makeRod(295, pianoWire,
      finAttachment(86, makeFin('boomerang', 1900, cardstock, '#c93e36', 'paper boomerang')),
      rodAttachment(88, lower),
      { label: 'paper primary mobile', hangDropMm: 118, thicknessMm: 1.2 }
    );
    return {
      schemaVersion: 1,
      name: 'featherweight-origami-paper',
      clearanceMm: 10,
      root,
      notes: 'Ultra-light cardstock on piano wire demonstrates high sensitivity.'
    };
  }

  const PRESET_BUILDERS = {
    'calder-primary-cascade': buildCascade,
    'fibonacci-golden-spiral': buildFibonacci,
    'heavy-brass-rod-shift': buildHeavyBrass,
    'collision-trap-demo': buildCollisionTrap,
    'symmetrical-chandelier': buildChandelier,
    'featherweight-origami-paper': buildFeatherweight
  };

  function presetNames() {
    return Object.keys(PRESET_BUILDERS);
  }

  function getPreset(name) {
    if (!PRESET_BUILDERS[name]) throw new Error('unknown preset ' + name);
    return PRESET_BUILDERS[name]();
  }

  return {
    SCHEMA_VERSION,
    G_N_PER_G,
    DEFAULT_CLEARANCE_MM,
    finGeometry,
    makeFin,
    makeRod,
    finAttachment,
    rodAttachment,
    validateMobile,
    normalizeMobile,
    solveMobile,
    autoClearance,
    exportSvgCutSheet,
    exportCsv,
    exportWorkspaceJson,
    importWorkspaceJson,
    exportMarkdownBrief,
    presetNames,
    getPreset
  };
});
