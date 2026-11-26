/* hoonu. Maldives sea surface temperature monitor.
   Data come as plain <script> files in data/ so the site also works when
   index.html is opened straight from disk. */
(function () {
'use strict';

const H = window.HOONU || (window.HOONU = {});
const META = H.meta, WARN = H.warnings;
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
                set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

/* ------------------------------------------------------------ colours ---- */
const LVL = [['No stress', '#c6e8f2', '#0c3340'], ['Bleaching Watch', '#fff06a', '#3a3100'],
  ['Bleaching Warning', '#f8b133', '#3a2200'], ['Alert Level 1', '#e8302a', '#fff'],
  ['Alert Level 2', '#a41a22', '#fff'], ['Alert Level 3', '#6b1020', '#fff'],
  ['Alert Level 4', '#4a0d3c', '#fff'], ['Alert Level 5', '#2b0633', '#fff']];
const MHW = [['No heatwave', '#9fc6cf', '#0c3340'], ['Moderate', '#ffd166', '#3a2a00'], ['Strong', '#f58b2b', '#2d1300'],
  ['Severe', '#c4291c', '#fff'], ['Extreme', '#5e0a0a', '#fff']];
const SEV = [ // public severity, used for ribbons and cards
  { name: 'No warning', bg: '#ddf5ee', ink: '#0d4136', chip: '#1aa37a', w1: '#17594c', w2: '#0f3c36' },
  { name: 'Watch', bg: '#fff6cc', ink: '#4d3b00', chip: '#f2c200', w1: '#6d5a12', w2: '#3f3510' },
  { name: 'Warning', bg: '#ffe6cc', ink: '#5a2c00', chip: '#f08a1c', w1: '#8a4a12', w2: '#4f2b0e' },
  { name: 'Alert', bg: '#ffd9d6', ink: '#5e0b07', chip: '#d93025', w1: '#8d1d1a', w2: '#4f1010' },
  { name: 'Severe alert', bg: '#f1d5f0', ink: '#3d0b3a', chip: '#7b1d6f', w1: '#5a1650', w2: '#2f0b2b' }];
// bleaching levels drive the scale; a marine heatwave alone raises it to Watch (moderate/strong) or Warning (severe/extreme)
const sevOf = (lvl, mhw) => Math.max(lvl >= 4 ? 4 : lvl >= 3 ? 3 : (lvl | 0), mhw >= 3 ? 2 : mhw >= 1 ? 1 : 0);

const RAMPS = {
  sst: { min: 26, max: 32, stops: ['#0b1f4d', '#1d4f8c', '#2780b8', '#33aec4', '#6fcfb1', '#cfe68b', '#fcd35d', '#f69b3d', '#e2552b', '#b21f2b', '#6b0c24'] },
  anom: { min: -2, max: 2, stops: ['#08306b', '#2166ac', '#6aa8d6', '#c4e0f0', '#f7f7f2', '#fdd3b5', '#f28a60', '#cf3a2b', '#7d0a1d'] },
  hs: { min: 0, max: 3, stops: ['#f4f9fb', '#fff3a8', '#fdc65a', '#f5843a', '#df3d2b', '#991629', '#4d0920'] },
  dhw: { min: 0, max: 16, stops: ['#eaf6fb', '#fff176', '#fbb33b', '#ee4a2b', '#b5182a', '#6c0f3a', '#2c0638'] },
  trend: { min: 0, max: 0.4, stops: ['#f6f3ea', '#fde0a8', '#f9b16a', '#ee7b45', '#d3462e', '#a11c2b', '#5e0b22'] },
};
function hex(c) { const n = parseInt(c.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
const LUT = {};
for (const k in RAMPS) {
  const st = RAMPS[k].stops.map(hex), lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255 * (st.length - 1), a = Math.min(st.length - 2, Math.floor(t)), f = t - a;
    for (let c = 0; c < 3; c++) lut[i * 3 + c] = st[a][c] + (st[a + 1][c] - st[a][c]) * f;
  }
  LUT[k] = lut;
}
const rampCss = k => `linear-gradient(90deg,${RAMPS[k].stops.join(',')})`;
function rampRgb(k, v) {
  const r = RAMPS[k], i = Math.max(0, Math.min(255, Math.round((v - r.min) / (r.max - r.min) * 255)));
  return `rgb(${LUT[k][i * 3]},${LUT[k][i * 3 + 1]},${LUT[k][i * 3 + 2]})`;
}

/* ------------------------------------------------------------ layers ---- */
const LIVE_LAYERS = [
  { id: 'sst', name: 'Temperature', title: 'Sea surface temperature', ramp: 'sst', u: 'T', sw: '#f69b3d' },
  { id: 'anom', name: 'Anomaly', title: 'Difference from normal', ramp: 'anom', u: 'D', sw: '#cf3a2b', note: 'Compared with the 1991–2020 average for this day of the year.' },
  { id: 'hs', name: 'Coral HotSpot', title: 'Above warmest-month average', ramp: 'hs', u: 'D', sw: '#fdc65a', note: 'NOAA Coral Reef Watch HotSpot: how far the water is above its usual warmest-month temperature. Bleaching stress builds from +1 °C.' },
  { id: 'dhw', name: 'Heat stress', title: 'Degree Heating Weeks', ramp: 'dhw', u: 'W', sw: '#ee4a2b', note: 'Heat stress accumulated over 12 weeks. Bleaching likely from 4 °C-weeks, severe from 8.' },
  { id: 'lvl', name: 'Bleaching alert', title: 'Coral bleaching alert (7-day max)', cat: LVL, sw: '#e8302a', note: 'NOAA Coral Reef Watch heat-stress levels, from HotSpot and DHW.' },
  { id: 'mhw', name: 'Marine heatwave', title: 'Marine heatwave category', cat: MHW, sw: '#c4291c', note: 'Hobday et al. (2016): five or more days above the 1991–2020 90th percentile.' },
];
const ARCH_LAYERS = [
  { id: 'msst', name: 'Monthly mean', title: 'Monthly mean temperature', ramp: 'sst', u: 'T', sw: '#f69b3d' },
  { id: 'manom', name: 'Monthly anomaly', title: 'Month compared with 1991–2020', ramp: 'anom', u: 'D', sw: '#cf3a2b' },
  { id: 'adhw', name: 'Peak heat stress', title: 'Highest DHW reached that year', ramp: 'dhw', u: 'W', sw: '#ee4a2b', note: 'Computed from the 0.25° archive with the NOAA method. 4 °C-weeks: bleaching likely; 8: severe.' },
  { id: 'trend', name: 'Warming trend', title: 'Warming trend since 1985', ramp: 'trend', u: 'R', sw: '#d3462e', note: 'Linear trend of annual mean temperature, complete years only.' },
];

/* ------------------------------------------------------------ state ----- */
const state = {
  mode: 'live', layer: 'sst', alayer: 'msst', ti: 0, mi: 0, units: 'C', tab: 'point',
  point: null, basemap: 'satellite', badges: true, labels: true, smooth: true, alpha: 0.8, playing: false,
};
let OBS = null, FC = null, HIST = null;
let gObs, gFc, gHist, frames = [], nObs = 0;
const cache = new Map();

/* ------------------------------------------------------------ helpers --- */
function loadScript(name) {
  return new Promise(res => {
    if (H[name]) return res(H[name]);
    const s = document.createElement('script');
    s.src = `data/${name}.js`;
    s.onload = () => res(H[name] || null);
    s.onerror = () => res(null);
    document.head.append(s);
  });
}
function b64(s) { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
function decode(s, kind) {
  const q = b64(s), [off, sc] = META.enc[kind], out = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) out[i] = q[i] === 255 ? NaN : off + q[i] * sc;
  return out;
}
function decode16(s) {
  const q = b64(s), v = new DataView(q.buffer), out = new Float32Array(q.length / 2);
  for (let i = 0; i < out.length; i++) { const x = v.getUint16(i * 2, true); out[i] = x === 65535 ? NaN : x; }
  return out;
}
const KIND = { sst: 'sst', anom: 'anom', hs: 'hs', dhw: 'dhw', lvl: 'lvl', mhw: 'mhw' };
function layerArr(src, id, k) {
  const key = src + id + k;
  if (!cache.has(key)) { const d = src === 'obs' ? OBS : FC; cache.set(key, decode(d.layers[id][k], KIND[id])); }
  return cache.get(key);
}
function Grid(g) {
  this.lon0 = g.lon0; this.lat0 = g.lat0; this.dx = g.d; this.dy = g.dlat || g.d; this.nx = g.nx; this.ny = g.ny;
}
Grid.prototype.idx = function (lat, lon) {
  const j = Math.round((lon - this.lon0) / this.dx), i = Math.round((this.lat0 - lat) / this.dy);
  return i < 0 || j < 0 || i >= this.ny || j >= this.nx ? -1 : i * this.nx + j;
};
Grid.prototype.idxValid = function (arr, lat, lon, r = 3) { // nearest cell with data
  const j0 = Math.round((lon - this.lon0) / this.dx), i0 = Math.round((this.lat0 - lat) / this.dy);
  if (i0 < -r || j0 < -r || i0 >= this.ny + r || j0 >= this.nx + r) return -1;
  for (let rr = 0; rr <= r; rr++) {
    let best = -1, bd = 1e9;
    for (let i = i0 - rr; i <= i0 + rr; i++) for (let j = j0 - rr; j <= j0 + rr; j++) {
      if (i < 0 || j < 0 || i >= this.ny || j >= this.nx) continue;
      const k = i * this.nx + j; if (!isFinite(arr[k])) continue;
      const d = (i - i0) ** 2 + (j - j0) ** 2; if (d < bd) { bd = d; best = k; }
    }
    if (best >= 0) return best;
  }
  return -1;
};
Grid.prototype.center = function (k) { return [this.lat0 - Math.floor(k / this.nx) * this.dy, this.lon0 + (k % this.nx) * this.dx]; };
Grid.prototype.bounds = function () {
  return [[this.lat0 - (this.ny - 0.5) * this.dy, this.lon0 - this.dx / 2], [this.lat0 + this.dy / 2, this.lon0 + (this.nx - 0.5) * this.dx]];
};

const DAY = 864e5;
const pd = s => new Date(s + 'T00:00:00Z');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fDay = s => { const d = pd(s); return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
const fDate = s => { const d = pd(s); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const fShort = s => { const d = pd(s); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
function doy366(s) {
  const d = pd(s), y = d.getUTCFullYear(), n = Math.round((d - Date.UTC(y, 0, 1)) / DAY) + 1;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return !leap && n >= 60 ? n + 1 : n;
}
const U = {
  t: c => state.units === 'F' ? c * 9 / 5 + 32 : c,
  d: c => state.units === 'F' ? c * 1.8 : c,
  get s() { return state.units === 'F' ? '°F' : '°C'; },
};
const ok = v => v != null && isFinite(v);
const fT = (c, dp = 1) => ok(c) ? U.t(c).toFixed(dp) : '–';
const fD = (c, dp = 1) => ok(c) ? (U.d(c) > 0.049 ? '+' : U.d(c) < -0.049 ? '−' : '±') + Math.abs(U.d(c)).toFixed(dp) : '–';
function fVal(layer, v) {
  if (!ok(v)) return 'no data';
  if (layer.cat) return layer.cat[Math.round(v)] ? layer.cat[Math.round(v)][0] : '–';
  if (layer.u === 'T') return fT(v) + ' ' + U.s;
  if (layer.u === 'D') return fD(v) + ' ' + U.s;
  if (layer.u === 'W') return v.toFixed(1) + ' °C-weeks';
  if (layer.u === 'R') return fD(v, 2) + ' ' + U.s + '/decade';
  return v.toFixed(1);
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function chip(cat, i, solid = true) {
  const c = cat[i] || cat[0];
  return solid ? `<span class="chip solid" style="--cb:${c[1]};--ci:${c[2]}">${esc(c[0])}</span>`
               : `<span class="chip"><i style="background:${c[1]}"></i>${esc(c[0])}</span>`;
}
function fmtLatLon(lat, lon) { return `${Math.abs(lat).toFixed(3)}°${lat >= 0 ? 'N' : 'S'} ${lon.toFixed(3)}°E`; }
function placeName(lat, lon) {
  let inside = null, id = 1e9;
  for (const a of META.atolls) {
    const [s, n, w, e] = a.box; if (lat < s || lat > n || lon < w || lon > e) continue;
    const d = Math.hypot(lat - (s + n) / 2, lon - (w + e) / 2); if (d < id) { id = d; inside = a; }
  }
  if (inside) return { name: `${inside.name} waters`, atoll: inside };
  let best = null, bd = 1e9;
  for (const a of META.atolls) {
    const [s, n, w, e] = a.box, cl = (s + n) / 2, co = (w + e) / 2;
    const dy = (lat - cl) * 111, dx = (lon - co) * 111 * Math.cos(lat * Math.PI / 180), d = Math.hypot(dx, dy);
    if (d < bd) { bd = d; best = { a, dx, dy }; }
  }
  const dir = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((Math.atan2(best.dx, best.dy) * 180 / Math.PI + 360) % 360) / 45) % 8];
  return { name: `Open ocean, ${Math.round(bd)} km ${dir} of ${best.a.name}`, atoll: null };
}
function save(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
const csvBlob = rows => new Blob([rows.map(r => r.join(',')).join('\n') + '\n'], { type: 'text/csv' });

/* ------------------------------------------------------------ map ------- */
let map, overlay, pickMarker, badgeLayer, labelLayer;
const BASEMAPS = {
  satellite: () => L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 17, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' }),
  light: () => L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', { maxZoom: 18, subdomains: 'abcd', attribution: '© OpenStreetMap contributors © CARTO' }),
  dark: () => L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', { maxZoom: 18, subdomains: 'abcd', attribution: '© OpenStreetMap contributors © CARTO' }),
};
let baseLayer;
const MV = [[-0.85, 72.45], [7.2, 73.95]];

function initMap() {
  map = L.map('map', { zoomControl: false, zoomSnap: 0.25, zoomDelta: 0.5, minZoom: 5, maxZoom: 13,
    maxBounds: [[-4, 69], [11, 77.5]], maxBoundsViscosity: 0.8, preferCanvas: true });
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
  map.createPane('sst'); map.getPane('sst').style.zIndex = 350; map.getPane('sst').style.pointerEvents = 'none';
  setBasemap(state.basemap);
  map.fitBounds(MV, { padding: [10, 10] });
  badgeLayer = L.layerGroup().addTo(map);
  labelLayer = L.layerGroup().addTo(map);
  map.on('mousemove', e => hover(e));
  map.on('mouseout', () => { $('#tip').hidden = true; });
  map.on('click', e => { selectPoint(e.latlng.lat, e.latlng.lng); });
  map.on('zoomend', () => { drawMarkers(); });
  map.on('movestart', () => { $('#mapHelper').style.opacity = 0; });
  $('#zoomIn').onclick = () => map.zoomIn();
  $('#zoomOut').onclick = () => map.zoomOut();
  $('#zoomFit').onclick = () => map.fitBounds(MV, { padding: [10, 10] });
  $('#locBtn').onclick = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(p => {
      const { latitude: la, longitude: lo } = p.coords;
      if (la < -1.3 || la > 7.7 || lo < 71.6 || lo > 74.8) { flash('Your location is outside the Maldives map area.'); return; }
      map.setView([la, lo], 10); selectPoint(la, lo);
    }, () => flash('Location is not available.'), { timeout: 8000 });
  };
}
function setBasemap(k) {
  if (baseLayer) map.removeLayer(baseLayer);
  baseLayer = BASEMAPS[k]().addTo(map);
  state.basemap = k;
  $('#map').classList.toggle('light-base', k === 'light');
}
function flash(msg) { const t = $('#tip'); t.innerHTML = msg; t.style.left = '40%'; t.style.top = '50%'; t.hidden = false; setTimeout(() => { t.hidden = true; }, 2500); }

/* raster drawing: bilinear upsampling for continuous layers, blocks for categories */
const cvs = document.createElement('canvas');
function rasterURL(vals, g, layer) {
  const S = layer.cat || !state.smooth ? (g.nx < 20 ? 8 : 4) : (g.nx < 20 ? 12 : 5);
  const W = g.nx * S, Hh = g.ny * S;
  cvs.width = W; cvs.height = Hh;
  const ctx = cvs.getContext('2d'), img = ctx.createImageData(W, Hh), px = img.data;
  const lut = layer.ramp ? LUT[layer.ramp] : null, r = layer.ramp ? RAMPS[layer.ramp] : null;
  const cats = layer.cat ? layer.cat.map(c => hex(c[1])) : null;
  const bil = !layer.cat && state.smooth;
  for (let y = 0; y < Hh; y++) {
    const fy = (y + 0.5) / S - 0.5, i0 = Math.max(0, Math.min(g.ny - 1, Math.floor(fy))), i1 = Math.min(g.ny - 1, i0 + 1), wy = Math.max(0, Math.min(1, fy - i0));
    for (let x = 0; x < W; x++) {
      let v;
      if (bil) {
        const fx = (x + 0.5) / S - 0.5, j0 = Math.max(0, Math.min(g.nx - 1, Math.floor(fx))), j1 = Math.min(g.nx - 1, j0 + 1), wx = Math.max(0, Math.min(1, fx - j0));
        const a = vals[i0 * g.nx + j0], b = vals[i0 * g.nx + j1], c = vals[i1 * g.nx + j0], d = vals[i1 * g.nx + j1];
        let s = 0, w = 0;
        if (a === a) { const q = (1 - wy) * (1 - wx); s += a * q; w += q; }
        if (b === b) { const q = (1 - wy) * wx; s += b * q; w += q; }
        if (c === c) { const q = wy * (1 - wx); s += c * q; w += q; }
        if (d === d) { const q = wy * wx; s += d * q; w += q; }
        v = w > 0.3 ? s / w : NaN;
      } else {
        v = vals[Math.min(g.ny - 1, Math.floor(y / S)) * g.nx + Math.min(g.nx - 1, Math.floor(x / S))];
      }
      const o = (y * W + x) * 4;
      if (v !== v) { px[o + 3] = 0; continue; }
      if (cats) {
        const k = Math.max(0, Math.min(cats.length - 1, Math.round(v)));
        px[o] = cats[k][0]; px[o + 1] = cats[k][1]; px[o + 2] = cats[k][2]; px[o + 3] = k === 0 ? 70 : 255;
      } else {
        const t = Math.max(0, Math.min(255, Math.round((v - r.min) / (r.max - r.min) * 255)));
        px[o] = lut[t * 3]; px[o + 1] = lut[t * 3 + 1]; px[o + 2] = lut[t * 3 + 2]; px[o + 3] = 255;
        if (layer.id === 'hs' && v <= 0) px[o + 3] = 60;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return cvs.toDataURL();
}

function curLayer() { return state.mode === 'live' ? LIVE_LAYERS.find(l => l.id === state.layer) : ARCH_LAYERS.find(l => l.id === state.alayer); }
function frameData() { // values + grid for what the map shows now
  const L_ = curLayer();
  if (state.mode === 'live') {
    const f = frames[state.ti];
    return { vals: layerArr(f.src, L_.id, f.k), g: f.src === 'obs' ? gObs : gFc, layer: L_ };
  }
  return { vals: archVals(L_.id, state.mi), g: gHist, layer: L_ };
}
function drawMap() {
  if (!map) return;
  if (state.mode === 'archive' && !HIST) { if (overlay) overlay.setOpacity(0); return; }
  const { vals, g, layer } = frameData();
  const url = rasterURL(vals, g, layer), b = g.bounds();
  if (!overlay) overlay = L.imageOverlay(url, b, { pane: 'sst', opacity: state.alpha, className: 'sst-img', interactive: false }).addTo(map);
  else { overlay.setUrl(url); overlay.setBounds(L.latLngBounds(b)); overlay.setOpacity(state.alpha); }
  const el = overlay.getElement(); if (el) el.classList.toggle('px', !!layer.cat || !state.smooth);
  renderLegend(layer);
  const mi = $('#mapIndex');
  mi.classList.toggle('fc', state.mode === 'live' && frames[state.ti].src === 'fc');
  mi.classList.toggle('arch', state.mode === 'archive');
  $('#mapIndexText').textContent = state.mode === 'archive' ? 'ARCHIVE 0.25°' : frames[state.ti].src === 'fc' ? 'FORECAST' : 'SATELLITE 5 KM';
}

function renderLegend(layer) {
  const el = $('#legend');
  let html = `<h3 class="lg-head" title="Drag to move · double-click to put back"><svg class="lg-grip" viewBox="0 0 10 16" aria-hidden="true"><circle cx="3" cy="3" r="1.2"/><circle cx="7" cy="3" r="1.2"/><circle cx="3" cy="8" r="1.2"/><circle cx="7" cy="8" r="1.2"/><circle cx="3" cy="13" r="1.2"/><circle cx="7" cy="13" r="1.2"/></svg><em>${esc(layer.title)}</em><span>${layer.u === 'T' || layer.u === 'D' ? U.s : layer.u === 'W' ? '°C-weeks' : layer.u === 'R' ? U.s + ' per decade' : ''}</span><button class="lg-min" aria-label="${legendMini ? 'Show legend' : 'Hide legend'}" title="${legendMini ? 'Show legend' : 'Hide legend'}"><svg viewBox="0 0 16 16">${legendMini ? '<path d="m4 10 4-4 4 4"/>' : '<path d="m4 6 4 4 4-4"/>'}</svg></button></h3>`;
  if (layer.cat) {
    const cats = layer.id === 'lvl' ? layer.cat.slice(0, 6) : layer.cat;
    html += `<div class="cats">${cats.map(c => `<span><i style="background:${c[1]}"></i>${esc(c[0])}</span>`).join('')}${layer.id === 'lvl' ? '<span><i style="background:linear-gradient(90deg,#4a0d3c,#2b0633)"></i>Alert 4–5</span>' : ''}</div>`;
  } else {
    const r = RAMPS[layer.ramp], n = layer.ramp === 'dhw' ? [0, 4, 8, 12, 16] : layer.ramp === 'hs' ? [0, 1, 2, 3] : layer.ramp === 'trend' ? [0, 0.1, 0.2, 0.3, 0.4] : layer.ramp === 'anom' ? [-2, -1, 0, 1, 2] : [26, 27, 28, 29, 30, 31, 32];
    const lab = v => layer.u === 'T' ? Math.round(U.t(v)) : layer.u === 'D' ? (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(+U.d(v).toFixed(1)) : layer.u === 'R' ? (+U.d(v).toFixed(2)) : v;
    html += `<div class="rampbar" style="background:${rampCss(layer.ramp)}"></div><div class="lticks">${n.map((v, i) => `<b class="${i === n.length - 1 ? 'end' : ''}" style="left:${(v - r.min) / (r.max - r.min) * 100}%">${lab(v)}</b>`).join('')}</div>`;
  }
  if (layer.note) html += `<p>${esc(layer.note)}</p>`;
  el.innerHTML = html;
  el.classList.toggle('mini', legendMini);
  placeLegend();
}

/* movable, collapsible legend (position remembered on this device) */
let legendMini = store.get('hoonu-legend-mini') === '1';
let legendPos = (() => { try { return JSON.parse(store.get('hoonu-legend-pos')); } catch (e) { return null; } })();
function placeLegend() {
  const el = $('#legend'), wrap = el.parentElement;
  if (!legendPos) {
    el.style.left = el.style.top = el.style.bottom = '';
    const ly = $('#layers'), a = ly.getBoundingClientRect(), b = el.getBoundingClientRect();
    if (a.width && b.top < a.bottom && a.width < wrap.clientWidth * 0.6) el.style.left = (ly.offsetLeft + a.width + 10) + 'px';
    return;
  }
  const W = wrap.clientWidth, H_ = wrap.clientHeight, w = el.offsetWidth, h = el.offsetHeight;
  const x = Math.max(6, Math.min(W - w - 6, legendPos.x * W)), y = Math.max(6, Math.min(H_ - h - 6, legendPos.y * H_));
  el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.bottom = 'auto';
}
function bindLegend() {
  const el = $('#legend'), wrap = el.parentElement;
  let drag = null;
  el.addEventListener('pointerdown', ev => {
    if (ev.button !== 0 || ev.target.closest('.lg-min')) return;
    const r = el.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    drag = { dx: ev.clientX - r.left, dy: ev.clientY - r.top, wr, moved: false, id: ev.pointerId };
    el.setPointerCapture(ev.pointerId);
  });
  el.addEventListener('pointermove', ev => {
    if (!drag) return;
    const x = ev.clientX - drag.wr.left - drag.dx, y = ev.clientY - drag.wr.top - drag.dy;
    if (!drag.moved && Math.hypot(x - (el.offsetLeft), y - (el.offsetTop)) < 4) return;
    drag.moved = true; el.classList.add('dragging');
    legendPos = { x: x / wrap.clientWidth, y: y / wrap.clientHeight }; placeLegend();
  });
  const end = () => {
    if (!drag) return;
    if (drag.moved) store.set('hoonu-legend-pos', JSON.stringify(legendPos));
    drag = null; el.classList.remove('dragging');
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('dblclick', ev => { if (ev.target.closest('.lg-min')) return; legendPos = null; store.set('hoonu-legend-pos', ''); placeLegend(); });
  el.addEventListener('click', ev => {
    if (!ev.target.closest('.lg-min')) return;
    legendMini = !legendMini; store.set('hoonu-legend-mini', legendMini ? '1' : '0'); renderLegend(curLayer());
  });
  new ResizeObserver(placeLegend).observe(wrap);
}

function hover(e) {
  const tip = $('#tip');
  if (state.mode === 'archive' && !HIST) return;
  const { vals, g, layer } = frameData();
  const k = g.idx(e.latlng.lat, e.latlng.lng);
  if (k < 0) { tip.hidden = true; return; }
  const v = vals[k];
  const when = state.mode === 'live' ? `${fDay(frames[state.ti].day)} · ${frames[state.ti].src === 'fc' ? 'forecast' : 'satellite'}` : archLabel();
  tip.innerHTML = `<b>${esc(fVal(layer, v))}</b><small>${esc(layer.name)} · ${esc(when)}</small>`;
  const p = e.containerPoint; tip.style.left = p.x + 'px'; tip.style.top = p.y + 'px'; tip.hidden = false;
}

function drawMarkers() {
  if (!map) return;
  badgeLayer.clearLayers(); labelLayer.clearLayers();
  const z = map.getZoom(), showText = z >= 8;
  for (const a of META.atolls) {
    const [s, n, w, e] = a.box, c = [(s + n) / 2, (w + e) / 2];
    const wa = WARN && WARN.atolls.find(x => x.id === a.id);
    if (state.badges && wa && state.mode === 'live') {
      const sv = sevOf(wa.peak.level, wa.peak.mhw), now = sevOf(wa.now.level, wa.now.mhw);
      const col = SEV[Math.max(sv, now)].chip;
      const txt = showText ? `<span>${esc(a.name.replace(' (Malé)', ''))}</span>` : '';
      const m = L.marker(c, { icon: L.divIcon({ className: 'badge-ic', html: `<b title="${esc(a.name)}: ${esc(wa.status)}"><i style="background:${col}"></i>${txt}</b>`, iconSize: [0, 0] }), keyboard: false });
      m.on('click', ev => { L.DomEvent.stopPropagation(ev); goAtoll(a.id); });
      badgeLayer.addLayer(m);
    } else if (state.labels && z >= 7) {
      labelLayer.addLayer(L.marker(c, { icon: L.divIcon({ className: 'atoll-lab', html: `<span>${esc(a.name.replace(' (Malé)', ''))}</span>`, iconSize: [0, 0] }), interactive: false, keyboard: false }));
    }
  }
}
function goAtoll(id) {
  const a = META.atolls.find(x => x.id === id); if (!a) return;
  const [s, n, w, e] = a.box;
  map.fitBounds([[s, w], [n, e]], { padding: [40, 40], maxZoom: 10 });
  // the water pixel nearest the centre of the atoll area
  const f = frames[nObs - 1], v = layerArr('obs', 'sst', f.k), cl = (s + n) / 2, co = (w + e) / 2;
  let best = null, bd = 1e9;
  for (let i = 0; i < gObs.ny; i++) for (let j = 0; j < gObs.nx; j++) {
    const la = gObs.lat0 - i * gObs.dy, lo = gObs.lon0 + j * gObs.dx;
    if (la < s || la > n || lo < w || lo > e || !isFinite(v[i * gObs.nx + j])) continue;
    const d = Math.hypot(la - cl, lo - co); if (d < bd) { bd = d; best = [la, lo]; }
  }
  selectPoint(best ? best[0] : (s + n) / 2, best ? best[1] : (w + e) / 2, { tab: state.tab === 'warn' ? 'point' : state.tab });
}

/* ------------------------------------------------------------ archive ---- */
let A = null; // decoded archive
function prepArchive() {
  if (A || !HIST) return;
  const nc = HIST.grid.nx * HIST.grid.ny, nm = HIST.nmonths, ny = HIST.years.length;
  A = { nc, nm, ny, monthly: decode(HIST.monthly, 'sst'), clim: decode(HIST.clim, 'sst'), p90: decode(HIST.p90, 'sst'),
    mmm: decode(HIST.mmm, 'sst'), recent: decode(HIST.recent, 'sst'), annMean: decode(HIST.annMean, 'sst'),
    annDhw: decode(HIST.annDhw, 'dhw'), annMhw: decode16(HIST.annMhw), annCat: decode(HIST.annCat, 'mhw') };
  const [y0, m0] = HIST.months0.split('-').map(Number);
  A.y0 = y0; A.m0 = m0 - 1;
  // monthly climatology from the daily one (366-day calendar)
  const mstart = [1, 32, 61, 92, 122, 153, 183, 214, 245, 275, 306, 336, 367];
  A.mclim = new Float32Array(nc * 12);
  for (let c = 0; c < nc; c++) for (let m = 0; m < 12; m++) {
    let s = 0, n = 0; for (let d = mstart[m]; d < mstart[m + 1]; d++) { const v = A.clim[c * 366 + d - 1]; if (v === v) { s += v; n++; } }
    A.mclim[c * 12 + m] = n ? s / n : NaN;
  }
  // per-cell trend (°C/decade) over complete years
  A.trend = new Float32Array(nc); A.trendSe = new Float32Array(nc);
  for (let c = 0; c < nc; c++) { const t = trendOf(HIST.years, i => A.annMean[c * ny + i]); A.trend[c] = t.slope * 10; A.trendSe[c] = t.se * 10; }
  A.monthKey = m => { const t = A.m0 + m; return [A.y0 + Math.floor(t / 12), t % 12]; };
}
function trendOf(xs, get) {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0; const pts = [];
  for (let i = 0; i < xs.length; i++) { const y = get(i); if (!isFinite(y)) continue; pts.push([xs[i], y]); n++; sx += xs[i]; sy += y; sxx += xs[i] * xs[i]; sxy += xs[i] * y; }
  if (n < 5) return { slope: NaN, se: NaN, a: NaN, n };
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx), a = (sy - slope * sx) / n;
  let ss = 0; for (const [x, y] of pts) ss += (y - a - slope * x) ** 2;
  const mx = sx / n; let sxxc = 0; for (const [x] of pts) sxxc += (x - mx) ** 2;
  return { slope, a, se: Math.sqrt(ss / (n - 2) / sxxc), n };
}
function archVals(id, m) {
  const out = new Float32Array(A.nc);
  if (id === 'trend') return A.trend;
  if (id === 'adhw') { const yi = A.monthKey(m)[0] - HIST.years[0]; for (let c = 0; c < A.nc; c++) out[c] = A.annDhw[c * A.ny + yi]; return out; }
  const cm = A.monthKey(m)[1];
  for (let c = 0; c < A.nc; c++) { const v = A.monthly[c * A.nm + m]; out[c] = id === 'manom' ? v - A.mclim[c * 12 + cm] : v; }
  return out;
}
function archLabel() { if (!A) return ''; const [y, m] = A.monthKey(state.mi); return state.alayer === 'adhw' ? String(y) : state.alayer === 'trend' ? `${HIST.years[0]}–${HIST.years[HIST.years.length - 1]}` : `${MONL[m]} ${y}`; }

/* ------------------------------------------------------------ point data -- */
function pointSeries(lat, lon) {
  const ids = ['sst', 'anom', 'hs', 'dhw', 'lvl', 'mhw'];
  const out = frames.map(f => ({ day: f.day, src: f.src }));
  for (const src of ['obs', 'fc']) {
    const g = src === 'obs' ? gObs : gFc; if (!g) continue;
    const fr = frames.map((f, i) => [f, i]).filter(([f]) => f.src === src);
    if (!fr.length) continue;
    const k = g.idxValid(layerArr(src, 'sst', fr[fr.length - 1][0].k), lat, lon);
    for (const [f, i] of fr) for (const id of ids) out[i][id] = k < 0 ? NaN : layerArr(src, id, f.k)[k];
  }
  // climatology at the point (0.25° archive), MMM from the 5 km data (SST - HotSpot)
  let mmm = NaN;
  for (let i = nObs - 1; i >= 0 && !isFinite(mmm); i--) if (isFinite(out[i].sst) && isFinite(out[i].hs)) mmm = out[i].sst - out[i].hs;
  const hc = histCell(lat, lon);
  for (const o of out) {
    if (hc >= 0) { const d = doy366(o.day); o.clim = A.clim[hc * 366 + d - 1]; o.p90 = A.p90[hc * 366 + d - 1]; }
    o.mmm = mmm;
  }
  return out;
}
let _hc = null;
function histCellArr() { // an array with data where the archive has valid cells (for nearest search)
  if (_hc) return _hc;
  _hc = new Float32Array(A.nc); for (let c = 0; c < A.nc; c++) _hc[c] = A.clim[c * 366 + 100]; return _hc;
}
function histCell(lat, lon) { return A ? gHist.idxValid(histCellArr(), lat, lon, 2) : -1; }

/* ------------------------------------------------------------ charts ----- */
function niceTicks(lo, hi, n = 4) {
  const span = hi - lo, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map(s => s * mag).find(s => span / s <= n + 1) || mag * 10;
  const out = []; for (let v = Math.ceil(lo / st) * st; v <= hi + 1e-9; v += st) out.push(+v.toFixed(6)); return out;
}
function path(pts) { let s = '', pen = false; for (const p of pts) { if (!p || !isFinite(p[1])) { pen = false; continue; } s += (pen ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1); pen = true; } return s; }

function chartLive(S) {
  const W = 360, Hh = 190, pl = 34, pr = 8, pt = 8, pb = 22, N = S.length;
  const tv = v => ok(v) ? U.t(v) : NaN;
  const vals = []; S.forEach(o => { [o.sst, o.clim, o.p90, o.mmm + 1].forEach(v => { if (ok(v)) vals.push(tv(v)); }); });
  if (!vals.length) return '<p class="empty">No data at this point.</p>';
  let lo = Math.min(...vals), hi = Math.max(...vals); const padv = (hi - lo) * 0.12 + 0.15; lo -= padv; hi += padv;
  const x = i => pl + (W - pl - pr) * i / (N - 1), y = v => pt + (Hh - pt - pb) * (1 - (v - lo) / (hi - lo));
  let s = `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Sea temperature, past 30 days and forecast">`;
  const fx = nObs < N ? (x(nObs - 1) + x(nObs)) / 2 : null;
  if (fx) s += `<rect class="fcz" x="${fx}" y="${pt}" width="${W - pr - fx}" height="${Hh - pt - pb}"/>`;
  for (const t of niceTicks(lo, hi)) s += `<line class="grid" x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}"/><text x="${pl - 5}" y="${y(t) + 3}" text-anchor="end">${t.toFixed(t % 1 ? 1 : 0)}</text>`;
  // MHW shading
  S.forEach((o, i) => { if (o.mhw > 0) s += `<rect class="mhwz" x="${x(i) - (W - pl - pr) / (N - 1) / 2}" y="${pt}" width="${(W - pl - pr) / (N - 1)}" height="${Hh - pt - pb}"/>`; });
  s += `<path class="band" d="${path(S.map((o, i) => [x(i), y(tv(o.p90))]))}L${S.map((o, i) => [x(N - 1 - i), y(tv(S[N - 1 - i].clim))]).map(p => p.join(',')).join('L')}Z"/>`;
  s += `<path class="clim" d="${path(S.map((o, i) => [x(i), y(tv(o.clim))]))}"/>`;
  s += `<path class="p90" d="${path(S.map((o, i) => [x(i), y(tv(o.p90))]))}"/>`;
  if (ok(S[0].mmm)) s += `<line class="thr" x1="${pl}" x2="${W - pr}" y1="${y(tv(S[0].mmm + 1))}" y2="${y(tv(S[0].mmm + 1))}"/><text x="${W - pr}" y="${y(tv(S[0].mmm + 1)) - 4}" text-anchor="end" style="fill:#ff9b9b">bleaching threshold</text>`;
  s += `<path class="obs" d="${path(S.slice(0, nObs).map((o, i) => [x(i), y(tv(o.sst))]))}"/>`;
  if (nObs < N) s += `<path class="fcl" d="${path(S.slice(nObs - 1).map((o, i) => [x(i + nObs - 1), y(tv(o.sst))]))}"/>`;
  for (let i = 0; i < N; i += Math.max(1, Math.round(N / 6))) s += `<text x="${x(i)}" y="${Hh - 6}" text-anchor="middle">${fShort(S[i].day)}</text>`;
  const c = S[state.ti]; s += `<line class="cur" x1="${x(state.ti)}" x2="${x(state.ti)}" y1="${pt}" y2="${Hh - pb}"/>`;
  if (ok(c.sst)) s += `<circle class="cur-dot" cx="${x(state.ti)}" cy="${y(tv(c.sst))}" r="4.5"/>`;
  return s + '</svg>';
}

function bars(vals, labels, opt) {
  const W = 360, Hh = opt.h || 150, pl = 34, pr = 8, pt = 10, pb = 20, n = vals.length;
  const fin = vals.filter(ok); if (!fin.length) return '<p class="empty">No data.</p>';
  let lo = opt.lo != null ? opt.lo : Math.min(...fin), hi = opt.hi != null ? opt.hi : Math.max(...fin);
  if (opt.lo == null) { const p = (hi - lo) * 0.15 || 0.2; lo -= p; } if (opt.hi == null) { hi += (hi - lo) * 0.1 || 0.2; }
  const bw = (W - pl - pr) / n, x = i => pl + bw * i, y = v => pt + (Hh - pt - pb) * (1 - (v - lo) / (hi - lo));
  let s = `<svg viewBox="0 0 ${W} ${Hh}">`;
  for (const t of niceTicks(lo, hi, 3)) s += `<line class="grid" x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}"/><text x="${pl - 5}" y="${y(t) + 3}" text-anchor="end">${opt.fmt ? opt.fmt(t) : t}</text>`;
  vals.forEach((v, i) => {
    if (!ok(v)) return;
    const base = opt.base != null ? opt.base : lo, y0 = y(Math.max(lo, Math.min(hi, base))), y1 = y(v);
    s += `<rect x="${x(i) + bw * 0.12}" y="${Math.min(y0, y1)}" width="${Math.max(1, bw * 0.76)}" height="${Math.max(0.8, Math.abs(y1 - y0))}" rx="${bw > 6 ? 1.5 : 0}" fill="${opt.color(v, i)}" ${i === opt.hl ? 'stroke="#fff" stroke-width="1.5"' : ''}><title>${esc(labels[i])}: ${esc(opt.tip ? opt.tip(v) : v)}</title></rect>`;
  });
  if (opt.line) s += `<path class="trend" d="${path(opt.line.map(([i, v]) => [x(i) + bw / 2, y(v)]))}"/>`;
  if (opt.hlines) for (const [v, cls, lab] of opt.hlines) if (v > lo && v < hi) s += `<line class="${cls}" x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}"/><text x="${W - pr}" y="${y(v) - 3}" text-anchor="end" style="fill:#ff9b9b">${lab}</text>`;
  const step = Math.ceil(n / 7);
  labels.forEach((l, i) => { if (i % step === 0 || (opt.lastLabel && i === n - 1)) s += `<text x="${x(i) + bw / 2}" y="${Hh - 5}" text-anchor="middle">${esc(l)}</text>`; });
  return s + '</svg>';
}

function heatmap(c) {
  const ys = HIST.years, n = ys.length, cw = 25, rh = 9, pl = 34, pt = 14, W = pl + cw * 12 + 4, Hh = pt + rh * n + 4;
  let s = `<svg viewBox="0 0 ${W} ${Hh}" class="hm">`;
  MON.forEach((m, i) => { s += `<text x="${pl + cw * i + cw / 2}" y="9" text-anchor="middle">${m[0]}</text>`; });
  for (let yi = 0; yi < n; yi++) {
    if (ys[yi] % 5 === 0) s += `<text x="${pl - 4}" y="${pt + rh * yi + rh - 1.5}" text-anchor="end">${ys[yi]}</text>`;
    for (let m = 0; m < 12; m++) {
      const mi = (ys[yi] - A.y0) * 12 + m - A.m0; if (mi < 0 || mi >= A.nm) continue;
      const v = A.monthly[c * A.nm + mi], an = v - A.mclim[c * 12 + m]; if (!ok(an)) continue;
      s += `<rect x="${pl + cw * m}" y="${pt + rh * yi}" width="${cw - 1}" height="${rh - 1}" fill="${rampRgb('anom', an)}"><title>${MONL[m]} ${ys[yi]}: ${fT(v, 2)} ${U.s} (${fD(an, 2)})</title></rect>`;
    }
  }
  return s + '</svg>';
}

function chartYear(c) {
  const W = 360, Hh = 190, pl = 34, pr = 8, pt = 8, pb = 22;
  const r0 = pd(HIST.recent0), nr = HIST.nrecent, y1 = r0.getUTCFullYear() + 1;
  const tv = v => ok(v) ? U.t(v) : NaN;
  const cur = [], last = [];
  for (let i = 0; i < nr; i++) {
    const d = new Date(r0.getTime() + i * DAY), y = d.getUTCFullYear(), iso = d.toISOString().slice(0, 10);
    const v = A.recent[c * nr + i], dd = doy366(iso);
    (y === y1 ? cur : last).push([dd, v]);
  }
  const clim = [], p90 = [];
  for (let d = 1; d <= 366; d++) { clim.push([d, A.clim[c * 366 + d - 1]]); p90.push([d, A.p90[c * 366 + d - 1]]); }
  const all = [...cur, ...last, ...clim, ...p90].map(p => tv(p[1])).filter(isFinite);
  let lo = Math.min(...all), hi = Math.max(...all); const pp = (hi - lo) * 0.08; lo -= pp; hi += pp;
  const x = d => pl + (W - pl - pr) * (d - 1) / 365, y = v => pt + (Hh - pt - pb) * (1 - (v - lo) / (hi - lo));
  let s = `<svg viewBox="0 0 ${W} ${Hh}">`;
  for (const t of niceTicks(lo, hi)) s += `<line class="grid" x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}"/><text x="${pl - 5}" y="${y(t) + 3}" text-anchor="end">${t.toFixed(t % 1 ? 1 : 0)}</text>`;
  // heatwave periods this year (simple: above p90 for 5+ days)
  const runs = []; let st = -1;
  cur.forEach(([d, v], i) => {
    const above = ok(v) && v > A.p90[c * 366 + d - 1];
    if (above && st < 0) st = i;
    if ((!above || i === cur.length - 1) && st >= 0) { const en = above ? i : i - 1; if (en - st + 1 >= 5) runs.push([cur[st][0], cur[en][0]]); st = -1; }
  });
  for (let k = runs.length - 1; k > 0; k--) if (runs[k][0] - runs[k - 1][1] <= 3) { runs[k - 1][1] = runs[k][1]; runs.splice(k, 1); }
  for (const [a, b] of runs) s += `<rect class="mhwz" x="${x(a) - 0.5}" y="${pt}" width="${x(b) - x(a) + 1}" height="${Hh - pt - pb}"/>`;
  s += `<path class="band" d="${path(p90.map(([d, v]) => [x(d), y(tv(v))]))}L${clim.slice().reverse().map(([d, v]) => [x(d).toFixed(1), y(tv(v)).toFixed(1)].join(',')).join('L')}Z"/>`;
  s += `<path class="clim" d="${path(clim.map(([d, v]) => [x(d), y(tv(v))]))}"/>`;
  s += `<path class="p90" d="${path(p90.map(([d, v]) => [x(d), y(tv(v))]))}"/>`;
  s += `<path class="last" d="${path(last.map(([d, v]) => [x(d), y(tv(v))]))}"/>`;
  s += `<path class="obs" d="${path(cur.map(([d, v]) => [x(d), y(tv(v))]))}"/>`;
  [1, 61, 122, 183, 245, 306].forEach((d, i) => { s += `<text x="${x(d) + 2}" y="${Hh - 6}">${MON[i * 2]}</text>`; });
  return { svg: s + '</svg>', y1 };
}

function chartSeason(c, hlMonth) {
  // monthly climatology with the range across all years, and this year's months
  const W = 360, Hh = 170, pl = 34, pr = 8, pt = 8, pb = 22, tv = v => U.t(v);
  const mins = Array(12).fill(Infinity), maxs = Array(12).fill(-Infinity), cy = HIST.years[HIST.years.length - 1], curv = Array(12).fill(NaN);
  for (let m = 0; m < A.nm; m++) { const [y, mo] = A.monthKey(m), v = A.monthly[c * A.nm + m]; if (!ok(v)) continue; mins[mo] = Math.min(mins[mo], v); maxs[mo] = Math.max(maxs[mo], v); if (y === cy) curv[mo] = v; }
  const cl = [...Array(12)].map((_, m) => A.mclim[c * 12 + m]);
  const all = [...mins, ...maxs].filter(isFinite).map(tv); let lo = Math.min(...all) - 0.15, hi = Math.max(...all) + 0.15;
  const bw = (W - pl - pr) / 12, x = m => pl + bw * m + bw / 2, y = v => pt + (Hh - pt - pb) * (1 - (tv(v) - lo) / (hi - lo));
  let s = `<svg viewBox="0 0 ${W} ${Hh}">`;
  for (const t of niceTicks(lo, hi)) { const yy = pt + (Hh - pt - pb) * (1 - (t - lo) / (hi - lo)); s += `<line class="grid" x1="${pl}" x2="${W - pr}" y1="${yy}" y2="${yy}"/><text x="${pl - 5}" y="${yy + 3}" text-anchor="end">${t.toFixed(t % 1 ? 1 : 0)}</text>`; }
  for (let m = 0; m < 12; m++) if (isFinite(mins[m])) s += `<rect x="${x(m) - bw * 0.3}" y="${y(maxs[m])}" width="${bw * 0.6}" height="${Math.max(1, y(mins[m]) - y(maxs[m]))}" rx="3" fill="rgba(124,232,215,${m === hlMonth ? .32 : .16})"><title>${MONL[m]}: ${fT(mins[m])}–${fT(maxs[m])} ${U.s} (${HIST.years[0]}–${cy})</title></rect>`;
  s += `<path class="clim" d="${path(cl.map((v, m) => [x(m), y(v)]))}"/>`;
  curv.forEach((v, m) => { if (ok(v)) s += `<circle cx="${x(m)}" cy="${y(v)}" r="3.6" fill="#ffb08a" stroke="#0a3747" stroke-width="1.5"><title>${MONL[m]} ${cy}: ${fT(v, 2)} ${U.s}</title></circle>`; });
  MON.forEach((mm, m) => { s += `<text x="${x(m)}" y="${Hh - 6}" text-anchor="middle">${mm[0]}</text>`; });
  return s + '</svg>';
}

/* ------------------------------------------------------------ panes ------ */
function hoverChart(el, S) {
  const svg = el.querySelector('svg'); if (!svg) return;
  const hov = document.createElement('div'); hov.className = 'hov'; hov.hidden = true; el.append(hov);
  const at = ev => { const r = svg.getBoundingClientRect(), fx = (ev.clientX - r.left) / r.width * 360; return Math.max(0, Math.min(S.length - 1, Math.round((fx - 34) / (360 - 42) * (S.length - 1)))); };
  svg.addEventListener('pointermove', ev => {
    const i = at(ev), o = S[i], r = svg.getBoundingClientRect();
    hov.innerHTML = `<b>${fDay(o.day)}</b> ${o.src === 'fc' ? 'forecast' : 'satellite'}<br>${fT(o.sst)} ${U.s} · ${fD(o.anom)} vs normal`;
    hov.style.left = (ev.clientX - el.getBoundingClientRect().left) + 'px'; hov.style.top = (r.top - el.getBoundingClientRect().top + 12) + 'px'; hov.hidden = false;
  });
  svg.addEventListener('pointerleave', () => { hov.hidden = true; });
  svg.addEventListener('click', ev => { setTime(at(ev)); });
}

function panePoint() {
  const p = state.point;
  if (!p) return `<p class="empty">Click or tap anywhere on the map to see the sea temperature there, its 10-day forecast and how it compares with the last 40 years.</p>`;
  const pl = placeName(p.lat, p.lon);
  if (state.mode === 'archive') return paneArchPoint(p, pl);
  const S = pointSeries(p.lat, p.lon), c = S[state.ti];
  if (!ok(c.sst)) return `<div class="pt-head"><span class="kick">SELECTED LOCATION</span><h2>${esc(pl.name)}</h2><p>${fmtLatLon(p.lat, p.lon)}</p></div><p class="empty">No satellite or forecast data here (land or outside the map area). Try a point in the water nearby.</p>`;
  const isFc = c.src === 'fc';
  const prev7 = S[Math.max(0, state.ti - 7)];
  const sv = sevOf(c.lvl | 0, c.mhw | 0), g = ['#116476,#0a5365,#0b465b', '#6a5a17,#58480f,#43380c', '#8a4c15,#6e3a10,#55290b', '#8f2420,#731a18,#561111', '#5f1a55,#4b1244,#350b30'][sv].split(',');
  const an = c.anom, ang = ok(an) ? Math.max(-2, Math.min(2, an)) / 2 : 0, R = 36, C = 2 * Math.PI * R;
  const dial = `<svg class="dial" viewBox="0 0 92 92"><circle class="trk" cx="46" cy="46" r="${R}"/><circle class="val" cx="46" cy="46" r="${R}" stroke="${ok(an) ? rampRgb('anom', an) : '#fff'}" stroke-dasharray="${Math.abs(ang) * C * 0.5} ${C}" transform="rotate(${ang >= 0 ? -90 : -90 - Math.abs(ang) * 180} 46 46)"/><text x="46" y="49">${fD(an)}°</text><text class="s" x="46" y="62">VS NORMAL</text></svg>`;
  let h = `<div class="pt-head"><span class="kick">SELECTED LOCATION</span><h2>${esc(pl.name)}</h2><p>${fmtLatLon(p.lat, p.lon)} · ${isFc ? 'Forecast, bias-adjusted Copernicus/Mercator model (1/12°)' : 'NOAA Coral Reef Watch satellite analysis (5 km)'}</p></div>`;
  h += `<div class="hero" style="--h1:${g[0]};--h2:${g[1]};--h3:${g[2]}"><div><div class="big">${fT(c.sst)}<small>${U.s}</small></div><div class="cap">Sea surface temperature, ${fDay(c.day)}${isFc ? ' (forecast)' : ''}. Normal for the date: ${fT(c.clim)} ${U.s}.</div><div class="chip-row">${chip(LVL, c.lvl | 0)}${c.mhw > 0 ? ' ' + chip(MHW, c.mhw | 0) : ''}</div></div>${dial}</div>`;
  h += `<dl class="facts">
    <div><dt>Above warmest-month average (HotSpot)</dt><dd>${fD(c.hs)}<small>${U.s}</small></dd></div>
    <div><dt>Heat stress (DHW)</dt><dd>${ok(c.dhw) ? c.dhw.toFixed(1) : '–'}<small>°C-weeks</small></dd></div>
    <div><dt>Change over 7 days</dt><dd><span class="${c.sst - prev7.sst > 0 ? 'up' : 'dn'}">${fD(c.sst - prev7.sst)}</span><small>${U.s}</small></dd></div>
    <div><dt>Marine heatwave</dt><dd class="sm">${c.mhw > 0 ? MHW[c.mhw | 0][0] : 'None'}</dd></div>
  </dl>`;
  h += `<div class="sub">Past 30 days and 10-day forecast <span>tap the chart to change day</span></div><div class="chart" id="liveChart">${chartLive(S)}<div class="strip" title="Bleaching alert level each day">${S.map(o => `<i style="background:${ok(o.lvl) ? LVL[o.lvl | 0][1] : 'transparent'}" title="${fShort(o.day)}: ${ok(o.lvl) ? LVL[o.lvl | 0][0] : 'no data'}"></i>`).join('')}</div></div>
  <div class="key"><span><i></i>Satellite</span><span><i class="k-fc"></i>Forecast</span><span><i class="k-cl"></i>Normal</span><span><i class="k-p9"></i>90th percentile</span><span><i class="k-th"></i>Bleaching threshold</span><span><i class="k-mh"></i>Heatwave days</span></div>`;
  // forecast table
  const fcs = S.filter(o => o.src === 'fc');
  if (fcs.length) {
    const mx = fcs.reduce((a, b) => (ok(b.sst) && (!ok(a.sst) || b.sst > a.sst) ? b : a));
    const pk = fcs.reduce((a, b) => ((b.lvl | 0) > (a.lvl | 0) ? b : a));
    h += `<div class="sub">Next ${fcs.length} days <span>${fShort(fcs[0].day)} – ${fShort(fcs[fcs.length - 1].day)}</span></div><dl class="facts">
      <div><dt>Warmest forecast day</dt><dd>${fT(mx.sst)}<small>${U.s} · ${fShort(mx.day)}</small></dd></div>
      <div><dt>Highest alert level</dt><dd class="sm">${LVL[pk.lvl | 0][0]}${(pk.lvl | 0) > 0 ? `<small>${fShort(pk.day)}</small>` : ''}</dd></div>
      <div><dt>Heat stress by ${fShort(fcs[fcs.length - 1].day)}</dt><dd>${ok(fcs[fcs.length - 1].dhw) ? fcs[fcs.length - 1].dhw.toFixed(1) : '–'}<small>°C-weeks</small></dd></div>
      <div><dt>Heatwave days forecast</dt><dd>${fcs.filter(o => o.mhw > 0).length}<small>of ${fcs.length}</small></dd></div></dl>`;
  }
  h += `<div class="acts"><button class="btn" id="csvPoint"><svg viewBox="0 0 16 16"><path d="M8 2v8m-3-3 3 3 3-3M3 13h10"/></svg>Download CSV</button><button class="btn" id="copyLink"><svg viewBox="0 0 16 16"><path d="M7 9a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-.8.8M9 7a3 3 0 0 0-4.2 0l-2 2A3 3 0 0 0 7 13.2l.8-.8"/></svg>Copy link</button><button class="btn" data-goto="years">40-year history →</button></div>`;
  h += `<p class="note">Satellite values are night-time sea surface temperatures (about 20 cm depth) for the 5 km pixel nearest your point. Shallow lagoons and reef flats can be warmer by day. The bleaching threshold is the usual warmest-month temperature plus 1 °C.</p>`;
  return h;
}

function paneArchPoint(p, pl) {
  const c = histCell(p.lat, p.lon); if (c < 0) return `<p class="empty">No archive data here.</p>`;
  const [y, m] = A.monthKey(state.mi), v = A.monthly[c * A.nm + state.mi], an = v - A.mclim[c * 12 + m];
  const same = [], labels = []; let rank = 1, tot = 0;
  for (let mi = m - A.m0 < 0 ? m - A.m0 + 12 : m - A.m0; mi < A.nm; mi += 12) { const [yy] = A.monthKey(mi); const x = A.monthly[c * A.nm + mi]; same.push(x); labels.push(String(yy)); if (ok(x)) { tot++; if (x > v) rank++; } }
  const hl = labels.indexOf(String(y)), [cla, clo] = gHist.center(c);
  let h = `<div class="pt-head"><span class="kick">ARCHIVE · ${MONL[m].toUpperCase()} ${y}</span><h2>${esc(pl.name)}</h2><p>0.25° cell centred ${fmtLatLon(cla, clo)}</p></div>`;
  h += `<div class="hero"><div><div class="big">${fT(v, 2)}<small>${U.s}</small></div><div class="cap">Mean sea surface temperature for ${MONL[m]} ${y}. The 1991–2020 ${MONL[m]} average here is ${fT(A.mclim[c * 12 + m], 2)} ${U.s}.</div></div></div>`;
  h += `<dl class="facts"><div><dt>Difference from normal</dt><dd>${fD(an, 2)}<small>${U.s}</small></dd></div><div><dt>Rank among ${tot} ${MONL[m]}s</dt><dd>${ok(v) ? `#${rank}` : '–'}<small>warmest</small></dd></div>
  <div><dt>Peak heat stress in ${y}</dt><dd>${(A.annDhw[c * A.ny + (y - HIST.years[0])] || 0).toFixed(1)}<small>°C-weeks</small></dd></div><div><dt>Heatwave days in ${y}</dt><dd>${A.annMhw[c * A.ny + (y - HIST.years[0])] | 0}</dd></div></dl>`;
  const mc = A.mclim[c * 12 + m];
  h += `<div class="sub">Every ${MONL[m]} since ${labels[0]} <span>bar colour = difference from normal</span></div><div class="chart">${bars(same, labels, { hl, color: x => rampRgb('anom', x - mc), fmt: t => U.t(t).toFixed(1), tip: x => `${fT(x, 2)} ${U.s}`, lastLabel: true })}</div>`;
  h += `<div class="acts"><button class="btn" data-goto="years">Full history at this point →</button><button class="btn" id="copyLink">Copy link</button></div>`;
  return h;
}

function paneYears() {
  const p = state.point;
  if (!p) return `<p class="empty">Select a point on the map to see four decades of sea temperature there.</p>`;
  if (!A) return `<p class="loading">Loading the 1985–present archive…</p>`;
  const c = histCell(p.lat, p.lon); if (c < 0) return `<p class="empty">No archive data at this point.</p>`;
  const ys = HIST.years, ny = ys.length, pl = placeName(p.lat, p.lon), [cla, clo] = gHist.center(c);
  const am = ys.map((y, i) => A.annMean[c * ny + i]);
  const tr = trendOf(ys, i => am[i]);
  let base = 0, bn = 0; for (let d = 0; d < 366; d++) { const v = A.clim[c * 366 + d]; if (ok(v)) { base += v; bn++; } } base /= bn;
  let wi = -1; am.forEach((v, i) => { if (ok(v) && (wi < 0 || v > am[wi])) wi = i; });
  const dh = ys.map((y, i) => A.annDhw[c * ny + i]), mh = ys.map((y, i) => A.annMhw[c * ny + i]);
  let di = 0; dh.forEach((v, i) => { if (v > dh[di]) di = i; });
  // this year so far vs normal
  const r0 = pd(HIST.recent0), nr = HIST.nrecent, cy = ys[ny - 1]; let sa = 0, sn = 0;
  for (let i = 0; i < nr; i++) { const d = new Date(r0.getTime() + i * DAY); if (d.getUTCFullYear() !== cy) continue; const v = A.recent[c * nr + i], cl = A.clim[c * 366 + doy366(d.toISOString().slice(0, 10)) - 1]; if (ok(v) && ok(cl)) { sa += v - cl; sn++; } }
  const ytd = sn ? sa / sn : NaN;
  const warmed = tr.slope * (ys[ny - 1] - ys[0]);
  let h = `<div class="pt-head"><span class="kick">PAST YEARS · ${ys[0]}–${cy}</span><h2>${esc(pl.name)}</h2><p>0.25° archive cell centred ${fmtLatLon(cla, clo)} · NOAA CoralTemp, daily since ${fDate(HIST.start)}</p></div>`;
  h += `<dl class="facts" style="margin-top:18px">
    <div><dt>Warming trend</dt><dd>${fD(tr.slope * 10, 2)}<small>${U.s}/decade</small></dd></div>
    <div><dt>Warmer since ${ys[0]}</dt><dd>${fD(warmed, 1)}<small>${U.s}</small></dd></div>
    <div><dt>1991–2020 average</dt><dd>${fT(base, 2)}<small>${U.s}</small></dd></div>
    <div><dt>Warmest year</dt><dd>${wi >= 0 ? ys[wi] : '–'}<small>${wi >= 0 ? fT(am[wi], 2) + ' ' + U.s : ''}</small></dd></div>
    <div><dt>${cy} so far vs normal</dt><dd>${fD(ytd, 2)}<small>${U.s}</small></dd></div>
    <div><dt>Highest heat stress</dt><dd>${dh[di].toFixed(1)}<small>°C-wk · ${ys[di]}</small></dd></div>
  </dl>`;
  const trendLine = ok(tr.slope) ? [[0, tr.a + tr.slope * ys[0]], [ny - 1, tr.a + tr.slope * ys[ny - 1]]].map(([i, v]) => [i, U.t(v)]) : null;
  h += `<div class="sub">Annual mean temperature <span>${ok(tr.se) ? `trend ${fD(tr.slope * 10, 2)} ± ${(1.96 * U.d(tr.se * 10)).toFixed(2)} ${U.s}/decade (95%)` : ''}</span></div><div class="chart">${bars(am.map(v => ok(v) ? U.t(v) : NaN), ys.map(String), { color: (v) => rampRgb('anom', (state.units === 'F' ? (v - 32) * 5 / 9 : v) - base), line: trendLine, fmt: t => t.toFixed(1), tip: v => `${v.toFixed(2)} ${U.s}`, lastLabel: false })}</div><div class="key"><span><i class="k-tr"></i>Linear trend</span><span>Bars coloured by difference from the 1991–2020 average. ${cy} is incomplete and left out.</span></div>`;
  h += `<div class="sub">Every month since ${ys[0]} <span>difference from the 1991–2020 normal</span></div><div class="chart">${heatmap(c)}<div class="rampbar" style="height:7px;border-radius:5px;margin:8px 30px 0;background:${rampCss('anom')}"></div><div class="key" style="justify-content:space-between;margin:3px 26px 0"><span>${fD(-2, 0)} ${U.s}</span><span>normal</span><span>${fD(2, 0)} ${U.s}</span></div></div>`;
  const yc = chartYear(c);
  h += `<div class="sub">${yc.y1} compared with normal <span>daily</span></div><div class="chart">${yc.svg}</div><div class="key"><span><i></i>${yc.y1}</span><span><i class="k-ls"></i>${yc.y1 - 1}</span><span><i class="k-cl"></i>Normal</span><span><i class="k-p9"></i>90th percentile</span><span><i class="k-mh"></i>Heatwave</span></div>`;
  h += `<div class="sub">Seasonal cycle <span>range ${ys[0]}–${cy}, dots = ${cy}</span></div><div class="chart">${chartSeason(c, new Date().getUTCMonth())}</div>`;
  h += `<div class="sub">Peak coral heat stress each year <span>Degree Heating Weeks</span></div><div class="chart">${bars(dh, ys.map(String), { lo: 0, base: 0, color: v => v >= 8 ? '#a41a22' : v >= 4 ? '#e8302a' : v > 0 ? '#f8b133' : '#6aa8b8', fmt: t => t, tip: v => `${v.toFixed(1)} °C-weeks`, hlines: [[4, 'thr', 'bleaching likely'], [8, 'thr', 'severe']] })}</div>`;
  h += `<div class="sub">Marine heatwave days each year</div><div class="chart">${bars(mh, ys.map(String), { lo: 0, base: 0, h: 120, color: (v, i) => MHW[Math.max(1, A.annCat[c * ny + i] | 0)][1], fmt: t => t, tip: v => `${v} days` })}</div>`;
  h += `<div class="acts"><button class="btn" id="csvMonthly"><svg viewBox="0 0 16 16"><path d="M8 2v8m-3-3 3 3 3-3M3 13h10"/></svg>Monthly CSV</button><button class="btn" id="csvAnnual"><svg viewBox="0 0 16 16"><path d="M8 2v8m-3-3 3 3 3-3M3 13h10"/></svg>Annual CSV</button><button class="btn" id="copyLink">Copy link</button></div>`;
  h += `<p class="note">Archive: NOAA Coral Reef Watch CoralTemp v3.1, sampled every 0.25° (the 5 km pixel at the cell centre). Normal = 1991–2020 daily climatology; heatwaves follow Hobday et al. (2016); heat stress uses the NOAA Coral Reef Watch method with the local maximum monthly mean. Trend is an ordinary least-squares fit to complete years.</p>`;
  return h;
}

const ADVICE = [
  ['No warning', ['Normal reef use. Sea temperatures are within the usual range for the season.']],
  ['Watch', ['Water is warmer than usual. Dive centres, resorts and reef monitors: start routine checks for pale or bleached corals and note depth and location.', 'Avoid adding stress to reefs: no anchoring on coral, careful fin control, no touching or standing on corals.']],
  ['Warning', ['Bleaching is possible. Increase reef checks and photograph any pale or white corals with date, depth and site.', 'Postpone non-essential coral gardening, transplanting and reef works; limit sediment and wastewater reaching reefs.', 'Keep snorkellers off shallow reef flats, especially at low tide on calm, sunny days.']],
  ['Alert', ['Significant bleaching is likely. Document bleaching extent (% of colonies, depth, species) and share observations with the Maldives Marine Research Institute.', 'Suspend coral transplanting and nursery work; shade or move nursery frames deeper if possible.', 'Reduce all local pressures on reefs until temperatures fall.']],
  ['Severe alert', ['Severe bleaching and coral mortality are likely. Continue documenting impacts and plan follow-up surveys for 2–6 months after the heat passes.', 'Coordinate with the Maldives Marine Research Institute and the Environmental Protection Agency on response and recovery monitoring.']],
];
function paneWarn() {
  if (!WARN) return `<p class="empty">No warnings file found. Run tools/sst_update.py.</p>`;
  const N = WARN.national, sv = Math.max(sevOf(N.peak, N.mhwPeak), sevOf(N.now, N.mhwNow)), S_ = SEV[sv];
  const last = WARN.atolls[0] && WARN.atolls[0].fc ? WARN.atolls[0].fc[WARN.atolls[0].fc.length - 1].date : null;
  let h = `<div class="wcard" style="--w1:${S_.w1};--w2:${S_.w2}"><div class="wk">MALDIVES · ${S_.name.toUpperCase()}</div><h3>${esc(N.headline)}</h3><p>Issued ${new Date(WARN.issued).toLocaleString('en-GB', { timeZone: 'Indian/Maldives', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} Maldives time. Satellite data to ${fShort(WARN.lastObs)}${last ? `, forecast to ${fShort(last)}` : ''}.</p><div class="row">${chip(LVL, N.now, false)}${N.mhwNow ? chip(MHW, N.mhwNow, false) : ''}${N.peak > N.now ? `<span class="chip">next 10 days: ${esc(LVL[N.peak][0])}</span>` : ''}</div></div>`;
  const rows = WARN.atolls.slice().sort((a, b) => sevOf(b.peak.level, b.peak.mhw) - sevOf(a.peak.level, a.peak.mhw) || b.now.anom - a.now.anom);
  h += `<ul class="wlist"><li class="hd"><span>ATOLL</span><span>NOW</span><span>NEXT 10 DAYS</span></li>`;
  for (const a of rows) {
    const nsv = sevOf(a.now.level, a.now.mhw), psv = sevOf(a.peak.level, a.peak.mhw);
    const sub = `${fT(a.now.sst)} ${U.s} · ${fD(a.now.anom)} · DHW ${ok(a.now.dhw) ? a.now.dhw.toFixed(1) : '–'}`;
    h += `<li data-atoll="${a.id}" title="${esc(a.status)}"><span class="nm">${esc(a.name)}<small>${esc(sub)}</small></span>${chip(SEV.map(s => [s.name, s.chip, '#fff']), nsv)}${chip(SEV.map(s => [s.name, s.chip, '#fff']), psv)}</li>`;
  }
  h += `</ul>`;
  const adv = ADVICE[sv];
  h += `<div class="advice"><h4>What to do · ${adv[0]}</h4><ul>${adv[1].map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>`;
  h += `<div class="sub">How levels are set</div><div class="lvlkey">${SEV.map((s, i) => `<span><i style="background:${s.chip}"></i><b>${s.name}</b>${['No heat stress', 'Bleaching Watch, or a moderate or strong marine heatwave', 'Bleaching Warning, or a severe or extreme marine heatwave', 'Bleaching Alert Level 1: significant bleaching likely', 'Bleaching Alert Level 2 or higher: severe bleaching and mortality likely'][i]}</span>`).join('')}</div>`;
  h += `<p class="note">An atoll's level is the level reached by at least 10% of its waters (as NOAA does for its regional stations). Atoll areas are approximate boxes. Alert levels describe heat stress, not observed bleaching.</p>`;
  h += `<div class="acts"><a class="btn" href="bulletin.html">Printable bulletin</a><a class="btn" href="warnings.json" download>warnings.json</a></div>`;
  h += `<p class="note">This is an experimental research product, not an official warning. For official advice contact the <a href="https://www.mmri.gov.mv/" target="_blank" rel="noopener">Maldives Marine Research Institute</a> or the <a href="https://www.meteorology.gov.mv/" target="_blank" rel="noopener">Maldives Meteorological Service</a>.</p>`;
  return h;
}

function renderPane() {
  const pane = $('#pane'), top = pane.scrollTop;
  pane.innerHTML = state.tab === 'warn' ? paneWarn() : state.tab === 'years' ? paneYears() : panePoint();
  if (state.tab === 'point') pane.scrollTop = top;
  $('#paneLabel').textContent = state.tab === 'warn' ? 'WARNINGS & ALERTS' : state.tab === 'years' ? 'CLIMATE HISTORY' : 'LOCATION INSIGHTS';
  $('#paneCount').textContent = `0${['point', 'years', 'warn'].indexOf(state.tab) + 1} / 03`;
  const lc = $('#liveChart'); if (lc && state.point) hoverChart(lc, pointSeries(state.point.lat, state.point.lon));
  const on = (sel, fn) => { const e = pane.querySelector(sel); if (e) e.onclick = fn; };
  on('#csvPoint', downloadPoint); on('#csvMonthly', downloadMonthly); on('#csvAnnual', downloadAnnual);
  on('#copyLink', ev => { syncHash(); const b = ev.currentTarget; (navigator.clipboard ? navigator.clipboard.writeText(location.href) : Promise.reject()).then(() => { b.lastChild.textContent = 'Link copied'; }, () => { prompt('Copy this link', location.href); }); });
  pane.querySelectorAll('[data-goto]').forEach(b => { b.onclick = () => setTab(b.dataset.goto); });
  pane.querySelectorAll('[data-atoll]').forEach(li => { li.onclick = () => goAtoll(li.dataset.atoll); });
  // grip summary for phones
  if (state.point) {
    const S = state.mode === 'live' ? pointSeries(state.point.lat, state.point.lon)[state.ti] : null;
    $('#gripText').textContent = S && ok(S.sst) ? `${fT(S.sst)} ${U.s} · ${placeName(state.point.lat, state.point.lon).name}` : placeName(state.point.lat, state.point.lon).name;
  }
}
let paneTimer = 0;
function paneSoon() { if (!paneTimer) paneTimer = setTimeout(() => { paneTimer = 0; renderPane(); }, 120); }
function setTab(t) {
  state.tab = t; $$('.tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  if (t === 'years') ensureHistory().then(renderPane);
  renderPane(); $('#pane').scrollTop = 0; syncHash();
  const pn = $('#panel'); if (matchMedia('(max-width:860px)').matches && pn.dataset.sheet === 'peek') pn.dataset.sheet = 'half';
}

/* ------------------------------------------------------------ downloads -- */
function downloadPoint() {
  const p = state.point, S = pointSeries(p.lat, p.lon);
  const rows = [['date', 'source', 'sst_C', 'anomaly_C', 'hotspot_C', 'dhw_Cweeks', 'alert_level', 'mhw_category', 'normal_C', 'p90_C']];
  for (const o of S) rows.push([o.day, o.src === 'fc' ? 'forecast' : 'satellite', o.sst, o.anom, o.hs, o.dhw, ok(o.lvl) ? LVL[o.lvl | 0][0] : '', ok(o.mhw) ? MHW[o.mhw | 0][0] : '', o.clim, o.p90].map(v => typeof v === 'number' ? (ok(v) ? v.toFixed(2) : '') : v));
  save(csvBlob(rows), `hoonu_${p.lat.toFixed(3)}N_${p.lon.toFixed(3)}E_${frames[nObs - 1].day}.csv`);
}
function downloadMonthly() {
  const c = histCell(state.point.lat, state.point.lon), rows = [['month', 'sst_C', 'normal_1991_2020_C', 'anomaly_C']];
  for (let m = 0; m < A.nm; m++) { const [y, mo] = A.monthKey(m), v = A.monthly[c * A.nm + m], cl = A.mclim[c * 12 + mo]; rows.push([`${y}-${String(mo + 1).padStart(2, '0')}`, ok(v) ? v.toFixed(2) : '', cl.toFixed(2), ok(v) ? (v - cl).toFixed(2) : '']); }
  const [la, lo] = gHist.center(c); save(csvBlob(rows), `hoonu_monthly_${la.toFixed(3)}N_${lo.toFixed(3)}E.csv`);
}
function downloadAnnual() {
  const c = histCell(state.point.lat, state.point.lon), ny = A.ny, rows = [['year', 'mean_sst_C', 'max_dhw_Cweeks', 'mhw_days', 'max_mhw_category']];
  HIST.years.forEach((y, i) => rows.push([y, ok(A.annMean[c * ny + i]) ? A.annMean[c * ny + i].toFixed(2) : '', A.annDhw[c * ny + i].toFixed(1), A.annMhw[c * ny + i] | 0, MHW[A.annCat[c * ny + i] | 0][0]]));
  const [la, lo] = gHist.center(c); save(csvBlob(rows), `hoonu_annual_${la.toFixed(3)}N_${lo.toFixed(3)}E.csv`);
}

/* ------------------------------------------------------------ selection -- */
function selectPoint(lat, lon, opt = {}) {
  state.point = { lat: +lat, lon: +lon };
  if (!pickMarker) pickMarker = L.marker([lat, lon], { icon: L.divIcon({ className: 'pick-ic', html: '<div></div>', iconSize: [0, 0] }), interactive: false, keyboard: false }).addTo(map);
  else pickMarker.setLatLng([lat, lon]);
  $('#mapHelper').style.opacity = 0;
  if (opt.tab) setTab(opt.tab); else renderPane();
  const pn = $('#panel'); if (!opt.quiet && matchMedia('(max-width:860px)').matches && pn.dataset.sheet === 'peek') pn.dataset.sheet = 'half';
  syncHash();
}

/* ------------------------------------------------------------ time ------- */
function nT() { return state.mode === 'live' ? frames.length : (A ? A.nm : 1); }
function setTime(i, quiet) {
  i = Math.max(0, Math.min(nT() - 1, i));
  if (state.mode === 'live') state.ti = i; else state.mi = i;
  drawMap(); updateTimeUI();
  if (!quiet) syncHash();
  if (state.tab === 'point') paneSoon();
}
function updateTimeUI() {
  const n = nT(), i = state.mode === 'live' ? state.ti : state.mi;
  $('#thumb').style.left = (n > 1 ? i / (n - 1) * 100 : 0) + '%';
  $('#track').setAttribute('aria-valuemax', n - 1); $('#track').setAttribute('aria-valuenow', i);
  if (state.mode === 'live') {
    const f = frames[i];
    $('#tMain').textContent = fDay(f.day);
    const sp = $('#tSub'); sp.textContent = f.src === 'fc' ? `forecast · day ${i - nObs + 1}` : i === nObs - 1 ? 'latest satellite' : `satellite · ${nObs - 1 - i} d ago`;
    sp.className = f.src === 'fc' ? 'fc' : '';
    $('#daySel').value = String(i);
    $('#latestBtn').hidden = i === nObs - 1;
    $('#prevDay').disabled = i === 0; $('#nextDay').disabled = i === n - 1;
  } else if (A) {
    const [y, m] = A.monthKey(i);
    $('#tMain').textContent = state.alayer === 'trend' ? `${HIST.years[0]}–` : state.alayer === 'adhw' ? String(y) : `${MON[m]} ${y}`;
    $('#tSub').textContent = state.alayer === 'trend' ? 'whole record' : state.alayer === 'adhw' ? 'year' : 'monthly mean'; $('#tSub').className = '';
    $('#monSel').value = String(m); $('#yearSel').value = String(y);
    $('#latestBtn').hidden = i === n - 1;
  }
}
function renderTimeline() {
  const ticks = $('#ticks'), spark = $('#spark'), n = nT();
  let th = '', sp = '';
  const W = $('#track').clientWidth || 600;
  if (state.mode === 'live') {
    const step = W / n < 22 ? (W / n < 12 ? 7 : 3) : 1;
    frames.forEach((f, i) => {
      const x = i / (n - 1) * 100, d = pd(f.day);
      const maj = d.getUTCDate() === 1 || i === nObs;
      th += `<i class="${maj ? 'maj' : ''}" style="left:${x}%"></i>`;
      if (i % step === 0 && i > 0 && i < n - 1) th += `<b class="${i === nObs ? 'day' : ''}" style="left:${x}%">${d.getUTCDate() === 1 || i === step ? `${d.getUTCDate()} ${MON[d.getUTCMonth()]}` : d.getUTCDate()}</b>`;
    });
    // domain-mean anomaly sparkline
    const vals = frames.map(f => { const a = layerArr(f.src, 'anom', f.k); let s = 0, c = 0; for (let k = 0; k < a.length; k += 3) if (a[k] === a[k]) { s += a[k]; c++; } return c ? s / c : NaN; });
    const fin = vals.filter(isFinite), lo = Math.min(-0.2, ...fin), hi = Math.max(0.2, ...fin);
    sp = `<path d="M0,26${vals.map((v, i) => `L${(i / (n - 1) * 100).toFixed(2)},${(26 - (v - lo) / (hi - lo) * 24).toFixed(2)}`).join('')}L100,26Z"/>`;
    spark.setAttribute('viewBox', '0 0 100 26');
    const fz = $('#fcZone'); fz.hidden = nObs >= n; fz.style.left = ((nObs - 0.5) / (n - 1) * 100) + '%';
    const nm = $('#nowMark'); nm.hidden = nObs >= n; nm.style.left = ((nObs - 0.5) / (n - 1) * 100) + '%';
    $('#timeIntro').innerHTML = `SST TIMELINE<small>${nObs} days satellite · ${n - nObs} days forecast</small>`;
  } else if (A) {
    for (let m = 0; m < n; m++) {
      const [y, mo] = A.monthKey(m), x = m / (n - 1) * 100;
      if (mo === 0) { th += `<i class="${y % 5 === 0 ? 'maj' : ''}" style="left:${x}%"></i>`; if (y % (W < 500 ? 10 : 5) === 0 && x > 2 && x < 98) th += `<b style="left:${x}%">${y}</b>`; }
    }
    // domain-mean monthly anomaly bars
    const bw = 100 / n;
    for (let m = 0; m < n; m++) {
      let s = 0, c = 0; const cm = A.monthKey(m)[1];
      for (let k = 0; k < A.nc; k++) { const v = A.monthly[k * A.nm + m] - A.mclim[k * 12 + cm]; if (v === v) { s += v; c++; } }
      const v = c ? s / c : 0, hgt = Math.min(13, Math.abs(v) * 9);
      sp += `<rect class="${v >= 0 ? 'p' : 'n'}" x="${(m * bw).toFixed(3)}" y="${v >= 0 ? 13 - hgt : 13}" width="${(bw * 0.9).toFixed(3)}" height="${hgt.toFixed(2)}"/>`;
    }
    spark.setAttribute('viewBox', '0 0 100 26');
    $('#fcZone').hidden = true; $('#nowMark').hidden = true;
    $('#timeIntro').innerHTML = `ARCHIVE<small>Monthly · ${HIST.years[0]}–${HIST.years[HIST.years.length - 1]}</small>`;
  }
  ticks.innerHTML = th; spark.innerHTML = sp;
  updateTimeUI();
}
let playT = 0, lastStep = 0;
function setPlaying(on) {
  state.playing = on; document.body.classList.toggle('playing', on);
  $('#playBtn').setAttribute('aria-label', on ? 'Pause' : 'Play');
  if (on) { if ((state.mode === 'live' ? state.ti : state.mi) >= nT() - 1) setTime(0, true); lastStep = 0; playT = requestAnimationFrame(loop); }
  else { cancelAnimationFrame(playT); syncHash(); renderPane(); }
}
function loop(t) {
  if (!state.playing) return;
  const dtv = state.mode === 'live' ? 550 : 140;
  if (t - lastStep > dtv) {
    lastStep = t; const i = (state.mode === 'live' ? state.ti : state.mi) + 1;
    if (i >= nT()) { setPlaying(false); return; }
    setTime(i, true);
  }
  playT = requestAnimationFrame(loop);
}

/* ------------------------------------------------------------ header ----- */
function renderLayers() {
  const list = state.mode === 'live' ? LIVE_LAYERS : ARCH_LAYERS, cur = state.mode === 'live' ? state.layer : state.alayer;
  $('#layers').innerHTML = list.map((l, i) => `${state.mode === 'live' && i === 4 ? '<hr>' : ''}<button data-layer="${l.id}" aria-pressed="${l.id === cur}"><i style="background:${l.ramp ? rampCss(l.ramp) : l.sw}"></i>${esc(l.name)}</button>`).join('');
  placeLegend();
  $$('#layers button').forEach(b => { b.onclick = () => { if (state.mode === 'live') state.layer = b.dataset.layer; else state.alayer = b.dataset.layer; renderLayers(); drawMap(); updateTimeUI(); syncHash(); }; });
}
function renderHeader() {
  $('#daySel').innerHTML = frames.map((f, i) => `<option value="${i}">${fDay(f.day)}${f.src === 'fc' ? ' · forecast' : i === nObs - 1 ? ' · latest' : ''}</option>`).join('');
  const up = new Date(META.updated), age = (Date.now() - up) / 36e5;
  const upS = up.toLocaleString('en-GB', { timeZone: 'Indian/Maldives', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const ri = $('#runInfo');
  if (age > 48) { ri.className = 'run stale'; ri.innerHTML = `Not updated since ${upS}. Values may be out of date.`; }
  else { ri.className = 'run'; ri.innerHTML = `Satellite to <b>${fShort(META.lastObs)}</b>${FC ? ` · forecast to <b>${fShort(FC.days[FC.days.length - 1])}</b>` : ' · forecast unavailable'}<br>Updated ${upS} Maldives time`; }
  $('#atollSel').innerHTML = '<option value="">Go to atoll…</option>' + META.atolls.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('');
}
function renderArchPick() {
  if (!HIST) return;
  $('#monSel').innerHTML = MONL.map((m, i) => `<option value="${i}">${m}</option>`).join('');
  $('#yearSel').innerHTML = HIST.years.slice().reverse().map(y => `<option>${y}</option>`).join('');
}
function renderRibbon() {
  const rb = $('#ribbon'); let html = '';
  if (META.demo) html += `<div class="ribbon demo"><span class="rb-ico"><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.5"/><path d="M8 7v4M8 4.6v.1"/></svg></span><span class="rb-txt"><strong>Demonstration data.</strong> Everything on this page is synthetic.<span class="rb-long"> Run <code>python tools/sst_update.py</code> to load real NOAA and Copernicus data.</span></span></div>`;
  if (WARN) {
    const N = WARN.national, sv = Math.max(sevOf(N.peak, N.mhwPeak), sevOf(N.now, N.mhwNow));
    if (sv > 0) {
      const S_ = SEV[sv];
      html += `<div class="ribbon" style="--rb-bg:${S_.bg};--rb-ink:${S_.ink};--rb-chip:${S_.chip};--rb-chip-ink:${sv >= 3 ? '#fff' : '#2a1a00'}"><span class="rb-ico"><svg viewBox="0 0 16 16"><path d="M8 1.8 15 14H1z"/><path d="M8 6v4M8 12v.1"/></svg></span><span class="rb-txt"><strong>${S_.name}:</strong>${esc(N.headline)}<small>Experimental heat-stress outlook from satellite data and a 10-day ocean forecast.</small></span><button id="rbBtn">View warnings</button></div>`;
      const dot = $('#warnDot'); dot.hidden = false; dot.style.setProperty('--dot', S_.chip);
    }
  }
  rb.outerHTML = `<div id="ribbon">${html}</div>`;
  const b = $('#rbBtn'); if (b) b.onclick = () => setTab('warn');
}

async function ensureHistory() {
  if (HIST) return HIST;
  HIST = await loadScript('history');
  if (HIST) { gHist = new Grid(HIST.grid); prepArchive(); renderArchPick(); state.mi = A.nm - 1; }
  return HIST;
}
async function setMode(m) {
  state.mode = m; setPlaying(false);
  $$('.seg.mode button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
  $('#livePick').hidden = m !== 'live'; $('#archPick').hidden = m !== 'archive';
  if (m === 'archive') { $('#mapMsg').hidden = !!HIST; if (!HIST) { $('#mapMsg').innerHTML = '<h2>Loading the archive…</h2><p>Monthly sea temperature since 1985.</p>'; } await ensureHistory(); $('#mapMsg').hidden = true; }
  renderLayers(); renderTimeline(); drawMap(); drawMarkers(); renderPane(); syncHash();
}

/* ------------------------------------------------------------ hash ------- */
function syncHash() {
  const p = new URLSearchParams();
  p.set('m', state.mode);
  if (state.mode === 'live') { p.set('l', state.layer); if (frames[state.ti]) p.set('d', frames[state.ti].day); }
  else { p.set('l', state.alayer); if (A) { const [y, m] = A.monthKey(state.mi); p.set('d', `${y}-${String(m + 1).padStart(2, '0')}`); } }
  if (state.point) p.set('p', `${state.point.lat.toFixed(3)},${state.point.lon.toFixed(3)}`);
  if (state.tab !== 'point') p.set('t', state.tab);
  history.replaceState(null, '', '#' + p.toString());
}
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1)), o = {};
  for (const k of ['m', 'l', 'd', 'p', 't']) if (p.get(k)) o[k] = p.get(k);
  return o;
}

/* ------------------------------------------------------------ UI binding - */
function bindUI() {
  $$('.seg.mode button').forEach(b => { b.onclick = () => setMode(b.dataset.mode); });
  $('#prevDay').onclick = () => setTime(state.ti - 1); $('#nextDay').onclick = () => setTime(state.ti + 1);
  $('#daySel').onchange = e => setTime(+e.target.value);
  $('#prevMon').onclick = () => setTime(state.mi - 1); $('#nextMon').onclick = () => setTime(state.mi + 1);
  const ym = () => { const y = +$('#yearSel').value, m = +$('#monSel').value; setTime((y - A.y0) * 12 + m - A.m0); };
  $('#monSel').onchange = ym; $('#yearSel').onchange = ym;
  $('#atollSel').onchange = e => { if (e.target.value) goAtoll(e.target.value); e.target.value = ''; };
  $('#latestBtn').onclick = () => setTime(state.mode === 'live' ? nObs - 1 : nT() - 1);
  $('#stepBack').onclick = () => setTime((state.mode === 'live' ? state.ti : state.mi) - 1);
  $('#stepFwd').onclick = () => setTime((state.mode === 'live' ? state.ti : state.mi) + 1);
  $('#playBtn').onclick = () => setPlaying(!state.playing);
  $$('[data-units]').forEach(b => { b.onclick = () => { state.units = b.dataset.units; store.set('hoonu-units', state.units); $$('[data-units]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); drawMap(); renderPane(); }; });
  const th = store.get('hoonu-theme'); if (th) document.documentElement.dataset.theme = th;
  $('#themeBtn').onclick = () => {
    const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'light' : 'dark'; store.set('hoonu-theme', document.documentElement.dataset.theme);
  };
  $('#discBtn').onclick = () => $('#disc').showModal();
  $$('.tabs button').forEach(b => { b.onclick = () => setTab(b.dataset.tab); });
  $('#grip').onclick = () => { const p = $('#panel'); p.dataset.sheet = { peek: 'half', half: 'full', full: 'peek' }[p.dataset.sheet]; };
  // options
  $('#optBtn').onclick = e => { e.stopPropagation(); const p = $('#optPop'); p.hidden = !p.hidden; $('#optBtn').setAttribute('aria-expanded', String(!p.hidden)); };
  document.addEventListener('click', e => { if (!e.target.closest('#optPop') && !e.target.closest('#optBtn')) $('#optPop').hidden = true; });
  $$('input[name=basemap]').forEach(r => { r.onchange = () => { setBasemap(r.value); store.set('hoonu-base', r.value); }; });
  $('#optBadges').onchange = e => { state.badges = e.target.checked; drawMarkers(); };
  $('#optLabels').onchange = e => { state.labels = e.target.checked; drawMarkers(); };
  $('#optSmooth').onchange = e => { state.smooth = e.target.checked; drawMap(); };
  $('#optAlpha').oninput = e => { state.alpha = e.target.value / 100; if (overlay) overlay.setOpacity(state.alpha); };
  // timeline track
  const tr = $('#track'); let drag = false;
  const at = ev => { const r = tr.getBoundingClientRect(); return Math.round((ev.clientX - r.left) / r.width * (nT() - 1)); };
  tr.addEventListener('pointerdown', ev => { drag = true; tr.setPointerCapture(ev.pointerId); setPlaying(false); setTime(at(ev), true); });
  tr.addEventListener('pointermove', ev => { if (drag) setTime(at(ev), true); });
  tr.addEventListener('pointerup', () => { drag = false; syncHash(); renderPane(); });
  tr.addEventListener('keydown', ev => {
    const i = state.mode === 'live' ? state.ti : state.mi;
    if (ev.key === 'ArrowLeft') setTime(i - 1); else if (ev.key === 'ArrowRight') setTime(i + 1);
    else if (ev.key === 'Home') setTime(0); else if (ev.key === 'End') setTime(nT() - 1); else return;
    ev.preventDefault();
  });
  document.addEventListener('keydown', ev => {
    if (ev.target.closest('input,select,textarea,[role=slider]')) return;
    if (ev.key === ' ' && !ev.target.closest('button')) { ev.preventDefault(); setPlaying(!state.playing); }
  });
  window.addEventListener('resize', () => { clearTimeout(window._rt); window._rt = setTimeout(() => { renderTimeline(); map.invalidateSize(); }, 150); });
}

/* ------------------------------------------------------------ boot ------- */
async function boot() {
  if (!META) { document.body.innerHTML = '<p style="padding:2rem">No data found. Run <code>python tools/sst_update.py</code> first.</p>'; return; }
  const u = store.get('hoonu-units'); if (u) { state.units = u; $$('[data-units]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.units === u))); }
  const bm = store.get('hoonu-base'); if (bm && BASEMAPS[bm]) { state.basemap = bm; const r = document.querySelector(`input[name=basemap][value=${bm}]`); if (r) r.checked = true; }
  bindUI(); bindLegend(); initMap(); renderRibbon();
  $('#mapMsg').hidden = false; $('#mapMsg').innerHTML = '<h2>Loading sea temperatures…</h2><p>Satellite data and forecast.</p>';
  [OBS, FC] = await Promise.all([loadScript('obs'), loadScript('fc')]);
  if (!OBS) { $('#mapMsg').innerHTML = '<h2>No data yet</h2><p>Run <code>python tools/sst_update.py</code> to download the latest sea temperatures.</p>'; return; }
  gObs = new Grid(OBS.grid); if (FC) gFc = new Grid(FC.grid);
  frames = OBS.days.map((d, k) => ({ day: d, src: 'obs', k }));
  nObs = frames.length;
  if (FC) FC.days.forEach((d, k) => frames.push({ day: d, src: 'fc', k }));
  state.ti = nObs - 1;
  renderHeader(); renderLayers();
  $('#mapMsg').hidden = true;
  map.invalidateSize(); map.fitBounds(MV, { padding: [10, 10], animate: false }); drawMarkers();
  new ResizeObserver(() => map.invalidateSize()).observe($('#map'));
  const hs = readHash();
  if (hs.m === 'archive') { state.alayer = ARCH_LAYERS.some(l => l.id === hs.l) ? hs.l : 'msst'; }
  else { if (LIVE_LAYERS.some(l => l.id === hs.l)) state.layer = hs.l; const i = frames.findIndex(f => f.day === hs.d); if (i >= 0) state.ti = i; }
  if (hs.t) state.tab = ['point', 'years', 'warn'].includes(hs.t) ? hs.t : 'point';
  renderLayers(); renderTimeline(); drawMap();
  await ensureHistory();
  if (hs.m === 'archive' && A) {
    if (hs.d) { const [y, m] = hs.d.split('-').map(Number); const mi = (y - A.y0) * 12 + (m - 1) - A.m0; if (mi >= 0 && mi < A.nm) state.mi = mi; }
    await setMode('archive');
  }
  const pt = hs.p ? hs.p.split(',').map(Number) : null;
  if (pt && pt.length === 2 && pt.every(isFinite)) { selectPoint(pt[0], pt[1], { quiet: true }); map.setView(pt, Math.max(map.getZoom(), 8), { animate: false }); setTimeout(() => { map.invalidateSize(); map.setView(pt, map.getZoom(), { animate: false }); }, 60); }
  else selectPoint(4.10, 73.45, { quiet: true });   // Malé area by default
  setTab(state.tab);
  if (!store.get('hoonu-disc')) { $('#disc').showModal(); store.set('hoonu-disc', '1'); }
}
boot();
})();
