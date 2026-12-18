(function () {
  'use strict';

  const E = window.CalderMobileTorqueEngine;
  const $ = function (id) { return document.getElementById(id); };
  const presetSelect = $('presetSelect');
  const validationBanner = $('validationBanner');
  const metricsList = $('metricsList');
  const storageKey = 'caldermobiletorque.workspace.v1';

  const state = {
    baseMobile: null,
    mobile: null,
    solution: null,
    playing: true,
    angleDeg: 0,
    breezeDegPerSec: 18,
    lastFrame: 0,
    collisionIds: new Set()
  };

  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  function eachRod(rod, fn) {
    fn(rod);
    if (rod.left.type === 'rod') eachRod(rod.left.rod, fn);
    if (rod.right.type === 'rod') eachRod(rod.right.rod, fn);
  }

  function eachAttachment(rod, fn) {
    fn(rod.left);
    fn(rod.right);
    if (rod.left.type === 'rod') eachAttachment(rod.left.rod, fn);
    if (rod.right.type === 'rod') eachAttachment(rod.right.rod, fn);
  }

  function rodsOf(node, out) {
    out.push(node);
    if (node.left.type === 'rod') rodsOf(node.left.rod, out);
    if (node.right.type === 'rod') rodsOf(node.right.rod, out);
    return out;
  }

  function finsOf(node, out) {
    if (node.left.type === 'fin') out.push(node.left); else finsOf(node.left.rod, out);
    if (node.right.type === 'fin') out.push(node.right); else finsOf(node.right.rod, out);
    return out;
  }

  function transformedMobile() {
    const mobile = clone(state.baseMobile);
    const rodFactor = Number($('rodDensity').value);
    const sheetFactor = Number($('sheetDensity').value);
    const finMassFactor = Number($('finMass').value);
    const dropFactor = Number($('dropScale').value);
    eachRod(mobile.root, function (rod) {
      rod.densityGPerMm *= rodFactor;
    });
    eachAttachment(mobile.root, function (att) {
      att.dropLengthMm *= dropFactor;
      if (att.type === 'fin') {
        att.fin.arealDensityGPerMm2 *= sheetFactor;
        att.fin.areaMm2 *= finMassFactor;
      }
    });
    return mobile;
  }

  function format(value, digits) {
    return Number(value).toFixed(typeof digits === 'number' ? digits : 2);
  }

  function updateControlLabels() {
    $('rodDensityValue').textContent = Number($('rodDensity').value).toFixed(2) + 'x';
    $('sheetDensityValue').textContent = Number($('sheetDensity').value).toFixed(2) + 'x';
    $('finMassValue').textContent = Number($('finMass').value).toFixed(2) + 'x';
    $('dropScaleValue').textContent = Number($('dropScale').value).toFixed(2) + 'x';
    $('angleValue').textContent = Math.round(state.angleDeg) + ' deg';
    $('breezeValue').textContent = Math.round(state.breezeDegPerSec) + ' deg/s';
  }

  function solveAndRender(save) {
    try {
      state.mobile = transformedMobile();
      state.solution = E.solveMobile(state.mobile);
      state.collisionIds = new Set();
      for (const hit of state.solution.collisions) {
        state.collisionIds.add(hit.aId);
        state.collisionIds.add(hit.bId);
      }
      renderSummary();
      drawAll();
      if (save) saveWorkspace();
    } catch (err) {
      validationBanner.className = 'validation warn';
      validationBanner.textContent = 'Validation error: ' + err.message;
    }
  }

  function renderSummary() {
    const s = state.solution;
    const collisionCount = s.collisions.length;
    validationBanner.className = collisionCount ? 'validation warn' : 'validation ok';
    validationBanner.textContent = collisionCount
      ? collisionCount + ' rotational sweep clearance finding(s). Minimum clearance ' + format(s.collisions[0].dMinMm, 2) + ' mm between ' + s.collisions[0].aLabel + ' and ' + s.collisions[0].bLabel + '.'
      : 'Exact torque equilibrium verified. No rotational sweep clearance findings at ' + format(s.clearanceMm, 1) + ' mm target.';

    const rows = [
      ['Total mass', format(s.totals.totalMassG, 3) + ' g'],
      ['Fin mass', format(s.totals.finMassG, 3) + ' g'],
      ['Rod mass', format(s.totals.rodMassG, 3) + ' g'],
      ['Fulcrums', String(s.totals.fulcrumCount)],
      ['Max torque residual', s.totals.maxTorqueResidualNewtonMm.toExponential(2) + ' N mm'],
      ['Sweep findings', String(collisionCount)]
    ];
    metricsList.innerHTML = rows.map(function (row) {
      return '<dt>' + escapeHtml(row[0]) + '</dt><dd>' + escapeHtml(row[1]) + '</dd>';
    }).join('');

    const body = document.querySelector('#fulcrumTable tbody');
    body.innerHTML = rodsOf(s.root, []).map(function (rod) {
      return '<tr><td>' + escapeHtml(rod.label) + '</td><td>' + format(rod.lengthMm, 2) + '</td><td><strong>' + format(rod.pivotMm, 3) + '</strong></td><td>' + format(rod.rodMassG, 2) + '</td><td>' + rod.torqueResidualNewtonMm.toExponential(2) + '</td><td>' + format(rod.sensitivity.pivotShift1mmDeg, 3) + '</td><td>' + format(rod.sensitivity.oneGramFinDeg, 3) + '</td></tr>';
    }).join('');
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function setupCanvas(canvas) {
    const ratio = Math.max(1, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(320, Math.floor(rect.width * ratio));
    const height = Math.max(240, Math.floor(rect.height * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    return { ctx, width: rect.width, height: rect.height };
  }

  function darkMode() { return document.body.classList.contains('dark'); }

  function colors() {
    return darkMode()
      ? { ink: '#eef3f8', muted: '#9aa8b8', line: '#536176', red: '#ff5d6c', green: '#55c889', blue: '#72a7ff', paper: '#1a2330' }
      : { ink: '#17202a', muted: '#68717d', line: '#b9b1a4', red: '#c81f2d', green: '#167544', blue: '#2459b8', paper: '#fffdf8' };
  }

  function boundsFor(solution) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const obj of solution.objects) {
      minX = Math.min(minX, obj.centerXMm - obj.sweepRadiusMm);
      maxX = Math.max(maxX, obj.centerXMm + obj.sweepRadiusMm);
      minZ = Math.min(minZ, obj.zTopMm);
      maxZ = Math.max(maxZ, obj.zBottomMm);
    }
    minX = Math.min(minX, -30);
    maxX = Math.max(maxX, 30);
    minZ = Math.min(minZ, 0);
    maxZ = Math.max(maxZ, 100);
    return { minX, maxX, minZ, maxZ };
  }

  function drawElevation() {
    if (!state.solution) return;
    const canvas = $('elevationCanvas');
    const view = setupCanvas(canvas);
    const ctx = view.ctx;
    const c = colors();
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.fillStyle = c.paper;
    ctx.fillRect(0, 0, view.width, view.height);

    const b = boundsFor(state.solution);
    const pad = 42;
    const sx = (view.width - pad * 2) / Math.max(1, b.maxX - b.minX);
    const sz = (view.height - pad * 2) / Math.max(1, b.maxZ - b.minZ);
    const scale = Math.min(sx, sz);
    const x0 = view.width / 2;
    const y0 = pad - b.minZ * scale;
    const angle = state.angleDeg * Math.PI / 180;
    const projection = Math.cos(angle);

    function px(x) { return x0 + (x * projection - (b.minX + b.maxX) / 2 * projection) * scale; }
    function py(z) { return y0 + z * scale; }

    const primitives = [];
    function addRod(node, depth) {
      primitives.push({ kind: 'rod', node, depth, z: (node.xLeftMm + node.xRightMm) / 2 });
      if (node.left.type === 'rod') addRod(node.left.rod, depth + 1);
      if (node.right.type === 'rod') addRod(node.right.rod, depth + 1);
    }
    addRod(state.solution.root, 0);
    primitives.sort(function (a, b) { return Math.sin(angle + a.depth * 0.31) * a.z - Math.sin(angle + b.depth * 0.31) * b.z; });

    ctx.lineCap = 'round';
    ctx.strokeStyle = c.muted;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(px(0), 16);
    ctx.lineTo(px(0), py(state.solution.root.zPivotMm));
    ctx.stroke();

    for (const item of primitives) {
      drawRodPrimitive(ctx, item.node, item.depth, px, py, scale, projection, c);
    }

    ctx.fillStyle = c.muted;
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('Angle ' + Math.round(state.angleDeg) + ' deg - projected 2.5D elevation', 14, view.height - 14);
  }

  function drawRodPrimitive(ctx, node, depth, px, py, scale, projection, c) {
    const phase = depth * 0.37;
    const depthFade = 0.68 + 0.32 * Math.abs(Math.cos(state.angleDeg * Math.PI / 180 + phase));
    const x1 = px(node.xLeftMm);
    const x2 = px(node.xRightMm);
    const xp = px(node.xCenterMm);
    const y = py(node.zPivotMm);

    ctx.globalAlpha = depthFade;
    ctx.strokeStyle = c.ink;
    ctx.lineWidth = Math.max(1.2, node.thicknessMm * scale * 0.8);
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.stroke();

    ctx.strokeStyle = c.red;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(xp, y - 7);
    ctx.lineTo(xp, y + 7);
    ctx.stroke();
    ctx.fillStyle = c.red;
    ctx.beginPath();
    ctx.arc(xp, y, 2.4, 0, Math.PI * 2);
    ctx.fill();

    drawAttachmentPrimitive(ctx, node.left, x1, y, px, py, scale, projection, phase, c);
    drawAttachmentPrimitive(ctx, node.right, x2, y, px, py, scale, projection, phase, c);

    ctx.fillStyle = c.muted;
    ctx.font = '10px system-ui, sans-serif';
    const label = node.label + ' L ' + format(node.lengthMm, 0) + ' mm, pivot ' + format(node.pivotMm, 1) + ' mm';
    ctx.fillText(label, Math.min(x1, x2) + 3, y - 7);
    ctx.globalAlpha = 1;
  }

  function drawAttachmentPrimitive(ctx, att, endpointX, endpointY, px, py, scale, projection, phase, c) {
    const zEnd = att.zEndMm;
    ctx.strokeStyle = c.muted;
    ctx.lineWidth = 0.9;
    if (att.type === 'fin') {
      const holeY = py(att.zHoleMm);
      ctx.beginPath();
      ctx.moveTo(endpointX, py(zEnd));
      ctx.lineTo(endpointX, holeY);
      ctx.stroke();
      drawFinShape(ctx, att.fin, endpointX, holeY, scale, projection, phase, c);
    } else {
      const childY = py(att.rod.zPivotMm);
      ctx.beginPath();
      ctx.moveTo(endpointX, py(zEnd));
      ctx.lineTo(endpointX, childY);
      ctx.stroke();
    }
  }

  function drawFinShape(ctx, fin, centerX, holeY, scale, projection, phase, c) {
    const geom = fin.geometry;
    const local = Math.cos(state.angleDeg * Math.PI / 180 + phase) * 0.82 + 0.18;
    ctx.beginPath();
    geom.points.forEach(function (p, index) {
      const x = centerX + p.x * scale * local;
      const y = holeY - (p.y - geom.hole.y) * scale;
      if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = fin.color;
    ctx.globalAlpha *= 0.88;
    ctx.fill();
    ctx.strokeStyle = c.ink;
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(centerX, holeY, 1.7, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawSweep() {
    if (!state.solution) return;
    const canvas = $('sweepCanvas');
    const view = setupCanvas(canvas);
    const ctx = view.ctx;
    const c = colors();
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.fillStyle = c.paper;
    ctx.fillRect(0, 0, view.width, view.height);

    let radius = 40;
    for (const obj of state.solution.envelopes) radius = Math.max(radius, Math.abs(obj.centerXMm) + obj.sweepRadiusMm);
    const scale = (Math.min(view.width, view.height) / 2 - 30) / radius;
    const cx = view.width / 2;
    const cy = view.height / 2;

    ctx.strokeStyle = c.line;
    ctx.lineWidth = 1;
    for (let r = 50; r < radius; r += 50) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * scale, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const obj of state.solution.envelopes) {
      const hit = state.collisionIds.has(obj.id);
      ctx.strokeStyle = hit ? c.red : c.green;
      ctx.fillStyle = hit ? 'rgba(200,31,45,0.11)' : 'rgba(22,117,68,0.08)';
      ctx.lineWidth = hit ? 2.4 : 1.2;
      ctx.beginPath();
      ctx.arc(cx + obj.centerXMm * scale, cy, obj.sweepRadiusMm * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = hit ? c.red : c.ink;
      ctx.beginPath();
      ctx.arc(cx + obj.centerXMm * scale, cy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = c.red;
    ctx.lineWidth = 1.6;
    for (const hit of state.solution.collisions.slice(0, 16)) {
      const a = state.solution.envelopes.find(function (o) { return o.id === hit.aId; });
      const b = state.solution.envelopes.find(function (o) { return o.id === hit.bId; });
      if (!a || !b) continue;
      ctx.beginPath();
      ctx.moveTo(cx + a.centerXMm * scale, cy);
      ctx.lineTo(cx + b.centerXMm * scale, cy);
      ctx.stroke();
    }

    ctx.fillStyle = c.muted;
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('Subtree sweep envelopes: ' + state.solution.envelopes.length + ' branches, target ' + format(state.solution.clearanceMm, 1) + ' mm', 14, view.height - 14);
  }

  function drawSheet() {
    if (!state.solution) return;
    const canvas = $('sheetCanvas');
    const view = setupCanvas(canvas);
    const ctx = view.ctx;
    const c = colors();
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.fillStyle = c.paper;
    ctx.fillRect(0, 0, view.width, view.height);

    const fins = finsOf(state.solution.root, []);
    const rods = rodsOf(state.solution.root, []);
    const finStackHeight = fins.reduce(function (sum, item) { return sum + item.fin.geometry.heightMm + 34; }, 0);
    const sheetH = Math.max(1123, Math.ceil(140 + finStackHeight * 2 + rods.length * 18));
    const maxRodMm = rods.reduce(function (max, rod) { return Math.max(max, rod.lengthMm); }, 0);
    const sheetW = Math.max(794, Math.ceil(maxRodMm + 270));
    const scale = Math.min((view.width - 24) / sheetW, (view.height - 28) / sheetH);
    function sx(x) { return 12 + x * scale; }
    function sy(y) { return 16 + y * scale; }
    ctx.fillStyle = c.ink;
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText('1:1 mm cut-sheet packing preview', 14, 18);

    let x = 18;
    let y = 32;
    let rowH = 0;
    fins.forEach(function (item, index) {
      const geom = item.fin.geometry;
      if (x + geom.widthMm > sheetW - 18) {
        x = 18;
        y += rowH + 22;
        rowH = 0;
      }
      const dx = x - geom.minX;
      const dy = y + geom.maxY;
      ctx.beginPath();
      geom.points.forEach(function (p, i) {
        const xx = sx(dx + p.x);
        const yy = sy(dy - p.y);
        if (i === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
      });
      ctx.closePath();
      ctx.fillStyle = item.fin.color;
      ctx.globalAlpha = 0.78;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = c.ink;
      ctx.stroke();
      ctx.fillStyle = c.red;
      ctx.beginPath();
      ctx.arc(sx(dx + geom.hole.x), sy(dy - geom.hole.y), Math.max(2, 1.2 * scale), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = c.muted;
      ctx.font = '9px system-ui, sans-serif';
      ctx.fillText('F' + (index + 1) + ' ' + format(item.fin.massG, 1) + ' g', sx(x), sy(y + geom.heightMm + 8));
      x += geom.widthMm + 12;
      rowH = Math.max(rowH, geom.heightMm + 12);
    });

    let ry = y + rowH + 32;
    ctx.fillStyle = c.ink;
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillText('Pivot rulers', sx(18), sy(ry - 10));
    rods.forEach(function (rod) {
      if (ry > sheetH - 20) return;
      ctx.strokeStyle = c.ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx(28), sy(ry));
      ctx.lineTo(sx(28 + rod.lengthMm), sy(ry));
      ctx.stroke();
      ctx.strokeStyle = c.red;
      ctx.beginPath();
      ctx.moveTo(sx(28 + rod.pivotMm), sy(ry - 4));
      ctx.lineTo(sx(28 + rod.pivotMm), sy(ry + 4));
      ctx.stroke();
      ctx.fillStyle = c.muted;
      ctx.font = '9px system-ui, sans-serif';
      ctx.fillText(format(rod.pivotMm, 2) + ' mm', sx(32 + rod.lengthMm), sy(ry + 3));
      ry += 15;
    });
  }

  function drawAll() {
    drawElevation();
    drawSweep();
    drawSheet();
  }

  function animate(now) {
    if (!state.lastFrame) state.lastFrame = now;
    const dt = Math.min(0.08, (now - state.lastFrame) / 1000);
    state.lastFrame = now;
    if (state.playing) {
      const gust = 0.72 + 0.28 * Math.sin(now / 1900);
      state.angleDeg = (state.angleDeg + state.breezeDegPerSec * gust * dt) % 360;
      $('angleScrub').value = Math.round(state.angleDeg);
      updateControlLabels();
      drawAll();
    }
    requestAnimationFrame(animate);
  }

  function saveWorkspace() {
    try {
      localStorage.setItem(storageKey, E.exportWorkspaceJson(state.mobile || state.baseMobile));
    } catch (err) {
      console.warn('autosave unavailable', err);
    }
  }

  function loadWorkspace() {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) return E.importWorkspaceJson(saved);
    } catch (err) {
      console.warn('autosave ignored', err);
    }
    return null;
  }

  function download(kind) {
    const s = state.solution;
    const stamp = s.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    let text;
    let type;
    let ext;
    if (kind === 'svg') {
      text = E.exportSvgCutSheet(s);
      type = 'image/svg+xml';
      ext = 'svg';
    } else if (kind === 'csv') {
      text = E.exportCsv(s);
      type = 'text/csv';
      ext = 'csv';
    } else if (kind === 'json') {
      text = E.exportWorkspaceJson(state.mobile);
      type = 'application/json';
      ext = 'json';
    } else {
      text = E.exportMarkdownBrief(s);
      type = 'text/markdown';
      ext = 'md';
    }
    const blob = new Blob([text], { type: type + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = stamp + '.' + ext;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 500);
  }

  function selectPreset(name, keepScales) {
    state.baseMobile = E.getPreset(name);
    if (!keepScales) {
      for (const id of ['rodDensity', 'sheetDensity', 'finMass', 'dropScale']) $(id).value = '1';
    }
    solveAndRender(true);
  }

  function init() {
    for (const name of E.presetNames()) {
      const option = document.createElement('option');
      option.value = name;
      option.textContent = name;
      presetSelect.appendChild(option);
    }
    const saved = loadWorkspace();
    state.baseMobile = saved || E.getPreset('calder-primary-cascade');
    if (saved) {
      const names = E.presetNames();
      presetSelect.value = names.includes(saved.name) ? saved.name : 'calder-primary-cascade';
    } else {
      presetSelect.value = 'calder-primary-cascade';
    }

    presetSelect.addEventListener('change', function () { selectPreset(presetSelect.value, false); });
    for (const id of ['rodDensity', 'sheetDensity', 'finMass', 'dropScale']) {
      $(id).addEventListener('input', function () {
        updateControlLabels();
        solveAndRender(true);
      });
    }
    $('angleScrub').addEventListener('input', function () {
      state.angleDeg = Number($('angleScrub').value);
      updateControlLabels();
      drawAll();
    });
    $('breeze').addEventListener('input', function () {
      state.breezeDegPerSec = Number($('breeze').value);
      updateControlLabels();
    });
    $('playPause').addEventListener('click', function () {
      state.playing = !state.playing;
      $('playPause').textContent = state.playing ? 'Pause' : 'Play';
    });
    $('resetView').addEventListener('click', function () {
      state.angleDeg = 0;
      $('angleScrub').value = '0';
      updateControlLabels();
      drawAll();
    });
    $('themeToggle').addEventListener('click', function () {
      document.body.classList.toggle('dark');
      localStorage.setItem('caldermobiletorque.theme', document.body.classList.contains('dark') ? 'dark' : 'light');
      drawAll();
    });
    $('printButton').addEventListener('click', function () { window.print(); });
    $('autoClearance').addEventListener('click', function () {
      const result = E.autoClearance(state.mobile);
      if (result.resolved) {
        state.baseMobile = result.mobile;
        for (const id of ['rodDensity', 'sheetDensity', 'finMass', 'dropScale']) $(id).value = '1';
        updateControlLabels();
        state.mobile = result.mobile;
        state.solution = result.solution;
        state.collisionIds = new Set();
        renderSummary();
        if (result.adjustments.length) {
          validationBanner.textContent += ' Auto-Clearance applied: ' + result.adjustments.map(function (adj) {
            return adj.kind + ' +' + format(adj.addedMm, 2) + ' mm';
          }).join(', ') + '.';
        }
        drawAll();
        saveWorkspace();
      } else {
        validationBanner.className = 'validation warn';
        validationBanner.textContent = 'Auto-Clearance could not resolve every sweep finding within the iteration limit.';
      }
    });
    document.querySelectorAll('[data-download]').forEach(function (button) {
      button.addEventListener('click', function () { download(button.getAttribute('data-download')); });
    });
    $('importJson').addEventListener('change', function (event) {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          state.baseMobile = E.importWorkspaceJson(String(reader.result));
          solveAndRender(true);
        } catch (err) {
          validationBanner.className = 'validation warn';
          validationBanner.textContent = 'Import failed: ' + err.message;
        }
      };
      reader.readAsText(file);
    });
    window.addEventListener('resize', drawAll);

    if (localStorage.getItem('caldermobiletorque.theme') === 'dark') document.body.classList.add('dark');
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(function (err) { console.warn('service worker unavailable', err); });
    }

    updateControlLabels();
    solveAndRender(false);
    requestAnimationFrame(animate);
  }

  init();
})();
