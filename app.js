'use strict';

/* ------------------------------------------------------------------ */
/*  Shared helpers                                                     */
/* ------------------------------------------------------------------ */

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const curveDefs = [...CURVES].sort((a, b) => collator.compare(a.name, b.name));
const gamutDefs = [...GAMUTS].sort((a, b) => collator.compare(a.name, b.name));

// High-distinguishability colour order.  Colours are consumed in sequence
// when items are added to a selection (not fixed per item).
const COLOR_SEQUENCE = [
  '#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd',
  '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf',
  '#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f',
  '#edc949', '#af7aa1', '#ff9da7', '#9c755f', '#bab0ab',
  '#d37295', '#8cd17d', '#b6992d', '#499894', '#86bcb6',
  '#a0cbe8', '#ffbe7d', '#8f7aa8', '#d7b5a6', '#f1ce63',
  '#6b6ecf', '#bd9e39', '#a6761d', '#2c7a7b', '#d4a6c8',
  '#79706e'
];
const normalizeText = s => s.toLowerCase().replace(/[\s\-_.()]+/g, '');

// Read the same tokens as the UI so canvas colours follow the system theme.
function readChartTheme() {
  const styles = getComputedStyle(document.documentElement);
  const token = name => styles.getPropertyValue(`--${name}`).trim();
  return {
    grid: token('chart-grid'),
    axis: token('chart-axis'),
    tick: token('chart-tick'),
    title: token('text-muted'),
    titleSize: 13.2,
    locus: token('chart-locus'),
    whitepoint: token('chart-whitepoint'),
    fillOpacity: Number(token('chart-fill-opacity')),
    tooltip: {
      backgroundColor: token('tooltip-bg'),
      titleColor: token('tooltip-title'),
      bodyColor: token('tooltip-text')
    }
  };
}

const CHROME = readChartTheme();
const TOOLTIP_STYLE = {
  ...CHROME.tooltip,
  borderWidth: 0,
  cornerRadius: 6,
  padding: { x: 10, y: 8 },
  boxWidth: 12,
  boxHeight: 3,
  caretSize: 5,
  titleFont: { size: 11, weight: 600 },
  bodyFont: { size: 12 }
};
Chart.defaults.font.family = "'Josefin Sans', system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif";
Chart.defaults.font.size = 11;

function nextFreeColorSlot(colorMap) {
  const used = new Set(colorMap.values());
  let slot = 0;
  while (used.has(slot)) slot += 1;
  return slot;
}

function colorForSlot(slot) {
  return COLOR_SEQUENCE[slot % COLOR_SEQUENCE.length];
}

const state = {
  curveBase: '18',      // '18' | '100'
  curveRange: 'auto',   // 'lock' | 'auto'
  curveY: 'unit',       // 'unit' | '10bit'
  gamutSpace: '1931',   // '1931' | '1976'
  gamutRange: 'auto',   // 'lock' | 'auto'
  gamutColor: 'on'      // 'on' | 'off'
};

/* ------------------------------------------------------------------ */
/*  Curve chart                                                        */
/* ------------------------------------------------------------------ */

const CURVE_VIEW_MIN = -10;
const CURVE_VIEW_MAX = 10;
// Sampling is wider than the default view so that the x-axis can auto-fit
// curves whose useful range extends past 10 stops.
const CURVE_SAMPLE_MIN = -20;
const CURVE_SAMPLE_MAX = 20;
const CURVE_STOP_STEP = 0.125;
const curveStops = [];
for (let i = 0; i <= Math.round((CURVE_SAMPLE_MAX - CURVE_SAMPLE_MIN) / CURVE_STOP_STEP); i += 1) {
  curveStops.push(Number((CURVE_SAMPLE_MIN + i * CURVE_STOP_STEP).toFixed(3)));
}

function makeCurveData(def) {
  const ref = state.curveBase === '18' ? 0.18 : 1;
  const scale = state.curveY === '10bit' ? 1023 : 1;
  const data = new Array(curveStops.length);
  for (let i = 0; i < curveStops.length; i += 1) {
    const x = curveStops[i];
    let y = def.encode(ref * 2 ** x) * scale;
    if (!Number.isFinite(y)) y = null;
    data[i] = { x, y };
  }
  return data;
}

const defaultCurveName = 'Sony S-Log3';

// Color slots follow the number of items currently selected.  A slot is released
// when its item is unchecked, so the next addition takes it again.
const curveItemColor = new Map();
const defaultCurveIndex = curveDefs.findIndex(def => def.name === defaultCurveName);
if (defaultCurveIndex >= 0) curveItemColor.set(defaultCurveIndex, 0);

const curveDatasets = curveDefs.map((def, i) => {
  const slot = curveItemColor.get(i);
  const color = slot === undefined ? '#c8c8c8' : colorForSlot(slot);
  return {
    label: def.name,
    data: makeCurveData(def),
    borderColor: color,
    backgroundColor: color,
    borderWidth: 3,
    pointRadius: 0,
    pointHitRadius: 5,
    tension: 0,
    hidden: def.name !== defaultCurveName
  };
});

const curveChart = new Chart(document.getElementById('curve-chart'), {
  type: 'line',
  data: { datasets: curveDatasets },
  options: {
    animation: false,
    responsive: true,
    maintainAspectRatio: false,
    normalized: true,
    onResize: () => requestAnimationFrame(positionCurveLegend),
    parsing: false,
    interaction: { mode: 'nearest', intersect: false },
    elements: {
      line: { borderWidth: 3, tension: 0 },
      point: { radius: 0, hitRadius: 5 }
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        ...TOOLTIP_STYLE,
        callbacks: {
          title: items => `${Number(items[0].parsed.x).toFixed(2)} stop`,
          label: item => {
            const v = item.parsed.y;
            return `${item.dataset.label}: ${state.curveY === '10bit' ? Math.round(v) : v.toFixed(4)}`;
          }
        }
      }
    },
    scales: {
      x: {
        type: 'linear',
        min: CURVE_VIEW_MIN,
        max: CURVE_VIEW_MAX,
        title: { display: true, text: `Stops Relative to ${state.curveBase}% Reflectance`, color: CHROME.title, font: { size: CHROME.titleSize, weight: 500 } },
        grid: { color: CHROME.grid, drawTicks: false },
        border: { color: CHROME.axis },
        ticks: { color: CHROME.tick, autoSkip: false, callback: v => String(Number(Number(v).toFixed(2))) },
        afterBuildTicks(scale) {
          const ticks = [];
          for (let v = Math.ceil((scale.min - 1e-9) / 2) * 2; v <= scale.max + 1e-9; v += 2) {
            ticks.push({ value: v });
          }
          scale.ticks = ticks;
        }
      },
      y: {
        type: 'linear',
        min: 0,
        max: 1,
        title: { display: true, text: 'Code Value', color: CHROME.title, font: { size: CHROME.titleSize, weight: 500 } },
        grid: { color: CHROME.grid, drawTicks: false },
        border: { color: CHROME.axis },
        ticks: {
          color: CHROME.tick,
          autoSkip: false,
          callback: v => (state.curveY === '10bit' ? String(Math.round(v)) : String(Number(Number(v).toFixed(2))))
        },
        afterBuildTicks(scale) {
          const ticks = [];
          for (let i = 0; i <= 10; i += 1) ticks.push({ value: (scale.max - scale.min) * i / 10 + scale.min });
          scale.ticks = ticks;
        },
        afterFit: scale => { scale.width = 54; }
      }
    }
  }
});

function curveRangeForState() {
  if (state.curveRange === 'lock') return [CURVE_VIEW_MIN, CURVE_VIEW_MAX];
  let lo = Infinity;
  let hi = -Infinity;
  curveDatasets.forEach((ds, i) => {
    if (ds.hidden) return;
    const def = curveDefs[i];
    const ref = state.curveBase === '18' ? 0.18 : 1;
    for (const s of curveStops) {
      const v = def.encode(ref * 2 ** s);
      if (v >= 0 && v <= 1) {
        if (s < lo) lo = s;
        if (s > hi) hi = s;
      }
    }
  });
  if (!Number.isFinite(lo)) return [CURVE_VIEW_MIN, CURVE_VIEW_MAX];
  return [Math.max(CURVE_VIEW_MIN, Math.floor(lo / 2) * 2), Math.ceil(hi / 2) * 2];
}

function applyCurveView() {
  const [xmin, xmax] = curveRangeForState();
  curveChart.options.scales.x.min = xmin;
  curveChart.options.scales.x.max = xmax;
  curveChart.options.scales.x.title.text = `Stops Relative to ${state.curveBase}% Reflectance`;
  curveChart.options.scales.y.max = state.curveY === '10bit' ? 1023 : 1;
  curveChart.update('none');
}

const curveLegend = document.getElementById('curve-legend');
const gamutLegend = document.getElementById('gamut-legend');

function renderLegend(container, datasets) {
  container.replaceChildren();
  if (!datasets.length) {
    container.hidden = true;
    return;
  }
  for (const ds of datasets) {
    const item = document.createElement('div');
    item.className = 'legend-item';
    const swatch = document.createElement('span');
    swatch.className = 'legend-swatch';
    swatch.style.backgroundColor = ds.borderColor;
    const name = document.createElement('span');
    name.textContent = ds.label;
    item.append(swatch, name);
    container.append(item);
  }
  container.hidden = false;
}

function updateCurveLegend() {
  renderLegend(curveLegend, curveDatasets.filter(ds => !ds.hidden));
}

function updateGamutLegend() {
  renderLegend(gamutLegend, gamutDatasets.filter(ds => !ds._locus && !ds.hidden));
}

function applyCurveColors() {
  curveDatasets.forEach((ds, i) => {
    const slot = curveItemColor.get(i);
    const color = slot === undefined ? '#c8c8c8' : colorForSlot(slot);
    ds.borderColor = color;
    ds.backgroundColor = color;
    if (curveSwatches[i]) curveSwatches[i].style.backgroundColor = slot === undefined ? 'transparent' : color;
  });
  updateCurveLegend();
}

function positionCurveLegend() {
  const area = curveChart.chartArea;
  if (!area) return;
  const left = curveChart.canvas.offsetLeft + area.left + 8;
  const top = curveChart.canvas.offsetTop + area.top + 8;
  curveLegend.style.left = `${left}px`;
  curveLegend.style.top = `${top}px`;
}

function positionGamutLegend() {
  const area = gamutChart.chartArea;
  if (!area) return;
  const left = gamutChart.canvas.offsetLeft + area.right - gamutLegend.offsetWidth - 8;
  const top = gamutChart.canvas.offsetTop + area.top + 8;
  gamutLegend.style.left = `${left}px`;
  gamutLegend.style.top = `${top}px`;
}

window.addEventListener('resize', () => requestAnimationFrame(() => {
  positionCurveLegend();
  positionGamutLegend();
  applyGamutView();
}));
requestAnimationFrame(() => {
  positionCurveLegend();
  updateCurveLegend();
  updateGamutLegend();
  positionGamutLegend();
});

/* ------------------------------------------------------------------ */
/*  Curve list (search + checkboxes)                                   */
/* ------------------------------------------------------------------ */

const curveList = document.getElementById('curve-list');
const curveSearch = document.getElementById('curve-search');
const curveCheckboxes = [];
const curveSwatches = [];

curveDefs.forEach((def, i) => {
  const ds = curveDatasets[i];
  const label = document.createElement('label');
  label.className = 'list-item';
  label.dataset.name = def.name;

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = !ds.hidden;
  checkbox.setAttribute('aria-label', def.name);
  curveCheckboxes[i] = checkbox;

  const swatch = document.createElement('span');
  swatch.className = 'list-swatch';
  swatch.style.backgroundColor = 'transparent';
  curveSwatches[i] = swatch;

  const text = document.createElement('span');
  text.className = 'list-text';
  text.textContent = def.name;

  checkbox.addEventListener('change', () => {
    if (checkbox.checked) {
      if (!curveItemColor.has(i)) curveItemColor.set(i, nextFreeColorSlot(curveItemColor));
    } else {
      curveItemColor.delete(i);
    }
    curveDatasets[i].hidden = !checkbox.checked;
    curveChart.setDatasetVisibility(i, checkbox.checked);
    applyCurveColors();
    applyCurveView();
  });

  label.append(checkbox, swatch, text);
  curveList.append(label);
});

function filterCurveList() {
  const q = normalizeText(curveSearch.value);
  for (const item of curveList.children) {
    item.hidden = Boolean(q) && !normalizeText(item.dataset.name).includes(q);
  }
}

curveSearch.addEventListener('input', filterCurveList);

document.getElementById('curve-clear').addEventListener('click', () => {
  curveItemColor.clear();
  curveDatasets.forEach((ds, i) => {
    ds.hidden = true;
    curveChart.setDatasetVisibility(i, false);
    curveCheckboxes[i].checked = false;
  });
  curveSearch.value = '';
  filterCurveList();
  applyCurveColors();
  applyCurveView();
});

applyCurveColors();

/* ------------------------------------------------------------------ */
/*  CIE chromaticity diagram                                           */
/* ------------------------------------------------------------------ */

function xyToUv(x, y) {
  const d = -2 * x + 12 * y + 3;
  return [4 * x / d, 9 * y / d];
}

function uvToXy(u, v) {
  const d = 6 * u - 16 * v + 12;
  return [9 * u / d, 4 * v / d];
}

function locusPoints(space) {
  const pts = SPECTRAL_LOCUS.map(([, x, y]) => (space === '1976' ? xyToUv(x, y) : [x, y]));
  pts.push(pts[0].slice());
  return pts;
}

function gamutPolygon(gamut, space) {
  const pts = gamut.primaries.map(([x, y]) => (space === '1976' ? xyToUv(x, y) : [x, y]));
  pts.push(pts[0].slice());
  return pts;
}

function whitepointData(gamut, space) {
  const [x, y] = space === '1976' ? xyToUv(...gamut.white) : gamut.white;
  return [{ x, y }];
}

const GAMUT_DOMAINS = {
  '1931': { x: [0, 0.8], y: [0, 0.9] },
  '1976': { x: [0, 0.65], y: [0, 0.6] }
};

const defaultGamutName = 'Sony S-Gamut3';

const gamutItemColor = new Map();
const defaultGamutIndex = gamutDefs.findIndex(def => def.name === defaultGamutName);
if (defaultGamutIndex >= 0) gamutItemColor.set(defaultGamutIndex + 1, 0);

function locusDataset(space) {
  return {
    label: '',
    data: locusPoints(space).map(([x, y]) => ({ x, y })),
    borderColor: CHROME.locus,
    borderWidth: 1,
    pointRadius: 0,
    pointHitRadius: 0,
    tension: 0,
    _locus: true
  };
}

const gamutDatasets = [
  locusDataset(state.gamutSpace),
  ...gamutDefs.map((g, i) => {
    const slot = gamutItemColor.get(i + 1);
    const color = slot === undefined ? '#c8c8c8' : colorForSlot(slot);
    return {
      label: g.name,
      data: gamutPolygon(g, state.gamutSpace).map(([x, y]) => ({ x, y })),
      borderColor: color,
      backgroundColor: color,
      borderWidth: 3,
      pointRadius: 0,
      pointHitRadius: ({ dataIndex, dataset }) => dataIndex === dataset.data.length - 1 ? 0 : 4,
      tension: 0,
      hidden: g.name !== defaultGamutName,
      _gamut: true
    };
  })
];

const whitepointDatasets = gamutDefs.map((g, i) => {
  const slot = gamutItemColor.get(i + 1);
  const color = slot === undefined ? '#c8c8c8' : colorForSlot(slot);
  return {
    type: 'scatter',
    label: g.name,
    data: whitepointData(g, state.gamutSpace),
    borderColor: color,
    pointBackgroundColor: CHROME.whitepoint,
    pointBorderColor: color,
    pointBorderWidth: 2,
    pointRadius: 4,
    pointHoverRadius: 5,
    pointHitRadius: 6,
    showLine: false,
    hidden: g.name !== defaultGamutName,
    _whitepoint: true
  };
});

/* Painted CIE colour fill for the spectral locus.  The image covers the
   current axis domain and is clipped to the spectral locus by the plugin. */
const chromaCache = new Map();

function chromaImage(space, x0, x1, y0, y1) {
  const key = `${space}|${x0.toFixed(4)}|${x1.toFixed(4)}|${y0.toFixed(4)}|${y1.toFixed(4)}`;
  const hit = chromaCache.get(key);
  if (hit) return hit;

  const W = 320;
  const H = 320;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(W, H);
  const data = image.data;

  const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
  const srgb = v => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

  for (let py = 0; py < H; py += 1) {
    const cy = y1 - (py + 0.5) / H * (y1 - y0);
    for (let px = 0; px < W; px += 1) {
      const cx = x0 + (px + 0.5) / W * (x1 - x0);
      let x = cx;
      let y = cy;
      if (space === '1976') {
        [x, y] = uvToXy(cx, cy);
      }
      if (!(y > 0)) continue;
      const X = x / y;
      const Y = 1;
      const Z = (1 - x - y) / y;
      let r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
      let g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
      let b = 0.0557 * X - 0.2040 * Y + 1.0570 * Z;
      const m = Math.max(r, g, b);
      if (m <= 0) continue;
      if (m > 1) { r /= m; g /= m; b /= m; }
      r = clamp01(r); g = clamp01(g); b = clamp01(b);
      const o = (py * W + px) * 4;
      data[o] = Math.round(srgb(r) * 255);
      data[o + 1] = Math.round(srgb(g) * 255);
      data[o + 2] = Math.round(srgb(b) * 255);
      data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  chromaCache.set(key, canvas);
  return canvas;
}

const chromaFillPlugin = {
  id: 'chromaFill',
  beforeDatasetsDraw(chart) {
    if (state.gamutColor !== 'on') return;
    const area = chart.chartArea;
    if (!area) return;
    const sx = chart.scales.x;
    const sy = chart.scales.y;
    const image = chromaImage(state.gamutSpace, sx.min, sx.max, sy.min, sy.max);
    const ctx = chart.ctx;
    ctx.save();
    ctx.beginPath();
    locusPoints(state.gamutSpace).forEach(([x, y], i) => {
      const px = sx.getPixelForValue(x);
      const py = sy.getPixelForValue(y);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.clip();
    ctx.globalAlpha = CHROME.fillOpacity;
    ctx.drawImage(image, area.left, area.top, area.width, area.height);
    ctx.restore();
  }
};

function gamutTickBuilder(scale) {
  const step = 0.2;
  const ticks = [];
  for (let v = Math.ceil((scale.min - 1e-9) / step) * step; v <= scale.max + 1e-9; v += step) {
    ticks.push({ value: Number(v.toFixed(6)) });
  }
  scale.ticks = ticks;
}

// Draw gamut outlines as closed canvas paths so all three primaries share the same join.
const closedGamutPathsPlugin = {
  id: 'closedGamutPaths',
  beforeDatasetDraw(chart, args) {
    const dataset = chart.data.datasets[args.index];
    if (!dataset || !dataset._gamut) return;

    const area = chart.chartArea;
    const x = chart.scales.x;
    const y = chart.scales.y;
    const points = dataset.data.slice(0, -1);
    const style = args.meta.dataset.options;
    if (!area || points.length < 3 || !style.borderWidth) return false;

    const ctx = chart.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(area.left, area.top, area.width, area.height);
    ctx.clip();
    ctx.beginPath();
    points.forEach((point, index) => {
      const px = x.getPixelForValue(point.x);
      const py = y.getPixelForValue(point.y);
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.strokeStyle = style.borderColor;
    ctx.lineWidth = style.borderWidth;
    ctx.lineCap = style.borderCapStyle;
    ctx.lineJoin = style.borderJoinStyle;
    ctx.setLineDash(style.borderDash);
    ctx.lineDashOffset = style.borderDashOffset;
    ctx.stroke();
    ctx.restore();
    return false;
  }
};

const gamutChart = new Chart(document.getElementById('gamut-chart'), {
  type: 'line',
  data: { datasets: [...gamutDatasets, ...whitepointDatasets] },
  options: {
    animation: false,
    responsive: true,
    maintainAspectRatio: false,
    parsing: false,
    onResize: () => requestAnimationFrame(() => { positionGamutLegend(); applyGamutView(); }),
    interaction: { mode: 'nearest', intersect: true },
    elements: {
      line: { borderWidth: 3, tension: 0 },
      point: { radius: 0, hitRadius: 4 }
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        ...TOOLTIP_STYLE,
        callbacks: {
          title: items => items[0].dataset._whitepoint
            ? 'White'
            : ['Red', 'Green', 'Blue'][items[0].dataIndex % 3],
          label: item => `${item.dataset.label}  (${Number(item.parsed.x).toFixed(4)}, ${Number(item.parsed.y).toFixed(4)})`
        }
      }
    },
    scales: {
      x: {
        type: 'linear',
        min: GAMUT_DOMAINS['1931'].x[0],
        max: GAMUT_DOMAINS['1931'].x[1],
        title: { display: true, text: 'x', color: CHROME.title, font: { size: CHROME.titleSize, weight: 500 } },
        grid: { color: CHROME.grid, drawTicks: false },
        border: { color: CHROME.axis },
        ticks: { color: CHROME.tick, autoSkip: false, stepSize: 0.2, callback: v => String(Number(Number(v).toFixed(3))) },
        afterBuildTicks: gamutTickBuilder
      },
      y: {
        type: 'linear',
        min: GAMUT_DOMAINS['1931'].y[0],
        max: GAMUT_DOMAINS['1931'].y[1],
        title: { display: true, text: 'y', color: CHROME.title, font: { size: CHROME.titleSize, weight: 500 } },
        grid: { color: CHROME.grid, drawTicks: false },
        border: { color: CHROME.axis },
        ticks: { color: CHROME.tick, autoSkip: false, stepSize: 0.2, callback: v => String(Number(Number(v).toFixed(3))) },
        afterBuildTicks: gamutTickBuilder,
        afterFit: scale => { scale.width = 54; }
      }
    }
  },
  plugins: [chromaFillPlugin, closedGamutPathsPlugin]
});

function gamutRangeForState() {
  const d = GAMUT_DOMAINS[state.gamutSpace];
  if (state.gamutRange === 'lock') return d;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  gamutDatasets.forEach(ds => {
    if (ds._locus || ds.hidden) return;
    for (const p of ds.data) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  });
  whitepointDatasets.forEach(ds => {
    if (ds.hidden) return;
    for (const p of ds.data) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  });
  if (!Number.isFinite(minX)) return d;
  const padX = Math.max((maxX - minX) * 0.12, 0.02);
  const padY = Math.max((maxY - minY) * 0.12, 0.02);
  const floor = v => Math.floor(v * 100) / 100;
  const ceil = v => Math.ceil(v * 100) / 100;
  return {
    x: [floor(Math.min(0, minX - padX)), ceil(maxX + padX)],
    y: [floor(Math.min(0, minY - padY)), ceil(maxY + padY)]
  };
}

function setGamutRange(r) {
  gamutChart.options.scales.x.min = r.x[0];
  gamutChart.options.scales.x.max = r.x[1];
  gamutChart.options.scales.y.min = r.y[0];
  gamutChart.options.scales.y.max = r.y[1];
}

// Expand the shorter axis (about the same centre) until x and y have the same
// number of data units per pixel, so the CIE diagram is never stretched.
function equalizeGamutRange(r, area) {
  if (!area || !area.width || !area.height) return r;
  const ratio = area.width / area.height;
  let [x0, x1] = r.x;
  let [y0, y1] = r.y;
  const xspan = x1 - x0;
  const yspan = y1 - y0;
  if (xspan / yspan < ratio) {
    const span = yspan * ratio;
    const c = (x0 + x1) / 2;
    x0 = c - span / 2;
    x1 = c + span / 2;
  } else {
    const span = xspan / ratio;
    const c = (y0 + y1) / 2;
    y0 = c - span / 2;
    y1 = c + span / 2;
  }
  return { x: [x0, x1], y: [y0, y1] };
}

function applyGamutView() {
  const is1976 = state.gamutSpace === '1976';
  gamutChart.options.scales.x.title.text = is1976 ? "u'" : 'x';
  gamutChart.options.scales.y.title.text = is1976 ? "v'" : 'y';
  let r = gamutRangeForState();
  for (let i = 0; i < 20; i += 1) {
    setGamutRange(r);
    gamutChart.update('none');
    const area = gamutChart.chartArea;
    const err = Math.abs(area.width / (r.x[1] - r.x[0]) - area.height / (r.y[1] - r.y[0]));
    if (err < 1e-6) break;
    r = equalizeGamutRange(r, area);
  }
  setGamutRange(r);
  gamutChart.update('none');
}

function refreshGamutCoords() {
  gamutDatasets[0].data = locusPoints(state.gamutSpace).map(([x, y]) => ({ x, y }));
  gamutDefs.forEach((g, i) => {
    gamutDatasets[i + 1].data = gamutPolygon(g, state.gamutSpace).map(([x, y]) => ({ x, y }));
    whitepointDatasets[i].data = whitepointData(g, state.gamutSpace);
  });
}

/* ------------------------------------------------------------------ */
/*  Gamut list                                                         */
/* ------------------------------------------------------------------ */

const gamutList = document.getElementById('gamut-list');
const gamutSearch = document.getElementById('gamut-search');
const gamutCheckboxes = [];
const gamutSwatches = [];

gamutDefs.forEach((g, i) => {
  const ds = gamutDatasets[i + 1];
  const label = document.createElement('label');
  label.className = 'list-item';
  label.dataset.name = g.name;

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = !ds.hidden;
  checkbox.setAttribute('aria-label', g.name);
  gamutCheckboxes[i] = checkbox;

  const swatch = document.createElement('span');
  swatch.className = 'list-swatch';
  swatch.style.backgroundColor = 'transparent';
  gamutSwatches[i] = swatch;

  const text = document.createElement('span');
  text.className = 'list-text';
  text.textContent = g.name;

  checkbox.addEventListener('change', () => {
    if (checkbox.checked) {
      if (!gamutItemColor.has(i + 1)) gamutItemColor.set(i + 1, nextFreeColorSlot(gamutItemColor));
    } else {
      gamutItemColor.delete(i + 1);
    }
    gamutDatasets[i + 1].hidden = !checkbox.checked;
    gamutChart.setDatasetVisibility(i + 1, checkbox.checked);
    whitepointDatasets[i].hidden = !checkbox.checked;
    gamutChart.setDatasetVisibility(gamutDatasets.length + i, checkbox.checked);
    applyGamutColors();
    applyGamutView();
  });

  label.append(checkbox, swatch, text);
  gamutList.append(label);
});

function filterGamutList() {
  const q = normalizeText(gamutSearch.value);
  for (const item of gamutList.children) {
    item.hidden = Boolean(q) && !normalizeText(item.dataset.name).includes(q);
  }
}

gamutSearch.addEventListener('input', filterGamutList);

document.getElementById('gamut-clear').addEventListener('click', () => {
  gamutItemColor.clear();
  gamutDatasets.forEach((ds, i) => {
    if (ds._locus) return;
    ds.hidden = true;
    gamutChart.setDatasetVisibility(i, false);
    gamutCheckboxes[i - 1].checked = false;
  });
  whitepointDatasets.forEach((ds, i) => {
    ds.hidden = true;
    gamutChart.setDatasetVisibility(gamutDatasets.length + i, false);
  });
  gamutSearch.value = '';
  filterGamutList();
  applyGamutColors();
  applyGamutView();
});

function applyGamutColors() {
  gamutDefs.forEach((g, i) => {
    const slot = gamutItemColor.get(i + 1);
    const color = slot === undefined ? '#c8c8c8' : colorForSlot(slot);
    gamutDatasets[i + 1].borderColor = color;
    gamutDatasets[i + 1].backgroundColor = color;
    whitepointDatasets[i].borderColor = color;
    whitepointDatasets[i].pointBorderColor = color;
    if (gamutSwatches[i]) gamutSwatches[i].style.backgroundColor = slot === undefined ? 'transparent' : color;
  });
  updateGamutLegend();
  positionGamutLegend();
}

applyGamutColors();
applyGamutView();
applyCurveView();

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  Object.assign(CHROME, readChartTheme());
  gamutDatasets[0].borderColor = CHROME.locus;
  whitepointDatasets.forEach(ds => { ds.pointBackgroundColor = CHROME.whitepoint; });
  for (const chart of [curveChart, gamutChart]) {
    for (const axis of Object.values(chart.options.scales)) {
      axis.grid.color = CHROME.grid;
      axis.border.color = CHROME.axis;
      axis.ticks.color = CHROME.tick;
      axis.title.color = CHROME.title;
    }
    Object.assign(chart.options.plugins.tooltip, CHROME.tooltip);
    chart.update('none');
  }
  positionCurveLegend();
  positionGamutLegend();
});

// Canvas text does not reflow when the webfont finishes loading, so redraw once it is ready.
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => {
    curveChart.update('none');
    gamutChart.update('none');
  });
}

/* ------------------------------------------------------------------ */
/*  Segmented controls                                                 */
/* ------------------------------------------------------------------ */

function bindControl(controlName, stateKey, apply) {
  const el = document.querySelector(`[data-control="${controlName}"]`);
  if (!el) return;
  el.addEventListener('click', event => {
    const btn = event.target.closest('button');
    if (!btn || !el.contains(btn)) return;
    const value = btn.dataset.value;
    if (state[stateKey] === value) return;
    state[stateKey] = value;
    for (const b of el.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', String(b === btn));
    }
    apply();
  });
}

bindControl('curve-x-range', 'curveRange', () => applyCurveView());
bindControl('curve-x-base', 'curveBase', () => {
  curveDefs.forEach((def, i) => { curveDatasets[i].data = makeCurveData(def); });
  applyCurveView();
});
bindControl('curve-y-unit', 'curveY', () => {
  curveDefs.forEach((def, i) => { curveDatasets[i].data = makeCurveData(def); });
  applyCurveView();
});
bindControl('gamut-space', 'gamutSpace', () => { refreshGamutCoords(); applyGamutView(); });
bindControl('gamut-range', 'gamutRange', () => applyGamutView());
bindControl('gamut-color', 'gamutColor', () => gamutChart.update('none'));

