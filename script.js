// ── 状態 ──────────────────────────────────────────────
// 基本のパレット（24色）。パソコンでは12列×2段、タブレット・スマホでは8列×3段で並ぶ
const PALETTE_COLORS = [
  '#ffffff','#d0d0d0','#888888','#444444','#000000','#5d4037',
  '#a0522d','#fab1a0','#ffeaa7','#fd79a8','#e91e8c','#c0392b',
  '#e74c3c','#e67e22','#f1c40f','#2ecc71','#27ae60','#1abc9c',
  '#81ecec','#74b9ff','#3498db','#2980b9','#2c3e50','#9b59b6',
];

let cols = 32, rows = 32;
let layers = [];         // layers[i] = {name, visible, cells}（i=0が最下層）。今のコマのレイヤー
let activeLayerIndex = 0;
// アニメーションのコマ。各コマがそれぞれのレイヤー一式を持つ。
// layers / activeLayerIndex は今のコマ（frames[currentFrame]）のものを指す
// （描画ツールなどは今までどおり layers だけを見ればよい）。frames[i].active は
// 今のコマ以外の、最後に選んでいたレイヤー（今のコマの分は activeLayerIndex が正しい）
let frames = [];         // frames[i] = { layers, active }
let currentFrame = 0;
let animFps = 8;         // 再生・GIFの速さ（1秒あたりのコマ数）
const MAX_FPS = 50;      // GIFの1コマの最短表示時間は0.02秒のため
const MIN_FRAME_DELAY = 20, MAX_FRAME_DELAY = 10000; // コマごとの表示時間（ミリ秒）の範囲
// コマの一覧（anim.js）に変化を知らせる。anim.js が window.onFrames〜 を用意する
let layerNameCounter = 1;
let cells = [];          // アクティブレイヤーのcellsへの参照。cells[row][col] = '#rrggbb' or null
let history = [];
let zoom = 1;
let currentTool = 'pen';
let currentColor = '#3a3a38';
let convertMethod = 'mode';
let convertColorCount = 32;
let showGrid = true;
let uploadedImage = null;
let isPainting = false;
let lastCell = null;
// Shift＋クリックの直線の始点：ペン・消しゴムで最後に描いたマス（まだ描いていなければ null）
let lastPaintPoint = null;
// Shift・Alt を押しているか（押した瞬間に、カーソルを動かさなくても表示を切り替えるため）
// 左右対称・上下対称で描くか（両方オンで4つに対称。setCell が使う）
let symH = false; // 左右対称（縦の軸で左右を写す）
let symV = false; // 上下対称（横の軸で上下を写す）
let shiftHeld = false;
let shiftBend = 0; // Shift＋クリックの線の曲がり具合（線の長さに対する、真ん中のふくらみの割合。＋−で向き）
let altHeld = false;
let started = false;
// 市松模様（透明の目印）の四角1つが、横・縦それぞれ何マス分か。このブラウザに「横x縦」で覚えておく
// （前は正方形の1つの数だけを覚えていたので、数が1つだけなら横も縦も同じにする）
const CHECKER_SIZE_KEY = 'pixelart-checker-size';
const CHECKER_MAX = 64;
const clampChecker = n => Math.max(1, Math.min(CHECKER_MAX, Math.round(n) || 1));
let checkerW = 1, checkerH = 1;
try {
  const saved = String(localStorage.getItem(CHECKER_SIZE_KEY) || '1').split('x');
  checkerW = clampChecker(parseInt(saved[0], 10));
  checkerH = saved.length > 1 ? clampChecker(parseInt(saved[1], 10)) : checkerW;
} catch (err) { /* 読めなければ1マス */ }
let brushSize = 1;
let drawStyle = 'normal';
let detectLine = false;
let selectionMode = 'none'; // 'none', 'range', 'color'
let selectionMask = null;   // null = all editable, or bool[][]
let rangeStart = null;
let rangeSelectMode = 'rect'; // 'rect' = 四角で囲う, 'free' = 自分で指定
let rangePath = [];
let floating = null;        // 移動ツールで動かしている最中の選択範囲（詳細は「選択範囲の移動」参照）
let linkedLayers = new Set(); // 描画中のレイヤーといっしょに動かすレイヤー（「いっしょに動かすレイヤー」参照）
let layerLongPressAt = 0;     // レイヤーの一覧を長押しした時刻（直後のクリックで切り替えないように）
let moveDrag = null;        // 移動ツールのドラッグ状態
let scaleDrag = null;       // 拡大縮小のつまみをドラッグしている途中の状態（「拡大縮小」参照）
let scaleFramePending = false, scaleFrameShown = false; // 拡大縮小の枠：次の描き直しを待っているか、出しているか
let clipboard = null;       // コピー／切り取りした内容
let shapeType = 'circle'; // 'line', 'circle', 'rect', 'diamond', 'heart'
let shapeFill = true;
let shapeStart = null;
let heartImage = null; // ハート図形に使う差し替え用の画像（用意されていれば数式の代わりに使う）
(() => {
  const img = new Image();
  img.onload = () => { heartImage = img; };
  img.src = 'images/heart.png';
})();

// ── DOM ───────────────────────────────────────────────
const cBg  = document.getElementById('canvas-bg');
const cTrace = document.getElementById('canvas-trace');
const cOnion = document.getElementById('canvas-onion');
const cMain= document.getElementById('canvas-main');
const cPose = document.getElementById('canvas-pose'); // ボーンで動かしたポーズの下書き（bones.js）
const cOv  = document.getElementById('canvas-overlay');
const gridOverlay = document.getElementById('canvas-grid');
const wrap = document.getElementById('canvas-wrap');
const overlay = document.getElementById('start-overlay');
const statPos   = document.getElementById('stat-pos');
const statColor = document.getElementById('stat-color');
const statGrid  = document.getElementById('stat-grid');
const zoomLabel = document.getElementById('zoom-label');
const statZoom  = document.getElementById('stat-zoom');
// タブレット用レイアウトかどうか（判定は editor.html の head で行う）
const tabletUI = document.documentElement.classList.contains('tablet-ui');

// 1マスあたりのキャンバス上のピクセル数。
// 1マスは単色なので、拡大時の見た目の鮮明さは image-rendering: pixelated が
// 担保する（1マス=1ピクセルでも劣化しない）。ここで大きな値を使う理由は
// あくまで既定表示の大きさのためで、大きくするほどメモリを食うだけなので、
// グリッドが大きいときは小さくしてキャンバスの実サイズを1024px以内に収める。
function cellPx() {
  const n = Math.max(cols, rows);
  if (n <= 32)  return 14;
  if (n <= 64)  return 8;
  if (n <= 128) return 4;
  if (n <= 512) return 2;
  return 1;
}

// '#rrggbb' → ImageDataに1回で書き込める32bit値（リトルエンディアンのABGR）に
// 変換してキャッシュする。1024グリッドでは1回の再描画で100万マスを処理するため、
// 毎回パースしたり1バイトずつ書いたりすると重くなる。
const hexU32Cache = new Map();
function hexToU32(hex) {
  let v = hexU32Cache.get(hex);
  if (v === undefined) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    v = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
    hexU32Cache.set(hex, v);
  }
  return v;
}

// セル配列を「1マス=1ピクセル」の画像として組み立てるための作業用キャンバス。
// これを拡大コピーすることで、1マスずつ矩形を塗るより大幅に速く描画できる。
let scratchCanvas = null;
function getScratch() {
  if (!scratchCanvas) scratchCanvas = document.createElement('canvas');
  if (scratchCanvas.width !== cols || scratchCanvas.height !== rows) {
    scratchCanvas.width = cols;
    scratchCanvas.height = rows;
  }
  return scratchCanvas;
}

// レイヤーごとの描画結果（1マス=1ピクセルの画像）をキャッシュする。
// 描いている最中に変化するのはアクティブレイヤーだけなので、
// それ以外はキャッシュを使い回して再構築を省く。
// レイヤーオブジェクトをキーにしているため、並び替え・複製・削除では
// キャッシュがそのまま追従し、Undoや読み込みでレイヤーが作り直された
// 場合は自動的にキャッシュ無しとして再構築される。
const layerCanvasCache = new WeakMap();

function getLayerCanvas(layer, forceRebuild) {
  let entry = layerCanvasCache.get(layer);
  if (!entry) {
    entry = { canvas: document.createElement('canvas'), w: -1, h: -1 };
    layerCanvasCache.set(layer, entry);
    forceRebuild = true;
  }
  if (entry.w !== cols || entry.h !== rows) {
    entry.canvas.width = cols;
    entry.canvas.height = rows;
    entry.w = cols; entry.h = rows;
    forceRebuild = true;
  }
  if (forceRebuild) {
    const lctx = entry.canvas.getContext('2d');
    lctx.putImageData(layerImageData(lctx, layer.cells), 0, 0);
    entry.cells = layer.cells;
  }
  return entry.canvas;
}

// ── 描いている途中の描き直しを軽くする ──
// ペン・消しゴムで描いている間は、塗ったマスの範囲（paintDirty）だけを覚えておき、
// 今のレイヤーの絵のうちその範囲だけを作り直す（毎回キャンバス全体を作り直すと、大きいキャンバスで重い）。
// 全体を描き直す drawCells() を呼ぶと、覚えた範囲は捨てる（全体を作り直すので要らない）。
let paintDirty = null; // {c1, r1, c2, r2}
function markDirty(c1, r1, c2, r2) {
  const d = paintDirty;
  if (!d) { paintDirty = {c1, r1, c2, r2}; return; }
  if (c1 < d.c1) d.c1 = c1;
  if (r1 < d.r1) d.r1 = r1;
  if (c2 > d.c2) d.c2 = c2;
  if (r2 > d.r2) d.r2 = r2;
}
function drawPaintedCells() {
  const d = paintDirty;
  const active = layers[activeLayerIndex];
  const entry = active && layerCanvasCache.get(active);
  // 作り直しの元が今の絵と違う・範囲が広いときは、全体を描き直す
  if (!d || !entry || entry.w !== cols || entry.h !== rows || entry.cells !== active.cells
    || (d.c2 - d.c1 + 1) * (d.r2 - d.r1 + 1) > cols * rows / 2) {
    drawCells();
    return;
  }
  paintDirty = null;
  const w = d.c2 - d.c1 + 1, h = d.r2 - d.r1 + 1;
  const lctx = entry.canvas.getContext('2d');
  const img = lctx.createImageData(w, h);
  const buf = new Uint32Array(img.data.buffer);
  let i = 0;
  for (let r = d.r1; r <= d.r2; r++) {
    const row = active.cells[r];
    for (let c = d.c1; c <= d.c2; c++, i++) {
      const hex = row[c];
      if (hex) buf[i] = hexToU32(hex);
    }
  }
  lctx.putImageData(img, d.c1, d.r1);
  drawCells(true); // 今のレイヤーは作り直さずに、全部のレイヤーを重ね直す
}

// アクティブでないレイヤーの中身を直接書き換えたときに呼ぶ
function invalidateLayerCache(layer) {
  if (layer) layerCanvasCache.delete(layer);
}
function invalidateAllLayerCaches() {
  layers.forEach(l => layerCanvasCache.delete(l));
  frames.forEach(f => f.layers.forEach(l => layerCanvasCache.delete(l)));
}

// 1レイヤーぶんのセルを ImageData に詰める
function layerImageData(ctx, layerCells) {
  const img = ctx.createImageData(cols, rows);
  const buf = new Uint32Array(img.data.buffer); // 1マス=1要素として書き込む
  let i = 0;
  for (let r = 0; r < rows; r++) {
    const row = layerCells[r];
    for (let c = 0; c < cols; c++, i++) {
      const hex = row[c];
      if (hex) buf[i] = hexToU32(hex); // 空セルは透明のまま
    }
  }
  return img;
}

// ── 初期化 ────────────────────────────────────────────
function makeCells(c, r) {
  return Array.from({length: r}, () => Array(c).fill(null));
}

function makeLayer(name) {
  return { name, visible: true, opacity: 1, locked: false, cells: makeCells(cols, rows) };
}

function activeLayerLocked() {
  return layers[activeLayerIndex] && layers[activeLayerIndex].locked;
}

// アクティブレイヤーのcellsをグローバル変数cellsに同期する。
// 既存の描画ツール群はcellsを直接読み書きするため、この参照の付け替えで
// 「どのレイヤーに描くか」が切り替わる。
function syncActiveCells() {
  activeLayerIndex = Math.max(0, Math.min(layers.length - 1, activeLayerIndex));
  cells = layers[activeLayerIndex].cells;
  // 別のレイヤーに切り替えたら、移動中の選択範囲はその位置で確定する
  if (floating && floating.activeLayer !== layers[activeLayerIndex]) floating = null;
}

function initCells(c, r, keepOld) {
  invalidateAllLayerCaches(); // 全レイヤーのセル配列を作り直すため
  lastPaintPoint = null;      // 大きさが変わったら、Shift＋クリックの直線の始点は持ち越さない
  const oldCols = cols, oldRows = rows;
  cols = c; rows = r;
  if (keepOld && layers.length) {
    // 大きさは全部のコマで同じなので、どのコマのレイヤーも作り直す
    frames.forEach(f => f.layers.forEach(l => resizeLayerCells(l, oldCols, oldRows, c, r)));
  } else {
    layerNameCounter = 1;
    layers = [makeLayer(`レイヤー${layerNameCounter++}`)];
    activeLayerIndex = 0;
    frames = [{ layers, active: 0 }];
    currentFrame = 0;
    if (typeof onFramesReset === 'function') onFramesReset();
    if (window.boneApi) window.boneApi.importRig(null);
  }
  syncActiveCells();
  document.getElementById('stat-grid').textContent = `${cols}×${rows}`;
  updateLayerPanel();
  if (keepOld && window.onFramesChanged) window.onFramesChanged(); // 大きさが変わったので、どのコマの小さな絵も描き直す
}

// レイヤーの大きさを変える。縮めて外に出た所は捨てずに layer.offcut に取っておき、
// あとで大きくしたときに元どおり出す（64×64 → 32×32 → 64×64 で絵が消えないように）。
// offcut は「覚えている一番大きいキャンバス」の大きさの2次元配列で、今のキャンバスの外の所だけを使う。
// 中身は書き換えずに毎回作り直すので、「元に戻す」の記録やコマの複製と同じものを指していてよい。
function resizeLayerCells(l, oldCols, oldRows, c, r) {
  const old = l.cells, oc = l.offcut;
  // その位置の色：前のキャンバスの中なら今の絵、外なら前に取っておいた所
  const at = (ri, ci) => {
    if (ri < oldRows && ci < oldCols) return old[ri][ci];
    const v = oc && oc[ri] ? oc[ri][ci] : null;
    return v === undefined ? null : v;
  };
  l.cells = Array.from({length: r}, (_, ri) => Array.from({length: c}, (_, ci) => at(ri, ci)));
  // 新しいキャンバスの外になった所（と、もっと前から外だった所）を取っておく
  const h = Math.max(oldRows, oc ? oc.length : 0);
  const w = Math.max(oldCols, oc && oc[0] ? oc[0].length : 0);
  let kept = null;
  if (h > r || w > c) {
    let any = false;
    kept = Array.from({length: h}, (_, ri) => Array.from({length: w}, (_, ci) => {
      if (ri < r && ci < c) return null; // 今のキャンバスの中は cells にあるので持たない
      const v = at(ri, ci);
      if (v) any = true;
      return v;
    }));
    if (!any) kept = null;
  }
  l.offcut = kept;
}

// 下の色の上に上の色を不透明度alphaで重ねた色を返す。
// セルはアルファ値を持てないため、下が透明の場合は上の色をそのまま使う。
function blendHex(bottomHex, topHex, alpha) {
  if (alpha >= 1 || !bottomHex) return topHex;
  const b = [1, 3, 5].map(i => parseInt(bottomHex.slice(i, i + 2), 16));
  const t = [1, 3, 5].map(i => parseInt(topHex.slice(i, i + 2), 16));
  return '#' + t.map((v, i) =>
    Math.round(v * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, '0')
  ).join('');
}

// 指定位置の合成後の色（可視レイヤーを不透明度込みで下から重ねた色）を返す
function compositeAt(r, c) {
  let out = null;
  for (const layer of layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    const v = layer.cells[r] && layer.cells[r][c];
    if (v) out = blendHex(out, v, layer.opacity);
  }
  return out;
}

function canvasSize() {
  const px = cellPx();
  return { w: cols * px, h: rows * px };
}

const scrollPad = document.querySelector('.canvas-scroll-pad');
const canvasArea = document.getElementById('canvas-area');

function updateScrollPadding() {
  const areaW = canvasArea.clientWidth;
  const areaH = canvasArea.clientHeight;
  const {w, h} = canvasSize();
  const canvasW = w * zoom;
  const canvasH = h * zoom;
  const padX = Math.max(areaW, canvasW);
  const padY = Math.max(areaH * 0.5, canvasH * 0.5);
  scrollPad.style.padding = `${padY}px ${padX}px`;
}

// 重ねているキャンバス全部。中の大きさも表示の大きさも、いつもそろえる
const stackedCanvases = [cBg, cTrace, cOnion, cMain, cPose, cOv];
// 表示の大きさを、今の倍率に合わせる
function applyCanvasDisplaySize() {
  const {w, h} = canvasSize();
  [wrap, ...stackedCanvases].forEach(el => {
    el.style.width  = (w * zoom) + 'px';
    el.style.height = (h * zoom) + 'px';
  });
}
function resizeCanvases() {
  // 大きいキャンバスで大きく拡大したまま小さくしたときは、新しい大きさの上限に収める
  if (zoom > maxZoom()) {
    zoom = maxZoom();
    zoomLabel.textContent = statZoom.textContent = Math.round(zoom * 100) + '%';
  }
  const {w, h} = canvasSize();
  stackedCanvases.forEach(c => { c.width = w; c.height = h; });
  applyCanvasDisplaySize();
  updateScrollPadding();
  drawAll();
  drawTraceImage(); // width/height変更でクリアされるため描き直す
  if (window.drawOnionSkin) window.drawOnionSkin(); // 前後のコマの表示も同じく
  if (window.boneApi) window.boneApi.onCanvasResized();
}

function drawAll() {
  drawBg();
  drawCells();
  updateGridOverlay();
}

function drawBg() {
  const px = cellPx();
  const ctx = cBg.getContext('2d');
  ctx.clearRect(0, 0, cBg.width, cBg.height);
  // 市松模様も1マス=1ピクセルで作ってから拡大する
  const scratch = getScratch();
  const sctx = scratch.getContext('2d');
  const img = sctx.createImageData(cols, rows);
  const buf = new Uint32Array(img.data.buffer);
  const light = 0xffeeeeee, dark = 0xffcccccc; // ABGR（グレーなので並び順は不問）
  // 四角1つが横・縦それぞれ何マス分か（「表示」メニューで変えられる）
  let i = 0;
  for (let r = 0; r < rows; r++) {
    const rb = Math.floor(r / checkerH);
    for (let c = 0; c < cols; c++, i++) {
      buf[i] = (rb + Math.floor(c / checkerW)) % 2 === 0 ? dark : light;
    }
  }
  sctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(scratch, 0, 0, cols, rows, 0, 0, cols * px, rows * px);
}

// keepActive: 今のレイヤーの絵を作り直さない（drawPaintedCells で塗った所だけ直したとき）
function drawCells(keepActive) {
  if (!keepActive) paintDirty = null;
  scheduleScaleFrame();
  const px = cellPx();
  const ctx = cMain.getContext('2d');
  ctx.clearRect(0, 0, cMain.width, cMain.height);
  ctx.imageSmoothingEnabled = false;
  const activeLayer = layers[activeLayerIndex];
  for (const layer of layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    // 各レイヤーを等倍で用意し、まとめて拡大コピーする。
    // 1マスずつfillRectするより速く、レイヤー単位の不透明度も従来どおり効く。
    // 描画対象のアクティブレイヤーだけは毎回作り直す。
    const lc = getLayerCanvas(layer, layer === activeLayer && !keepActive);
    ctx.globalAlpha = layer.opacity;
    ctx.drawImage(lc, 0, 0, cols, rows, 0, 0, cols * px, rows * px);
  }
  ctx.globalAlpha = 1;
}

// グリッド線はキャンバスに描き込まず、CSSの繰り返しグラデーションで表示する。
// キャンバスに焼き込むと拡大時に線まで一緒に引き伸ばされて太くなるが、
// この方式なら倍率に関わらず常に1pxの細い線を保てる。
function updateGridOverlay() {
  const displayed = cellPx() * zoom; // 画面上での1マスの大きさ
  // マスが小さすぎると線だらけで潰れるので、その場合は出さない
  const visible = showGrid && displayed >= 4;
  gridOverlay.style.display = visible ? '' : 'none';
  if (visible) gridOverlay.style.setProperty('--cell-size', displayed + 'px');
  // 1マスの表示サイズやマス数が変わったので、定規と列・行の強調も合わせる
  updateLineHighlights();
  updateCenterLines();
  scheduleScaleFrame();
  if (window.aspectGuideReady) updateAspectGuide(); // マス数が変わると範囲も変わる（準備ができてから）
}

// ── 中心線 ──
// キャンバスの縦・横それぞれの真ん中に線を出す。マス数が偶数なら真ん中のマスとマスの
// 境目に1本の線を、奇数なら真ん中の1列（1行）を薄く色付けして両側に線を引く。
// 位置はキャンバスに対する割合で指定するので、拡大縮小しても付いてくる。
// （起動直後にも呼ばれるため、要素や設定はその都度取り出す）
function updateCenterLines() {
  const show = document.getElementById('show-center-lines').checked;
  const v = document.getElementById('center-line-v'), h = document.getElementById('center-line-h');
  // 左右対称・上下対称で描いている間は、その軸を（中心線を消していても）色を変えて出す
  placeCenterLine(v, cols, 'left', 'width', show || symH);
  placeCenterLine(h, rows, 'top', 'height', show || symV);
  v.classList.toggle('sym-axis', symH);
  h.classList.toggle('sym-axis', symV);
}
function placeCenterLine(el, count, posProp, sizeProp, show) {
  el.style.display = show ? '' : 'none';
  const odd = count % 2 === 1;
  el.classList.toggle('odd', odd);
  el.style[posProp] = odd ? `${Math.floor(count / 2) / count * 100}%` : '50%';
  el.style[sizeProp] = odd ? `${100 / count}%` : '0';
}

function drawGrid() {
  drawBg();
  drawCells();
  updateGridOverlay();
}

function brushRect(col, row) {
  const half = Math.floor(brushSize / 2);
  return {
    c1: col - half,
    r1: row - half,
    c2: col - half + brushSize - 1,
    r2: row - half + brushSize - 1,
  };
}

// 選択範囲の外を暗くする。マウスを動かすたびに呼ばれるので、暗くする絵（1マス=1ピクセル）は
// 選択範囲が変わったときだけ作り、あとはそれを拡大して写す（1マスずつ塗ると大きいキャンバスで重い）
let selOverlayCache = { mask: null, cols: 0, rows: 0, canvas: null };
function drawSelectionOverlay(ctx) {
  if (!selectionMask) return;
  const px = cellPx();
  const cache = selOverlayCache;
  if (cache.mask !== selectionMask || cache.cols !== cols || cache.rows !== rows) {
    if (!cache.canvas) cache.canvas = document.createElement('canvas');
    cache.canvas.width = cols;
    cache.canvas.height = rows;
    const sctx = cache.canvas.getContext('2d');
    const img = sctx.createImageData(cols, rows);
    const buf = new Uint32Array(img.data.buffer);
    const shade = (77 << 24) >>> 0; // 黒・不透明度0.3（ABGR）
    let i = 0;
    for (let r = 0; r < rows; r++) {
      const m = selectionMask[r];
      for (let c = 0; c < cols; c++, i++) if (!(m && m[c])) buf[i] = shade;
    }
    sctx.putImageData(img, 0, 0);
    cache.mask = selectionMask; cache.cols = cols; cache.rows = rows;
  }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(cache.canvas, 0, 0, cols, rows, 0, 0, cols * px, rows * px);
}

function drawOverlayCell(col, row) {
  const px = cellPx();
  const ctx = cOv.getContext('2d');
  ctx.clearRect(0, 0, cOv.width, cOv.height);
  drawSelectionOverlay(ctx);
  if (selectionMode === 'range' && rangeStart) return;
  if (currentTool === 'move' && selectionMode === 'none') return; // 移動ツールにブラシ枠は不要
  if (col < 0 || col >= cols || row < 0 || row >= rows) return;
  if (altPickActive()) return; // Alt で一時的にスポイトにしている間は、拡大鏡だけを出す
  if (shiftLineActive()) {
    // Shift を押している間は、前に描いたマスからここまでの線を予告する（ホイールで曲げた分も）
    drawLinePreview(lastPaintPoint.col, lastPaintPoint.row, col, row, false, shiftBend);
    return;
  }
  const b = brushRect(col, row);
  // 対称で描く道具なら、鏡写しの位置にも枠を出す（そこにも描かれることが分かるように）
  const mirrored = currentTool === 'pen' || currentTool === 'erase' || currentTool === 'fill';
  const rects = mirrored ? symRects(b.c1, b.r1, b.c2, b.r2) : [[b.c1, b.r1, b.c2, b.r2]];
  rects.forEach(([rc1, rr1, rc2, rr2], i) => {
    const x1 = Math.max(0, rc1) * px;
    const y1 = Math.max(0, rr1) * px;
    const x2 = (Math.min(cols - 1, rc2) + 1) * px;
    const y2 = (Math.min(rows - 1, rr2) + 1) * px;
    if (x2 <= x1 || y2 <= y1) return;
    ctx.fillStyle = i === 0 ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.2)';
    ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
    ctx.strokeStyle = i === 0 ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x1 + 0.5, y1 + 0.5, x2 - x1 - 1, y2 - y1 - 1);
  });
}

// ── イベント：キャンバス ───────────────────────────────
// 左右反転して表示している間（「左右反転して見る」参照）は、キャンバスエリア全体が真ん中を軸に鏡写しになっている。
// 画面の横の位置を、反転していないときの位置に直す
let canvasFlipped = false;
function unflipX(clientX) {
  if (!canvasFlipped) return clientX;
  const r = canvasArea.getBoundingClientRect();
  return r.left + r.right - clientX;
}
// 反転していないときの、画面の上での四角
function unflippedRect(el) {
  const r = el.getBoundingClientRect();
  if (!canvasFlipped) return r;
  return { left: unflipX(r.right), right: unflipX(r.left), top: r.top, bottom: r.bottom, width: r.width, height: r.height };
}
function getCell(e) {
  const px = cellPx();
  const rect = unflippedRect(cOv);
  const x = (unflipX(e.clientX) - rect.left) / zoom;
  const y = (e.clientY - rect.top)  / zoom;
  return { col: Math.floor(x / px), row: Math.floor(y / px) };
}

function isCellEditable(r, c) {
  if (activeLayerLocked()) return false;
  return !selectionMask || (selectionMask[r] && selectionMask[r][c]);
}

// ── 対称に描く（左右対称・上下対称。両方オンで4つに対称） ──
// 軸はキャンバスの真ん中（中心線と同じ）。ペン・消しゴム・塗り潰し・テンプレート図形が、
// 塗るマスを setCell で書くことで、鏡写しの位置にも同じように描く。
// (r, c) と、その鏡写しの位置（重なる所は1つにまとめる）
function symPoints(r, c) {
  const pts = [[r, c]];
  if (symH) pts.push([r, cols - 1 - c]);
  if (symV) pts.push([rows - 1 - r, c]);
  if (symH && symV) pts.push([rows - 1 - r, cols - 1 - c]);
  return pts.length === 1 ? pts : pts.filter(([pr, pc], i) => pts.findIndex(([qr, qc]) => qr === pr && qc === pc) === i);
}
// 1マスを塗る（対称がオンなら鏡写しの位置にも）。キャンバスの外と、塗れないマス（ロック・選択範囲の外）は飛ばす
function setCell(r, c, value) {
  if (!symH && !symV) {
    if (c >= 0 && c < cols && r >= 0 && r < rows && isCellEditable(r, c)) { cells[r][c] = value; markDirty(c, r, c, r); }
    return;
  }
  for (const [pr, pc] of symPoints(r, c)) {
    if (pc >= 0 && pc < cols && pr >= 0 && pr < rows && isCellEditable(pr, pc)) { cells[pr][pc] = value; markDirty(pc, pr, pc, pr); }
  }
}
// 四角の範囲をまとめて塗る（対称がオンなら鏡写しの四角も）。setCell を1マスずつ呼ぶのと同じ結果になる
function fillCellRect(c1, r1, c2, r2, value) {
  if (activeLayerLocked()) return;
  const rects = (symH || symV) ? symRects(c1, r1, c2, r2) : [[c1, r1, c2, r2]];
  for (let [x1, y1, x2, y2] of rects) {
    x1 = Math.max(0, x1); y1 = Math.max(0, y1);
    x2 = Math.min(cols - 1, x2); y2 = Math.min(rows - 1, y2);
    if (x1 > x2 || y1 > y2) continue;
    const mask = selectionMask;
    for (let r = y1; r <= y2; r++) {
      const row = cells[r];
      if (!mask) { row.fill(value, x1, x2 + 1); continue; }
      const m = mask[r];
      if (!m) continue;
      for (let c = x1; c <= x2; c++) if (m[c]) row[c] = value;
    }
    markDirty(x1, y1, x2, y2);
  }
}
// 下描き（ガイドの枠・図形の予告）用：四角 (c1,r1)-(c2,r2) と、その鏡写しの四角
function symRects(c1, r1, c2, r2) {
  const rects = [[c1, r1, c2, r2]];
  if (symH) rects.push([cols - 1 - c2, r1, cols - 1 - c1, r2]);
  if (symV) rects.push([c1, rows - 1 - r2, c2, rows - 1 - r1]);
  if (symH && symV) rects.push([cols - 1 - c2, rows - 1 - r2, cols - 1 - c1, rows - 1 - r1]);
  return rects;
}
function setSymmetry(h, v) {
  symH = h; symV = v;
  document.getElementById('btn-sym-h').classList.toggle('active', symH);
  document.getElementById('btn-sym-v').classList.toggle('active', symV);
  updateCenterLines();
}
document.getElementById('btn-sym-h').addEventListener('click', () => setSymmetry(!symH, symV));
document.getElementById('btn-sym-v').addEventListener('click', () => setSymmetry(symH, !symV));

function paintBrush(col, row, value) {
  const b = brushRect(col, row);
  fillCellRect(b.c1, b.r1, b.c2, b.r2, value);
}

function interpolateCells(c0, r0, c1, r1) {
  const points = [];
  let dx = Math.abs(c1 - c0), dy = Math.abs(r1 - r0);
  const sx = c0 < c1 ? 1 : -1, sy = r0 < r1 ? 1 : -1;
  let err = dx - dy;
  while (true) {
    points.push({col: c0, row: r0});
    if (c0 === c1 && r0 === r1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; c0 += sx; }
    if (e2 < dx)  { err += dx; r0 += sy; }
  }
  return points;
}

// (c0,r0) から (c1,r1) までの線のマス。bend が 0 でなければ、真ん中が線の長さ×bend だけふくらんだ曲線にする
function bentLineCells(c0, r0, c1, r1, bend) {
  const dx = c1 - c0, dy = r1 - r0;
  const len = Math.hypot(dx, dy);
  if (!bend || len < 2) return interpolateCells(c0, r0, c1, r1);
  // 2次ベジェ曲線：制御点を真ん中から垂直にずらす（ふくらみの2倍ずらすと、曲線の真ん中がちょうどふくらみの分だけ出る）
  const off = 2 * bend * len;
  const qx = (c0 + c1) / 2 - dy / len * off, qy = (r0 + r1) / 2 + dx / len * off;
  const half = Math.ceil((len + Math.abs(off)) * 2);
  // 始点側の半分と終点側の半分を、それぞれの端から同じ丸め方で作る（左右で形がそろうように）
  const roundAway = v => Math.sign(v) * Math.round(Math.abs(v));
  const halfCells = (ac, ar, fromEnd) => {
    const list = [{col: ac, row: ar}];
    for (let i = 1; i < half; i++) { // 真ん中の手前まで（真ん中は両側をつないで埋める）
      const t = fromEnd ? 1 - i / half / 2 : i / half / 2, u = 1 - t;
      const col = ac + roundAway(u * u * c0 + 2 * u * t * qx + t * t * c1 - ac);
      const row = ar + roundAway(u * u * r0 + 2 * u * t * qy + t * t * r1 - ar);
      const last = list[list.length - 1];
      if (col === last.col && row === last.row) continue;
      for (const p of interpolateCells(last.col, last.row, col, row).slice(1)) list.push(p);
    }
    return list;
  };
  // 角でL字に重なるマス（斜めにつながる2マスの間の余分な1マス）を抜いて、ドット絵らしい1マス幅の線にする。
  // 端から順に抜くので、始点側と終点側はそれぞれの端から抜く（左右で形がそろうように）
  const dropCorners = list => {
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const a = out[out.length - 1], b = list[i], c = list[i + 1];
      if (a && c && Math.abs(a.col - c.col) === 1 && Math.abs(a.row - c.row) === 1
        && (b.col === a.col || b.row === a.row) && (b.col === c.col || b.row === c.row)) continue;
      out.push(b);
    }
    return out;
  };
  const head = dropCorners(halfCells(c0, r0, false)), tail = dropCorners(halfCells(c1, r1, true)).reverse();
  const pts = head.slice();
  for (const p of interpolateCells(head[head.length - 1].col, head[head.length - 1].row, tail[0].col, tail[0].row).concat(tail)) {
    const last = pts[pts.length - 1];
    if (last.col !== p.col || last.row !== p.row) pts.push(p);
  }
  return dropCorners(pts);
}

function applyToolLine(fromCol, fromRow, toCol, toRow, bend = 0) {
  const points = bentLineCells(fromCol, fromRow, toCol, toRow, bend);
  for (const {col, row} of points) {
    applyToolSingle(col, row);
  }
  // ペン・消しゴムは塗った所だけを描き直す（塗り潰しなどは全体を描き直す）
  if (currentTool === 'pen' || currentTool === 'erase') drawPaintedCells();
  else drawCells();
}

function brushColRange(col) {
  const half = Math.floor(brushSize / 2);
  return { c1: Math.max(0, col - half), c2: Math.min(cols - 1, col - half + brushSize - 1) };
}
function brushRowRange(row) {
  const half = Math.floor(brushSize / 2);
  return { r1: Math.max(0, row - half), r2: Math.min(rows - 1, row - half + brushSize - 1) };
}

// 「線を検知」用：描き始めたマスと同じ色（空白なら空白）が続いているかを調べる。
// 違う色にぶつかったところで止めるため、描き始めが空白なら「線にぶつかるまで」、
// 色の上から描き始めたなら「その色が続く範囲だけ」を塗る（色の上からでも描ける）。
// 描画サイズが2以上のときは、太さの範囲の各マスを、描き始めた行（列）の同じ位置のマスと比べる。
// snap は太さの範囲（縦なら列 c1〜c2、横なら行 r1〜r2）だけを写したもの（キャンバス全体を写すと重いため）。
// 縦：snap[r][c - c1]、横：snap[r - r1][c]
function snapshotSameInCols(snap, r, startRow, c1, c2) {
  for (let i = 0; i <= c2 - c1; i++) {
    if ((snap[r][i] || null) !== (snap[startRow][i] || null)) return false;
  }
  return true;
}
function snapshotSameInRows(snap, c, startCol, r1, r2) {
  for (let i = 0; i <= r2 - r1; i++) {
    if ((snap[i][c] || null) !== (snap[i][startCol] || null)) return false;
  }
  return true;
}

function paintRow(r, c1, c2, value) {
  for (let c = c1; c <= c2; c++) setCell(r, c, value);
}

function paintCol(c, r1, r2, value) {
  for (let r = r1; r <= r2; r++) setCell(r, c, value);
}

function paintStyle(col, row, value) {
  if (drawStyle === 'col' && (currentTool === 'pen' || currentTool === 'erase')) {
    const {c1, c2} = brushColRange(col);
    if (detectLine) {
      const snap = cells.map(r => r.slice(c1, c2 + 1));
      for (let r = row; r >= 0; r--) {
        if (!snapshotSameInCols(snap, r, row, c1, c2)) break;
        paintRow(r, c1, c2, value);
      }
      for (let r = row + 1; r < rows; r++) {
        if (!snapshotSameInCols(snap, r, row, c1, c2)) break;
        paintRow(r, c1, c2, value);
      }
    } else {
      for (let r = 0; r < rows; r++) paintRow(r, c1, c2, value);
    }
  } else if (drawStyle === 'row' && (currentTool === 'pen' || currentTool === 'erase')) {
    const {r1, r2} = brushRowRange(row);
    if (detectLine) {
      const snap = cells.slice(r1, r2 + 1).map(r => r.slice());
      for (let c = col; c >= 0; c--) {
        if (!snapshotSameInRows(snap, c, col, r1, r2)) break;
        paintCol(c, r1, r2, value);
      }
      for (let c = col + 1; c < cols; c++) {
        if (!snapshotSameInRows(snap, c, col, r1, r2)) break;
        paintCol(c, r1, r2, value);
      }
    } else {
      for (let c = 0; c < cols; c++) paintCol(c, r1, r2, value);
    }
  } else {
    paintBrush(col, row, value);
  }
}

function applyToolSingle(col, row) {
  if (col < 0 || col >= cols || row < 0 || row >= rows) return;
  if (currentTool === 'pen') {
    paintStyle(col, row, currentColor);
  } else if (currentTool === 'erase') {
    paintStyle(col, row, null); // 消しゴムもペンと同じく、描画スタイル（縦・横・線を検知）に従う
  } else if (currentTool === 'pick') {
    const c = compositeAt(row, col);
    if (c) { setColor(c); }
  } else if (currentTool === 'fill') {
    // 対称がオンなら、鏡写しの位置からも塗り潰す
    for (const [r, c] of symPoints(row, col)) floodFill(c, r, currentColor);
  }
}

// ── テンプレート図形 ──────────────────────────────────
// 定番のハート曲線（x=16sin³t, y=13cost-5cos2t-2cos3t-cos4t）を
// u,v それぞれ -1..1 に正規化したポリゴンとして用意し、内外判定する。
const HEART_POLYGON = (() => {
  const N = 36;
  const raw = [];
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(t), 3);
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    raw.push([x, y]);
  }
  // 先端（t=π）の近くは接線がほぼ垂直になり、縦長の箱で描くと細い棒が
  // 飛び出て見える。先端に近すぎる点を間引いて先端まで直線でつなぎ、
  // 自然な対角線のテーパーにする。
  const tipIndex = N / 2;
  const TRIM = 5;
  const trimmed = raw.filter((_, i) => {
    const dist = Math.min(Math.abs(i - tipIndex), N - Math.abs(i - tipIndex));
    return dist === 0 || dist > TRIM;
  });
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of raw) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  // y の最小値（曲線の先端）が v=+1（キャンバス下方向）にくるよう反転する
  return trimmed.map(([x, y]) => [
    ((x - minX) / (maxX - minX)) * 2 - 1,
    -(((y - minY) / (maxY - minY)) * 2 - 1),
  ]);
})();

function isInsideShape(type, u, v) {
  if (type === 'circle') return u * u + v * v <= 1;
  if (type === 'diamond') return Math.abs(u) + Math.abs(v) <= 1;
  return true; // rect：バウンディングボックス全体
}

// 水平線 v とハートの輪郭との交点の u 座標を求める（走査線法）。
// 偶奇の並びで区間ペア [x0,x1], [x2,x3], ... が「内側」を表す。
function heartRowIntersections(v) {
  const pts = HEART_POLYGON;
  const xs = [];
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ui, vi] = pts[i];
    const [uj, vj] = pts[j];
    if ((vi <= v && vj > v) || (vj <= v && vi > v)) {
      const t = (v - vi) / (vj - vi);
      xs.push(ui + t * (uj - ui));
    }
  }
  xs.sort((a, b) => a - b);
  return xs;
}

// u区間 [x0,x1] を列インデックスへ変換して塗る。区間がどの列中心も
// 含まないほど狭い場合は、区間の中央に最も近い列を1マスだけ塗る。
// これにより「本来塗られるべき行が丸ごと空になる」ことを避け、
// 先端が不自然に伸びたり途切れたりしない滑らかなテーパーになる。
function fillRowInterval(row, w, x0, x1) {
  const toColF = (x) => ((x + 1) / 2) * w - 0.5;
  let c0 = Math.max(0, Math.ceil(toColF(x0)));
  let c1 = Math.min(w - 1, Math.floor(toColF(x1)));
  if (c0 > c1) {
    const c = Math.max(0, Math.min(w - 1, Math.round(toColF((x0 + x1) / 2))));
    row[c] = true;
  } else {
    for (let c = c0; c <= c1; c++) row[c] = true;
  }
}

function buildShapeMask(type, minC, minR, maxC, maxR) {
  const w = maxC - minC + 1, h = maxR - minR + 1;
  const mask = Array.from({length: h}, () => Array(w).fill(false));
  for (let r = 0; r < h; r++) {
    const v = ((r + 0.5) / h) * 2 - 1;
    const row = mask[r];
    if (type === 'heart') {
      const xs = heartRowIntersections(v);
      for (let i = 0; i + 1 < xs.length; i += 2) fillRowInterval(row, w, xs[i], xs[i + 1]);
    } else {
      for (let c = 0; c < w; c++) {
        const u = ((c + 0.5) / w) * 2 - 1;
        row[c] = isInsideShape(type, u, v);
      }
    }
  }
  return mask;
}

function toOutlineMask(mask) {
  const h = mask.length, w = mask[0].length;
  const outline = Array.from({length: h}, () => Array(w).fill(false));
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      if (!mask[r][c]) continue;
      const hasEmptyNeighbor =
        !(mask[r - 1] && mask[r - 1][c]) ||
        !(mask[r + 1] && mask[r + 1][c]) ||
        !mask[r][c - 1] ||
        !mask[r][c + 1];
      outline[r][c] = hasEmptyNeighbor;
    }
  }
  return outline;
}

// 枠線を描画サイズ(ブラシサイズ)ぶん太らせる。brushRect と同じ形で
// 各セルを膨らませる。太らせた分は図形の元のバウンディングボックスの外に
// はみ出すことがあるため、配列自体を必要な分だけパディングして拡張し、
// 端で切り詰められない（平らにならない）ようにする。呼び出し側は返り値の
// padTop/padLeft を使って元のキャンバス座標に変換する。
function thickenMask(mask, size) {
  const h = mask.length, w = mask[0].length;
  if (size <= 1) return {mask, padTop: 0, padLeft: 0};
  const half = Math.floor(size / 2);
  const newH = h + size - 1, newW = w + size - 1;
  const result = Array.from({length: newH}, () => Array(newW).fill(false));
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      if (!mask[r][c]) continue;
      for (let dr = 0; dr < size; dr++) {
        for (let dc = 0; dc < size; dc++) {
          result[r + dr][c + dc] = true;
        }
      }
    }
  }
  return {mask: result, padTop: half, padLeft: half};
}

function shapeBounds(c1, r1, c2, r2) {
  return {
    minC: Math.max(0, Math.min(c1, c2)),
    maxC: Math.min(cols - 1, Math.max(c1, c2)),
    minR: Math.max(0, Math.min(r1, r2)),
    maxR: Math.min(rows - 1, Math.max(r1, r2)),
  };
}

function applyShapeToCells(type, fill, c1, r1, c2, r2) {
  const {minC, maxC, minR, maxR} = shapeBounds(c1, r1, c2, r2);
  if (minC > maxC || minR > maxR) return;
  let mask = buildShapeMask(type, minC, minR, maxC, maxR);
  let padTop = 0, padLeft = 0;
  if (!fill) {
    const t = thickenMask(toOutlineMask(mask), brushSize);
    mask = t.mask; padTop = t.padTop; padLeft = t.padLeft;
  }
  for (let r = 0; r < mask.length; r++) {
    for (let c = 0; c < mask[0].length; c++) {
      if (!mask[r][c]) continue;
      setCell(minR + r - padTop, minC + c - padLeft, currentColor);
    }
  }
}

function drawShapePreview(type, fill, c1, r1, c2, r2) {
  const px = cellPx();
  const ctx = cOv.getContext('2d');
  ctx.clearRect(0, 0, cOv.width, cOv.height);
  const {minC, maxC, minR, maxR} = shapeBounds(c1, r1, c2, r2);
  if (minC > maxC || minR > maxR) return;
  let mask = buildShapeMask(type, minC, minR, maxC, maxR);
  let padTop = 0, padLeft = 0;
  if (!fill) {
    const t = thickenMask(toOutlineMask(mask), brushSize);
    mask = t.mask; padTop = t.padTop; padLeft = t.padLeft;
  }
  ctx.fillStyle = 'rgba(59,130,246,0.5)';
  for (let r = 0; r < mask.length; r++) {
    for (let c = 0; c < mask[0].length; c++) {
      if (!mask[r][c]) continue;
      const rr = minR + r - padTop, cc = minC + c - padLeft;
      if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
      for (const [pr, pc] of symPoints(rr, cc)) ctx.fillRect(pc * px, pr * px, px, px);
    }
  }
  ctx.strokeStyle = 'rgba(59,130,246,0.8)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.strokeRect(minC * px + 0.5, minR * px + 0.5, (maxC - minC + 1) * px - 1, (maxR - minR + 1) * px - 1);
  ctx.setLineDash([]);
}

function applyLineToCells(c1, r1, c2, r2) {
  for (const {col, row} of interpolateCells(c1, r1, c2, r2)) {
    paintBrush(col, row, currentColor); // 描画サイズ（ブラシサイズ）を反映する
  }
}

function drawLinePreview(c1, r1, c2, r2, clear = true, bend = 0) {
  const px = cellPx();
  const ctx = cOv.getContext('2d');
  if (clear) ctx.clearRect(0, 0, cOv.width, cOv.height);
  ctx.fillStyle = 'rgba(59,130,246,0.6)';
  for (const {col, row} of bentLineCells(c1, r1, c2, r2, bend)) {
    const b = brushRect(col, row);
    for (const [rc1, rr1, rc2, rr2] of symRects(b.c1, b.r1, b.c2, b.r2)) {
      const x1 = Math.max(0, rc1) * px;
      const y1 = Math.max(0, rr1) * px;
      const x2 = (Math.min(cols - 1, rc2) + 1) * px;
      const y2 = (Math.min(rows - 1, rr2) + 1) * px;
      if (x2 > x1 && y2 > y1) ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
    }
  }
}

// 画像からシルエット（bool[][]）を作る。左上のピクセルを背景色とみなし、
// 背景色に近い（または透明な）部分を「外側」とする。色は使わず、選択中の
// 色で塗るための形だけを取り出す。
function buildImageSilhouetteMask(img, w, h) {
  const off = document.createElement('canvas');
  off.width = w; off.height = h;
  const ctx = off.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const bgR = data[0], bgG = data[1], bgB = data[2], bgA = data[3];
  const THRESH = 40;
  const mask = Array.from({length: h}, () => Array(w).fill(false));
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const i = (r * w + c) * 4;
      if (data[i + 3] < 128) continue; // 透明はすべて外側
      if (bgA >= 128) {
        const dr = data[i] - bgR, dg = data[i + 1] - bgG, db = data[i + 2] - bgB;
        if (Math.sqrt(dr * dr + dg * dg + db * db) < THRESH) continue; // 背景色に近い
      }
      mask[r][c] = true;
    }
  }
  return mask;
}

function applyHeartImageToCells(fill, c1, r1, c2, r2) {
  const {minC, maxC, minR, maxR} = shapeBounds(c1, r1, c2, r2);
  if (minC > maxC || minR > maxR) return;
  const w = maxC - minC + 1, h = maxR - minR + 1;
  let mask = buildImageSilhouetteMask(heartImage, w, h);
  let padTop = 0, padLeft = 0;
  if (!fill) {
    const t = thickenMask(toOutlineMask(mask), brushSize);
    mask = t.mask; padTop = t.padTop; padLeft = t.padLeft;
  }
  for (let r = 0; r < mask.length; r++) {
    for (let c = 0; c < mask[0].length; c++) {
      if (!mask[r][c]) continue;
      setCell(minR + r - padTop, minC + c - padLeft, currentColor);
    }
  }
}

function drawHeartImagePreview(fill, c1, r1, c2, r2) {
  const px = cellPx();
  const ctx = cOv.getContext('2d');
  ctx.clearRect(0, 0, cOv.width, cOv.height);
  const {minC, maxC, minR, maxR} = shapeBounds(c1, r1, c2, r2);
  if (minC > maxC || minR > maxR) return;
  const w = maxC - minC + 1, h = maxR - minR + 1;
  let mask = buildImageSilhouetteMask(heartImage, w, h);
  let padTop = 0, padLeft = 0;
  if (!fill) {
    const t = thickenMask(toOutlineMask(mask), brushSize);
    mask = t.mask; padTop = t.padTop; padLeft = t.padLeft;
  }
  ctx.fillStyle = 'rgba(59,130,246,0.5)';
  for (let r = 0; r < mask.length; r++) {
    for (let c = 0; c < mask[0].length; c++) {
      if (!mask[r][c]) continue;
      const rr = minR + r - padTop, cc = minC + c - padLeft;
      if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
      for (const [pr, pc] of symPoints(rr, cc)) ctx.fillRect(pc * px, pr * px, px, px);
    }
  }
  ctx.strokeStyle = 'rgba(59,130,246,0.8)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.strokeRect(minC * px + 0.5, minR * px + 0.5, w * px - 1, h * px - 1);
  ctx.setLineDash([]);
}

// 積むときに塗っておくので、同じマスを2回積まない（積む数はマスの数まで）。
// マスの位置は1つの数（行×横のマス数＋列）にして、数の配列に積む（大きいキャンバスでも速い）
function floodFill(startCol, startRow, newColor) {
  if (!isCellEditable(startRow, startCol)) return;
  const target = cells[startRow][startCol];
  if (target === newColor) return;
  const W = cols, H = rows, mask = selectionMask;
  const ok = (r, c) => cells[r][c] === target && (!mask || (mask[r] && mask[r][c]));
  const stack = new Int32Array(W * H);
  let sp = 0;
  cells[startRow][startCol] = newColor;
  stack[sp++] = startRow * W + startCol;
  let minC = startCol, maxC = startCol, minR = startRow, maxR = startRow;
  while (sp) {
    const i = stack[--sp];
    const r = (i / W) | 0, c = i - r * W;
    if (c < minC) minC = c; if (c > maxC) maxC = c;
    if (r < minR) minR = r; if (r > maxR) maxR = r;
    if (c + 1 < W && ok(r, c + 1)) { cells[r][c + 1] = newColor; stack[sp++] = i + 1; }
    if (c > 0 && ok(r, c - 1)) { cells[r][c - 1] = newColor; stack[sp++] = i - 1; }
    if (r + 1 < H && ok(r + 1, c)) { cells[r + 1][c] = newColor; stack[sp++] = i + W; }
    if (r > 0 && ok(r - 1, c)) { cells[r - 1][c] = newColor; stack[sp++] = i - W; }
  }
  markDirty(minC, minR, maxC, maxR);
}

cOv.addEventListener('mousedown', e => {
  if (!started || e.button !== 0) return;
  // タブレットで指でタップすると、ブラウザがマウス操作を真似して送ってくるため、それでは描かない
  // （Pencilで描くモードでは指のタップを止めずにスクロールへ回しているので、ここで弾く）
  if (isEmulatedMouse()) return;
  const {col, row} = getCell(e);
  if (selectionMode === 'range') {
    rangeStart = {col, row};
    rangePath = [{col, row}];
    return;
  }
  if (selectionMode === 'color') {
    applyColorSelection(col, row);
    selectionMode = 'none';
    updateSelectionButtons();
    return;
  }
  if (selectionMode === 'flood') {
    applyFloodSelection(col, row);
    selectionMode = 'none';
    updateSelectionButtons();
    return;
  }
  if (currentTool === 'move') {
    startMoveDrag(col, row);
    return;
  }
  // Alt（Mac は option）を押しながらのクリックは、道具を持ち替えずにその色を拾う
  if (altPickActive(e)) {
    pickColorAtCell(col, row);
    return;
  }
  if (currentTool === 'shape') {
    if (activeLayerLocked()) return;
    shapeStart = {col, row};
    return;
  }
  if (activeLayerLocked() && currentTool !== 'pick') return;
  const lineFrom = shiftLineActive(e) ? lastPaintPoint : null;
  pushHistory();
  isPainting = true;
  lastCell = {col, row};
  if (lineFrom) {
    // Shift＋クリック：前に描いたマスからここまでを直線で結ぶ
    applyToolLine(lineFrom.col, lineFrom.row, col, row, shiftBend);
  } else {
    applyToolSingle(col, row);
  }
  notePaintPoint(col, row);
  drawCells();
});

// ── Shift＋クリックの直線・Alt＋クリックのスポイト ──
function notePaintPoint(col, row) {
  if (currentTool === 'pen' || currentTool === 'erase') lastPaintPoint = {col, row};
}
// Shift＋クリックで直線を引ける状態か（e が無いときは、今押しているキーで判断する）
function shiftLineActive(e) {
  const shift = e ? e.shiftKey : shiftHeld;
  return !!(shift && lastPaintPoint && !isPainting && selectionMode === 'none'
    && (currentTool === 'pen' || currentTool === 'erase'));
}
// Alt で一時的にスポイトにできる状態か（描く道具を選んでいて、描いている途中でないとき）
function altPickActive(e) {
  const alt = e ? e.altKey : altHeld;
  return !!(alt && started && !isPainting && !shapeStart && selectionMode === 'none'
    && ['pen', 'erase', 'fill', 'shape'].includes(currentTool));
}
function pickColorAtCell(col, row) {
  if (col < 0 || col >= cols || row < 0 || row >= rows) return;
  const c = compositeAt(row, col);
  if (c) setColor(c);
}

// キーを押した・離した瞬間に、カーソルの所の表示（直線の予告・拡大鏡）を切り替える
let lastCanvasMouse = null; // キャンバスの上での最後のマウスの位置 {clientX, clientY}
function refreshModifierPreview() {
  if (!started || !lastCanvasMouse || isPainting) return;
  const {col, row} = getCell(lastCanvasMouse);
  drawOverlayCell(col, row);
  updateMouseLoupe({ ...lastCanvasMouse, altKey: altHeld, shiftKey: shiftHeld });
}
function setModifierKeys(e) {
  const shift = !!e.shiftKey, alt = !!e.altKey;
  if (shift === shiftHeld && alt === altHeld) return;
  if (!shift) shiftBend = 0; // Shift を離したら、線の曲がりはまっすぐに戻す
  shiftHeld = shift; altHeld = alt;
  refreshModifierPreview();
}
document.addEventListener('keydown', e => {
  // Windows では Alt だけを押して離すとブラウザのメニューに移ってしまうので、キャンバスを使っている間は止める
  if (e.key === 'Alt' && started && !isTypingTarget(e.target)) e.preventDefault();
  setModifierKeys(e);
});
document.addEventListener('keyup', e => {
  if (e.key === 'Alt' && started && !isTypingTarget(e.target)) e.preventDefault();
  setModifierKeys(e);
});
window.addEventListener('blur', () => setModifierKeys({ shiftKey: false, altKey: false }));
cOv.addEventListener('mousemove', e => {
  if (!started) return;
  // タップの直後にブラウザが真似して送ってくるマウス操作では、ガイドの枠を出さない
  // （出すとタップした所に枠が残り、その後 Pencil を動かしても付いてこない）
  if (isEmulatedMouse()) return;
  lastCanvasMouse = { clientX: e.clientX, clientY: e.clientY };
  if (!e.shiftKey) shiftBend = 0;
  shiftHeld = e.shiftKey; altHeld = e.altKey; // ほかのウィンドウで押した・離したキーにも合わせる
  const {col, row} = getCell(e);
  if (selectionMode === 'range' && rangeStart) {
    if (rangeSelectMode === 'free') {
      const last = rangePath[rangePath.length - 1];
      if (last.col !== col || last.row !== row) {
        for (const p of interpolateCells(last.col, last.row, col, row)) {
          const lp = rangePath[rangePath.length - 1];
          if (!lp || lp.col !== p.col || lp.row !== p.row) rangePath.push(p);
        }
      }
      drawFreeRangePreview(rangePath, col, row);
    } else {
      drawRangePreview(rangeStart.col, rangeStart.row, col, row);
    }
    return;
  }
  if (moveDrag) {
    updateMoveDrag(col, row);
    statPos.textContent = `${col+1}, ${row+1}`;
    return;
  }
  if (currentTool === 'shape' && shapeStart) {
    if (shapeType === 'line') {
      drawLinePreview(shapeStart.col, shapeStart.row, col, row);
    } else if (shapeType === 'heart' && heartImage) {
      drawHeartImagePreview(shapeFill, shapeStart.col, shapeStart.row, col, row);
    } else {
      drawShapePreview(shapeType, shapeFill, shapeStart.col, shapeStart.row, col, row);
    }
    statPos.textContent = `${col+1}, ${row+1}`;
    return;
  }
  drawOverlayCell(col, row);
  statPos.textContent = `${col+1}, ${row+1}`;
  const c = compositeAt(row, col);
  statColor.textContent = c || '—';
  if (!isPainting) return;
  if (lastCell && lastCell.col === col && lastCell.row === row) return;
  if (!lastCell) {
    // キャンバス外に出て戻ってきた直後。出た地点と直線でつながず、
    // 再進入地点から新しい線として描き始める。
    applyToolSingle(col, row);
    drawCells();
  } else {
    applyToolLine(lastCell.col, lastCell.row, col, row);
  }
  lastCell = {col, row};
  notePaintPoint(col, row);
});
document.addEventListener('mouseup', e => {
  if (selectionMode === 'range' && rangeStart) {
    const {col, row} = getCell(e);
    if (rangeSelectMode === 'free') {
      applyFreeRangeSelection(rangePath, col, row);
    } else {
      applyRangeSelection(rangeStart.col, rangeStart.row, col, row);
    }
    rangeStart = null;
    rangePath = [];
    selectionMode = 'none';
    updateSelectionButtons();
    return;
  }
  if (moveDrag) {
    endMoveDrag();
    return;
  }
  if (currentTool === 'shape' && shapeStart) {
    const {col, row} = getCell(e);
    pushHistory();
    if (shapeType === 'line') {
      applyLineToCells(shapeStart.col, shapeStart.row, col, row);
    } else if (shapeType === 'heart' && heartImage) {
      applyHeartImageToCells(shapeFill, shapeStart.col, shapeStart.row, col, row);
    } else {
      applyShapeToCells(shapeType, shapeFill, shapeStart.col, shapeStart.row, col, row);
    }
    shapeStart = null;
    drawCells();
    updateLayerThumbnails();
    const ctx = cOv.getContext('2d');
    ctx.clearRect(0, 0, cOv.width, cOv.height);
    drawSelectionOverlay(ctx);
    return;
  }
  if (isPainting) updateLayerThumbnails(true);
  isPainting = false; lastCell = null;
});
cOv.addEventListener('mouseleave',() => {
  cOv.getContext('2d').clearRect(0,0,cOv.width,cOv.height);
  statPos.textContent = '—';
  // 描画中にキャンバス外へ出たら線をいったん打ち切る。
  // これを消さないと、反対側から再進入したときに出た地点と
  // 入った地点が直線補間でつながって描画されてしまう。
  lastCell = null;
  lastCanvasMouse = null;
  hidePickLoupe();
});
// iPad で Pencil を浮かせて動かしたときもガイドの枠が出るが、Pencil を画面から遠ざけたときは
// マウスの「外に出た」が来ないことがあるため、Pencil 自体の「外に出た」でも消す
cOv.addEventListener('pointerleave', e => {
  if (e.pointerType === 'mouse' || isPainting || touchPick) return;
  redrawOverlay();
  statPos.textContent = '—';
  hidePickLoupe();
});

// ── スポイトの拡大鏡 ──
// スポイト中は、カーソルの横にカーソルのまわりを拡大した円を出す。
// 真ん中の枠がクリックで取れる色。カーソル自体は隠さないので、どこを指しているか分かりやすい。
const LOUPE_CELLS = 9;     // 縦横に見せるマスの数（真ん中があるよう奇数）
const LOUPE_CELL_PX = 12;  // 拡大鏡の中の1マスの大きさ
const LOUPE_GAP = 22;      // カーソルから離す距離
const LOUPE_GAP_TOUCH = 48; // タッチのときは指で隠れないよう、もっと離す
const LOUPE_D = LOUPE_CELLS * LOUPE_CELL_PX;
const LOUPE_W = LOUPE_D + 8, LOUPE_H = LOUPE_D + 8 + 30; // 円の下に色コードの札を付ける
const pickLoupe = document.createElement('canvas');
pickLoupe.className = 'pick-loupe';
document.body.appendChild(pickLoupe);
let loupeDpr = 0;

// colorAt(dx, dy)：真ん中から dx, dy ずれた所の色。'#rrggbb'、透明ならnull、範囲外ならundefined。
function showPickLoupe(clientX, clientY, colorAt, gap = LOUPE_GAP) {
  const dpr = window.devicePixelRatio || 1;
  if (dpr !== loupeDpr) {
    loupeDpr = dpr;
    pickLoupe.width = LOUPE_W * dpr;
    pickLoupe.height = LOUPE_H * dpr;
    pickLoupe.style.width = LOUPE_W + 'px';
    pickLoupe.style.height = LOUPE_H + 'px';
  }
  const ctx = pickLoupe.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, LOUPE_W, LOUPE_H);
  const cx = LOUPE_W / 2, cy = LOUPE_D / 2 + 4, r = LOUPE_D / 2;
  const x0 = cx - r, y0 = cy - r, S = LOUPE_CELL_PX, h = (LOUPE_CELLS - 1) / 2;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  for (let i = 0; i < LOUPE_CELLS; i++) {
    for (let j = 0; j < LOUPE_CELLS; j++) {
      const x = x0 + j * S, y = y0 + i * S;
      const c = colorAt(j - h, i - h);
      if (c === undefined) {
        ctx.fillStyle = '#888888';
        ctx.fillRect(x, y, S, S);
      } else if (c === null) {
        // 透明な所は市松模様
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, y, S, S);
        ctx.fillStyle = '#d8d8d8';
        ctx.fillRect(x, y, S / 2, S / 2);
        ctx.fillRect(x + S / 2, y + S / 2, S / 2, S / 2);
      } else {
        ctx.fillStyle = c;
        ctx.fillRect(x, y, S, S);
      }
    }
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i <= LOUPE_CELLS; i++) {
    ctx.moveTo(x0 + i * S, y0); ctx.lineTo(x0 + i * S, y0 + LOUPE_D);
    ctx.moveTo(x0, y0 + i * S); ctx.lineTo(x0 + LOUPE_D, y0 + i * S);
  }
  ctx.stroke();
  ctx.restore();

  // 真ん中のマス（取れる色）は白黒の二重枠で、どんな色の上でも見えるようにする
  const mx = x0 + h * S, my = y0 + h * S;
  ctx.lineWidth = 3; ctx.strokeStyle = '#000000'; ctx.strokeRect(mx, my, S, S);
  ctx.lineWidth = 1.5; ctx.strokeStyle = '#ffffff'; ctx.strokeRect(mx, my, S, S);
  ctx.lineWidth = 3; ctx.strokeStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 1; ctx.strokeStyle = '#444444';
  ctx.beginPath(); ctx.arc(cx, cy, r + 1.5, 0, Math.PI * 2); ctx.stroke();

  // 色コードの札
  const center = colorAt(0, 0);
  const tw = 84, th = 22, tx = cx - tw / 2, ty = LOUPE_D + 12;
  ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#444444'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(tx + 0.5, ty + 0.5, tw - 1, th - 1, 6); ctx.fill(); ctx.stroke();
  if (center) {
    ctx.fillStyle = center;
    ctx.fillRect(tx + 6, ty + 5, 12, 12);
    ctx.strokeRect(tx + 6.5, ty + 5.5, 11, 11);
  }
  ctx.fillStyle = '#222222';
  ctx.font = '12px monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(center || '—', tx + 24, ty + th / 2 + 1);

  // 基本はカーソルの右上。画面からはみ出すときは反対側に回す
  let left = clientX + gap, top = clientY - gap - LOUPE_H;
  if (left + LOUPE_W > window.innerWidth) left = clientX - gap - LOUPE_W;
  if (top < 0) top = clientY + gap;
  pickLoupe.style.transform = `translate(${left}px, ${top}px)`;
  pickLoupe.style.display = 'block';
}

function hidePickLoupe() {
  pickLoupe.style.display = 'none';
}

// キャンバス上のスポイト：合成後の色を見せる（Alt で一時的にスポイトにしているときも）
cOv.addEventListener('mousemove', e => {
  if (isEmulatedMouse()) return; // タッチの真似のマウス操作では出さない
  updateMouseLoupe(e);
});
function updateMouseLoupe(e) {
  const picking = (currentTool === 'pick' && selectionMode === 'none') || altPickActive(e);
  if (!started || !picking) { hidePickLoupe(); return; }
  const { col, row } = getCell(e);
  showPickLoupe(e.clientX, e.clientY, (dx, dy) => {
    const r = row + dy, c = col + (canvasFlipped ? -dx : dx);
    if (r < 0 || c < 0 || r >= rows || c >= cols) return undefined;
    return compositeAt(r, c);
  });
}

// タッチ対応（1本指：描画・選択・図形／2本指：ピンチズーム＋パン）
// 2本指の操作はキャンバスの周りの余白でも効くよう、キャンバスエリア側で受け取る。
// 1本指側は、マウスのmousedown/mousemove/mouseupと同じ分岐
// （選択モード・図形ツール・通常描画）をすべて再現する。
let pinchStartDist = 0;
let pinchStartZoom = 1;
let isPinching = false;
// ピンチ開始時に指の中心にあったセル座標（zoomに依存しない値）。
// ズーム中も常にこの点が指の中心の下に留まるようスクロールを補正する。
let pinchContentX = 0, pinchContentY = 0;

// ピンチに使うタッチ。Pencil で描くモードでは指だけを数える（Pencil と手のひらでピンチにしない）
function pinchTouches(e) {
  // 押している間だけ働くボタン（👁・左右反転）を押さえている指は数えない
  const all = [...e.touches].filter(t => !(t.target.closest && t.target.closest('.zoom-controls')));
  return fingersDraw() ? all : all.filter(t => !isStylus(t));
}

function getTouchDist(touches) {
  const [t0, t1] = touches;
  const dx = t1.clientX - t0.clientX, dy = t1.clientY - t0.clientY;
  return Math.sqrt(dx * dx + dy * dy);
}

function getTouchCenter(touches) {
  const [t0, t1] = touches;
  return { x: (t0.clientX + t1.clientX) / 2, y: (t0.clientY + t1.clientY) / 2 };
}

function touchPointerDown(col, row) {
  if (selectionMode === 'range') {
    rangeStart = {col, row};
    rangePath = [{col, row}];
    return;
  }
  if (selectionMode === 'color') {
    applyColorSelection(col, row);
    selectionMode = 'none';
    updateSelectionButtons();
    return;
  }
  if (selectionMode === 'flood') {
    applyFloodSelection(col, row);
    selectionMode = 'none';
    updateSelectionButtons();
    return;
  }
  if (currentTool === 'move') {
    startMoveDrag(col, row);
    return;
  }
  if (currentTool === 'shape') {
    if (activeLayerLocked()) return;
    shapeStart = {col, row};
    return;
  }
  if (currentTool === 'pick') return; // タッチのスポイトは下の「タッチのスポイト」で扱う
  showTouchGuide(col, row);
  if (activeLayerLocked()) return;
  pushHistory();
  isPainting = true;
  lastCell = {col, row};
  notePaintPoint(col, row);
  applyToolSingle(col, row);
  drawCells();
}

// タッチ（Pencil・指）にはマウスのようにカーソルだけ動かす操作が無いので、
// 触れている間はガイドの枠を触れている所に合わせて動かし、離したら消す
function showTouchGuide(col, row) {
  drawOverlayCell(col, row);
  statPos.textContent = `${col+1}, ${row+1}`;
  statColor.textContent = compositeAt(row, col) || '—';
}

// ── タッチのスポイト ──
// 指・Pencil では、触れた瞬間には取らず、触れている間はガイドの枠と拡大鏡を付いてこさせ、
// 離した所の色を取る（指やペン先で隠れて狙えないため）。
// 色選択画面の 💉（サイト内のスポイト）と同じく、ポインタのイベント（pointerdown など）で受け取る。
// マウスは今まで通り、押した瞬間に取る（mousedown 側）。
let touchPick = null; // スポイトしている途中のポインタ {id}

function showTouchPick(clientX, clientY) {
  const { col, row } = getCell({ clientX, clientY });
  showTouchGuide(col, row);
  // 拡大鏡は指で隠れないよう、マウスのときより離して出す
  showPickLoupe(clientX, clientY, (dx, dy) => {
    const r = row + dy, c = col + (canvasFlipped ? -dx : dx);
    if (r < 0 || c < 0 || r >= rows || c >= cols) return undefined;
    return compositeAt(r, c);
  }, LOUPE_GAP_TOUCH);
}

function endTouchPick() {
  touchPick = null;
  hidePickLoupe();
  redrawOverlay();
  statPos.textContent = '—';
}

cOv.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse') return;
  if (touchPick) {
    // スポイト中にもう1本指が触れたらピンチなので、色を取らずにやめる（Pencil で描くモードの指は無視）
    if (e.pointerType === 'touch' && fingersDraw()) endTouchPick();
    return;
  }
  if (!started || currentTool !== 'pick' || selectionMode !== 'none') return;
  if (e.pointerType === 'touch' && !fingersDraw()) return; // Pencil で描くモードでは、指は移動・拡大縮小に使う
  touchPick = { id: e.pointerId };
  try { cOv.setPointerCapture(e.pointerId); } catch (err) { /* 捕捉できなくてもキャンバスの上では動く */ }
  showTouchPick(e.clientX, e.clientY);
});
cOv.addEventListener('pointermove', e => {
  if (touchPick && e.pointerId === touchPick.id) showTouchPick(e.clientX, e.clientY);
});
cOv.addEventListener('pointerup', e => {
  if (!touchPick || e.pointerId !== touchPick.id) return;
  const { col, row } = getCell(e);
  endTouchPick();
  applyToolSingle(col, row); // 離した所の色を取る（キャンバスの外で離したら取らない）
});
cOv.addEventListener('pointercancel', e => {
  if (touchPick && e.pointerId === touchPick.id) endTouchPick();
});

function touchPointerMove(col, row) {
  if (currentTool === 'pick') return;
  if (selectionMode === 'range' && rangeStart) {
    if (rangeSelectMode === 'free') {
      const last = rangePath[rangePath.length - 1];
      if (last.col !== col || last.row !== row) {
        for (const p of interpolateCells(last.col, last.row, col, row)) {
          const lp = rangePath[rangePath.length - 1];
          if (!lp || lp.col !== p.col || lp.row !== p.row) rangePath.push(p);
        }
      }
      drawFreeRangePreview(rangePath, col, row);
    } else {
      drawRangePreview(rangeStart.col, rangeStart.row, col, row);
    }
    return;
  }
  if (moveDrag) {
    updateMoveDrag(col, row);
    return;
  }
  if (currentTool === 'shape' && shapeStart) {
    if (shapeType === 'line') {
      drawLinePreview(shapeStart.col, shapeStart.row, col, row);
    } else if (shapeType === 'heart' && heartImage) {
      drawHeartImagePreview(shapeFill, shapeStart.col, shapeStart.row, col, row);
    } else {
      drawShapePreview(shapeType, shapeFill, shapeStart.col, shapeStart.row, col, row);
    }
    return;
  }
  showTouchGuide(col, row);
  if (!isPainting) return;
  if (lastCell && lastCell.col === col && lastCell.row === row) return;
  applyToolLine(lastCell.col, lastCell.row, col, row);
  lastCell = {col, row};
  notePaintPoint(col, row);
}

function touchPointerUp(col, row) {
  if (selectionMode === 'range' && rangeStart) {
    if (rangeSelectMode === 'free') {
      applyFreeRangeSelection(rangePath, col, row);
    } else {
      applyRangeSelection(rangeStart.col, rangeStart.row, col, row);
    }
    rangeStart = null;
    rangePath = [];
    selectionMode = 'none';
    updateSelectionButtons();
    return;
  }
  if (moveDrag) {
    endMoveDrag();
    return;
  }
  if (currentTool === 'shape' && shapeStart) {
    pushHistory();
    if (shapeType === 'line') {
      applyLineToCells(shapeStart.col, shapeStart.row, col, row);
    } else if (shapeType === 'heart' && heartImage) {
      applyHeartImageToCells(shapeFill, shapeStart.col, shapeStart.row, col, row);
    } else {
      applyShapeToCells(shapeType, shapeFill, shapeStart.col, shapeStart.row, col, row);
    }
    shapeStart = null;
    drawCells();
    updateLayerThumbnails();
    const ctx = cOv.getContext('2d');
    ctx.clearRect(0, 0, cOv.width, cOv.height);
    drawSelectionOverlay(ctx);
    return;
  }
  if (isPainting) updateLayerThumbnails(true);
  isPainting = false; lastCell = null;
  redrawOverlay(); // 離したらガイドの枠を消す
  statPos.textContent = '—';
}

// ピンチのつもりで2本の指を置くと、ほんの少し早く触れた1本目で描き始めてしまう。
// 1本目から少しの間に2本目が来たら「最初からピンチだった」とみなし、1本目で始めた
// 操作（点・図形・範囲選択・移動）を丸ごと取り消す。長く描いた後に2本目が来た場合は、
// それまでの線を残して終える。
const PINCH_GRACE_MS = 300;
let singleTouchStart = null; // 1本目が触れた時点の {time, historyLen, redo, unsaved}

function cancelSingleTouchGesture() {
  const t = singleTouchStart;
  singleTouchStart = null;
  const justStarted = t && performance.now() - t.time < PINCH_GRACE_MS;
  if (isPainting || moveDrag) {
    if (justStarted && history.length === t.historyLen + 1) {
      // 1本目が積んだ履歴を使って描く前の状態に戻し、やり直し用の履歴も元どおりにする
      isPainting = false;
      lastCell = null;
      moveDrag = null;
      restoreSnapshot(history.pop());
      redoStack = t.redo;
      hasUnsavedChanges = t.unsaved;
      updateHistoryButtons();
      updateLayerThumbnails();
    } else {
      if (isPainting) updateLayerThumbnails();
      isPainting = false;
      lastCell = null;
      endMoveDrag();
    }
  }
  // 図形・範囲選択・タッチのスポイトはまだ確定前なので、途中の状態を捨てるだけでよい
  if (touchPick) endTouchPick();
  shapeStart = null;
  rangeStart = null;
  rangePath = [];
  hideSelSizeLabel();
  updateSelSizeStatus();
  redrawOverlay();
}

// ── Apple Pencil と指の使い分け（タブレット） ──
// タブレットでは、お絵かきソフトと同じく Pencil で描き、指はキャンバスの移動（1本指）と
// 拡大縮小（2本指）に使う。描いている間に手のひらが画面に触れても描かれない。
// Pencil を持っていない人のため、道具バーの☝で「指でも描く」に切り替えられる。
// まだ選んでいないうちは指でも描け、初めて Pencil で触れた時点で「Pencilで描く」に切り替わる。
const FINGER_DRAW_KEY = 'pixelart-finger-draw';
let fingerDrawSetting = null; // true: 指でも描く / false: Pencilだけで描く / null: まだ選んでいない
try {
  const v = localStorage.getItem(FINGER_DRAW_KEY);
  if (v === '1' || v === '0') fingerDrawSetting = v === '1';
} catch (err) { /* 読めなければ未選択として扱う */ }

function fingersDraw() {
  return !tabletUI || fingerDrawSetting !== false;
}
const btnFingerDraw = document.getElementById('btn-finger-draw');
function updateFingerDrawButton() {
  const on = fingersDraw();
  btnFingerDraw.classList.toggle('active', on);
  btnFingerDraw.title = on
    ? '指でも描く：オン（押すと Pencil だけで描き、指はキャンバスの移動・拡大縮小に使います）'
    : '指でも描く：オフ（指はキャンバスの移動・拡大縮小。押すと指でも描けます）';
}
function setFingerDraw(on) {
  fingerDrawSetting = on;
  try { localStorage.setItem(FINGER_DRAW_KEY, on ? '1' : '0'); } catch (err) { /* 覚えられなくても使える */ }
  updateFingerDrawButton();
}
btnFingerDraw.addEventListener('click', () => setFingerDraw(!fingersDraw()));
updateFingerDrawButton();

// iPad の Safari では、Apple Pencil のタッチは touchType が 'stylus' になる
const isStylus = t => t.touchType === 'stylus';
let penTouchId = null; // 描いている最中の Pencil のタッチ
// タッチの直後にブラウザが真似して送ってくるマウス操作で描かないよう、最後のタッチ時刻を覚える。
// 触れた時だけでなく、動かした時・離した時も覚える。iPad の Pencil では、長めに描いて離した後に
// 最初に触れた所へのマウス操作が届くことがあり、触れた時から測ると間に合わずにガイドの枠がそこへ戻ってしまう。
let lastTouchAt = -Infinity;
['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(type => {
  cOv.addEventListener(type, () => { lastTouchAt = performance.now(); }, { passive: true });
});
// 直前のポインタの種類（'mouse' / 'touch'（指）/ 'pen'（Pencil））。ブラウザは、指や Pencil の操作の後に
// マウス操作を真似して送ってくることがあり、iPad ではその時刻も位置（最初に触れた所など）も当てにならない。
// ポインタのイベントは真似のマウス操作より必ず先に届くので、直前がマウスでなければ真似とみなして無視する。
let lastPointerType = 'mouse';
['pointerdown', 'pointermove', 'pointerup'].forEach(type => {
  window.addEventListener(type, e => { lastPointerType = e.pointerType; }, true);
});
function isEmulatedMouse() {
  return lastPointerType !== 'mouse' || performance.now() - lastTouchAt < 800;
}
const findTouch = (list, id) => [...list].find(t => t.identifier === id);

cOv.addEventListener('touchstart', e => {
  // 初めて Pencil で触れたら、指は移動・拡大縮小に使うよう切り替える（まだ選んでいない場合）
  if (tabletUI && fingerDrawSetting === null && [...e.changedTouches].some(isStylus)) {
    setFingerDraw(false);
    showToast('Apple Pencil で描き、指はキャンバスの移動・拡大縮小に使います（左の ☝ で切り替え）');
  }
  if (!fingersDraw()) {
    const pen = [...e.changedTouches].find(isStylus);
    if (!pen) return; // 指はブラウザのスクロール（移動）と、下のピンチ処理に任せる
    e.preventDefault();
    if (!started || penTouchId !== null) return;
    penTouchId = pen.identifier;
    const {col, row} = getCell(pen);
    touchPointerDown(col, row);
    return;
  }
  e.preventDefault();
  if (e.touches.length >= 2) return; // ピンチはキャンバスエリア側で扱う
  if (!started) return;
  singleTouchStart = {
    time: performance.now(),
    historyLen: history.length,
    redo: redoStack,
    unsaved: hasUnsavedChanges,
  };
  const {col, row} = getCell(e.touches[0]);
  touchPointerDown(col, row);
}, {passive: false});

cOv.addEventListener('touchmove', e => {
  if (!fingersDraw()) {
    const pen = findTouch(e.changedTouches, penTouchId);
    if (!pen) return;
    e.preventDefault();
    const {col, row} = getCell(pen);
    touchPointerMove(col, row);
    return;
  }
  e.preventDefault();
  if (isPinching || e.touches.length >= 2 || !started) return;
  const {col, row} = getCell(e.touches[0]);
  touchPointerMove(col, row);
}, {passive: false});

cOv.addEventListener('touchend', e => {
  if (!fingersDraw()) {
    const pen = findTouch(e.changedTouches, penTouchId);
    if (!pen) return;
    penTouchId = null;
    if (started) {
      const {col, row} = getCell(pen);
      touchPointerUp(col, row);
    }
    return;
  }
  if (e.touches.length > 0) return;
  singleTouchStart = null;
  const t = e.changedTouches[0];
  if (t && started && !isPinching) {
    const {col, row} = getCell(t);
    touchPointerUp(col, row);
  } else {
    isPainting = false; lastCell = null;
  }
});
cOv.addEventListener('touchcancel', e => {
  if (!fingersDraw()) {
    if (!findTouch(e.changedTouches, penTouchId)) return;
    penTouchId = null;
  }
  cancelSingleTouchGesture();
});

// ── ピンチで拡大縮小（キャンバスの上でも、周りの余白や定規の上でも） ──
// キャンバスや定規の上のタッチもここまで伝わってくるので、2本指の操作はすべてここで扱う。
const pinchArea = document.getElementById('canvas-stage');
pinchArea.addEventListener('touchstart', e => {
  const touches = pinchTouches(e);
  if (touches.length < 2) return;
  e.preventDefault(); // ブラウザによるページ全体の拡大縮小を止める
  if (penTouchId !== null) return; // Pencil で描いている最中は拡大縮小しない
  if (!isPinching) {
    endScaleDrag(); // つまみを動かしている途中なら、その大きさで終える
    if (fingersDraw()) cancelSingleTouchGesture(); // Pencilモードの指は描いていないので取り消す物がない
    cancelRulerDrag(); // 定規の上でピンチを始めたときに、1本目で選んだ強調を取り消す
  }
  isPinching = true;
  pinchStartDist = getTouchDist(touches) || 1;
  pinchStartZoom = zoom;
  const ctr = getTouchCenter(touches);
  const wrapRect = unflippedRect(wrap);
  pinchContentX = (unflipX(ctr.x) - wrapRect.left) / pinchStartZoom;
  pinchContentY = (ctr.y - wrapRect.top) / pinchStartZoom;
}, {passive: false});

pinchArea.addEventListener('touchmove', e => {
  // Pencil で描いている間は、手のひらなどが動いてもキャンバスをスクロールさせない
  if (penTouchId !== null) { e.preventDefault(); return; }
  const touches = pinchTouches(e);
  if (!isPinching || touches.length < 2) return;
  e.preventDefault();
  const dist = getTouchDist(touches);
  const scale = dist / pinchStartDist;
  const newZoom = Math.max(MIN_ZOOM, Math.min(maxZoom(), pinchStartZoom * scale));

  setZoom(newZoom); // zoomは内部でMIN_ZOOM〜maxZoom()にクランプされる

  // パディング量がzoomに応じて非線形に変わる（updateScrollPadding参照）ため、
  // 比率計算ではなく、実際にレイアウトされたwrapの位置を測定して補正する
  // （マウスホイールズームと同じ方式。詳細はそちらのコメント参照）。
  const ctr = getTouchCenter(touches);
  const wrapRectNow = unflippedRect(wrap);
  const desiredLeft = unflipX(ctr.x) - pinchContentX * zoom;
  const desiredTop = ctr.y - pinchContentY * zoom;
  canvasArea.scrollLeft += wrapRectNow.left - desiredLeft;
  canvasArea.scrollTop  += wrapRectNow.top - desiredTop;
}, {passive: false});

// 指を1本ずつ離したとき、残った指で描き始めないよう、全部離れるまでピンチ扱いを続ける
// （Pencilで描くモードでは指で描かないので、2本未満になった時点で終える）
function endPinchIfAllLifted(e) {
  if (e.touches.length === 0 || (!fingersDraw() && pinchTouches(e).length < 2)) isPinching = false;
}
pinchArea.addEventListener('touchend', endPinchIfAllLifted);
pinchArea.addEventListener('touchcancel', endPinchIfAllLifted);

// 上記以外の場所（ヘッダーやボタンの上など）で2本指を動かしても、
// ページ全体が拡大縮小されないようにする
document.addEventListener('touchmove', e => {
  if (e.touches.length > 1) e.preventDefault();
}, {passive: false});

// iPhone・iPadのSafariは独自のピンチ操作（gesture系イベント）でもページを拡大縮小するため、
// ページ全体で止めておく（参考画像ウィンドウなど、必要な所は自前で拡大縮小している）
['gesturestart', 'gesturechange'].forEach(type => {
  document.addEventListener(type, e => e.preventDefault(), {passive: false});
});

// ── ヒストリー ────────────────────────────────────────
// history: 元に戻す用、redoStack: やり直し用。
// 新しい操作をした時点でやり直し用の履歴は捨てる。
// グリッドサイズの変更も戻せるよう、cols/rowsと選択範囲も一緒に記録する。
let redoStack = [];
const HISTORY_LIMIT = 50;
const btnUndo = document.getElementById('btn-undo');
const btnRedo = document.getElementById('btn-redo');

// 描く・レイヤーの操作など、ひとつのコマの中の変更は、そのコマのレイヤーだけを記録する（frame）。
// コマの追加・削除・並べ替えやキャンバスの大きさの変更は全部のコマに関わるので、
// 全部のコマを記録する（framesSnapshot）。コマが多いと大きくなるので、そのときだけにする
// offcut（キャンバスを縮めて隠れた所）は書き換えずに作り直すものなので、同じものを指したままでよい
const copyLayers = list => list.map(l => ({ name: l.name, visible: l.visible, opacity: l.opacity, locked: l.locked, cells: l.cells.map(r => r.slice()), offcut: l.offcut || null }));
function layersSnapshot(frameIndex = currentFrame) {
  const isCurrent = frameIndex === currentFrame;
  return {
    cols, rows,
    frame: frameIndex,
    active: isCurrent ? activeLayerIndex : frames[frameIndex].active,
    mask: selectionMask, // 選択範囲は作り直す一方で書き換えないため参照のままでよい
    layers: copyLayers(isCurrent ? layers : frames[frameIndex].layers),
  };
}
function framesSnapshot() {
  return {
    cols, rows,
    frame: currentFrame,
    mask: selectionMask,
    frames: frames.map((f, i) => ({
      layers: copyLayers(f.layers),
      active: i === currentFrame ? activeLayerIndex : f.active,
      delay: f.delay, // コマごとの表示時間（ミリ秒。無ければ全体の速さに合わせる）
    })),
    rig: window.boneApi ? window.boneApi.exportRig() : null, // 骨の組み立て（bones.js）
  };
}
// 戻す・やり直すときに、反対側の履歴へ積む「今の状態」（戻す記録と同じ範囲を記録する）
const snapshotLike = snap => snap.frames ? framesSnapshot() : layersSnapshot(snap.frame);
function updateHistoryButtons() {
  btnUndo.disabled = !history.length;
  btnRedo.disabled = !redoStack.length;
}
// keepFloat: 選択範囲の移動中の操作から呼ぶときだけtrue（移動状態を維持する）
function pushSnapshot(snap, keepFloat) {
  if (!keepFloat) floating = null;
  history.push(snap);
  if (history.length > HISTORY_LIMIT) history.shift();
  redoStack = [];
  updateHistoryButtons();
  markChanged();
}
function pushHistory() {
  pushSnapshot(layersSnapshot());
}
// コマの増減・並べ替え、キャンバスの大きさの変更の前に呼ぶ
function pushFramesHistory() {
  pushSnapshot(framesSnapshot());
}
function clearHistory() {
  history = [];
  redoStack = [];
  updateHistoryButtons();
}
function restoreSnapshot(snap) {
  floating = null;
  const sizeChanged = snap.cols !== cols || snap.rows !== rows;
  cols = snap.cols;
  rows = snap.rows;
  if (snap.frames) {
    frames = snap.frames;
    currentFrame = Math.min(snap.frame, frames.length - 1);
    if (snap.rig !== undefined && window.boneApi) window.boneApi.importRig(snap.rig);
  } else {
    // そのコマのレイヤーを戻し、どのコマが戻ったか分かるようにそのコマを表示する
    frames[currentFrame].active = activeLayerIndex;
    frames[snap.frame] = { ...frames[snap.frame], layers: snap.layers, active: snap.active }; // 表示時間などはそのまま
    currentFrame = snap.frame;
  }
  layers = frames[currentFrame].layers;
  activeLayerIndex = frames[currentFrame].active;
  selectionMask = snap.mask;
  syncActiveCells();
  if (typeof onFramesChanged === 'function') onFramesChanged();
  if (sizeChanged) {
    document.getElementById('stat-grid').textContent = `${cols}×${rows}`;
    resizeCanvases();
    syncSlidersToGrid();
  } else {
    drawCells();
  }
  updateLayerPanel();
  updateSelectionButtons();
  updateHistoryButtons();
  markChanged();
}
function undo() {
  if (!history.length || isPainting || moveDrag || scaleDrag) return;
  const snap = history.pop();
  redoStack.push(snapshotLike(snap));
  restoreSnapshot(snap);
}
function redo() {
  if (!redoStack.length || isPainting || moveDrag || scaleDrag) return;
  const snap = redoStack.pop();
  history.push(snapshotLike(snap));
  restoreSnapshot(snap);
}
// キーの位置（e.code）で判定するため、日本語入力がオンでも効く。
// Ctrl+Z: 元に戻す／Ctrl+Y・Ctrl+Shift+Z: やり直し
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  if (isTypingTarget(e.target)) return; // 入力欄では文字の取り消しを優先する
  if (e.code === 'KeyZ' && !e.shiftKey) { e.preventDefault(); undo(); }
  else if (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey)) { e.preventDefault(); redo(); }
});
btnUndo.addEventListener('click', undo);
btnRedo.addEventListener('click', redo);

// Macでは Ctrl ではなく ⌘ を使うので、ボタンのキー表示をMacの書き方に合わせる
// （やり直しはMacで一般的な ⌘⇧Z を表示する。⌘Y でも動く）
if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) {
  const MAC_SHORTCUTS = {
    undo: ['⌘Z', '元に戻す（⌘Z）'], redo: ['⌘⇧Z', 'やり直し（⌘⇧Z）'],
    save: ['⌘S'], saveAs: ['⌘⇧S'],
  };
  document.querySelectorAll('[data-shortcut]').forEach(k => {
    const entry = MAC_SHORTCUTS[k.dataset.shortcut];
    if (!entry) return;
    const [label, title] = entry;
    k.textContent = label;
    if (title) k.closest('button').title = title;
  });
}

// ── レイヤーパネル ────────────────────────────────────
const layerListEl = document.getElementById('layer-list');
const btnLayerAdd = document.getElementById('btn-layer-add');
const btnLayerUp = document.getElementById('btn-layer-up');
const btnLayerDown = document.getElementById('btn-layer-down');
const btnLayerDelete = document.getElementById('btn-layer-delete');
const btnLayerDup = document.getElementById('btn-layer-dup');
const btnLayerMerge = document.getElementById('btn-layer-merge');
const btnLayerLock = document.getElementById('btn-layer-lock');
const layerOpacitySlider = document.getElementById('layer-opacity');
const layerOpacityVal = document.getElementById('layer-opacity-val');
let layerThumbCanvases = []; // layers と同じ並び（i=0が最下層）
let lastLayerNameTap = null; // レイヤー名のダブルクリック判定用 {layer, time}

function drawLayerThumb(canvas, layer) {
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, cols, rows);
  // サムネイルは元から1マス=1ピクセルなので、そのままImageDataを流し込む
  ctx.putImageData(layerImageData(ctx, layer.cells), 0, 0);
}

// onlyActive: 描き終えたときなど、今のレイヤーしか変わっていないときは、そのレイヤーだけ描き直す
function updateLayerThumbnails(onlyActive) {
  layers.forEach((layer, i) => {
    if (onlyActive && i !== activeLayerIndex) return;
    if (layerThumbCanvases[i]) drawLayerThumb(layerThumbCanvases[i], layer);
  });
  if (window.onFrameEdited) window.onFrameEdited(); // コマの一覧の小さな絵も描き直す
}

function updateLayerPanel() {
  scheduleScaleFrame(); // 対象のレイヤーやロックが変わった
  if (!layerListEl) return;
  layerListEl.innerHTML = '';
  layerThumbCanvases = new Array(layers.length);
  // 上のレイヤーほどリストの上に表示する
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    const item = document.createElement('div');
    item.className = 'layer-item'
      + (i === activeLayerIndex ? ' active' : '')
      + (i !== activeLayerIndex && linkedLayers.has(layer) ? ' linked' : '')
      + (layer.visible ? '' : ' hidden-layer');

    const eye = document.createElement('button');
    eye.className = 'layer-eye' + (layer.visible ? '' : ' hidden-layer');
    eye.textContent = layer.visible ? '👁' : '─';
    eye.title = layer.visible ? '非表示にする' : '表示する';
    eye.addEventListener('click', e => {
      e.stopPropagation();
      pushHistory();
      layer.visible = !layer.visible;
      drawCells();
      updateLayerPanel();
    });

    const thumb = document.createElement('canvas');
    thumb.className = 'layer-thumb';
    drawLayerThumb(thumb, layer);
    layerThumbCanvases[i] = thumb;

    const name = document.createElement('span');
    name.className = 'layer-name';
    name.textContent = layer.name;
    name.title = 'ダブルクリック（ダブルタップ）で名前を変更';
    // ダブルクリックの判定は自前で行う。スマホ・iPad のブラウザはダブルタップで dblclick を送らないうえ、
    // 1回目のタップでレイヤーが切り替わるとリストが作り直され、2回目は別の要素へのタップになるため。
    name.addEventListener('click', e => {
      const now = performance.now();
      if (lastLayerNameTap && lastLayerNameTap.layer === layer && now - lastLayerNameTap.time < 500) {
        e.stopPropagation();
        lastLayerNameTap = null;
        startRenameLayer(layer, name);
        return;
      }
      lastLayerNameTap = { layer, time: now }; // 1回目はそのまま項目のクリック（レイヤーの切り替え）になる
    });

    item.appendChild(eye);
    item.appendChild(thumb);
    item.appendChild(name);
    if (layer.locked) {
      const lock = document.createElement('span');
      lock.className = 'layer-lock-icon';
      lock.textContent = '🔒';
      lock.title = 'ロック中';
      item.appendChild(lock);
    }

    const handle = document.createElement('span');
    handle.className = 'layer-drag-handle';
    handle.textContent = '⠿';
    handle.title = 'ドラッグで並び替え';
    handle.addEventListener('click', e => e.stopPropagation());
    handle.addEventListener('pointerdown', e => startLayerDrag(e, i, item));
    item.appendChild(handle);

    item.addEventListener('click', e => {
      if (performance.now() - layerLongPressAt < 800) return; // 長押しで選んだ直後のクリックは使わない
      // Ctrl（⌘）・Shift＋クリック：いっしょに動かすレイヤーとして選ぶ・外す
      if (e.ctrlKey || e.metaKey || e.shiftKey) { toggleLinkedLayer(layer); return; }
      if (i === activeLayerIndex) return;
      linkedLayers.clear(); // ふつうに切り替えたら、いっしょに動かすのは解除する
      activeLayerIndex = i;
      syncActiveCells();
      updateLayerPanel();
    });
    // 長押し（指・Pencil・マウス）でも、いっしょに動かすレイヤーとして選べる
    item.addEventListener('contextmenu', e => e.preventDefault()); // 長押しでメニューを出さない
    item.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button, .layer-drag-handle, input')) return;
      const start = { x: e.clientX, y: e.clientY };
      const timer = setTimeout(() => {
        cancel();
        layerLongPressAt = performance.now();
        toggleLinkedLayer(layer);
      }, 500);
      const onMove = ev => { if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 8) cancel(); };
      const cancel = () => {
        clearTimeout(timer);
        item.removeEventListener('pointermove', onMove);
        item.removeEventListener('pointerup', cancel);
        item.removeEventListener('pointercancel', cancel);
        item.removeEventListener('pointerleave', cancel);
      };
      item.addEventListener('pointermove', onMove);
      item.addEventListener('pointerup', cancel);
      item.addEventListener('pointercancel', cancel);
      item.addEventListener('pointerleave', cancel);
    });
    layerListEl.appendChild(item);
  }
  updateMoveTargetLabel();
  btnLayerDelete.disabled = layers.length <= 1;
  btnLayerUp.disabled = activeLayerIndex >= layers.length - 1;
  btnLayerDown.disabled = activeLayerIndex <= 0;
  btnLayerMerge.disabled = activeLayerIndex <= 0;
  const active = layers[activeLayerIndex];
  if (active) {
    layerOpacitySlider.value = Math.round(active.opacity * 100);
    layerOpacityVal.textContent = Math.round(active.opacity * 100);
    btnLayerLock.classList.toggle('active', !!active.locked);
    btnLayerLock.textContent = active.locked ? '🔒' : '🔓';
    btnLayerLock.title = active.locked ? 'ロックを解除' : 'レイヤーをロック';
  }
  updateHeaderStatus();
  if (window.onFrameEdited) window.onFrameEdited(); // レイヤーの表示切替などでコマの見た目も変わる
}

// レイヤー項目のドラッグ並び替え（上下移動のみ）。
// ドラッグ中はリスト内のDOMを直接並び替えてプレビューし、
// 離した時点で順序が変わっていればlayers配列に反映して履歴を積む。
function startLayerDrag(e, layerIdx, item) {
  e.preventDefault();
  e.stopPropagation();
  const snap = layersSnapshot(); // ドラッグ前の状態（Undo用）
  const displayItems = () => [...layerListEl.children];
  const startDisplay = displayItems().indexOf(item);
  let curDisplay = startDisplay;
  item.classList.add('dragging');
  // つかんだ位置（項目上端からのオフセット）を覚えて、項目がカーソルに追従して浮くようにする
  const grabDelta = e.clientY - item.getBoundingClientRect().top;
  let dragY = 0; // 現在適用中のtranslateY量
  // 注意: ドラッグ中の項目(item)自体をinsertBeforeで動かしてはいけない。
  // 要素が一瞬DOMから外れるとポインタキャプチャが失われ、ドラッグが
  // 途中で切れてしまう。入れ替えは必ず相手側の項目を動かして実現する。

  const onMove = ev => {
    // 隣の項目の中点をポインタが越えたら1つ入れ替える。
    // 速いドラッグで一度に複数越えた場合に備えて安定するまで繰り返す。
    for (let guard = 0; guard < layers.length; guard++) {
      const list = displayItems();
      const idx = list.indexOf(item);
      const next = list[idx + 1];
      if (next && ev.clientY > next.getBoundingClientRect().top + next.getBoundingClientRect().height / 2) {
        layerListEl.insertBefore(next, item); // 下の項目を自分の上へ
        continue;
      }
      const prev = list[idx - 1];
      if (prev && ev.clientY < prev.getBoundingClientRect().top + prev.getBoundingClientRect().height / 2) {
        layerListEl.insertBefore(prev, item.nextSibling); // 上の項目を自分の下へ
        continue;
      }
      break;
    }
    curDisplay = displayItems().indexOf(item);
    // 入れ替え後の自然位置を基準に、カーソル位置まで浮かせる
    // （リストの範囲外にはみ出さないようにクランプする）
    const itemRect = item.getBoundingClientRect();
    const naturalTop = itemRect.top - dragY;
    const listRect = layerListEl.getBoundingClientRect();
    let desiredTop = ev.clientY - grabDelta;
    desiredTop = Math.max(listRect.top, Math.min(desiredTop, listRect.bottom - itemRect.height));
    dragY = desiredTop - naturalTop;
    item.style.transform = `translateY(${dragY}px)`;
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    item.classList.remove('dragging');
    item.style.transform = '';
    if (curDisplay !== startDisplay) {
      pushSnapshot(snap);
      // 表示位置（上が先頭）→ layers配列のインデックス（0が最下層）に変換
      const to = layers.length - 1 - curDisplay;
      const [layer] = layers.splice(layerIdx, 1);
      layers.splice(to, 0, layer);
      activeLayerIndex = to;
      syncActiveCells();
      drawCells();
    }
    updateLayerPanel();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

// レイヤー名のインライン編集。Enterまたはフォーカスアウトで確定する。
function startRenameLayer(layer, nameEl) {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'layer-name-input';
  input.value = layer.name;
  input.maxLength = 20;
  nameEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const commit = () => {
    if (done) return;
    done = true;
    const newName = input.value.trim();
    if (newName && newName !== layer.name) {
      pushHistory();
      layer.name = newName;
    }
    updateLayerPanel();
  };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') commit();
    if (e.key === 'Escape') { done = true; updateLayerPanel(); }
    e.stopPropagation();
  });
  input.addEventListener('click', e => e.stopPropagation());
}

// アクティブレイヤーの直上に空レイヤーを追加してアクティブにする
// （履歴は呼び出し側で積むこと）
function addLayerAboveActive() {
  const layer = makeLayer(`レイヤー${layerNameCounter++}`);
  layers.splice(activeLayerIndex + 1, 0, layer);
  activeLayerIndex += 1;
  syncActiveCells();
  updateLayerPanel();
}

btnLayerAdd.addEventListener('click', () => {
  if (!started) return;
  pushHistory();
  addLayerAboveActive();
});

btnLayerDelete.addEventListener('click', () => {
  if (!started || layers.length <= 1) return;
  pushHistory();
  layers.splice(activeLayerIndex, 1);
  activeLayerIndex = Math.min(activeLayerIndex, layers.length - 1);
  syncActiveCells();
  drawCells();
  updateLayerPanel();
});

function moveActiveLayer(dir) {
  const to = activeLayerIndex + dir;
  if (to < 0 || to >= layers.length) return;
  pushHistory();
  const [layer] = layers.splice(activeLayerIndex, 1);
  layers.splice(to, 0, layer);
  activeLayerIndex = to;
  syncActiveCells();
  drawCells();
  updateLayerPanel();
}

btnLayerUp.addEventListener('click', () => { if (started) moveActiveLayer(1); });
btnLayerDown.addEventListener('click', () => { if (started) moveActiveLayer(-1); });

// 不透明度スライダー。ドラッグ中はリアルタイムに反映し、
// 履歴はドラッグ開始時の状態を1回だけ積む。
let opacityGestureActive = false;
layerOpacitySlider.addEventListener('input', () => {
  if (!started) return;
  if (!opacityGestureActive) { pushHistory(); opacityGestureActive = true; }
  const v = parseInt(layerOpacitySlider.value) / 100;
  layers[activeLayerIndex].opacity = v;
  layerOpacityVal.textContent = layerOpacitySlider.value;
  drawCells();
});
layerOpacitySlider.addEventListener('change', () => {
  opacityGestureActive = false;
  markChanged(); // ドラッグし終えた値を自動保存に反映する
});

btnLayerDup.addEventListener('click', () => {
  if (!started) return;
  pushHistory();
  const src = layers[activeLayerIndex];
  const copy = {
    name: `${src.name} のコピー`.slice(0, 20),
    visible: src.visible,
    opacity: src.opacity,
    locked: false,
    cells: src.cells.map(r => [...r]),
  };
  layers.splice(activeLayerIndex + 1, 0, copy);
  activeLayerIndex += 1;
  syncActiveCells();
  drawCells();
  updateLayerPanel();
});

btnLayerMerge.addEventListener('click', () => {
  if (!started || activeLayerIndex <= 0) return;
  pushHistory();
  const top = layers[activeLayerIndex];
  const below = layers[activeLayerIndex - 1];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = top.cells[r][c];
      if (v && top.visible) {
        below.cells[r][c] = blendHex(below.cells[r][c], v, top.opacity);
      }
    }
  }
  invalidateLayerCache(below); // 下のレイヤーに焼き込んだのでキャッシュを捨てる
  layers.splice(activeLayerIndex, 1);
  activeLayerIndex -= 1;
  syncActiveCells();
  drawCells();
  updateLayerPanel();
});

btnLayerLock.addEventListener('click', () => {
  if (!started) return;
  pushHistory();
  const layer = layers[activeLayerIndex];
  layer.locked = !layer.locked;
  updateLayerPanel();
});

// ── レイヤーの反転 ────────────────────────────────────
// キャンバスの中心ではなく、そのレイヤーに描かれている範囲の中心で反転する（絵の場所は動かない）
function flipLayer(direction) {
  if (!started || activeLayerLocked()) return;
  const layer = layers[activeLayerIndex];
  const b = selectionBounds(layer.cells); // 描かれているマスを囲む四角
  if (!b) return; // 何も描いていない
  pushHistory();
  const src = layer.cells;
  layer.cells = src.map(row => [...row]);
  for (let r = b.y; r < b.y + b.h; r++) {
    for (let c = b.x; c < b.x + b.w; c++) {
      layer.cells[r][c] = direction === 'h' ? src[r][2 * b.x + b.w - 1 - c] : src[2 * b.y + b.h - 1 - r][c];
    }
  }
  syncActiveCells();
  drawCells();
  updateLayerThumbnails();
}
document.getElementById('btn-layer-flip-h').addEventListener('click', () => flipLayer('h'));
document.getElementById('btn-layer-flip-v').addEventListener('click', () => flipLayer('v'));

// ── 色履歴 ────────────────────────────────────────────
// 位置はCSSで決まる（キャンバスの枠の左下）。anim.js から呼ばれるので、関数だけ残してある
const colorHistoryEl = document.getElementById('color-history');
function updateColorHistoryPos() {}

// ── カラーパレット ────────────────────────────────────
function buildPalette() {
  const grid = document.getElementById('palette');
  grid.innerHTML = '';
  PALETTE_COLORS.forEach(hex => {
    const s = document.createElement('div');
    s.className = 'swatch';
    s.style.background = hex;
    s.title = hex;
    s.addEventListener('click', () => setColor(hex));
    grid.appendChild(s);
  });
}
const COLOR_HISTORY_SIZE = 5;
const colorHistoryList = Array(COLOR_HISTORY_SIZE).fill(null);
// 履歴の先頭（今の色）は立方体で出すので、丸は1つ前の色から
const colorDots = Array.from({length: COLOR_HISTORY_SIZE - 1}, (_, i) => document.getElementById('dot-' + (i + 1)));

function updateColorDots() {
  colorDots.forEach((dot, i) => {
    const c = colorHistoryList[i + 1];
    dot.style.background = c || 'transparent';
    dot.style.visibility = c ? 'visible' : 'hidden';
  });
}

// 履歴にすでにある色をまた使ったときは、増やさずに今の色の位置へ移すだけにする
// （同じ色が何度も並ばないように）
function pushColorHistory(hex) {
  if (colorHistoryList[0] === hex) return;
  const found = colorHistoryList.findIndex(c => c && c.toLowerCase() === hex.toLowerCase());
  const from = found > 0 ? found : COLOR_HISTORY_SIZE - 1;
  for (let i = from; i > 0; i--) {
    colorHistoryList[i] = colorHistoryList[i - 1];
  }
  colorHistoryList[0] = hex;
  updateColorDots();
}

colorDots.forEach((dot, i) => {
  dot.addEventListener('click', () => {
    if (colorHistoryList[i + 1]) setColor(colorHistoryList[i + 1]);
  });
});

// ── 光の色と影の色 ──
// 元の色から、光が当たった所の色と影の色を作る。明るさだけを変えると濁って見えるので、
// ドット絵でよく使われるやり方に合わせ、光は黄色のほうへ、影は青紫のほうへ色合いも少し寄せる。
// 人の目に見える明るさに合わせて動かせる OKLCH（明るさ L・鮮やかさ C・色合い h）で計算する。
function hexToOklch(hex) {
  const [r, g, b] = [1, 3, 5].map(i => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return {
    L: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    C: Math.hypot(A, B),
    h: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360,
  };
}
function oklchToHex(L, C, h) {
  const rgbOf = c => {
    const A = c * Math.cos(h * Math.PI / 180), B = c * Math.sin(h * Math.PI / 180);
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.2914855480 * B) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ];
  };
  const fits = c => rgbOf(c).every(v => v >= -0.0001 && v <= 1.0001);
  // 画面で出せない鮮やかさになったら、明るさと色合いは変えずに、出せる所まで鮮やかさを落とす
  if (!fits(C)) {
    let lo = 0, hi = C;
    for (let i = 0; i < 16; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    C = lo;
  }
  return '#' + rgbOf(C).map(v => {
    const u = Math.max(0, Math.min(1, v));
    const e = u <= 0.0031308 ? u * 12.92 : 1.055 * u ** (1 / 2.4) - 0.055;
    return Math.round(e * 255).toString(16).padStart(2, '0');
  }).join('');
}
const LIGHT_HUE = 105, SHADOW_HUE = 280; // 寄せる先の色合い（黄・青紫）
function shadeColors(hex) {
  const { L, C, h } = hexToOklch(hex);
  // 色味のない灰色は、灰色のまま明るさだけを変える
  const gray = C < 0.02;
  // 光：近いほうの回り方で黄色へ
  const toLight = ((LIGHT_HUE - h + 540) % 360) - 180;
  const lightH = h + Math.sign(toLight) * Math.min(15, Math.abs(toLight));
  // 影：緑・青は青のほうから、黄・だいだい・赤・ピンクは赤のほうから回して青紫へ（黄色の影が緑にならないように）
  const forward = h >= 120 && h < SHADOW_HUE;
  const toShadow = forward ? SHADOW_HUE - h : (h - SHADOW_HUE + 360) % 360;
  const shadowH = h + (forward ? 1 : -1) * Math.min(12, toShadow);
  return {
    // 真っ黒に近い色は少し明るくしただけでは見分けられないので、光の明るさに下限を付ける
    light: oklchToHex(Math.max(0.36, L + Math.min(0.17, (1 - L) * 0.57)), gray ? C : C * 0.85, gray ? h : lightH),
    shadow: oklchToHex(L - Math.min(0.22, L * 0.32), gray ? C : C * 0.95, gray ? h : shadowH),
  };
}

// ── 今の色の立方体 ──
// 左の面が元の色、上の面が光の色、右の面が影の色。押すとその色で描ける。
// 光や影の色を使っている間も立方体はそのままにして、3つの色を行き来できるようにする
const cubeFaces = {};
document.querySelectorAll('#color-cube .cube-face').forEach(el => { cubeFaces[el.dataset.face] = el; });
let cubeColors = { base: '', light: '', shadow: '' }; // 最初の色は、読み込みの最後の setColor で入る
let cubeFace = 'base'; // 今使っている面
function updateColorCube() {
  const labels = {
    light: '光の色（上の面）',
    base: cubeFace === 'base' ? '現在の色（押すとカラーピッカーで色を選べます）' : '元の色（押すとこの色に戻ります）',
    shadow: '影の色（右の面）',
  };
  for (const face in cubeFaces) {
    const el = cubeFaces[face], c = cubeColors[face];
    el.style.backgroundColor = c;
    el.style.setProperty('--mark', hexToOklch(c).L > 0.65 ? '#222' : '#fff');
    el.classList.toggle('active', face === cubeFace);
    el.title = `${labels[face]} ${c}`;
  }
}
for (const face in cubeFaces) {
  cubeFaces[face].addEventListener('click', () => {
    // 今の色の面をもう一度押すと、カラーピッカーで色を選べる
    if (face === 'base' && cubeFace === 'base') { openColorPicker('current', -1, currentColor); return; }
    setColor(cubeColors[face], face);
  });
}

// face: 立方体の光・影の面から選んだとき（'light'・'shadow'）。立方体も履歴もそのままにする
function setColor(hex, face = 'base') {
  currentColor = hex;
  if (face === 'base' && hex !== cubeColors.base) cubeColors = { base: hex, ...shadeColors(hex) };
  cubeFace = face;
  updateColorCube();
  // ほかの色に変わったら、カスタムカラーの「選んでいる枠」は解除する
  if (selectedCustomIndex >= 0 && customColors[selectedCustomIndex] !== hex) selectedCustomIndex = -1;
  if (face === 'base') pushColorHistory(hex);
  document.querySelectorAll('.swatch').forEach(s => {
    s.classList.toggle('selected', s.style.background === hexToRgb(hex) || s.style.background === hex);
  });
  if (currentTool === 'pick' || currentTool === 'erase') {
    setTool('pen');
  }
}
function hexToRgb(hex) {
  const r = parseInt(hex.slice(1,3),16);
  const g = parseInt(hex.slice(3,5),16);
  const b = parseInt(hex.slice(5,7),16);
  return `rgb(${r}, ${g}, ${b})`;
}

// ── カスタムカラーパレット ──────────────────────────
const CUSTOM_PALETTE_SIZE = 48;
// 最後に押して選んだカスタムカラーの枠。選んでいる枠をもう一度押すと、その枠の色を変えられる
let selectedCustomIndex = -1;
const customColorPicker = document.getElementById('custom-color-picker');
const btnDeleteMode = document.getElementById('btn-delete-mode');
const btnDeleteAll = document.getElementById('btn-delete-all');
const confirmModal = document.getElementById('confirm-delete-all');
// カスタムカラーはこのブラウザに記憶し、次に開いたときも残るようにする。
// 変更は必ずbuildCustomPaletteで描き直されるので、そこで保存している。
const CUSTOM_COLORS_KEY = 'pixelart-custom-colors';
function loadCustomColors() {
  const colors = Array(CUSTOM_PALETTE_SIZE).fill(null);
  try {
    const saved = JSON.parse(localStorage.getItem(CUSTOM_COLORS_KEY));
    if (Array.isArray(saved)) {
      saved.slice(0, CUSTOM_PALETTE_SIZE).forEach((c, i) => {
        if (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) colors[i] = c.toLowerCase();
      });
    }
  } catch (err) { /* 読めなければ空のパレットから始める */ }
  return colors;
}
function saveCustomColors() {
  // 今のカテゴリの色を入れ替えたとき（読み込みなど）も、カテゴリ側に戻しておく
  customCats[customCatIndex].colors = customColors;
  customCats[customCatIndex].names = customNames;
  try {
    // 前からの記憶場所には、今のカテゴリの色を入れておく（AI連携など、今のカテゴリだけを見るところ向け）
    localStorage.setItem(CUSTOM_COLORS_KEY, JSON.stringify(customColors));
    localStorage.setItem(CUSTOM_NAMES_KEY, JSON.stringify(customNames));
    localStorage.setItem(CUSTOM_CATS_KEY, JSON.stringify({ cats: customCats, index: customCatIndex }));
  } catch (err) { /* 記憶できなくても使うのに支障はない */ }
}
let customColors = loadCustomColors();
// カスタムカラーの枠ごとの名前（無ければ空）。色と同じ並び
const CUSTOM_NAMES_KEY = 'pixelart-custom-color-names';
function loadCustomNames() {
  const names = Array(CUSTOM_PALETTE_SIZE).fill('');
  try {
    const saved = JSON.parse(localStorage.getItem(CUSTOM_NAMES_KEY));
    if (Array.isArray(saved)) saved.slice(0, CUSTOM_PALETTE_SIZE).forEach((n, i) => { if (typeof n === 'string') names[i] = n.slice(0, 24); });
  } catch (err) { /* 読めなければ名前なし */ }
  return names;
}
let customNames = loadCustomNames();

// ── カスタムカラーのカテゴリ ──
// 色をカテゴリ（肌・髪など）ごとに分けておける。カテゴリごとに48色の枠を持ち、
// customColors・customNames は今のカテゴリ（最後に押した色・見出しのカテゴリ）の枠をそのまま指す（ほかの所はカテゴリを気にしなくてよい）
const CUSTOM_CATS_KEY = 'pixelart-custom-color-cats';
const CUSTOM_CAT_MAX = 30;
const CUSTOM_CAT_NAME_MAX = 16;
const emptyCustomCat = name => ({
  name,
  colors: Array(CUSTOM_PALETTE_SIZE).fill(null),
  names: Array(CUSTOM_PALETTE_SIZE).fill(''),
  hidden: false, // 見出しを押して色を隠しているか
});
// カテゴリが無かったころの色は「カテゴリ1」に入れる
let customCats = [{ name: 'カテゴリ1', colors: customColors, names: customNames, hidden: false }];
let customCatIndex = 0;
try {
  const saved = JSON.parse(localStorage.getItem(CUSTOM_CATS_KEY));
  if (saved && Array.isArray(saved.cats) && saved.cats.length) {
    customCats = saved.cats.slice(0, CUSTOM_CAT_MAX).map((c, k) => {
      const cat = emptyCustomCat(typeof c.name === 'string' && c.name.trim() ? c.name.trim().slice(0, CUSTOM_CAT_NAME_MAX) : `カテゴリ${k + 1}`);
      cat.hidden = c.hidden === true;
      (Array.isArray(c.colors) ? c.colors : []).slice(0, CUSTOM_PALETTE_SIZE).forEach((hex, i) => {
        if (typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex)) {
          cat.colors[i] = hex.toLowerCase();
          cat.names[i] = Array.isArray(c.names) && typeof c.names[i] === 'string' ? c.names[i].slice(0, 24) : '';
        }
      });
      return cat;
    });
    customCatIndex = Math.max(0, Math.min(customCats.length - 1, Number(saved.index) || 0));
    customColors = customCats[customCatIndex].colors;
    customNames = customCats[customCatIndex].names;
  }
} catch (err) { /* 読めなければ、前からの色だけの1カテゴリにする */ }

let deleteMode = false;
let pendingSlotIndex = -1;
// 色選択モーダル・全削除確認モーダルは「カスタムカラー」と
// 「画像から変換に使う色」で共用するため、対象を覚えておく。
let pendingSlotTarget = 'custom'; // 'custom' | 'convert' | 'current'（今の色を直接変える）
let deleteAllTarget = 'custom';   // 'custom' | 'convert' | 'import'（パレット読み込みの上書き確認）

// カスタムカラーは、カテゴリごとに見出し（押すと表示／非表示）と色の枠を縦に並べる。
// 枠は「最後の色の次の空き」がある段まで出し、使っていない段は出さない（色を足すと段が増える）。
// 押した色・枠のカテゴリが「今のカテゴリ」になる（全削除・書出・読込はこのカテゴリが対象）
const customCatsBar = document.getElementById('custom-cats');
let renamingCustomCat = -1; // 名前を変えている途中のカテゴリ
function buildCustomPalette() {
  saveCustomColors();
  // 中身を作り直すとスクロールが上へずれるので、今の位置を覚えておいて最後に戻す
  // （欄の中だけでなく、パネルや切り出した窓がスクロールしているときも）
  const scrolled = [];
  for (let el = customCatsBar; el; el = el.parentElement) if (el.scrollTop) scrolled.push([el, el.scrollTop]);
  customCatsBar.innerHTML = '';
  customCats.forEach((cat, k) => customCatsBar.appendChild(buildCustomCatBlock(cat, k)));
  if (customCats.length < CUSTOM_CAT_MAX) {
    const add = document.createElement('button');
    add.className = 'custom-cat-add';
    add.textContent = '＋ カテゴリを追加';
    add.title = 'カテゴリを追加（肌・髪など、色を分けてまとめておけます）';
    add.addEventListener('click', addCustomCat);
    customCatsBar.appendChild(add);
  }
  trimCustomGrids();
  btnPaletteExport.disabled = !customCats.some(c => c.colors.some(Boolean));
  markSelectedSwatches();
  scrolled.forEach(([el, top]) => { el.scrollTop = top; });
}
function buildCustomCatBlock(cat, k) {
  const block = document.createElement('div');
  block.className = 'custom-cat-block' + (k === customCatIndex ? ' active' : '') + (cat.hidden ? ' closed' : '');
  block.dataset.cat = k;
  const head = document.createElement('div');
  head.className = 'custom-cat-head';
  block.appendChild(head);
  if (k === renamingCustomCat) {
    const input = document.createElement('input');
    input.className = 'custom-cat-input';
    input.value = cat.name;
    input.maxLength = CUSTOM_CAT_NAME_MAX;
    input.setAttribute('aria-label', 'カテゴリの名前');
    let done = false;
    const finish = (keep, later) => {
      if (done) return;
      done = true;
      const name = input.value.trim().slice(0, CUSTOM_CAT_NAME_MAX);
      if (keep && name) cat.name = name;
      renamingCustomCat = -1;
      saveCustomColors();
      // ほかの所を押して終えたときは、押した所のクリックが届いてから作り直す
      if (later) setTimeout(buildCustomPalette, 250); else buildCustomPalette();
    };
    input.addEventListener('keydown', e => {
      e.stopPropagation(); // 入力中はショートカットとして使わない
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true, true));
    head.appendChild(input);
    requestAnimationFrame(() => { input.focus(); input.select(); });
  } else {
    const name = document.createElement('div');
    name.className = 'custom-cat-name';
    name.setAttribute('role', 'button');
    name.textContent = cat.name;
    name.title = customCatTitle(cat);
    name.addEventListener('click', () => toggleCustomCat(k));
    name.addEventListener('dblclick', () => renameCustomCat(k));
    head.appendChild(name);
    const count = document.createElement('span');
    count.className = 'custom-cat-count';
    count.textContent = `${cat.colors.filter(Boolean).length}色`;
    head.appendChild(count);
    const tool = (text, title, onClick, cls = '') => {
      const b = document.createElement('button');
      b.className = 'custom-cat-tool ' + cls;
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', onClick);
      head.appendChild(b);
    };
    tool('✎', 'このカテゴリの名前を変える', () => renameCustomCat(k));
    if (customCats.length > 1) tool('🗑', 'このカテゴリを削除', () => deleteCustomCat(k), 'danger');
  }
  const grid = document.createElement('div');
  grid.className = 'palette-grid custom-cat-grid';
  cat.colors.forEach((color, i) => {
    const s = document.createElement('div');
    s.dataset.index = i;
    if (color) {
      s.className = 'swatch' + (deleteMode ? ' delete-target' : '');
      s.style.background = color;
      const nm = cat.names[i];
      s.title = `${nm ? `${nm}（${color}）` : color}　選んでいるときにもう一度押すと、色と名前を変えられます。ドラッグで並べ替え`;
      if (!deleteMode) s.addEventListener('pointerdown', e => { activateCustomCat(k); startCustomDrag(e, i); });
      s.addEventListener('click', () => {
        if (customDragJustEnded) return; // ドラッグで並べ替えたときは、選んだことにしない
        activateCustomCat(k);
        if (deleteMode) {
          customColors[i] = null;
          customNames[i] = '';
          if (selectedCustomIndex === i) selectedCustomIndex = -1;
          buildCustomPalette();
        } else if (selectedCustomIndex === i && currentColor === color) {
          openColorPicker('custom', i, color); // 選んでいる枠をもう一度押した → この枠の色を変える
        } else {
          setColor(color);
          selectedCustomIndex = i;
        }
      });
    } else {
      s.className = 'swatch-empty';
      s.textContent = '＋';
      if (deleteMode) {
        s.style.opacity = '0.3';
        s.style.pointerEvents = 'none';
      }
      s.addEventListener('click', () => {
        if (customDragJustEnded) return;
        activateCustomCat(k);
        openColorPicker('custom', i, currentColor);
      });
    }
    grid.appendChild(s);
  });
  block.appendChild(grid);
  return block;
}
// 列の数（パネル・小窓・タブレットで変わる）。隠れているときは CSS の repeat(…) の数を使う
function customGridCols(grid) {
  const v = getComputedStyle(grid).gridTemplateColumns || '';
  const m = /repeat\(\s*(\d+)/.exec(v);
  const n = m ? Number(m[1]) : v.split(' ').filter(Boolean).length;
  return n > 0 ? n : 12;
}
// 使っていない段の枠を隠す（最後の色の次の空きがある段まで出す）
function trimCustomGrids() {
  customCatsBar.querySelectorAll('.custom-cat-block').forEach(block => {
    const cat = customCats[Number(block.dataset.cat)];
    const grid = block.querySelector('.custom-cat-grid');
    if (!cat || !grid) return;
    const cols = customGridCols(grid);
    let last = -1;
    cat.colors.forEach((c, i) => { if (c) last = i; });
    const count = Math.min(CUSTOM_PALETTE_SIZE, Math.max(1, Math.ceil((last + 2) / cols)) * cols);
    [...grid.children].forEach((s, i) => s.classList.toggle('slot-extra', i >= count));
  });
}
// パネルの幅（列の数）が変わったら、出す段を数え直す
if (window.ResizeObserver) new ResizeObserver(() => trimCustomGrids()).observe(customCatsBar);

// 選んでいる色の枠に印を付け直す（道具は変えない）
function markSelectedSwatches() {
  document.querySelectorAll('.swatch').forEach(s => {
    s.classList.toggle('selected', s.style.background === hexToRgb(currentColor) || s.style.background === currentColor);
  });
}
function customCatTitle(cat) {
  return `${cat.name}（${cat.colors.filter(Boolean).length}色）　押して表示／非表示、ダブルクリックで名前を変えられます。色をここへドラッグすると、このカテゴリへ移せます`;
}
// カテゴリ k を「今のカテゴリ」にする（作り直さず、印だけ付け替える）
function activateCustomCat(k) {
  if (k === customCatIndex || !customCats[k]) return;
  saveCustomColors();
  customCatIndex = k;
  customColors = customCats[k].colors;
  customNames = customCats[k].names;
  selectedCustomIndex = -1;
  showPaletteHint('');
  customCatsBar.querySelectorAll('.custom-cat-block').forEach(b => b.classList.toggle('active', Number(b.dataset.cat) === k));
  btnPaletteExport.disabled = !customCats.some(c => c.colors.some(Boolean));
  saveCustomColors();
}
// 見出しを押す → そのカテゴリの色を表示／非表示（作り直さないので、ダブルクリックもそのまま届く）
function toggleCustomCat(k) {
  const cat = customCats[k];
  if (!cat) return;
  activateCustomCat(k);
  cat.hidden = !cat.hidden;
  const block = customCatsBar.querySelector(`.custom-cat-block[data-cat="${k}"]`);
  if (block) block.classList.toggle('closed', cat.hidden);
  saveCustomColors();
}
function renameCustomCat(k) {
  activateCustomCat(k);
  renamingCustomCat = k;
  buildCustomPalette();
}
function addCustomCat() {
  if (customCats.length >= CUSTOM_CAT_MAX) return;
  let n = customCats.length + 1;
  while (customCats.some(c => c.name === `カテゴリ${n}`)) n++;
  customCats.push(emptyCustomCat(`カテゴリ${n}`));
  activateCustomCat(customCats.length - 1);
  renameCustomCat(customCatIndex); // 足したらすぐ名前を付けられるようにする
}
function deleteCustomCat(k) {
  if (customCats.length < 2) return;
  activateCustomCat(k);
  const cat = customCats[customCatIndex];
  const n = cat.colors.filter(Boolean).length;
  if (!n) { removeCustomCat(); return; } // 空のカテゴリは確かめずに消す
  deleteAllTarget = 'category';
  confirmModal.querySelector('p').textContent = `カテゴリ「${cat.name}」と、その中の${n}色を削除しますか？`;
  confirmModal.style.display = 'flex';
}
function removeCustomCat() {
  customCats.splice(customCatIndex, 1);
  customCatIndex = Math.min(customCatIndex, customCats.length - 1);
  customColors = customCats[customCatIndex].colors;
  customNames = customCats[customCatIndex].names;
  selectedCustomIndex = -1;
  buildCustomPalette();
}
// 色を別のカテゴリへ移す（ドラッグしてカテゴリの見出しの上で離したとき）。移せたら true
function moveCustomColorToCat(from, catIdx) {
  const dest = customCats[catIdx];
  const slot = dest ? dest.colors.indexOf(null) : -1;
  if (slot < 0) { showPaletteHint(dest ? `「${dest.name}」はいっぱいです（${CUSTOM_PALETTE_SIZE}色まで）` : ''); return false; }
  dest.colors[slot] = customColors[from];
  dest.names[slot] = customNames[from];
  customColors[from] = null;
  customNames[from] = '';
  if (selectedCustomIndex === from) selectedCustomIndex = -1;
  showPaletteHint(`「${dest.name}」へ移しました`);
  return true;
}
// その場所にあるカテゴリの見出しの番号（無ければ null）
function customCatAt(x, y) {
  const el = document.elementFromPoint(x, y);
  const head = el && el.closest('.custom-cat-head');
  const block = head && head.closest('.custom-cat-block');
  return block ? Number(block.dataset.cat) : null;
}

// ── カスタムカラーをドラッグで並べ替える ──
// 色の枠を押したまま動かすと、別の枠の所で離したときにその枠と入れ替わる（空の枠ならそこへ移る）。
// ほかのカテゴリの枠へも移せる。見出しの上で離すと、そのカテゴリの空いている枠へ移る。
// 名前も一緒に動く。少しだけ動いたときは、ふつうに押したこととして色を選ぶ
let customDrag = null;          // { from, id, x, y, ghost, over }
let customDragJustEnded = false; // ドラッグの直後に来るクリックを無視する
function startCustomDrag(e, from) {
  if (e.button !== 0 || deleteMode) return;
  customDrag = { from, id: e.pointerId, x: e.clientX, y: e.clientY, ghost: null, over: null };
  document.addEventListener('pointermove', moveCustomDrag);
  document.addEventListener('pointerup', endCustomDrag);
  document.addEventListener('pointercancel', endCustomDrag);
}
// その場所にある色の枠（{ cat, i }。無ければ null）
function customSlotAt(x, y) {
  const el = document.elementFromPoint(x, y);
  const slot = el && el.closest('.custom-cat-grid > [data-index]');
  const block = slot && slot.closest('.custom-cat-block');
  return block ? { cat: Number(block.dataset.cat), i: Number(slot.dataset.index) } : null;
}
function customSlotEl(slot) {
  return slot && customCatsBar.querySelector(`.custom-cat-block[data-cat="${slot.cat}"] .custom-cat-grid > [data-index="${slot.i}"]`);
}
function moveCustomDrag(e) {
  const d = customDrag;
  if (!d || e.pointerId !== d.id) return;
  if (!d.ghost) {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return; // まだ「押しただけ」
    d.ghost = document.createElement('div');
    d.ghost.className = 'custom-drag-ghost';
    d.ghost.style.background = customColors[d.from];
    document.body.appendChild(d.ghost);
    const src = customSlotEl({ cat: customCatIndex, i: d.from });
    if (src) src.classList.add('drag-source');
  }
  e.preventDefault();
  d.ghost.style.transform = `translate(${e.clientX - 12}px, ${e.clientY - 12}px)`;
  const over = customSlotAt(e.clientX, e.clientY);
  const key = over ? `${over.cat}:${over.i}` : null;
  if (key !== d.over) {
    const old = d.over && customSlotEl({ cat: Number(d.over.split(':')[0]), i: Number(d.over.split(':')[1]) });
    if (old) old.classList.remove('drag-over');
    d.over = key;
    if (over && !(over.cat === customCatIndex && over.i === d.from)) {
      const el = customSlotEl(over);
      if (el) el.classList.add('drag-over');
    }
  }
  // ほかのカテゴリの見出しの上に来たら、そのカテゴリへ移せることを示す
  const cat = customCatAt(e.clientX, e.clientY);
  customCatsBar.querySelectorAll('.custom-cat-block').forEach(b => {
    b.querySelector('.custom-cat-head').classList.toggle('drag-over', cat !== null && cat !== customCatIndex && Number(b.dataset.cat) === cat);
  });
}
function endCustomDrag(e) {
  const d = customDrag;
  if (!d || e.pointerId !== d.id) return;
  document.removeEventListener('pointermove', moveCustomDrag);
  document.removeEventListener('pointerup', endCustomDrag);
  document.removeEventListener('pointercancel', endCustomDrag);
  customDrag = null;
  if (!d.ghost) return; // 動かさずに離した → ふつうのクリック
  d.ghost.remove();
  customDragJustEnded = true;
  setTimeout(() => { customDragJustEnded = false; }, 0);
  const to = e.type === 'pointerup' ? customSlotAt(e.clientX, e.clientY) : null;
  const toCat = e.type === 'pointerup' ? customCatAt(e.clientX, e.clientY) : null;
  if (toCat !== null && toCat !== customCatIndex) {
    moveCustomColorToCat(d.from, toCat);
  } else if (to && !(to.cat === customCatIndex && to.i === d.from)) {
    const src = customCats[customCatIndex];
    const dst = customCats[to.cat];
    [src.colors[d.from], dst.colors[to.i]] = [dst.colors[to.i], src.colors[d.from]];
    [src.names[d.from], dst.names[to.i]] = [dst.names[to.i], src.names[d.from]];
    if (to.cat === customCatIndex) {
      // 選んでいた枠も一緒に動かす
      if (selectedCustomIndex === d.from) selectedCustomIndex = to.i;
      else if (selectedCustomIndex === to.i) selectedCustomIndex = d.from;
    } else {
      if (selectedCustomIndex === d.from) selectedCustomIndex = -1;
      if (dst.hidden) { dst.hidden = false; } // 隠しているカテゴリへ入れたときは見えるようにする
      showPaletteHint(`「${dst.name}」へ移しました`);
    }
  }
  buildCustomPalette();
}

// ── 色選択モーダル（輪っか状のカラーピッカー） ──
// 外側の輪で色相、内側の四角で鮮やかさと明るさを選ぶ（colorwheel.js）。
// カスタムカラーの「＋」、画像変換に使う色の「＋」、色履歴の立方体（今の色の面）から開く。
const colorPickModal = document.getElementById('color-pick-modal');
// パネルを閉じている間（スマホ・タブレットでは画面外へずらしている）でも開けるよう、パネルの外に出しておく
document.body.appendChild(colorPickModal);
const colorOldEl = document.getElementById('color-old');
const colorNewEl = document.getElementById('color-new');
const colorHexInput = document.getElementById('color-hex');
const btnColorEyedropper = document.getElementById('btn-color-eyedropper');

// fromRgb: R・G・B の数字を打っている途中（その欄は書き換えない）、fromLight: 明るさを動かしているとき
function showPickedColor(hex, fromHexInput, fromRgb, fromLight) {
  customColorPicker.value = hex;
  colorNewEl.style.background = hex;
  if (!fromHexInput) colorHexInput.value = hex;
  updateRgbRows(hex, fromRgb);
  updateLightRow(hex, fromLight);
}

// R・G・B の数字の欄とスライダー。輪っか・コード・スライダーのどれを動かしても、ほかも同じ色に合わせる。
// スライダーの帯には「今の色から、その値だけを 0〜255 に変えたときの色」を出す
// いちばん上には、色合いを保ったまま黒〜白の間で動かす「明るさ」（0〜100）を置く
const colorRgbEl = document.getElementById('color-rgb');
function makePickRow(key, max, label) {
  const row = document.createElement('div');
  row.className = 'color-rgb-row';
  row.innerHTML = `<label class="color-rgb-key">${key}</label>`
    + `<input type="number" class="color-rgb-num" min="0" max="${max}" step="1" inputmode="numeric" aria-label="${label}（0〜${max}）">`
    + `<input type="range" class="color-rgb-slider" min="0" max="${max}" step="1" aria-label="${label}のスライダー">`;
  colorRgbEl.appendChild(row);
  const num = row.querySelector('.color-rgb-num'), slider = row.querySelector('.color-rgb-slider');
  row.querySelector('label').addEventListener('click', () => num.focus());
  return { num, slider };
}
const lightRow = makePickRow('明るさ', 100, '明るさ');
// 明るさを動かす元の色。動かしている間は変えないので、黒や白まで動かしても、戻せば元の色合いに戻る
let lightAnchor = null; // { hex, L, C, h }
// 明るさ v（0〜100）にしたときの色。人の目に見える明るさ（shadeColors と同じ OKLCH）で動かす
function colorAtLight(v) {
  const a = lightAnchor;
  if (v === 0) return '#000000';
  if (v === 100) return '#ffffff';
  return v === Math.round(a.L * 100) ? a.hex : oklchToHex(v / 100, a.C, a.h);
}
function updateLightRow(hex, fromLight) {
  const { num, slider } = lightRow;
  if (!fromLight) {
    lightAnchor = { hex, ...hexToOklch(hex) };
    const stops = Array.from({ length: 21 }, (_, i) => colorAtLight(i * 5));
    slider.style.background = `linear-gradient(to right, ${stops.join(', ')})`;
    num.value = slider.value = Math.round(lightAnchor.L * 100);
  }
}
// typing: 数字の欄に打っている途中（その欄は書き換えない）
function applyLight(value, typing) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const hex = colorAtLight(v);
  if (!typing) lightRow.num.value = v;
  lightRow.slider.value = v;
  colorWheel.setHex(hex);
  showPickedColor(hex, false, false, true);
}
lightRow.slider.addEventListener('input', () => applyLight(+lightRow.slider.value));
lightRow.num.addEventListener('input', () => {
  const v = parseInt(lightRow.num.value, 10);
  if (v >= 0 && v <= 100) applyLight(v, true);
});
lightRow.num.addEventListener('change', () => {
  const v = parseInt(lightRow.num.value, 10);
  if (!Number.isNaN(v)) applyLight(v);
  lightRow.num.value = lightRow.slider.value;
});

const RGB_CHANNELS = [['R', '赤'], ['G', '緑'], ['B', '青']];
const rgbRows = RGB_CHANNELS.map(([key, name], ch) => ({ ch, ...makePickRow(key, 255, name) }));
const hexToRgbArr = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const rgbArrToHex = rgb => '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('');
function updateRgbRows(hex, fromRgb) {
  const rgb = hexToRgbArr(hex);
  for (const { ch, num, slider } of rgbRows) {
    // 打っている途中の欄は書き換えない（「12」を打とうとして「1」で直されないように）
    if (!(fromRgb && document.activeElement === num)) num.value = rgb[ch];
    slider.value = rgb[ch];
    const lo = rgb.slice(), hi = rgb.slice();
    lo[ch] = 0; hi[ch] = 255;
    slider.style.background = `linear-gradient(to right, ${rgbArrToHex(lo)}, ${rgbArrToHex(hi)})`;
  }
}
function applyRgbChannel(ch, value, typing = false) {
  const rgb = hexToRgbArr(customColorPicker.value);
  rgb[ch] = Math.max(0, Math.min(255, Math.round(value)));
  const hex = rgbArrToHex(rgb);
  colorWheel.setHex(hex);
  showPickedColor(hex, false, typing);
}
for (const { ch, num, slider } of rgbRows) {
  slider.addEventListener('input', () => applyRgbChannel(ch, +slider.value));
  // 数字は 0〜255 の正しい数になった時点で反映し、欄を離れたときに範囲に収める
  num.addEventListener('input', () => {
    const v = parseInt(num.value, 10);
    if (v >= 0 && v <= 255) applyRgbChannel(ch, v, true);
  });
  num.addEventListener('change', () => {
    const v = parseInt(num.value, 10);
    applyRgbChannel(ch, Number.isNaN(v) ? hexToRgbArr(customColorPicker.value)[ch] : v);
    num.value = hexToRgbArr(customColorPicker.value)[ch];
  });
}
for (const { num } of [lightRow, ...rgbRows]) {
  num.addEventListener('keydown', e => {
    if (e.key === 'Enter') { num.blur(); document.getElementById('btn-color-ok').click(); }
    if (e.key === 'Escape') closeColorPicker();
  });
}
const colorWheel = new ColorWheel(document.getElementById('color-wheel'), {
  size: 220,
  onChange: hex => showPickedColor(hex, false),
});

const colorNameRow = document.getElementById('color-name-row');
const colorNameInput = document.getElementById('color-name');
function openColorPicker(target, index, initialHex) {
  pendingSlotTarget = target;
  pendingSlotIndex = index;
  // カスタムカラーの枠なら、名前も付けられる
  const naming = target === 'custom' && index >= 0;
  colorNameRow.style.display = naming ? '' : 'none';
  colorNameInput.value = naming ? (customNames[index] || '') : '';
  colorWheel.setHex(initialHex);
  colorOldEl.style.background = initialHex;
  showPickedColor(colorWheel.getHex(), false);
  colorPickModal.style.display = 'flex';
}

function closeColorPicker() {
  pendingSlotIndex = -1;
  colorPickModal.style.display = 'none';
}

// コードを直接打ち込んだときは、正しい形（#なしでも可）になった時点でピッカーにも反映する
colorHexInput.addEventListener('input', () => {
  let v = colorHexInput.value.trim();
  if (!v.startsWith('#')) v = '#' + v;
  if (/^#[0-9a-f]{6}$/i.test(v)) {
    colorWheel.setHex(v.toLowerCase());
    showPickedColor(v.toLowerCase(), true);
  }
});
colorHexInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('btn-color-ok').click();
  if (e.key === 'Escape') closeColorPicker();
});

// 💉：色を拾ってピッカーに入れる。
// パソコンのChrome・Edgeなどは、ブラウザの機能で画面のどこからでも拾える。
// それ以外（スマホ・iPad・Safari・Firefoxなど）は、このサイトの中から拾う（下の「サイト内のスポイト」）。
btnColorEyedropper.style.display = '';
if (window.EyeDropper) {
  btnColorEyedropper.addEventListener('click', async () => {
    try {
      const { sRGBHex } = await new EyeDropper().open();
      colorWheel.setHex(sRGBHex.toLowerCase());
      showPickedColor(sRGBHex.toLowerCase(), false);
    } catch (err) { /* Escキーなどで取り消した */ }
  });
} else {
  btnColorEyedropper.title = 'キャンバス・参考画像・パレットから色を拾う';
  btnColorEyedropper.addEventListener('click', startPagePick);
}

// ── サイト内のスポイト ──
// 色選択の画面をいったん隠し、タップ（クリック）した所の色をピッカーに入れて戻る。
// 拾えるのはキャンバス・参考画像・パレットの色・色の履歴の丸。
// 指で押したまま動かすと拡大鏡が付いてきて、離した所の色を取る。
const pagePickBar = document.createElement('div');
pagePickBar.className = 'page-pick-bar';
pagePickBar.innerHTML = '<span>色を取りたい所をタップしてください</span><button>やめる</button>';
pagePickBar.style.display = 'none';
document.body.appendChild(pagePickBar);
pagePickBar.querySelector('button').addEventListener('click', () => endPagePick(null));
let pagePicking = false;
let pagePickPressed = false;
let pagePickPointerId = null; // 押している指・Pencil・マウス

function cssColorToHex(css) {
  const m = css.match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)(?:\s*[,/]\s*([\d.]+%?))?/);
  if (!m) return null;
  if (m[4] !== undefined && parseFloat(m[4]) === 0) return null; // 透明
  return '#' + [m[1], m[2], m[3]].map(v => (+v).toString(16).padStart(2, '0')).join('');
}

// 画面上の点にある部品。スマホでパネルを開いているときの暗い幕は無視して、その下を見る
function pageElementAt(x, y) {
  return document.elementsFromPoint(x, y).find(e => !e.closest('.dock-backdrop, .page-pick-bar, .pick-loupe'));
}

// 画面上の点の色。'#rrggbb'、透明な所ならnull、拾えない所ならundefined。
function pageColorAt(x, y) {
  const el = pageElementAt(x, y);
  if (!el) return undefined;
  if (el === cOv) {
    const { col, row } = getCell({ clientX: x, clientY: y });
    if (col < 0 || row < 0 || col >= cols || row >= rows) return undefined;
    return compositeAt(row, col);
  }
  if (refSampleCtx && refBody.contains(el)) return refColorAt(x, y) || undefined;
  const sw = el.closest('.swatch, .color-dot, .cube-face');
  if (sw) return cssColorToHex(getComputedStyle(sw).backgroundColor) || undefined;
  return undefined;
}

// キャンバスの上では、スポイトツールと同じくマスのガイドの枠も出す
function showPagePickLoupe(x, y, pointerType) {
  const onCanvas = pageElementAt(x, y) === cOv;
  if (onCanvas) {
    const { col, row } = getCell({ clientX: x, clientY: y });
    showTouchGuide(col, row);
  } else {
    clearPagePickGuide();
  }
  // キャンバスの上ではちょうど1マスずつ、それ以外は4pxずつずらした所を並べる
  const step = onCanvas ? cellPx() * zoom : 4;
  showPickLoupe(x, y, (dx, dy) => pageColorAt(x + dx * step, y + dy * step),
    pointerType === 'mouse' ? LOUPE_GAP : LOUPE_GAP_TOUCH); // 指のときは隠れないよう離して出す
}

function clearPagePickGuide() {
  redrawOverlay();
  statPos.textContent = '—';
}

// 押している途中をやめる（色の無い所で離した・ピンチを始めたなど）。次のタップは待つ
function cancelPagePickPress() {
  pagePickPressed = false;
  pagePickPointerId = null;
  hidePickLoupe();
  clearPagePickGuide();
}

function startPagePick() {
  pagePicking = true;
  cancelPagePickPress();
  colorPickModal.style.display = 'none';
  pagePickBar.style.display = 'flex';
  document.body.classList.add('page-picking');
}

function endPagePick(hex) {
  pagePicking = false;
  cancelPagePickPress();
  pagePickBar.style.display = 'none';
  document.body.classList.remove('page-picking');
  colorPickModal.style.display = 'flex';
  if (hex) {
    colorWheel.setHex(hex);
    showPickedColor(hex, false);
  }
}

// 拾っている間は、ほかの操作（描く・パネルを閉じるなど）に届かないよう、ページ全体で先に受け取って止める。
// ただし2本指の操作（キャンバスの拡大縮小・移動）は、スポイトツールのときと同じく通す。
const isPagePickBarEvent = e => pagePickBar.contains(e.target);
function blockForPagePick(e) {
  if (!pagePicking || isPagePickBarEvent(e)) return;
  if (e.type.startsWith('touch') && (isPinching || e.touches.length >= 2)) {
    if (pagePickPressed) cancelPagePickPress(); // 1本目で押していた分は取らずにやめる
    return;
  }
  e.preventDefault();
  e.stopPropagation();
}
['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mouseup', 'mousemove', 'click', 'dblclick', 'contextmenu'].forEach(type => {
  window.addEventListener(type, blockForPagePick, { capture: true, passive: false });
});
window.addEventListener('pointerdown', e => {
  if (!pagePicking || isPagePickBarEvent(e)) return;
  blockForPagePick(e);
  if (pagePickPressed) { cancelPagePickPress(); return; } // 2本目の指が触れたらピンチ
  pagePickPressed = true;
  pagePickPointerId = e.pointerId;
  showPagePickLoupe(e.clientX, e.clientY, e.pointerType);
}, { capture: true });
window.addEventListener('pointermove', e => {
  if (!pagePicking) return;
  blockForPagePick(e);
  const pressing = pagePickPressed && e.pointerId === pagePickPointerId;
  if (pressing || (!pagePickPressed && e.pointerType === 'mouse')) showPagePickLoupe(e.clientX, e.clientY, e.pointerType);
}, { capture: true });
window.addEventListener('pointerup', e => {
  if (!pagePicking || !pagePickPressed || e.pointerId !== pagePickPointerId) return;
  blockForPagePick(e);
  const hex = pageColorAt(e.clientX, e.clientY);
  cancelPagePickPress();
  // この後に続くマウスのclickまで止めてから戻す（先に戻すと、clickが下のパレットなどに届いてしまう）
  if (hex) setTimeout(() => endPagePick(hex), 0);
  // 色の無い所で離したら、そのまま次のタップを待つ
}, { capture: true });
window.addEventListener('pointercancel', e => {
  if (pagePicking && e.pointerId === pagePickPointerId) cancelPagePickPress();
}, { capture: true });
window.addEventListener('keydown', e => {
  if (pagePicking && e.key === 'Escape') { e.stopPropagation(); endPagePick(null); }
}, { capture: true });

document.getElementById('btn-color-ok').addEventListener('click', () => {
  const hex = customColorPicker.value;
  if (pendingSlotTarget === 'current') {
    setColor(hex);
  } else if (pendingSlotIndex >= 0) {
    if (pendingSlotTarget === 'convert') {
      convertPaletteColors[pendingSlotIndex] = hex;
      buildConvertPalette();
    } else {
      customColors[pendingSlotIndex] = hex;
      customNames[pendingSlotIndex] = colorNameInput.value.trim().slice(0, 24);
      setColor(hex);
      selectedCustomIndex = pendingSlotIndex; // 色を変えた（足した）枠を選んでいる状態にする
      buildCustomPalette();
    }
  }
  closeColorPicker();
});

document.getElementById('btn-color-cancel').addEventListener('click', closeColorPicker);

btnDeleteMode.addEventListener('click', () => {
  deleteMode = !deleteMode;
  btnDeleteMode.classList.toggle('active', deleteMode);
  buildCustomPalette();
});

btnDeleteAll.addEventListener('click', () => {
  deleteAllTarget = 'custom';
  confirmModal.querySelector('p').textContent = customCats.length > 1
    ? `カテゴリ「${customCats[customCatIndex].name}」の色をすべて削除しますか？`
    : 'カスタムカラーをすべて削除しますか？';
  confirmModal.style.display = 'flex';
});

document.getElementById('btn-confirm-ok').addEventListener('click', () => {
  if (deleteAllTarget === 'convert') {
    convertPaletteColors.fill(null);
    buildConvertPalette();
  } else if (deleteAllTarget === 'import') {
    applyImportedPalette();
  } else if (deleteAllTarget === 'category') {
    removeCustomCat();
  } else {
    customColors.fill(null);
    customNames.fill('');
    buildCustomPalette();
  }
  confirmModal.style.display = 'none';
});

document.getElementById('btn-confirm-no').addEventListener('click', () => {
  pendingImport = null;
  confirmModal.style.display = 'none';
});

// ── パレットの書き出し・読み込み ──────────────────────
// カスタムカラーをファイルとして書き出し、他のソフトやLospecのパレットを読み込む。
// 書き出し: .hex（1行に1色、Lospec形式）／.gpl（GIMP形式。Asepriteなどでも使える）
// 読み込み: 上記に加えて .pal（JASC-PAL）・.txt（Paint.NET）・パレット画像（.pngなど）
const btnPaletteExport = document.getElementById('btn-palette-export');
const btnPaletteImport = document.getElementById('btn-palette-import');
const paletteFileInput = document.getElementById('palette-file-input');
const customPaletteHint = document.getElementById('custom-palette-hint');
const paletteExportModal = document.getElementById('palette-export-modal');
let pendingImport = null; // 上書き確認中の読み込み結果 {colors, total, name}

function showPaletteHint(text) {
  customPaletteHint.textContent = text;
  customPaletteHint.style.display = text ? '' : 'none';
}

function downloadText(filename, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// 書き出す範囲。カテゴリが2つ以上あるときは「全部のカテゴリ」か「今のカテゴリ」を選べる
// 全部のときの .gpl は、カテゴリの区切りを「# カテゴリ: 名前」のコメント行で書く
// （GIMP・Asepriteなどはコメントを読み飛ばすので1つのパレットになり、このアプリで読み込むとカテゴリも元に戻る）
const GPL_CAT_MARK = 'カテゴリ:';
let paletteExportAll = true;
const btnExportScopeAll = document.getElementById('btn-export-scope-all');
const btnExportScopeCurrent = document.getElementById('btn-export-scope-current');
const anyCustomColor = () => customCats.some(c => c.colors.some(Boolean));
function showPaletteExportScope() {
  const multi = customCats.length > 1;
  const curN = customColors.filter(Boolean).length;
  if (!curN) paletteExportAll = true; // 今のカテゴリが空なら全部
  document.getElementById('palette-export-scope').style.display = multi ? '' : 'none';
  const all = multi && paletteExportAll;
  btnExportScopeAll.classList.toggle('active', all);
  btnExportScopeCurrent.classList.toggle('active', multi && !paletteExportAll);
  btnExportScopeCurrent.disabled = !curN;
  const total = customCats.reduce((n, c) => n + c.colors.filter(Boolean).length, 0);
  document.getElementById('export-scope-all-info').textContent = `${customCats.length}つ・${total}色`;
  document.getElementById('export-scope-current-info').textContent = `${customCats[customCatIndex].name}・${curN}色`;
  const note = document.getElementById('palette-export-note');
  note.textContent = all ? '.gpl はカテゴリ分けも入ります（このアプリで読み込むと元に戻ります）。.hex は色だけを並べます。' : '';
  note.style.display = all ? '' : 'none';
}
btnExportScopeAll.addEventListener('click', () => { paletteExportAll = true; showPaletteExportScope(); });
btnExportScopeCurrent.addEventListener('click', () => { paletteExportAll = false; showPaletteExportScope(); });

const gplLine = (hex, name) => {
  const [r, g, b] = [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16));
  return `${String(r).padStart(3)} ${String(g).padStart(3)} ${String(b).padStart(3)}\t${(name || '').replace(/[\t\r\n]/g, ' ') || hex.slice(1)}`;
};
function exportPalette(format) {
  paletteExportModal.style.display = 'none';
  if (customCats.length > 1 && paletteExportAll) { exportAllCategories(format); return; }
  const colors = customColors.filter(Boolean);
  if (!colors.length) return;
  // カテゴリが2つ以上あるときは、ファイル名をカテゴリの名前にする（書き出すのは今のカテゴリの色）
  const catName = customCats.length > 1 ? customCats[customCatIndex].name.replace(/[\\/:*?"<>|\r\n\t]/g, '_') : '';
  const base = catName || 'palette';
  if (format === 'gpl') {
    // .gpl は色ごとに名前を書ける（名前が無い色は色のコード）
    const lines = customColors.map((hex, i) => {
      if (!hex) return null;
      const [r, g, b] = [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16));
      const name = (customNames[i] || '').replace(/[\t\r\n]/g, ' ') || hex.slice(1);
      return `${String(r).padStart(3)} ${String(g).padStart(3)} ${String(b).padStart(3)}\t${name}`;
    }).filter(Boolean);
    downloadText(`${base}.gpl`, ['GIMP Palette', `Name: ${catName || 'SuperDotEditor-KAI'}`, 'Columns: 8', '#', ...lines, ''].join('\n'));
  } else {
    downloadText(`${base}.hex`, colors.map(hex => hex.slice(1)).join('\n') + '\n');
  }
  showPaletteHint(`${colors.length}色を書き出しました`);
}
// 全部のカテゴリを1つのファイルに書き出す
function exportAllCategories(format) {
  const total = customCats.reduce((n, c) => n + c.colors.filter(Boolean).length, 0);
  if (!total) return;
  if (format === 'gpl') {
    const lines = [];
    customCats.forEach(cat => {
      lines.push(`# ${GPL_CAT_MARK} ${cat.name.replace(/[\r\n]/g, ' ')}`);
      cat.colors.forEach((hex, i) => { if (hex) lines.push(gplLine(hex, cat.names[i])); });
    });
    downloadText('カスタムカラー.gpl', ['GIMP Palette', 'Name: SuperDotEditor-KAI', 'Columns: 8', '#', ...lines, ''].join('\n'));
  } else {
    const colors = customCats.flatMap(c => c.colors.filter(Boolean));
    downloadText('カスタムカラー.hex', colors.map(hex => hex.slice(1)).join('\n') + '\n');
  }
  showPaletteHint(`${customCats.length}つのカテゴリ・${total}色を書き出しました`);
}

// テキスト形式のパレットから色を取り出す。形式ごとに分けず、1行ずつ
// 「16進6桁（#は任意）」「16進8桁（Paint.NETのAARRGGBB）」「R G B の3つの数」
// のどれかに当てはまる行を色として読む。見出し行（GIMP Palette・JASC-PAL・
// Name:・色数など）やコメント行（; や # で始まる行）はどれにも当てはまらないので自然に飛ばされる。
// cats を渡すと、このアプリで全部のカテゴリを書き出した .gpl の区切り（# カテゴリ: 名前）を
// { name, start }（start はそのカテゴリの最初の色の番号）として入れる
function parsePaletteText(text, names = [], cats = null) {
  const colors = [];
  const toHex = v => v.toString(16).padStart(2, '0');
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    let m;
    if (cats && (m = line.match(/^#\s*カテゴリ:\s*(.*)$/))) {
      cats.push({ name: m[1].trim().slice(0, CUSTOM_CAT_NAME_MAX), start: colors.length });
      continue;
    }
    if ((m = line.match(/^#?([0-9a-f]{6})$/i))) {
      colors.push('#' + m[1].toLowerCase());
    } else if ((m = line.match(/^([0-9a-f]{2})([0-9a-f]{6})$/i))) {
      colors.push('#' + m[2].toLowerCase());
    } else if ((m = line.match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+(.*))?$/))) {
      const rgb = [m[1], m[2], m[3]].map(Number);
      if (rgb.every(v => v <= 255)) {
        const hex = '#' + rgb.map(toHex).join('');
        colors.push(hex);
        // .gpl の名前（色のコードそのものや「Untitled」は名前として扱わない）
        const name = (m[4] || '').trim();
        names.push(name && !/^#?[0-9a-f]{6}$/i.test(name) && !/^untitled$/i.test(name) ? name.slice(0, 24) : '');
      }
    } else {
      continue;
    }
    if (names.length < colors.length) names.push('');
  }
  return colors;
}

// パレット画像（Lospecの .png など）から、左上から順に現れた色を取り出す。
// 拡大版（8倍・32倍）でも同じ色が続くだけなので、重複を除けば元の並びになる。
function parsePaletteImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas');
      cv.width = img.naturalWidth;
      cv.height = img.naturalHeight;
      const ctx = cv.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, cv.width, cv.height).data;
      const colors = [];
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue; // 透明な部分は色として扱わない
        colors.push('#' + [data[i], data[i + 1], data[i + 2]].map(v => v.toString(16).padStart(2, '0')).join(''));
      }
      URL.revokeObjectURL(url);
      resolve(colors);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('画像を読み込めませんでした')); };
    img.src = url;
  });
}

async function importPaletteFile(file) {
  if (!file) return;
  let colors;
  const names = []; // .gpl などで色に付いていた名前（colors と同じ並び）
  const marks = []; // カテゴリの区切り（全部のカテゴリを書き出した .gpl のとき）
  try {
    colors = file.type.startsWith('image/')
      ? await parsePaletteImage(file)
      : parsePaletteText(await file.text(), names, marks);
  } catch (err) {
    showPaletteHint('ファイルを読み込めませんでした');
    return;
  }
  if (marks.length) { importPaletteCategories(colors, names, marks); return; }
  // 同じ色は1つにまとめる（名前は最初に出てきたものを使う）
  const unique = [], uniqueNames = [];
  colors.forEach((c, i) => {
    if (unique.includes(c)) return;
    unique.push(c);
    uniqueNames.push(names[i] || '');
  });
  if (!unique.length) {
    showPaletteHint('このファイルからは色が見つかりませんでした');
    return;
  }
  pendingImport = { colors: unique.slice(0, CUSTOM_PALETTE_SIZE), names: uniqueNames.slice(0, CUSTOM_PALETTE_SIZE), total: unique.length };
  if (customColors.some(Boolean)) {
    // 今のカスタムカラーが消えてしまうので、先に確認する
    deleteAllTarget = 'import';
    confirmModal.querySelector('p').textContent = customCats.length > 1
      ? `カテゴリ「${customCats[customCatIndex].name}」の色を、読み込んだ${pendingImport.colors.length}色に置き換えますか？（別のカテゴリに入れるときは、先に＋でカテゴリを足してください）`
      : `今のカスタムカラーを、読み込んだ${pendingImport.colors.length}色に置き換えますか？（別に残したいときは、先に＋でカテゴリを足してください）`;
    confirmModal.style.display = 'flex';
  } else {
    applyImportedPalette();
  }
}

// カテゴリ分けの入った .gpl を読み込む → カスタムカラーを全部、読み込んだカテゴリに置き換える
function importPaletteCategories(colors, names, marks) {
  if (marks[0].start > 0) marks.unshift({ name: 'カテゴリ', start: 0 }); // 区切りより前の色
  let total = 0;
  const cats = marks.slice(0, CUSTOM_CAT_MAX).map((mk, k) => {
    const end = k + 1 < marks.length ? marks[k + 1].start : colors.length;
    const cat = emptyCustomCat(mk.name || `カテゴリ${k + 1}`);
    let n = 0;
    for (let i = mk.start; i < end && n < CUSTOM_PALETTE_SIZE; i++) {
      if (cat.colors.includes(colors[i])) continue; // カテゴリの中の同じ色は1つにまとめる
      cat.colors[n] = colors[i];
      cat.names[n] = names[i] || '';
      n++;
    }
    total += n;
    return cat;
  });
  pendingImport = { cats, total };
  if (anyCustomColor()) {
    deleteAllTarget = 'import';
    confirmModal.querySelector('p').textContent =
      `今のカスタムカラー（全部のカテゴリ）を、読み込んだ${cats.length}つのカテゴリ・${total}色に置き換えますか？`;
    confirmModal.style.display = 'flex';
  } else {
    applyImportedPalette();
  }
}

function applyImportedPalette() {
  if (!pendingImport) return;
  if (pendingImport.cats) {
    const { cats, total } = pendingImport;
    pendingImport = null;
    customCats = cats;
    customCatIndex = 0;
    customColors = cats[0].colors;
    customNames = cats[0].names;
    selectedCustomIndex = -1;
    deleteMode = false;
    btnDeleteMode.classList.remove('active');
    buildCustomPalette();
    customCatsBar.scrollTop = 0; // 全部入れ替わったので、先頭から見せる
    showPaletteHint(`${cats.length}つのカテゴリ・${total}色を読み込みました`);
    return;
  }
  const { colors, names, total } = pendingImport;
  pendingImport = null;
  customColors = Array.from({ length: CUSTOM_PALETTE_SIZE }, (_, i) => colors[i] || null);
  customNames = Array.from({ length: CUSTOM_PALETTE_SIZE }, (_, i) => (colors[i] && names && names[i]) || '');
  deleteMode = false;
  btnDeleteMode.classList.remove('active');
  buildCustomPalette();
  showPaletteHint(total > CUSTOM_PALETTE_SIZE
    ? `${total}色のうち、先頭の${CUSTOM_PALETTE_SIZE}色を読み込みました（枠が${CUSTOM_PALETTE_SIZE}色までのため）`
    : `${colors.length}色を読み込みました`);
}

btnPaletteExport.addEventListener('click', () => {
  if (!anyCustomColor()) return;
  showPaletteExportScope();
  paletteExportModal.style.display = 'flex';
});
document.getElementById('btn-export-hex').addEventListener('click', () => exportPalette('hex'));
document.getElementById('btn-export-gpl').addEventListener('click', () => exportPalette('gpl'));
document.getElementById('btn-export-cancel').addEventListener('click', () => {
  paletteExportModal.style.display = 'none';
});
btnPaletteImport.addEventListener('click', () => paletteFileInput.click());
paletteFileInput.addEventListener('change', e => {
  importPaletteFile(e.target.files[0]);
  paletteFileInput.value = ''; // 同じファイルをもう一度選んでも読み込めるようにする
});

// ── 画像から変換に使う色（専用パレット） ──────────────
// チェックを入れると、変換結果の各ピクセルをこのパレット内の
// もっとも近い色（RGB空間のユークリッド距離）に置き換える。
const CONVERT_PALETTE_SIZE = 24;
const convertPaletteGrid = document.getElementById('convert-palette');
const convertUsePaletteCheckbox = document.getElementById('convert-use-palette');
const convertCountGroup = document.getElementById('convert-count-group');
const convertPaletteGroup = document.getElementById('convert-palette-group');
const convertPaletteHint = document.getElementById('convert-palette-hint');
const btnCpDeleteMode = document.getElementById('btn-cp-delete-mode');
const btnCpDeleteAll = document.getElementById('btn-cp-delete-all');
let convertPaletteColors = Array(CONVERT_PALETTE_SIZE).fill(null);
let convertDeleteMode = false;

function buildConvertPalette() {
  convertPaletteGrid.innerHTML = '';
  convertPaletteColors.forEach((color, i) => {
    const s = document.createElement('div');
    if (color) {
      s.className = 'swatch' + (convertDeleteMode ? ' delete-target' : '');
      s.style.background = color;
      s.title = color;
      s.addEventListener('click', () => {
        if (convertDeleteMode) {
          convertPaletteColors[i] = null;
          buildConvertPalette();
        } else {
          setColor(color); // 描画色としても使えるようにしておく
        }
      });
    } else {
      s.className = 'swatch-empty';
      s.textContent = '＋';
      if (convertDeleteMode) {
        s.style.opacity = '0.3';
        s.style.pointerEvents = 'none';
      }
      s.addEventListener('click', () => openColorPicker('convert', i, currentColor));
    }
    convertPaletteGrid.appendChild(s);
  });
  const count = convertPaletteColors.filter(Boolean).length;
  convertPaletteHint.textContent = count
    ? `${count}色で変換します`
    : '＋から色を追加してください';
  updateConvertButtonState();
}

// 画像が未選択、またはパレット指定なのに色が空のときは変換できない
function updateConvertButtonState() {
  const paletteReady = !convertUsePaletteCheckbox.checked
    || convertPaletteColors.some(Boolean);
  document.getElementById('btn-convert').disabled = !(uploadedImage && paletteReady);
}

convertUsePaletteCheckbox.addEventListener('change', () => {
  const use = convertUsePaletteCheckbox.checked;
  convertCountGroup.style.display = use ? 'none' : '';
  convertPaletteGroup.style.display = use ? '' : 'none';
  updateConvertButtonState();
});

btnCpDeleteMode.addEventListener('click', () => {
  convertDeleteMode = !convertDeleteMode;
  btnCpDeleteMode.classList.toggle('active', convertDeleteMode);
  buildConvertPalette();
});

btnCpDeleteAll.addEventListener('click', () => {
  deleteAllTarget = 'convert';
  confirmModal.querySelector('p').textContent = '変換に使う色をすべて削除しますか？';
  confirmModal.style.display = 'flex';
});

// 各セルの色を、指定パレット内でもっとも近い色に置き換える
function applyFixedPalette(paletteHexes) {
  const palette = paletteHexes.map(hex => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
    hex,
  ]);
  const lookup = {};
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const hex = cells[r][c];
      if (!hex) continue;
      if (lookup[hex]) { cells[r][c] = lookup[hex]; continue; }
      const cr = parseInt(hex.slice(1, 3), 16);
      const cg = parseInt(hex.slice(3, 5), 16);
      const cb = parseInt(hex.slice(5, 7), 16);
      let bestDist = Infinity, bestHex = hex;
      for (const p of palette) {
        const dr = cr - p[0], dg = cg - p[1], db = cb - p[2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestDist) { bestDist = d; bestHex = p[3]; }
      }
      lookup[hex] = bestHex;
      cells[r][c] = bestHex;
    }
  }
}

// ── 選択機能 ──────────────────────────────────────────
const btnSelRange = document.getElementById('btn-sel-range');
const btnSelColor = document.getElementById('btn-sel-color');
const btnSelFlood = document.getElementById('btn-sel-flood');
const btnSelClear = document.getElementById('btn-sel-clear');
const rangeModeRow = document.getElementById('range-mode-row');
const btnRangeRect = document.getElementById('btn-range-rect');
const btnRangeFree = document.getElementById('btn-range-free');
const rangeAutoCloseLabel = document.getElementById('range-autoclose-label');
const rangeAutoCloseCheckbox = document.getElementById('range-autoclose');

function updateSelectionButtons() {
  // 選択範囲が作り直されたら、移動中の中身はその位置で確定する
  if (floating && selectionMask !== floating.mask) floating = null;
  scheduleScaleFrame();
  updateClipboardButtons();
  btnSelRange.classList.toggle('active', selectionMode === 'range');
  btnSelColor.classList.toggle('active', selectionMode === 'color');
  btnSelFlood.classList.toggle('active', selectionMode === 'flood');
  btnSelClear.style.display = selectionMask ? '' : 'none';
  rangeModeRow.style.display = selectionMode === 'range' ? '' : 'none';
  rangeAutoCloseLabel.style.display = (selectionMode === 'range' && rangeSelectMode === 'free') ? 'flex' : 'none';
  btnRangeRect.classList.toggle('active', rangeSelectMode === 'rect');
  btnRangeFree.classList.toggle('active', rangeSelectMode === 'free');
  const ctx = cOv.getContext('2d');
  ctx.clearRect(0, 0, cOv.width, cOv.height);
  drawSelectionOverlay(ctx);
  updateHeaderStatus();
  if (!rangeStart) hideSelSizeLabel(); // 選び終えたら、枠の横の大きさは消す（下の段には残す）
  updateSelSizeStatus();
}

btnRangeRect.addEventListener('click', () => {
  rangeSelectMode = 'rect';
  updateSelectionButtons();
});
btnRangeFree.addEventListener('click', () => {
  rangeSelectMode = 'free';
  updateSelectionButtons();
});

function applyRangeSelection(c1, r1, c2, r2) {
  const minC = Math.max(0, Math.min(c1, c2));
  const maxC = Math.min(cols - 1, Math.max(c1, c2));
  const minR = Math.max(0, Math.min(r1, r2));
  const maxR = Math.min(rows - 1, Math.max(r1, r2));
  selectionMask = Array.from({length: rows}, (_, r) =>
    Array.from({length: cols}, (_, c) => r >= minR && r <= maxR && c >= minC && c <= maxC)
  );
  updateSelectionButtons();
}

function applyColorSelection(col, row) {
  if (col < 0 || col >= cols || row < 0 || row >= rows) return;
  const targetColor = cells[row][col];
  selectionMask = Array.from({length: rows}, (_, r) =>
    Array.from({length: cols}, (_, c) => cells[r][c] === targetColor)
  );
  updateSelectionButtons();
}

function applyFloodSelection(col, row) {
  if (col < 0 || col >= cols || row < 0 || row >= rows) return;
  const targetColor = cells[row][col];
  const mask = Array.from({length: rows}, () => Array(cols).fill(false));
  // 塗り潰しと同じく、積むときに印を付けて、数の配列に積む
  const W = cols, H = rows;
  const ok = (r, c) => !mask[r][c] && cells[r][c] === targetColor;
  const stack = new Int32Array(W * H);
  let sp = 0;
  mask[row][col] = true;
  stack[sp++] = row * W + col;
  while (sp) {
    const i = stack[--sp];
    const r = (i / W) | 0, c = i - r * W;
    if (c + 1 < W && ok(r, c + 1)) { mask[r][c + 1] = true; stack[sp++] = i + 1; }
    if (c > 0 && ok(r, c - 1)) { mask[r][c - 1] = true; stack[sp++] = i - 1; }
    if (r + 1 < H && ok(r + 1, c)) { mask[r + 1][c] = true; stack[sp++] = i + W; }
    if (r > 0 && ok(r - 1, c)) { mask[r - 1][c] = true; stack[sp++] = i - W; }
  }
  selectionMask = mask;
  updateSelectionButtons();
}

function applyFreeRangeSelection(path, endCol, endRow) {
  if (!path.length) return;
  const start = path[0];
  const releasedAtStart = endCol === start.col && endRow === start.row;
  const traced = Array.from({length: rows}, () => Array(cols).fill(false));
  const markCell = (c, r) => { if (c >= 0 && c < cols && r >= 0 && r < rows) traced[r][c] = true; };
  for (const p of path) markCell(p.col, p.row);
  if (!releasedAtStart && !rangeAutoCloseCheckbox.checked) {
    // 始点に戻らず終了したので、なぞった軌跡のみを選択する
    selectionMask = traced;
    updateSelectionButtons();
    return;
  }
  if (!releasedAtStart) {
    for (const p of interpolateCells(endCol, endRow, start.col, start.row)) markCell(p.col, p.row);
  }
  // 外周からたどれるセルを「外部」とし、なぞった線とそれ以外(内部)を選択対象にする
  const outside = Array.from({length: rows}, () => Array(cols).fill(false));
  const stack = [];
  for (let c = 0; c < cols; c++) { stack.push([c, 0]); stack.push([c, rows - 1]); }
  for (let r = 0; r < rows; r++) { stack.push([0, r]); stack.push([cols - 1, r]); }
  while (stack.length) {
    const [c, r] = stack.pop();
    if (c < 0 || c >= cols || r < 0 || r >= rows) continue;
    if (outside[r][c] || traced[r][c]) continue;
    outside[r][c] = true;
    stack.push([c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]);
  }
  selectionMask = Array.from({length: rows}, (_, r) =>
    Array.from({length: cols}, (_, c) => traced[r][c] || !outside[r][c])
  );
  updateSelectionButtons();
}

function drawFreeRangePreview(path, curCol, curRow) {
  const px = cellPx();
  const ctx = cOv.getContext('2d');
  ctx.clearRect(0, 0, cOv.width, cOv.height);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(0, 0, cOv.width, cOv.height);
  const cx = c => c * px + px / 2, cy = r => r * px + px / 2;
  ctx.strokeStyle = 'rgba(59,130,246,0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  path.forEach((p, i) => {
    if (i === 0) ctx.moveTo(cx(p.col), cy(p.row));
    else ctx.lineTo(cx(p.col), cy(p.row));
  });
  ctx.stroke();
  const start = path[0];
  if (rangeAutoCloseCheckbox.checked) {
    ctx.strokeStyle = 'rgba(59,130,246,0.5)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(cx(curCol), cy(curRow));
    ctx.lineTo(cx(start.col), cy(start.row));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.fillStyle = 'rgba(59,130,246,0.9)';
  ctx.beginPath();
  ctx.arc(cx(start.col), cy(start.row), Math.max(3, px * 0.25), 0, Math.PI * 2);
  ctx.fill();
}

function drawRangePreview(c1, r1, c2, r2) {
  const px = cellPx();
  const ctx = cOv.getContext('2d');
  ctx.clearRect(0, 0, cOv.width, cOv.height);
  const minC = Math.max(0, Math.min(c1, c2));
  const maxC = Math.min(cols - 1, Math.max(c1, c2));
  const minR = Math.max(0, Math.min(r1, r2));
  const maxR = Math.min(rows - 1, Math.max(r1, r2));
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(0, 0, cOv.width, cOv.height);
  ctx.clearRect(minC * px, minR * px, (maxC - minC + 1) * px, (maxR - minR + 1) * px);
  ctx.strokeStyle = 'rgba(59,130,246,0.8)';
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 4]);
  ctx.strokeRect(minC * px, minR * px, (maxC - minC + 1) * px, (maxR - minR + 1) * px);
  ctx.setLineDash([]);
  showSelSizeLabel(minC, minR, maxC, maxR);
}

// ── 四角で選んでいる間、その大きさ（横×縦のマス数）を枠の右下に出す ──
// キャンバスの拡大に関係なく読める大きさにするため、キャンバスには描かず画面の上に置く
// （起動の途中から呼ばれても困らないよう、要素はその都度取り出す）
function selSizeLabelEl() {
  let el = document.getElementById('sel-size-label');
  if (!el) {
    el = document.createElement('div');
    el.id = 'sel-size-label';
    el.className = 'sel-size-label';
    el.style.display = 'none';
    document.body.appendChild(el);
  }
  return el;
}
function showSelSizeLabel(minC, minR, maxC, maxR) {
  const w = maxC - minC + 1, h = maxR - minR + 1;
  if (w <= 0 || h <= 0) { hideSelSizeLabel(); return; }
  const selSizeLabel = selSizeLabelEl();
  selSizeLabel.textContent = `${w}×${h}`;
  selSizeLabel.style.display = '';
  document.getElementById('stat-sel').textContent = `${w}×${h}`;
  document.getElementById('stat-sel-wrap').style.display = '';
  // 枠の右下の角（画面の座標）。すぐ外側に置き、画面からはみ出すなら内側へ寄せる
  const rect = cOv.getBoundingClientRect();
  const cell = rect.width / cols;
  const x = rect.left + (canvasFlipped ? cols - minC : maxC + 1) * cell, y = rect.top + (maxR + 1) * cell;
  const lw = selSizeLabel.offsetWidth, lh = selSizeLabel.offsetHeight;
  selSizeLabel.style.left = Math.max(4, Math.min(window.innerWidth - lw - 4, x + 4)) + 'px';
  selSizeLabel.style.top = Math.max(4, Math.min(window.innerHeight - lh - 4, y + 4)) + 'px';
}
function hideSelSizeLabel() {
  const el = document.getElementById('sel-size-label');
  if (el) el.style.display = 'none';
}

// 選択範囲があるあいだは、その大きさ（選んだ所を囲む四角の横×縦）を下の段にも出す
function updateSelSizeStatus() {
  const b = selectionMask ? selectionBounds(selectionMask) : null;
  document.getElementById('stat-sel').textContent = b ? `${b.w}×${b.h}` : '—';
  document.getElementById('stat-sel-wrap').style.display = b ? '' : 'none';
}

function clearSelection() {
  selectionMask = null;
  selectionMode = 'none';
  rangeStart = null;
  rangePath = [];
  updateSelectionButtons();
}

btnSelRange.addEventListener('click', () => {
  if (selectionMode === 'range') { clearSelection(); return; }
  selectionMode = 'range';
  selectionMask = null;
  updateSelectionButtons();
});

btnSelColor.addEventListener('click', () => {
  if (selectionMode === 'color') { clearSelection(); return; }
  selectionMode = 'color';
  selectionMask = null;
  updateSelectionButtons();
});

btnSelFlood.addEventListener('click', () => {
  if (selectionMode === 'flood') { clearSelection(); return; }
  selectionMode = 'flood';
  selectionMask = null;
  updateSelectionButtons();
});

btnSelClear.addEventListener('click', clearSelection);

// ── 選択範囲の移動 ────────────────────────────────────
// 移動ツールでドラッグすると、選択範囲（選択が無ければレイヤー全体）の
// 中身を持ち上げて動かす。「全レイヤー」を選んでいれば、ロックされていない
// すべてのレイヤーの同じ範囲をまとめて動かす。動かしている間は floating に
//   entries: 動かすレイヤーごとの {layer, base, pixels}
//            base:   持ち上げた後に残る下地（レイヤーのコピー）
//            pixels: 持ち上げた中身（w×h、nullは透明）
//   pmask:  選択範囲の形（w×h。レイヤー全体を動かす場合はnull）
// を保持し、各レイヤーには常に「下地＋現在位置の中身」を書き込んでおく。
// そのため保存・サムネイル・Undoはレイヤーをそのまま扱えばよく、
// 何度動かしても中身の下にあった絵は失われない。
// 他の操作（描画・選択し直し・レイヤー切替・Undoなど）をした時点で
// floating を捨てると、その位置で確定したことになる。
function selectionBounds(mask) {
  if (!mask) return { x: 0, y: 0, w: cols, h: rows };
  let minR = rows, maxR = -1, minC = cols, maxC = -1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!mask[r][c]) continue;
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
    }
  }
  if (maxR < 0) return null;
  return { x: minC, y: minR, w: maxC - minC + 1, h: maxR - minR + 1 };
}

// 選択範囲の中身を切り出す（maskがnullなら範囲内すべて）
function extractPixels(src, mask, b) {
  const pixels = [], pmask = [];
  for (let r = 0; r < b.h; r++) {
    const prow = [], mrow = [];
    for (let c = 0; c < b.w; c++) {
      const inSel = !mask || mask[b.y + r][b.x + c];
      prow.push(inSel ? src[b.y + r][b.x + c] : null);
      mrow.push(inSel);
    }
    pixels.push(prow);
    pmask.push(mrow);
  }
  return { pixels, pmask };
}

let moveAllLayers = false; // 移動ツールの対象が全レイヤーか

// ── いっしょに動かすレイヤー ──
// レイヤーの一覧で Ctrl（Mac は ⌘）か Shift を押しながらクリック（iPad などは長押し）すると、
// 描画中のレイヤーに加えて「いっしょに動かす」レイヤーとして選べる。移動ツールが「選んだレイヤー」のとき、
// 選んだレイヤーをまとめて動かす。ふつうにクリックして別のレイヤーに切り替えると、選んだのは解除する。
// レイヤーそのものを覚えるので、並び替えても付いてくる（元に戻すなどで作り直されたレイヤーは外れる）
function pickedLayers() {
  for (const l of linkedLayers) if (!layers.includes(l)) linkedLayers.delete(l); // 今のコマに無いレイヤーは外す
  return layers.filter(l => l === layers[activeLayerIndex] || linkedLayers.has(l));
}
function toggleLinkedLayer(layer) {
  if (layer === layers[activeLayerIndex]) return; // 描画中のレイヤーはいつも入っている
  if (linkedLayers.has(layer)) linkedLayers.delete(layer);
  else linkedLayers.add(layer);
  updateLayerPanel();
}
function clearLinkedLayers() {
  if (!linkedLayers.size) return;
  linkedLayers.clear();
  updateLayerPanel();
}
// 今の移動の対象（ロック中のレイヤーは動かさない）
function moveTargets() {
  return (moveAllLayers ? layers : pickedLayers()).filter(l => !l.locked);
}
// 「選んだレイヤー」ボタンに、何枚選んでいるかを出す
function updateMoveTargetLabel() {
  const btn = document.querySelector('.move-target-btn[data-all="0"]');
  if (!btn) return;
  const n = pickedLayers().length;
  btn.textContent = n > 1 ? `選んだレイヤー（${n}）` : 'このレイヤー';
  btn.title = n > 1
    ? `一覧で選んだ ${n} 枚のレイヤーをまとめて動かします（Ctrl・Shift＋クリック、長押しで選ぶ）`
    : '描画中のレイヤーだけを動かします（一覧で Ctrl・Shift＋クリックか長押しすると、ほかのレイヤーもいっしょに動かせます）';
}

function liftSelection() {
  const b = selectionBounds(selectionMask);
  if (!b) return false;
  const targets = moveTargets();
  if (!targets.length) return false;
  let pmask = null;
  const entries = targets.map(layer => {
    const extracted = extractPixels(layer.cells, selectionMask, b);
    pmask = extracted.pmask; // 形はどのレイヤーでも同じ
    const base = layer.cells.map(r => [...r]);
    for (let r = 0; r < b.h; r++) {
      for (let c = 0; c < b.w; c++) {
        if (pmask[r][c]) base[b.y + r][b.x + c] = null;
      }
    }
    return { layer, base, pixels: extracted.pixels };
  });
  floating = {
    entries,
    all: moveAllLayers,
    targets, // 対象のレイヤーが変わったら、今の位置で確定して持ち上げ直す
    activeLayer: layers[activeLayerIndex],
    pmask: selectionMask ? pmask : null,
    x: b.x, y: b.y, w: b.w, h: b.h,
    mask: selectionMask,
  };
  return true;
}

// 現在位置に置いていた中身を取り除き、下地に戻す
function restoreFloatBase() {
  const { entries, x, y, w, h } = floating;
  for (const { layer, base } of entries) {
    for (let r = Math.max(0, y); r < Math.min(rows, y + h); r++) {
      for (let c = Math.max(0, x); c < Math.min(cols, x + w); c++) {
        layer.cells[r][c] = base[r][c];
      }
    }
  }
}

// 現在位置に中身を書き込み、選択範囲も同じ位置へ動かす。
// キャンバス外にはみ出した部分はpixelsに残っているので、戻せば元どおり。
function stampFloat() {
  const { entries, pmask, x, y, w, h } = floating;
  for (const { layer, pixels } of entries) {
    for (let r = 0; r < h; r++) {
      const tr = y + r;
      if (tr < 0 || tr >= rows) continue;
      for (let c = 0; c < w; c++) {
        const tc = x + c;
        if (tc < 0 || tc >= cols) continue;
        const v = pixels[r][c];
        if (v) layer.cells[tr][tc] = v; // 透明部分は下の絵を隠さない
      }
    }
    // 表示用のキャッシュは描画中のレイヤーしか作り直されないので、他のレイヤーは捨てておく
    if (layer !== layers[activeLayerIndex]) invalidateLayerCache(layer);
  }
  if (pmask) {
    const m = Array.from({length: rows}, () => Array(cols).fill(false));
    for (let r = 0; r < h; r++) {
      const tr = y + r;
      if (tr < 0 || tr >= rows) continue;
      for (let c = 0; c < w; c++) {
        const tc = x + c;
        if (tc >= 0 && tc < cols && pmask[r][c]) m[tr][tc] = true;
      }
    }
    selectionMask = m;
  }
  floating.mask = selectionMask;
}

function moveFloatTo(x, y) {
  if (x === floating.x && y === floating.y) return;
  restoreFloatBase();
  floating.x = x;
  floating.y = y;
  stampFloat();
  drawCells();
  redrawOverlay();
}

// 動かしている中身のうち、描画中のレイヤーの分（コピーに使う）
function activeFloatPixels() {
  const entry = floating && floating.entries.find(en => en.layer === layers[activeLayerIndex]);
  return entry ? entry.pixels : null;
}

// 持ち上げている中身が、今の対象（選んだレイヤー／全レイヤー）のものか
function floatFits(targets) {
  if (!floating) return false;
  const prev = floating.targets || [];
  return floating.all === moveAllLayers && prev.length === targets.length && prev.every((l, i) => l === targets[i]);
}
// 移動を1回ぶん始める（ドラッグ開始・矢印キー）。動かせない場合はfalse。
function beginMove() {
  const targets = moveTargets();
  if (!targets.length) return false;
  if (!floatFits(targets)) floating = null; // 対象が変わった後は、今の位置で確定して持ち上げ直す
  if (!floating && !liftSelection()) return false;
  pushSnapshot(layersSnapshot(), true); // 1回の移動ごとにUndoできるようにする
  return true;
}

function startMoveDrag(col, row) {
  if (!beginMove()) return;
  moveDrag = { col, row, x: floating.x, y: floating.y };
}
function updateMoveDrag(col, row) {
  if (!moveDrag || !floating) return;
  moveFloatTo(moveDrag.x + col - moveDrag.col, moveDrag.y + row - moveDrag.row);
}
function endMoveDrag() {
  if (!moveDrag) return;
  moveDrag = null;
  updateLayerThumbnails();
}

function nudgeSelection(dx, dy) {
  if (!beginMove()) return;
  moveFloatTo(floating.x + dx, floating.y + dy);
  updateLayerThumbnails();
}

function redrawOverlay() {
  const ctx = cOv.getContext('2d');
  ctx.clearRect(0, 0, cOv.width, cOv.height);
  drawSelectionOverlay(ctx);
}

// ── 拡大縮小（移動ツールの枠） ─────────────────────────
// 移動ツールのとき、動かすもの（選択範囲、無ければ選んだレイヤーの絵）を枠で囲み、
// 角と辺の8つのつまみで大きさを変えられるようにする。中身は floating に持ち上げて扱うので、
// 続けて動かしたり、大きさを変え直したりできる。
//
// 縮めたり広げたりしても形が崩れにくいよう、次のようにする。
// ・元の絵（floating.src）を覚えておき、大きさを変えるたびにそこから作り直す（何度変えても劣化しない）
// ・縮めるとき：等間隔に間引かず、隣とほとんど同じ列・行から先に、隣どうしを1つにまとめる。
//   まとめるマスの色が違うときは、1マス幅の線（輪郭など）を優先して残す
// ・広げるとき：1マス幅の線が太らないよう、線の無い列・行を先に増やす（ちょうど2倍・3倍なら全部が同じ大きさになる）
// ・左右（上下）対称に近い絵は、増やす・まとめる場所も対称にする
// ・縮めて目・ほお・光などの小さなかたまりが丸ごと消えるときは、1マスだけ残す
// ・色は元の絵にある色だけを使う（混ぜてぼかさない）

// total マスを parts 個の区間に分ける。戻り値は区間の長さの並び。
// cost(i, start, size): i 番目の区間を start から size マスにしたときの悪さ（0〜1くらい）
function splitAxis(total, parts, cost) {
  if (!parts) return [];
  const r = total / parts, lo = Math.floor(r), hi = Math.ceil(r);
  if (lo === hi) return Array(parts).fill(lo);
  const band = Math.max(1.01, r * 0.4); // 等間隔の位置からずらしてよい幅
  // 端から順に「i 個目までで t マス使った」ときの一番良い分け方を求める
  let cur = new Map([[0, 0]]);
  const from = [];
  for (let i = 0; i < parts; i++) {
    const next = new Map(), prev = new Map();
    for (const [t, c] of cur) {
      for (let size = lo; size <= hi; size++) {
        const e = t + size, off = e - (i + 1) * r;
        if (size < 1 || Math.abs(off) > band || e > total - (parts - 1 - i) || (i === parts - 1 && e !== total)) continue;
        const score = c + cost(i, t, size) + 0.04 * (off / Math.max(1, r)) ** 2;
        if (!next.has(e) || score < next.get(e)) { next.set(e, score); prev.set(e, size); }
      }
    }
    cur = next;
    from.push(prev);
  }
  const sizes = [];
  for (let i = parts - 1, t = total; i >= 0; i--) { const s = from[i].get(t); sizes.unshift(s); t -= s; }
  return sizes;
}
// 対称に近い絵は、左半分を決めて右半分へ写す。対称に分けられないとき（偶数個の区間に奇数マス）はふつうに分ける
function splitAxisSym(total, parts, cost, symmetric) {
  if (!symmetric || (parts % 2 === 0 && total % 2 === 1)) return splitAxis(total, parts, cost);
  let mid = 0;
  if (parts % 2 === 1) {
    const r = total / parts;
    mid = Math.floor(r);
    if (mid % 2 !== total % 2) mid += 1;
    if (mid < 1) mid += 2;
    if (total - mid < parts - 1) mid = total - (parts - 1); // 残りが足りなければ、まん中を小さくする
    if (mid < 1 || mid % 2 !== total % 2) return splitAxis(total, parts, cost);
  }
  const half = splitAxis((total - mid) / 2, (parts - parts % 2) / 2, cost);
  return [...half, ...(parts % 2 ? [mid] : []), ...half.slice().reverse()];
}
// n マスの向きを m マスにするとき、できあがりの各マスが元のどこ（from 以上 to 未満）から来るか
function scaleAxis(axis, n, m) {
  const from = new Int32Array(m), to = new Int32Array(m);
  if (m <= n) {
    const sizes = splitAxisSym(n, m, (_i, start, size) => {
      let d = 0;
      for (let k = start + 1; k < start + size; k++) d += axis.diff[k];
      return d;
    }, axis.symmetric);
    for (let i = 0, t = 0; i < m; i++) { from[i] = t; t += sizes[i]; to[i] = t; }
  } else {
    const least = Math.floor(m / n);
    const sizes = splitAxisSym(m, n, (i, _start, size) => (size - least) * axis.thin[i], axis.symmetric);
    for (let i = 0, t = 0; i < n; i++) for (let k = 0; k < sizes[i]; k++, t++) { from[t] = i; to[t] = i + 1; }
  }
  return { from, to };
}

// 小さな色のかたまり（目・ほお・光など。斜めもつながっているとみなして DETAIL_MAX マスまで）を探す。
// 戻り値は、大きい順に並べたマスの番号の並び。模様のように細かい点だらけの絵では、残すと崩れるので空にする
const DETAIL_MAX = 6;
function findDetails(g, w, h) {
  const seen = new Uint8Array(w * h), stack = [], found = [];
  let colored = 0, small = 0;
  for (let start = 0; start < g.length; start++) {
    if (!g[start]) continue;
    colored++;
    if (seen[start]) continue;
    const id = g[start], part = [];
    let size = 0;
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop(), c = p % w, r = (p - c) / w;
      if (++size <= DETAIL_MAX) part.push(p);
      for (let y = Math.max(0, r - 1); y <= Math.min(h - 1, r + 1); y++) {
        for (let x = Math.max(0, c - 1); x <= Math.min(w - 1, c + 1); x++) {
          const q = y * w + x;
          if (!seen[q] && g[q] === id) { seen[q] = 1; stack.push(q); }
        }
      }
    }
    if (size <= DETAIL_MAX) { found.push(part); small += size; }
  }
  return small > colored * 0.2 ? [] : found.sort((a, b) => b.length - a.length);
}
// 縮めた絵 out から丸ごと消えた小さなかたまりを、1マスだけ書き戻す
function keepDetails(src, li, X, Y, w, h, out) {
  const g = src.grids[li], line = src.lines[li], ratio = Math.min(1, w / src.w) * Math.min(1, h / src.h);
  const colAt = new Int32Array(src.w), rowAt = new Int32Array(src.h);
  for (let c = w - 1; c >= 0; c--) for (let x = X.from[c]; x < X.to[c]; x++) colAt[x] = c;
  for (let r = h - 1; r >= 0; r--) for (let y = Y.from[r]; y < Y.to[r]; y++) rowAt[y] = r;
  const small = new Set(src.details[li].flat()), used = new Set();
  for (const part of src.details[li]) {
    if (part.length * ratio < 0.3) break; // とても小さくするときは、無理に残さない
    const color = src.colors[g[part[0]]], count = new Map();
    for (const p of part) {
      const x = p % src.w, at = rowAt[(p - x) / src.w] * w + colAt[x];
      count.set(at, (count.get(at) || 0) + 1);
    }
    const spots = [...count.keys()];
    if (spots.some(at => out[(at / w) | 0][at % w] === color)) continue; // もう残っている
    // 輪郭などの線や、ほかの小さなかたまりを消してしまう所には置かない
    const free = spots.filter(at => {
      if (used.has(at)) return false;
      const c = at % w, r = (at - c) / w, now = out[r][c];
      if (!now) return false;
      for (let y = Y.from[r]; y < Y.to[r]; y++) for (let x = X.from[c]; x < X.to[c]; x++) {
        const p = y * src.w + x;
        if (src.colors[g[p]] === now && (line[p] || small.has(p))) return false;
      }
      return true;
    });
    if (!free.length) continue;
    const at = free.reduce((a, b) => count.get(b) > count.get(a) ? b : a);
    out[(at / w) | 0][at % w] = color;
    used.add(at);
  }
}

// 拡大縮小の元になる絵を、計算しやすい形にする。layersPx: レイヤーごとの [行][列] の色
function makeScaleSource(layersPx, pmask, w, h) {
  const colors = [null], ids = new Map(), dark = [1e9]; // 番号0は透明
  const grids = layersPx.map(px => {
    const g = new Uint32Array(w * h);
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const v = px[r][c];
      if (!v) continue;
      let id = ids.get(v);
      if (id === undefined) {
        id = colors.length;
        ids.set(v, id);
        colors.push(v);
        const [cr, cg, cb] = hexToRgbArr(v);
        dark.push(cr * 0.3 + cg * 0.59 + cb * 0.11);
      }
      g[r * w + c] = id;
    }
    return g;
  });
  // 向きごとに、隣の列（行）との違い diff と、1マス幅の線がどれだけあるか thin（どちらも割合）
  const measure = (n, across, step, cross) => {
    const diff = new Float32Array(n + 1), thin = new Float32Array(n);
    for (const g of grids) {
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < across; k++) {
          const p = i * step + k * cross, v = g[p];
          const a = i > 0 ? g[p - step] : 0, b = i < n - 1 ? g[p + step] : 0;
          if (i > 0 && v !== a) diff[i]++;
          if (v && v !== a && v !== b) thin[i]++;
        }
      }
    }
    let gap = 0, sum = 0;
    for (let i = 1; i < n; i++) { gap += Math.abs(diff[i] - diff[n - i]); sum += diff[i]; }
    const all = across * grids.length;
    for (let i = 0; i < n; i++) { diff[i] /= all; thin[i] /= all; }
    return { diff, thin, symmetric: gap <= sum * 0.35 };
  };
  // 1マス幅の線の印（左右とも違う、または上下とも違うマス）
  const lines = grids.map(g => {
    const m = new Uint8Array(w * h);
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const p = r * w + c, v = g[p];
      const L = c > 0 ? g[p - 1] : 0, R = c < w - 1 ? g[p + 1] : 0;
      const U = r > 0 ? g[p - w] : 0, D = r < h - 1 ? g[p + w] : 0;
      if ((v !== L && v !== R) || (v !== U && v !== D)) m[p] = 1;
    }
    return m;
  });
  return {
    w, h, pmask, colors, dark, grids, lines, layersPx,
    details: grids.map(g => findDetails(g, w, h)),
    colAxis: measure(w, h, 1, w), rowAxis: measure(h, w, w, 1),
  };
}

// 元の絵を w×h にする。戻り値は { layers: レイヤーごとの [行][列] の色, pmask }
function scalePixels(src, w, h) {
  if (w === src.w && h === src.h) return { layers: src.layersPx, pmask: src.pmask };
  const X = scaleAxis(src.colAxis, src.w, w), Y = scaleAxis(src.rowAxis, src.h, h);
  const score = new Float64Array(src.colors.length);
  const layers = src.grids.map((g, li) => {
    const line = src.lines[li], out = [];
    for (let r = 0; r < h; r++) {
      const row = new Array(w), r1 = Y.from[r], r2 = Y.to[r];
      for (let c = 0; c < w; c++) {
        const c1 = X.from[c], c2 = X.to[c], first = g[r1 * src.w + c1];
        let same = true;
        for (let y = r1; same && y < r2; y++) for (let x = c1; x < c2; x++) if (g[y * src.w + x] !== first) { same = false; break; }
        if (same) { row[c] = src.colors[first]; continue; }
        // 色が混ざっている：マスの数の多い色にする。ただし線のマスは重く数え、線が途切れないようにする
        const boost = Math.max(1.5, (Math.min(4, Math.max(r2 - r1, c2 - c1)) - 1) * 1.15);
        let best = -1;
        const seen = [];
        for (let y = r1; y < r2; y++) for (let x = c1; x < c2; x++) {
          const p = y * src.w + x, id = g[p];
          if (!score[id]) seen.push(id);
          score[id] += line[p] ? (id ? boost : Math.sqrt(boost)) : 1; // 透明なすき間は、線より控えめに残す
        }
        for (const id of seen) {
          if (best < 0 || score[id] > score[best] || (score[id] === score[best] && src.dark[id] < src.dark[best])) best = id; // 同じなら暗い色（輪郭）を残す
        }
        for (const id of seen) score[id] = 0;
        row[c] = src.colors[best];
      }
      out.push(row);
    }
    if (src.details[li].length && (w < src.w || h < src.h)) keepDetails(src, li, X, Y, w, h, out);
    return out;
  });
  let pmask = null;
  if (src.pmask) {
    pmask = Array.from({ length: h }, (_, r) => Array.from({ length: w }, (_, c) => {
      if (layers.some(px => px[r][c])) return true;
      let n = 0, all = 0;
      for (let y = Y.from[r]; y < Y.to[r]; y++) for (let x = X.from[c]; x < X.to[c]; x++) { all++; if (src.pmask[y][x]) n++; }
      return n * 2 >= all;
    }));
  }
  return { layers, pmask };
}

// 色のあるマスを囲む四角（grids: [行][列] の並びをいくつか。何も無ければ null）
function contentBounds(grids, w, h) {
  let minR = h, maxR = -1, minC = w, maxC = -1;
  for (const px of grids) {
    for (let r = 0; r < h; r++) {
      const row = px[r];
      let c = 0;
      while (c < w && !row[c]) c++;
      if (c === w) continue;
      let e = w - 1;
      while (!row[e]) e--;
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (c < minC) minC = c;
      if (e > maxC) maxC = e;
    }
  }
  return maxR < 0 ? null : { x: minC, y: minR, w: maxC - minC + 1, h: maxR - minR + 1 };
}

// 今の枠の位置と大きさ（マス。拡大縮小できるものが無ければ null）
function scaleBox() {
  const targets = moveTargets();
  if (!targets.length) return null;
  if (floatFits(targets)) {
    const { x, y, w, h, pmask, src, entries } = floating;
    if (pmask || src) return { x, y, w, h };
    if (!floating.content) floating.content = contentBounds(entries.map(en => en.pixels), w, h);
    const b = floating.content;
    return b && { x: x + b.x, y: y + b.y, w: b.w, h: b.h };
  }
  return selectionMask ? selectionBounds(selectionMask) : contentBounds(targets.map(l => l.cells), cols, rows);
}

// 拡大縮小を1回ぶん始める。中身を持ち上げ、元の絵を覚える。できなければ false
function beginScale() {
  if (!scaleBox() || !beginMove()) return false;
  const f = floating;
  if (f.src) return true;
  if (!f.pmask) {
    // レイヤー全体を持ち上げているときは、絵のある範囲だけに切り詰める
    const b = contentBounds(f.entries.map(en => en.pixels), f.w, f.h);
    f.entries.forEach(en => { en.pixels = en.pixels.slice(b.y, b.y + b.h).map(row => row.slice(b.x, b.x + b.w)); });
    f.x += b.x; f.y += b.y; f.w = b.w; f.h = b.h;
  }
  f.src = makeScaleSource(f.entries.map(en => en.pixels), f.pmask, f.w, f.h);
  return true;
}
function scaleFloatTo(box) {
  const f = floating;
  if (box.x === f.x && box.y === f.y && box.w === f.w && box.h === f.h) return;
  restoreFloatBase();
  if (box.w !== f.w || box.h !== f.h) {
    const { layers: scaled, pmask } = scalePixels(f.src, box.w, box.h);
    f.entries.forEach((en, i) => { en.pixels = scaled[i]; });
    f.pmask = pmask;
  }
  Object.assign(f, box);
  stampFloat();
  drawCells();
  redrawOverlay();
}

const scaleFrame = document.getElementById('scale-frame');
const scaleWInput = document.getElementById('scale-w');
const scaleHInput = document.getElementById('scale-h');
const scaleKeepRatio = document.getElementById('scale-keep-ratio');
const maxScaleW = () => cols * 2, maxScaleH = () => rows * 2; // 大きくできるのは、キャンバスの縦横それぞれ2倍まで

// 絵・レイヤー・選択範囲・表示の大きさが変わるたびに呼ぶ（起動の途中でも呼ばれる）
function scheduleScaleFrame() {
  if (scaleFramePending || (currentTool !== 'move' && !scaleFrameShown)) return;
  scaleFramePending = true;
  requestAnimationFrame(() => { scaleFramePending = false; updateScaleFrame(); });
}
function updateScaleFrame() {
  if (scaleDrag && currentTool !== 'move') endScaleDrag();
  const box = started && currentTool === 'move' && selectionMode === 'none' ? scaleBox() : null;
  scaleFrameShown = !!box;
  scaleFrame.style.display = box ? '' : 'none';
  scaleWInput.disabled = scaleHInput.disabled = !box;
  if (document.activeElement !== scaleWInput) scaleWInput.value = box ? box.w : '';
  if (document.activeElement !== scaleHInput) scaleHInput.value = box ? box.h : '';
  if (!box) return;
  Object.assign(scaleFrame.style, {
    left: box.x / cols * 100 + '%', top: box.y / rows * 100 + '%',
    width: box.w / cols * 100 + '%', height: box.h / rows * 100 + '%',
  });
  // 画面の上で小さいときは、辺のつまみが角と重なるので出さない
  const cell = cellPx() * zoom;
  scaleFrame.classList.toggle('narrow', box.w * cell < 44);
  scaleFrame.classList.toggle('short', box.h * cell < 44);
}

// つまみ dir（n・s・e・w の組み合わせ）を dx, dy マス動かしたときの枠。反対側の辺・角は動かさない
function draggedBox(b, dir, dx, dy, keep) {
  const clamp = (v, max) => Math.max(1, Math.min(max, Math.round(v)));
  const horizontal = /[ew]/.test(dir), vertical = /[ns]/.test(dir);
  let w = horizontal ? b.w + (dir.includes('e') ? dx : -dx) : b.w;
  let h = vertical ? b.h + (dir.includes('s') ? dy : -dy) : b.h;
  if (keep && horizontal && vertical) {
    // 角は縦横の比を保つ：大きく動かしたほうの向きに合わせる
    const sx = w / b.w, sy = h / b.h;
    let s = Math.abs(sx - 1) > Math.abs(sy - 1) ? sx : sy;
    s = Math.max(1 / Math.max(b.w, b.h), Math.min(s, maxScaleW() / b.w, maxScaleH() / b.h));
    w = b.w * s; h = b.h * s;
  }
  w = clamp(w, maxScaleW()); h = clamp(h, maxScaleH());
  return { x: dir.includes('w') ? b.x + b.w - w : b.x, y: dir.includes('n') ? b.y + b.h - h : b.y, w, h };
}
// 画面の位置を、キャンバスのマス目の位置（小数）に直す。途中で表示を拡大・スクロールしてもずれない
function scalePointer(p) {
  const rect = unflippedRect(wrap), cell = cellPx() * zoom;
  return { x: (unflipX(p.clientX) - rect.left) / cell, y: (p.clientY - rect.top) / cell };
}
function applyScaleDrag() {
  const d = scaleDrag;
  if (!d) return;
  d.raf = 0;
  const at = scalePointer(d.at), dx = at.x - d.x, dy = at.y - d.y;
  const box = draggedBox(d.box, d.dir, dx, dy, scaleKeepRatio.checked !== d.at.shiftKey);
  if (!d.moved) {
    if (box.w === d.box.w && box.h === d.box.h) return; // まだ1マスも変わっていない
    if (!beginScale()) { endScaleDrag(); return; }
    d.moved = true;
  }
  scaleFloatTo(box);
  updateScaleFrame();
  showSelSizeLabel(box.x, box.y, box.x + box.w - 1, box.y + box.h - 1);
}
function endScaleDrag() {
  const d = scaleDrag;
  if (!d) return;
  if (d.raf) { cancelAnimationFrame(d.raf); applyScaleDrag(); }
  scaleDrag = null;
  hideSelSizeLabel();
  updateSelSizeStatus();
  if (d.moved) updateLayerThumbnails();
}
scaleFrame.querySelectorAll('.scale-handle').forEach(handle => {
  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0 || scaleDrag || isPainting || moveDrag) return;
    e.preventDefault();
    const box = scaleBox();
    if (!box) return;
    try { handle.setPointerCapture(e.pointerId); } catch (err) { /* 捕捉できなくても、つまみの上では動かせる */ }
    scaleDrag = {
      id: e.pointerId, dir: handle.dataset.dir, box, ...scalePointer(e),
      at: { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey }, moved: false, raf: 0,
    };
  });
  handle.addEventListener('pointermove', e => {
    const d = scaleDrag;
    if (!d || e.pointerId !== d.id) return;
    d.at = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey };
    if (!d.raf) d.raf = requestAnimationFrame(applyScaleDrag); // 大きい絵でも遅れないよう、1画面に1回だけ作り直す
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => {
    handle.addEventListener(type, e => { if (scaleDrag && e.pointerId === scaleDrag.id) endScaleDrag(); });
  });
});

// 数字で大きさを決める（左上は動かさない）。「縦横比を保つ」がオンなら、もう片方も合わせて変える
function applyScaleInput(input) {
  const box = scaleBox(), v = parseInt(input.value, 10);
  if (box && v >= 1 && !scaleDrag) {
    const wide = input === scaleWInput;
    const s = v / (wide ? box.w : box.h);
    const keep = scaleKeepRatio.checked;
    const w = Math.max(1, Math.min(maxScaleW(), wide ? v : keep ? Math.round(box.w * s) : box.w));
    const h = Math.max(1, Math.min(maxScaleH(), !wide ? v : keep ? Math.round(box.h * s) : box.h));
    if ((w !== box.w || h !== box.h) && beginScale()) {
      scaleFloatTo({ x: box.x, y: box.y, w, h });
      updateLayerThumbnails();
    }
  }
  const now = scaleBox();
  scaleWInput.value = now ? now.w : '';
  scaleHInput.value = now ? now.h : '';
  updateScaleFrame();
}
[scaleWInput, scaleHInput].forEach(input => {
  input.addEventListener('change', () => applyScaleInput(input));
  input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
});

// ── コピー・切り取り・貼り付け ────────────────────────
// アクティブレイヤーの選択範囲が対象。貼り付けた内容は移動中の状態になるので、
// そのまま移動ツールでドラッグして好きな位置に置ける。
const btnCut = document.getElementById('btn-cut');
const btnCopy = document.getElementById('btn-copy');
const btnPaste = document.getElementById('btn-paste');

function updateClipboardButtons() {
  btnCut.disabled = btnCopy.disabled = !selectionMask;
  btnPaste.disabled = !clipboard;
  if (window.updateOptbar) window.updateOptbar(); // 選択の欄を出すかどうかが変わる
}

function copySelection() {
  if (!started || !selectionMask) return false;
  const floatPixels = floating && floating.pmask && activeFloatPixels();
  if (floatPixels) {
    // 動かしている最中なら、下地と混ざる前の中身そのものをコピーする
    const { pmask, x, y, w, h } = floating;
    clipboard = { pixels: floatPixels, pmask, x, y, w, h };
  } else {
    const b = selectionBounds(selectionMask);
    if (!b) return false;
    clipboard = { ...extractPixels(cells, selectionMask, b), ...b };
  }
  updateClipboardButtons();
  return true;
}

function deleteSelection() {
  if (!started || !selectionMask || activeLayerLocked()) return false;
  // 全レイヤーをまとめて動かした後の削除は、描画中のレイヤーだけを対象にする
  if (floating && floating.entries.length > 1) floating = null;
  if (floating) {
    // 動かしている中身だけを取り除けば、その下の絵が見えるようになる
    pushSnapshot(layersSnapshot(), true);
    restoreFloatBase();
    floating = null;
  } else {
    pushHistory();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (selectionMask[r][c]) cells[r][c] = null;
      }
    }
  }
  drawCells();
  updateLayerThumbnails();
  return true;
}

function cutSelection() {
  if (activeLayerLocked()) return false;
  return copySelection() && deleteSelection();
}

function pasteClipboard() {
  if (!started || !clipboard || activeLayerLocked()) return false;
  pushHistory(); // 移動中のものがあればここで確定される
  const { pixels, pmask, w, h } = clipboard;
  // キャンバスサイズが変わっていても見える位置に収める
  const x = Math.max(0, Math.min(clipboard.x, cols - w));
  const y = Math.max(0, Math.min(clipboard.y, rows - h));
  const layer = layers[activeLayerIndex];
  floating = {
    entries: [{ layer, base: layer.cells.map(r => [...r]), pixels }],
    all: false, activeLayer: layer, targets: [layer],
    pmask, x, y, w, h, mask: null,
  };
  setMoveTarget(false); // 貼り付けたものは描画中のレイヤーだけで動かす
  stampFloat();
  selectionMode = 'none';
  setTool('move');
  drawCells();
  updateLayerThumbnails();
  updateSelectionButtons();
  return true;
}

function selectAll() {
  if (!started) return;
  selectionMode = 'none';
  selectionMask = Array.from({length: rows}, () => Array(cols).fill(true));
  updateSelectionButtons();
}

btnCut.addEventListener('click', cutSelection);
btnCopy.addEventListener('click', copySelection);
btnPaste.addEventListener('click', pasteClipboard);

const ARROW_KEYS = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

document.addEventListener('keydown', e => {
  if (!started || e.isComposing || e.altKey) return;
  if (isTypingTarget(e.target)) return;
  let handled = false;
  if (e.ctrlKey || e.metaKey) {
    if (e.shiftKey) return;
    if (e.code === 'KeyC') handled = copySelection();
    else if (e.code === 'KeyX') handled = cutSelection();
    else if (e.code === 'KeyV') handled = pasteClipboard();
    else if (e.code === 'KeyA') { selectAll(); handled = true; }
  } else if (e.code === 'Delete' || e.code === 'Backspace') {
    handled = deleteSelection();
  } else if (currentTool === 'move' && ARROW_KEYS[e.code] && !isPainting && !moveDrag && !scaleDrag) {
    const [dx, dy] = ARROW_KEYS[e.code];
    const step = e.shiftKey ? 10 : 1;
    nudgeSelection(dx * step, dy * step);
    handled = true;
  }
  if (handled) e.preventDefault();
});

// ── 描画スタイル ──────────────────────────────────────
const drawStyleSection = document.getElementById('draw-style-section');
const detectLineLabel = document.getElementById('detect-line-label');
const detectLineCheck = document.getElementById('detect-line');

function updateDetectLineVisibility() {
  detectLineLabel.style.display = (drawStyle === 'col' || drawStyle === 'row') ? 'flex' : 'none';
}

document.querySelectorAll('.style-btn').forEach(b => {
  b.addEventListener('click', () => {
    drawStyle = b.dataset.style;
    document.querySelectorAll('.style-btn').forEach(x => x.classList.toggle('active', x.dataset.style === drawStyle));
    updateHeaderStatus();
    updateDetectLineVisibility();
  });
});

detectLineCheck.addEventListener('change', () => {
  detectLine = detectLineCheck.checked;
});

// 道具の設定（描画サイズ・描画スタイル・移動の対象など）のうち、今の道具に合うものだけを出す。
// 出し分けは layout.js の updateOptbar が行う（読み込み前に呼ばれたら何もしない）
function updateDrawStyleVisibility() {
  if (window.updateOptbar) window.updateOptbar();
}

// ── 移動の対象（このレイヤー／全レイヤー） ──
function setMoveTarget(all) {
  moveAllLayers = all;
  document.querySelectorAll('.move-target-btn').forEach(b => {
    b.classList.toggle('active', (b.dataset.all === '1') === all);
  });
  scheduleScaleFrame();
  updateHeaderStatus();
}
document.querySelectorAll('.move-target-btn').forEach(b => {
  b.addEventListener('click', () => setMoveTarget(b.dataset.all === '1'));
});

// ── 描画サイズ ────────────────────────────────────────
// つまみでも、数字を直接入れても変えられる（1〜MAX_BRUSH_SIZE マス）
const MAX_BRUSH_SIZE = 100;
const brushSlider = document.getElementById('brush-slider');
const brushVal = document.getElementById('brush-val');
function setBrushSize(n) {
  brushSize = Math.max(1, Math.min(MAX_BRUSH_SIZE, Math.round(n) || 1));
  brushSlider.value = brushSize;
  brushVal.value = brushSize;
  updateStatusTool();
}
brushSlider.addEventListener('input', () => setBrushSize(parseInt(brushSlider.value)));
// 数字は入力の途中（空や範囲外）では書き直さず、入力を終えたときに範囲に収める
brushVal.addEventListener('input', () => {
  const n = parseInt(brushVal.value);
  if (n >= 1 && n <= MAX_BRUSH_SIZE) { brushSize = n; brushSlider.value = n; updateStatusTool(); }
});
brushVal.addEventListener('change', () => setBrushSize(parseInt(brushVal.value)));
brushVal.addEventListener('keydown', e => { if (e.key === 'Enter') brushVal.blur(); });

// ── ツール選択 ────────────────────────────────────────
function setTool(t) {
  currentTool = t;
  document.querySelectorAll('.tool-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.tool === t);
  });
  updateDrawStyleVisibility();
  updateShapeMenuUI();
  updateCanvasCursor();
  updateHeaderStatus();
  if (t !== 'pick') hidePickLoupe();
  scheduleScaleFrame(); // 拡大縮小の枠は移動ツールのときだけ出す
  if (window.onToolChanged) window.onToolChanged(t); // ボーン（bones.js）の表示を切り替える
}

// ── 今の道具の設定の更新 ──
// ツール・選択モード・図形・レイヤーが変わるたびに呼ぶ。
// 上の2段目に出す設定を、今の道具に合うものに切り替える（出し分けは layout.js の updateOptbar）
function updateHeaderStatus() {
  if (window.updateOptbar) window.updateOptbar();
  updateStatusTool();
}

// 画面下の帯に、今の道具と描画サイズを出す
const TOOL_NAMES = { pen: 'ペン', fill: '塗り潰し', erase: '消しゴム', pick: 'スポイト', move: '移動', bone: 'ボーン', shape: '図形' };
const SELECT_NAMES = { range: '範囲を選択', color: '同じ色を選択', flood: '隣接色を選択' };
const statTool = document.getElementById('stat-tool');
const statSize = document.getElementById('stat-size');
function updateStatusTool() {
  const selecting = selectionMode !== 'none';
  let name = selecting ? SELECT_NAMES[selectionMode] : TOOL_NAMES[currentTool];
  if (!selecting && currentTool === 'shape') {
    // 「⚫ 円」の絵文字を除いて「円」だけにする
    const opt = document.querySelector(`.shape-opt[data-shape="${shapeType}"][data-fill="${shapeFill ? 1 : 0}"]`);
    if (opt) name = opt.textContent.trim().replace(/^\S+\s+/, '');
  }
  statTool.textContent = name || '—';
  // 描画サイズが効く道具のときだけ数字を出す
  const sized = !selecting && (currentTool === 'pen' || currentTool === 'erase' || currentTool === 'shape');
  statSize.textContent = sized ? brushSize : '—';
}

function updateCanvasCursor() {
  cOv.style.cursor = currentTool === 'move' ? 'move' : '';
  // スポイト中は参考画像の上でも色を取れることが分かるようにする
  document.getElementById('ref-body').classList.toggle('picking', currentTool === 'pick');
}
document.querySelectorAll('.tool-btn').forEach(b => {
  b.addEventListener('click', () => setTool(b.dataset.tool));
});

// ── ショートカットキー ────────────────────────────────
// キーの位置で判定する（e.code）ため、日本語入力がオンでも効く。
const TOOL_SHORTCUTS = {
  KeyQ: 'pen',
  KeyW: 'fill',
  KeyA: 'erase',
  KeyS: 'pick',
  KeyV: 'move',
  KeyB: 'bone',
};

// レイヤー名やファイル名の入力中はショートカットを無効にする
function isTypingTarget(el) {
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable;
}

document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return; // Ctrl+Z などと衝突させない
  if (e.isComposing) return;                      // 日本語入力の変換中は無視
  if (isTypingTarget(e.target)) return;
  const tool = TOOL_SHORTCUTS[e.code];
  if (!tool) return;
  e.preventDefault();
  setTool(tool);
});

// ── ショートカット一覧 ────────────────────────────────
// ? キー・ヘルプメニュー・下の帯のボタンで開く。Mac では Ctrl を ⌘、Alt を option と書く。
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const SHORTCUT_GROUPS = [
  ['道具', [
    ['Q', 'ペン'], ['W', '塗り潰し'], ['A', '消しゴム'], ['S', 'スポイト'], ['V', '移動'], ['B', 'ボーン'],
  ]],
  ['描く', [
    ['Shift＋クリック', '前に描いたマスから直線を引く'],
    ['Alt＋クリック', '道具はそのままで色を拾う'],
  ]],
  ['編集', [
    ['Ctrl＋S', 'ギャラリーに保存（開いている作品に上書き）'],
    ['Ctrl＋Shift＋S', '名前を付けてギャラリーに保存'],
    ['Ctrl＋Z', '元に戻す'],
    [IS_MAC ? 'Ctrl＋Shift＋Z' : 'Ctrl＋Y', 'やり直し'],
    ['Ctrl＋C ／ X ／ V', 'コピー／切り取り／貼り付け'],
    ['Ctrl＋A', 'すべて選択'],
    ['Delete', '選択範囲を消す'],
    ['矢印キー', '移動ツールで動かす（Shift で10マス）'],
    ['Shift＋角のつまみ', '拡大縮小で「縦横比を保つ」を逆にする'],
  ]],
  ['表示', [
    ['Ctrl＋ホイール', '拡大・縮小'],
    ['Ctrl＋＋ ／ Ctrl＋−', '拡大 ／ 縮小'],
    ['Ctrl＋0', '全体表示'],
    ['Ctrl＋1', '100%'],
    ['右ドラッグ', 'キャンバスを動かす'],
    ['D（押している間）', '描いた絵だけを表示'],
    ['F（押している間）', '左右反転して表示'],
    ['?', 'この一覧'],
  ]],
];
function shortcutLabel(keys) {
  if (!IS_MAC) return keys;
  return keys.replace(/Ctrl/g, '⌘').replace(/Alt/g, 'option').replace(/Shift/g, '⇧');
}
const shortcutsModal = document.getElementById('shortcuts-modal');
(function buildShortcutList() {
  const body = document.getElementById('shortcuts-body');
  SHORTCUT_GROUPS.forEach(([title, rows]) => {
    const sec = document.createElement('section');
    const h = document.createElement('div');
    h.className = 'shortcuts-group';
    h.textContent = title;
    const dl = document.createElement('dl');
    rows.forEach(([keys, what]) => {
      const dt = document.createElement('dt');
      const kbd = document.createElement('kbd');
      kbd.textContent = shortcutLabel(keys);
      dt.appendChild(kbd);
      const dd = document.createElement('dd');
      dd.textContent = what;
      dl.append(dt, dd);
    });
    sec.append(h, dl);
    body.appendChild(sec);
  });
})();
function setShortcutsOpen(open) {
  shortcutsModal.style.display = open ? 'flex' : 'none';
  if (open) document.getElementById('btn-shortcuts-close').focus();
}
document.getElementById('btn-shortcuts').addEventListener('click', () => setShortcutsOpen(true));
document.getElementById('btn-menu-shortcuts').addEventListener('click', () => setShortcutsOpen(true));
document.getElementById('btn-shortcuts-close').addEventListener('click', () => setShortcutsOpen(false));
shortcutsModal.addEventListener('click', e => { if (e.target === shortcutsModal) setShortcutsOpen(false); });
document.addEventListener('keydown', e => {
  if (shortcutsModal.style.display !== 'none') {
    if (e.key === 'Escape') setShortcutsOpen(false);
    return;
  }
  if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (isTypingTarget(e.target)) return;
  e.preventDefault();
  setShortcutsOpen(true);
});

// ── 絵の確認モード ────────────────────────────────────
// Dキー（または道具バーの👁ボタン）を押している間だけ、描いた絵以外
// （市松模様の背景・グリッド・定規・選択表示・トレース・パネルやボタン類）を隠す。
// 背景はヘッダーで選んだ色のままなので、白・灰・黒それぞれの上での見え方を確かめられる。
const btnArtPreview = document.getElementById('btn-art-preview');

function setArtPreview(on) {
  if (on && !started) return;
  document.body.classList.toggle('art-preview', on);
  btnArtPreview.classList.toggle('active', on);
  // ヘッダーやステータスバーを隠した跡も、キャンバスの背景色で埋める
  document.body.style.background = on ? getComputedStyle(canvasArea).backgroundColor : '';
}

document.addEventListener('keydown', e => {
  if (e.code !== 'KeyD' || e.repeat) return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (isTypingTarget(e.target)) return;
  e.preventDefault();
  setArtPreview(true);
});
document.addEventListener('keyup', e => {
  if (e.code === 'KeyD') setArtPreview(false);
});
// キーを押したまま別のウィンドウに移ると離した通知が来ないため、その時点で戻す
window.addEventListener('blur', () => setArtPreview(false));

btnArtPreview.addEventListener('pointerdown', e => {
  e.preventDefault();
  try { btnArtPreview.setPointerCapture(e.pointerId); } catch (err) { /* 捕捉できなくても押している間は効く */ }
  setArtPreview(true);
});
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => {
  btnArtPreview.addEventListener(type, () => setArtPreview(false));
});
btnArtPreview.addEventListener('contextmenu', e => e.preventDefault()); // スマホの長押しメニューを出さない

// ── 左右反転して見る ──────────────────────────────────
// Fキー（または道具バーの👁の下のボタン）を押している間だけ、キャンバスエリア全体を左右反転して表示する
// （絵のデータは変えない）。左右のバランスの崩れに気付くためのもの。
// 反転したままでも描けるよう、画面の位置は unflipX・unflippedRect で直して読む。
const btnFlipView = document.getElementById('btn-flip-view');
let flipWanted = false;
const stagePointers = new Set(); // キャンバスの上で押している途中のマウスや指

function applyCanvasFlip() {
  // 線を引いている途中などで切り替わると、カーソルの位置が反対側へ飛んでしまうので、離すまで待つ
  if (flipWanted === canvasFlipped || stagePointers.size) return;
  canvasFlipped = flipWanted;
  document.body.classList.toggle('canvas-flipped', canvasFlipped);
  drawRulers();
  refreshModifierPreview(); // カーソルの下のマスが変わるので、ガイドの枠も描き直す
}
function setCanvasFlip(on) {
  if (on && (!started || document.body.classList.contains('tetris-playing') || document.body.classList.contains('tetris-stage'))) return;
  flipWanted = on;
  btnFlipView.classList.toggle('active', on);
  applyCanvasFlip();
}

document.addEventListener('keydown', e => {
  if (e.code !== 'KeyF' || e.repeat) return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (isTypingTarget(e.target)) return;
  e.preventDefault();
  setCanvasFlip(true);
});
document.addEventListener('keyup', e => {
  if (e.code === 'KeyF') setCanvasFlip(false);
});
window.addEventListener('blur', () => { stagePointers.clear(); setCanvasFlip(false); });
document.getElementById('canvas-stage').addEventListener('pointerdown', e => stagePointers.add(e.pointerId), true);
['pointerup', 'pointercancel'].forEach(type => {
  // このあとに届く mouseup・touchend の処理が済んでから切り替える
  window.addEventListener(type, e => {
    if (stagePointers.delete(e.pointerId)) setTimeout(applyCanvasFlip, 0);
  }, true);
});

btnFlipView.addEventListener('pointerdown', e => {
  e.preventDefault();
  try { btnFlipView.setPointerCapture(e.pointerId); } catch (err) { /* 捕捉できなくても押している間は効く */ }
  setCanvasFlip(true);
});
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => {
  btnFlipView.addEventListener(type, () => setCanvasFlip(false));
});
btnFlipView.addEventListener('contextmenu', e => e.preventDefault());

// ── テンプレート図形メニュー ──────────────────────────
const shapeMenu = document.getElementById('shape-menu');
const shapeMenuBtn = document.getElementById('btn-shape-menu');
const shapeMenuDropdown = document.getElementById('shape-menu-dropdown');

function updateShapeMenuUI() {
  shapeMenuBtn.classList.toggle('active', currentTool === 'shape');
  document.querySelectorAll('.shape-opt[data-shape]').forEach(b => {
    const matches = currentTool === 'shape' && b.dataset.shape === shapeType && (b.dataset.fill === '1') === shapeFill;
    b.classList.toggle('active', matches);
  });
}

function closeShapeMenu() {
  shapeMenuDropdown.style.display = 'none';
}

// クリックを document まで届かせて、ほかの小窓（道具バーの「選択」など）やメニューを閉じさせる。
// 図形メニュー自身は、下の「外を押したら閉じる」で中のクリックを除いているので閉じない
shapeMenuBtn.addEventListener('click', () => {
  shapeMenuDropdown.style.display = shapeMenuDropdown.style.display === 'none' ? 'flex' : 'none';
});

document.querySelectorAll('.shape-opt[data-shape]').forEach(b => {
  b.addEventListener('click', () => {
    shapeType = b.dataset.shape;
    shapeFill = b.dataset.fill === '1';
    currentTool = 'shape';
    document.querySelectorAll('.tool-btn').forEach(x => x.classList.remove('active'));
    updateDrawStyleVisibility();
    updateCanvasCursor();
    updateHeaderStatus();
    updateShapeMenuUI();
    closeShapeMenu();
  });
});

document.addEventListener('click', e => {
  if (!shapeMenu.contains(e.target)) closeShapeMenu();
});

// ── グリッドサイズ ────────────────────────────────────
const bothSlider = document.getElementById('both-slider');
const colsSlider = document.getElementById('cols-slider');
const rowsSlider = document.getElementById('rows-slider');
const bothVal = document.getElementById('both-val');
const colsVal = document.getElementById('cols-val');
const rowsVal = document.getElementById('rows-val');

const MAX_GRID = 1024;
function clampSize(v) { return Math.max(4, Math.min(MAX_GRID, Math.round(v) || 4)); }

function setSizeAll(v) {
  bothSlider.value = v; bothVal.value = v;
  colsSlider.value = v; colsVal.value = v;
  rowsSlider.value = v; rowsVal.value = v;
}

function syncBothDisplay() {
  const c = parseInt(colsSlider.value), r = parseInt(rowsSlider.value);
  if (c === r) {
    bothSlider.value = c;
    bothVal.value = c;
  } else {
    bothSlider.value = Math.max(c, r);
    bothVal.value = '';
    bothVal.placeholder = '-';
  }
}

function updatePresetHighlight() {
  const c = parseInt(colsSlider.value), r = parseInt(rowsSlider.value);
  document.querySelectorAll('.preset-btn').forEach(b => {
    const s = parseInt(b.dataset.size);
    b.classList.toggle('active', s === c && s === r);
  });
}

document.querySelectorAll('.preset-btn').forEach(b => {
  b.addEventListener('click', () => {
    const v = parseInt(b.dataset.size);
    setSizeAll(v);
    pushFramesHistory(); // 大きさは全部のコマに関わる
    initCells(v, v, true);
    resizeCanvases();
    updatePresetHighlight();
  });
});

bothSlider.addEventListener('input', () => {
  const v = bothSlider.value;
  bothVal.value = v;
  colsSlider.value = v; colsVal.value = v;
  rowsSlider.value = v; rowsVal.value = v;
});
bothVal.addEventListener('change', () => {
  const v = clampSize(bothVal.value);
  bothVal.value = v; bothSlider.value = v;
  colsSlider.value = v; colsVal.value = v;
  rowsSlider.value = v; rowsVal.value = v;
});

colsSlider.addEventListener('input', () => { colsVal.value = colsSlider.value; syncBothDisplay(); });
colsVal.addEventListener('change', () => {
  const v = clampSize(colsVal.value);
  colsVal.value = v; colsSlider.value = v; syncBothDisplay();
});

rowsSlider.addEventListener('input', () => { rowsVal.value = rowsSlider.value; syncBothDisplay(); });
rowsVal.addEventListener('change', () => {
  const v = clampSize(rowsVal.value);
  rowsVal.value = v; rowsSlider.value = v; syncBothDisplay();
});

document.getElementById('btn-resize').addEventListener('click', () => {
  pushFramesHistory(); // 大きさは全部のコマに関わる
  initCells(parseInt(colsSlider.value), parseInt(rowsSlider.value), true);
  resizeCanvases();
  updatePresetHighlight();
});

// ── グリッド表示切替 ──────────────────────────────────
// グリッド線の表示・非表示は、このブラウザに記憶して次に開いたときも同じにする
const SHOW_GRID_KEY = 'pixelart-show-grid';
const showGridCheckbox = document.getElementById('show-grid');
try {
  if (localStorage.getItem(SHOW_GRID_KEY) === '0') { showGridCheckbox.checked = false; showGrid = false; }
} catch (err) { /* 読めなければ表示する */ }
showGridCheckbox.addEventListener('change', () => {
  showGrid = showGridCheckbox.checked;
  try { localStorage.setItem(SHOW_GRID_KEY, showGrid ? '1' : '0'); } catch (err) { /* 覚えられなくても切り替えはできる */ }
  drawGrid();
});

// 中心線の表示・非表示は、このブラウザに記憶して次に開いたときも同じにする
const SHOW_CENTER_LINES_KEY = 'pixelart-show-center-lines';
const showCenterLinesCheckbox = document.getElementById('show-center-lines');
try {
  if (localStorage.getItem(SHOW_CENTER_LINES_KEY) === '0') showCenterLinesCheckbox.checked = false;
} catch (err) { /* 読めなければ表示する */ }
updateCenterLines();
showCenterLinesCheckbox.addEventListener('change', () => {
  try { localStorage.setItem(SHOW_CENTER_LINES_KEY, showCenterLinesCheckbox.checked ? '1' : '0'); } catch (err) { /* 覚えられなくても切り替えはできる */ }
  updateCenterLines();
});

// ── 定規と列・行の強調 ────────────────────────────────
// キャンバスエリアの上（列）と左（行）に、左上を(1,1)とするマス番号の定規を出す。
// 定規はスクロールや拡大縮小に合わせて描き直し、数字の間隔は倍率に応じて間引く。
// 列・行は別々に、1本または範囲で強調でき、パネルの入力欄か定規のクリック・ドラッグで選ぶ。
const canvasStage = document.getElementById('canvas-stage');
const rulerTop = document.getElementById('ruler-top');
const rulerLeft = document.getElementById('ruler-left');
const rulerCorner = document.getElementById('ruler-corner');
const colHighlight = document.getElementById('col-highlight');
const rowHighlight = document.getElementById('row-highlight');
const colRangeInput = document.getElementById('col-range-input');
const rowRangeInput = document.getElementById('row-range-input');
const SHOW_RULERS_KEY = 'pixelart-show-rulers';
// 数字の間隔の候補（マス数）。数字どうしが重ならない一番細かいものを使う
const RULER_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500];
const RULER_W = 28; // 左の定規の幅（4桁の数字が入る）
const RULER_H = 18; // 上の定規の高さ

// 強調中の範囲（1始まり、両端を含む）。nullなら強調なし
const lineHighlight = { col: null, row: null };
// 保持した強調（鍵を押して残したもの）。列・行それぞれ {start, end} の一覧。このブラウザに覚えておく
const KEPT_LINES_KEY = 'pixelart-kept-lines';
const validRange = r => r && Number.isInteger(r.start) && Number.isInteger(r.end) && r.start >= 1 && r.end >= r.start;
let keptLines = { col: [], row: [] };
try {
  const k = JSON.parse(localStorage.getItem(KEPT_LINES_KEY));
  if (k) keptLines = { col: (k.col || []).filter(validRange), row: (k.row || []).filter(validRange) };
} catch (err) { /* 読めなければ空 */ }
const keptLayer = document.getElementById('kept-highlights');
const rulerLocks = document.getElementById('ruler-locks');
// 鍵の絵（閉じた鍵＝保持中、開いた鍵＝押すと保持する）
const LOCK_SVG = '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><rect x="2" y="5.5" width="8" height="5.5" rx="1" fill="currentColor"/><path d="M3.8 5.5V3.9a2.2 2.2 0 0 1 4.4 0v1.6" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
const UNLOCK_SVG = '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><rect x="2" y="5.5" width="8" height="5.5" rx="1" fill="currentColor"/><path d="M3.8 5.5V3.9a2.2 2.2 0 0 1 4.3-.7" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
document.getElementById('btn-keep-col').innerHTML = UNLOCK_SVG;
document.getElementById('btn-keep-row').innerHTML = UNLOCK_SVG;
const sameRange = (a, b) => !!(a && b && a.start === b.start && a.end === b.end);
// 目の絵（保持中の強調の表示・非表示の切り替え）
const EYE_SVG = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>';
const EYE_OFF_SVG = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.45"/><path d="M2.5 13.5l11-11" stroke="currentColor" stroke-width="1.4"/></svg>';
// 表示している（隠していない）保持中の強調
const shownKept = axis => keptLines[axis].filter(k => !k.hidden);
const isKept = (axis, r) => keptLines[axis].some(k => sameRange(k, r));
function saveKeptLines() {
  try { localStorage.setItem(KEPT_LINES_KEY, JSON.stringify(keptLines)); } catch (err) { /* 覚えられなくても使える */ }
}
// 今の強調を保持する（保持したら、次の列・行を選べるよう今の強調は空にする）
function keepLine(axis, range) {
  if (!range) return;
  if (!isKept(axis, range)) {
    keptLines[axis].push({ start: range.start, end: range.end });
    keptLines[axis].sort((a, b) => a.start - b.start || a.end - b.end);
    saveKeptLines();
  }
  (axis === 'col' ? colRangeInput : rowRangeInput).value = '';
  setLineHighlight(axis, null);
  renderKeptLines();
}
function releaseLine(axis, range) {
  keptLines[axis] = keptLines[axis].filter(k => !sameRange(k, range));
  saveKeptLines();
  renderKeptLines();
  updateLineHighlights();
}
// 保持中の強調を、表示する・隠す（保持したまま、キャンバスと定規から消す）
function toggleKeptVisible(axis, range) {
  const k = keptLines[axis].find(x => sameRange(x, range));
  if (!k) return;
  if (k.hidden) delete k.hidden; else k.hidden = true;
  saveKeptLines();
  renderKeptLines();
  updateLineHighlights();
}
// 小窓の「保持中」の一覧。1つずつ1行で並べ、左の鍵で保持をやめ、右の目で表示・非表示を切り替える
function renderKeptLines() {
  ['col', 'row'].forEach(axis => {
    const box = document.getElementById(`kept-${axis}`);
    box.innerHTML = '';
    keptLines[axis].forEach(r => {
      const row = document.createElement('div');
      row.className = 'kept-item' + (r.hidden ? ' hidden' : '');
      const release = document.createElement('button');
      release.className = 'kept-release';
      release.title = 'この強調の保持をやめる';
      release.innerHTML = LOCK_SVG;
      release.addEventListener('click', () => releaseLine(axis, r));
      const label = document.createElement('span');
      label.className = 'kept-label';
      label.textContent = formatLineRange(r);
      const eye = document.createElement('button');
      eye.className = 'kept-eye';
      eye.title = r.hidden ? 'この強調を表示する' : 'この強調を隠す（保持はしたまま）';
      eye.innerHTML = r.hidden ? EYE_OFF_SVG : EYE_SVG;
      eye.addEventListener('click', () => toggleKeptVisible(axis, r));
      row.append(release, label, eye);
      box.appendChild(row);
    });
    document.getElementById(`kept-row-${axis}`).style.display = keptLines[axis].length ? '' : 'none';
  });
  document.getElementById('kept-lines').style.display = keptLines.col.length || keptLines.row.length ? '' : 'none';
}
let rulerHover = null; // カーソルのあるマス {col, row}（0始まり）
let rulerDrawPending = false;

// 「60」「60-80」「８０〜６０」などを {start, end} にする。空ならnull、読めなければfalse。
function parseLineRange(text) {
  const t = text.normalize('NFKC').replace(/\s/g, ''); // 全角数字・記号を半角にそろえる
  if (!t) return null;
  const m = t.match(/^(\d+)(?:[-~〜ー:]+(\d+))?$/);
  if (!m) return false;
  let a = parseInt(m[1], 10), b = m[2] ? parseInt(m[2], 10) : a;
  if (a > b) [a, b] = [b, a];
  if (a < 1) return false;
  return { start: a, end: b };
}

function formatLineRange(r) {
  return r ? (r.start === r.end ? String(r.start) : `${r.start}-${r.end}`) : '';
}

// 強調をキャンバス上の帯として表示する。キャンバスに対する割合で置くので、
// 拡大縮小してもそのまま追従する。範囲がキャンバスをはみ出す分は切り詰める。
function updateLineHighlights() {
  const place = (el, range, total, vertical) => {
    const visible = range && range.start <= total;
    el.style.display = visible ? '' : 'none';
    if (!visible) return;
    const start = (range.start - 1) / total * 100;
    const size = (Math.min(range.end, total) - range.start + 1) / total * 100;
    if (vertical) {
      Object.assign(el.style, { left: start + '%', width: size + '%', top: '0', height: '100%' });
    } else {
      Object.assign(el.style, { top: start + '%', height: size + '%', left: '0', width: '100%' });
    }
  };
  place(colHighlight, lineHighlight.col, cols, true);
  place(rowHighlight, lineHighlight.row, rows, false);
  // 保持した強調も同じように帯で出す
  keptLayer.innerHTML = '';
  [['col', cols, true], ['row', rows, false]].forEach(([axis, total, vertical]) => {
    shownKept(axis).forEach(r => {
      if (r.start > total) return;
      const el = document.createElement('div');
      el.className = 'line-highlight kept';
      keptLayer.appendChild(el);
      place(el, r, total, vertical);
    });
  });
  rulerCorner.classList.toggle('has-highlight', !!(lineHighlight.col || lineHighlight.row));
  document.getElementById('btn-keep-col').disabled = !lineHighlight.col;
  document.getElementById('btn-keep-row').disabled = !lineHighlight.row;
  scheduleRulerDraw();
}

function setLineHighlight(axis, range) {
  lineHighlight[axis] = range;
  const input = axis === 'col' ? colRangeInput : rowRangeInput;
  if (document.activeElement !== input) input.value = formatLineRange(range);
  input.classList.remove('invalid');
  updateLineHighlights();
}

[['col', colRangeInput], ['row', rowRangeInput]].forEach(([axis, input]) => {
  input.addEventListener('input', () => {
    const range = parseLineRange(input.value);
    input.classList.toggle('invalid', range === false);
    if (range === false) return; // 入力途中の読めない値では今の強調を保つ
    lineHighlight[axis] = range;
    updateLineHighlights();
  });
  // 入力欄から離れたら、読める値なら「60-80」の形に整える
  input.addEventListener('blur', () => {
    if (parseLineRange(input.value) !== false) input.value = formatLineRange(lineHighlight[axis]);
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') input.blur();
    e.stopPropagation(); // 入力中の文字でツールが切り替わらないようにする
  });
});

function clearLineHighlights() {
  setLineHighlight('col', null);
  setLineHighlight('row', null);
}
document.getElementById('btn-line-clear').addEventListener('click', clearLineHighlights);
rulerCorner.addEventListener('click', clearLineHighlights);
document.getElementById('btn-keep-col').addEventListener('click', () => keepLine('col', lineHighlight.col));
document.getElementById('btn-keep-row').addEventListener('click', () => keepLine('row', lineHighlight.row));
document.getElementById('btn-kept-clear').addEventListener('click', () => {
  keptLines = { col: [], row: [] };
  saveKeptLines();
  renderKeptLines();
  updateLineHighlights();
});
renderKeptLines();

// ── 定規の描画 ──
function scheduleRulerDraw() {
  if (rulerDrawPending) return;
  rulerDrawPending = true;
  requestAnimationFrame(() => {
    rulerDrawPending = false;
    drawRulers();
  });
}

// 定規のキャンバスを表示サイズ×画面の解像度に合わせ、CSSピクセルで描けるようにする
function prepareRulerCanvas(cv) {
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
  }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

function drawRulers() {
  if (canvasStage.classList.contains('no-rulers')) return;
  const css = getComputedStyle(document.documentElement);
  const colors = {
    text: css.getPropertyValue('--text-muted').trim() || '#888',
    tick: css.getPropertyValue('--border-strong').trim() || '#ccc',
    accent: css.getPropertyValue('--accent').trim() || '#333',
  };
  const cell = cellPx() * zoom; // 画面上での1マスの大きさ
  const layout = layoutRulers();
  if (layout.top) {
    drawRuler(rulerTop, cols, cell, layout.top.offset,
      lineHighlight.col, rulerHover && rulerHover.col, true, colors, shownKept('col'));
  }
  if (layout.left) {
    drawRuler(rulerLeft, rows, cell, layout.left.offset,
      lineHighlight.row, rulerHover && rulerHover.row, false, colors, shownKept('row'));
  }
  placeRulerLocks(layout, cell);
}

// 定規の上の鍵ボタン：今の強調には開いた鍵（押すと保持）、保持した強調には閉じた鍵（押すと保持をやめる）を、
// その列・行の真ん中に小さく出す。見えている所の分だけ作る
function placeRulerLocks(layout, cell) {
  rulerLocks.innerHTML = '';
  const add = (axis, range, kept, horizontal) => {
    const lay = horizontal ? layout.top : layout.left;
    const ruler = horizontal ? rulerTop : rulerLeft;
    const count = horizontal ? cols : rows;
    if (!lay || !range || range.start > count) return;
    const length = horizontal ? ruler.offsetWidth : ruler.offsetHeight;
    let center = lay.offset + ((range.start - 1) + (Math.min(range.end, count) - range.start + 1) / 2) * cell;
    if (horizontal && canvasFlipped) center = length - center;
    if (center < 0 || center > length) return; // 見えていない
    const b = document.createElement('button');
    b.className = 'ruler-lock' + (kept ? ' kept' : '');
    b.innerHTML = kept ? LOCK_SVG : UNLOCK_SVG;
    const label = `${horizontal ? '列' : '行'} ${formatLineRange(range)}`;
    b.title = kept ? `${label}の保持をやめる` : `${label}の強調を保持する`;
    const size = 14;
    if (horizontal) {
      b.style.left = `${ruler.offsetLeft + center - size / 2}px`;
      b.style.top = `${ruler.offsetTop + (RULER_H - size) / 2}px`;
    } else {
      b.style.left = `${ruler.offsetLeft + (RULER_W - size) / 2}px`;
      b.style.top = `${ruler.offsetTop + center - size / 2}px`;
    }
    b.addEventListener('pointerdown', e => e.stopPropagation());
    b.addEventListener('click', () => (kept ? releaseLine(axis, range) : keepLine(axis, range)));
    rulerLocks.appendChild(b);
  };
  // 隠している保持中の強調には、定規の鍵も出さない（小窓の一覧から表示に戻せる）
  shownKept('col').forEach(r => add('col', r, true, true));
  shownKept('row').forEach(r => add('row', r, true, false));
  if (lineHighlight.col && !isKept('col', lineHighlight.col)) add('col', lineHighlight.col, false, true);
  if (lineHighlight.row && !isKept('row', lineHighlight.row)) add('row', lineHighlight.row, false, false);
}

// 定規をキャンバスの上辺・左辺に付けて置く。キャンバスの端が見えている範囲の外に
// 出たときは、見えている範囲の端で止めて見え続けるようにする。
// 戻り値のoffsetは、定規の端から見たキャンバスの端の位置（描画に使う）。
function layoutRulers() {
  const stage = canvasStage.getBoundingClientRect();
  const areaRect = canvasArea.getBoundingClientRect();
  // スクロールバーを除いた、実際に見えている範囲
  const aL = areaRect.left + canvasArea.clientLeft, aT = areaRect.top + canvasArea.clientTop;
  const aR = aL + canvasArea.clientWidth, aB = aT + canvasArea.clientHeight;
  const w = wrap.getBoundingClientRect();
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const place = (el, x, y, width, height) => {
    Object.assign(el.style, {
      display: 'block',
      left: (x - stage.left) + 'px', top: (y - stage.top) + 'px',
      width: width + 'px', height: height + 'px',
    });
  };
  const hide = el => { el.style.display = 'none'; };

  const topY = clamp(w.top - RULER_H, aT, aB - RULER_H);
  const leftX = clamp(w.left - RULER_W, aL, aR - RULER_W);
  // キャンバスが見えている範囲（縦横どちらかでも見えていなければ定規も出さない）
  const visX1 = Math.max(w.left, aL), visX2 = Math.min(w.right, aR);
  const visY1 = Math.max(w.top, aT), visY2 = Math.min(w.bottom, aB);
  const visible = visX2 > visX1 && visY2 > visY1;

  const result = { top: null, left: null };
  if (visible) {
    place(rulerTop, visX1, topY, visX2 - visX1, RULER_H);
    place(rulerLeft, leftX, visY1, RULER_W, visY2 - visY1);
    place(rulerCorner, leftX, topY, RULER_W, RULER_H);
    // 左右反転して見ている間は、右端から測る（drawRuler も右から左へ描く）
    result.top = { offset: canvasFlipped ? visX2 - w.right : w.left - visX1 };
    result.left = { offset: w.top - visY1 };
  } else {
    hide(rulerTop);
    hide(rulerLeft);
    hide(rulerCorner);
  }
  return result;
}

// horizontal: 上の定規（列）ならtrue。offset: 定規の端から見たキャンバスの端の位置
function drawRuler(cv, count, cell, offset, range, hover, horizontal, colors, kept = []) {
  const { ctx, w, h } = prepareRulerCanvas(cv);
  const length = horizontal ? w : h;
  const thick = horizontal ? h : w;
  const mirrored = horizontal && canvasFlipped; // 左右反転して見ている間は、列の番号も右から左へ並べる
  // 定規の向きに関係なく「長さ方向の位置 pos・幅方向の位置 across」で矩形を塗る
  const fill = (pos, size, across, depth) => {
    if (mirrored) pos = length - pos - size;
    if (horizontal) ctx.fillRect(pos, across, size, depth);
    else ctx.fillRect(across, pos, depth, size);
  };

  // 保持した強調・強調中の範囲とカーソル位置
  ctx.fillStyle = 'rgba(255, 190, 0, 0.3)';
  kept.forEach(k => {
    if (k.start <= count) fill(offset + (k.start - 1) * cell, (Math.min(k.end, count) - k.start + 1) * cell, 0, thick);
  });
  if (range && range.start <= count) {
    ctx.fillStyle = 'rgba(255, 190, 0, 0.45)';
    fill(offset + (range.start - 1) * cell, (Math.min(range.end, count) - range.start + 1) * cell, 0, thick);
  }
  if (hover != null && hover >= 0 && hover < count) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.10)';
    fill(offset + hover * cell, Math.max(1, cell), 0, thick);
  }

  // 数字が重ならない間隔を選ぶ（上は4桁の数字の幅、左は文字の高さが目安）
  const minGap = horizontal ? 28 : 16;
  const step = RULER_STEPS.find(s => s * cell >= minGap) || RULER_STEPS[RULER_STEPS.length - 1];
  // 画面に見えている範囲のマスだけを描く
  const first = Math.max(0, Math.floor(-offset / cell));
  const last = Math.min(count - 1, Math.ceil((length - offset) / cell));

  ctx.fillStyle = colors.tick;
  for (let i = first; i <= last + 1 && i <= count; i++) {
    const pos = Math.round(offset + i * cell);
    const labeled = (i + 1) % step === 0 || i === 0; // マスi（0始まり）の左端・上端
    if (cell >= 4 || labeled) {
      const depth = labeled ? thick * 0.45 : thick * 0.2;
      fill(pos, 1, thick - depth, depth);
    }
  }

  ctx.fillStyle = colors.text;
  ctx.font = '9px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // 1番は常に出したいが、次の数字（stepの倍数）と近すぎて重なるときは省く
  const showOne = step === 1 || (step - 1) * cell >= minGap;
  for (let i = first; i <= last; i++) {
    const n = i + 1;
    if (n === 1 ? !showOne : n % step !== 0) continue;
    const center = offset + (i + 0.5) * cell;
    if (horizontal) ctx.fillText(String(n), mirrored ? length - center : center, h * 0.36);
    else ctx.fillText(String(n), w * 0.42, center);
  }
}

// ── 定規のクリック・ドラッグで強調する ──
function rulerIndexAt(e, horizontal) {
  const cell = cellPx() * zoom;
  const wrapRect = unflippedRect(wrap);
  const pos = horizontal ? unflipX(e.clientX) - wrapRect.left : e.clientY - wrapRect.top;
  const count = horizontal ? cols : rows;
  return Math.max(1, Math.min(count, Math.floor(pos / cell) + 1));
}

// 定規をドラッグ中の状態。ピンチのつもりで触れた1本目が強調を変えてしまった場合に、
// 少しの間なら元に戻せるよう、触れる前の強調を覚えておく。
let rulerDrag = null; // {axis, before, time, end}

function cancelRulerDrag() {
  if (!rulerDrag) return;
  const { axis, before, time, end } = rulerDrag;
  end();
  if (performance.now() - time < PINCH_GRACE_MS) setLineHighlight(axis, before);
}

[[rulerTop, 'col', true], [rulerLeft, 'row', false]].forEach(([cv, axis, horizontal]) => {
  cv.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !started || rulerDrag) return;
    e.preventDefault();
    const current = lineHighlight[axis];
    const at = rulerIndexAt(e, horizontal);
    // Shift＋クリックは今の強調の端からその位置までを範囲にする
    const anchor = e.shiftKey && current ? current.start : at;
    const apply = end => setLineHighlight(axis, { start: Math.min(anchor, end), end: Math.max(anchor, end) });
    const before = current;
    apply(at);
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* 捕捉できなくてもクリックは効く */ }
    const onMove = ev => { if (ev.pointerId === e.pointerId) apply(rulerIndexAt(ev, horizontal)); };
    const onUp = () => {
      cv.removeEventListener('pointermove', onMove);
      cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointercancel', onUp);
      rulerDrag = null;
    };
    rulerDrag = { axis, before, time: performance.now(), end: onUp };
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointercancel', onUp);
  });
});

// カーソルのあるマスを定規に示す
cOv.addEventListener('mousemove', e => {
  const { col, row } = getCell(e);
  if (!rulerHover || rulerHover.col !== col || rulerHover.row !== row) {
    rulerHover = { col, row };
    scheduleRulerDraw();
  }
});
cOv.addEventListener('mouseleave', () => {
  rulerHover = null;
  scheduleRulerDraw();
});

// ── 定規の表示切替 ──
const showRulersCheckbox = document.getElementById('show-rulers');
function setRulersVisible(visible) {
  canvasStage.classList.toggle('no-rulers', !visible);
  showRulersCheckbox.checked = visible;
  scheduleRulerDraw();
}
showRulersCheckbox.addEventListener('change', () => {
  setRulersVisible(showRulersCheckbox.checked);
  try { localStorage.setItem(SHOW_RULERS_KEY, showRulersCheckbox.checked ? '1' : '0'); } catch (err) { /* 記憶できなくても切り替えはできる */ }
});
try {
  if (localStorage.getItem(SHOW_RULERS_KEY) === '0') {
    canvasStage.classList.add('no-rulers');
    showRulersCheckbox.checked = false;
  }
} catch (err) { /* 読めなければ表示する */ }

// スクロールや表示領域の大きさが変わったら描き直す
// （拡大縮小・グリッドサイズの変更はupdateGridOverlayから呼ばれる）
// スクロール中はキャンバスに遅れず付いていくよう、待たずにその場で描き直す
canvasArea.addEventListener('scroll', () => drawRulers(), { passive: true });
new ResizeObserver(scheduleRulerDraw).observe(canvasArea);

// ── ズーム ────────────────────────────────────────────
// 大きなグリッドを全体表示できるよう、縮小は10%まで許可する
// 拡大の上限は、キャンバスの大きさで変える：1ドットが画面で MAX_DOT_ON_SCREEN ピクセルになるまで
// （ただし最低でも MAX_ZOOM＝1000%）。1024×1024 なら 6400%、512×512 なら 3200%、64×64 以下は 1000%
const MIN_ZOOM = 0.1, MAX_ZOOM = 10;
const MAX_DOT_ON_SCREEN = 64;
function maxZoom() { return Math.max(MAX_ZOOM, MAX_DOT_ON_SCREEN / cellPx()); }
function setZoom(z) {
  zoom = Math.max(MIN_ZOOM, Math.min(maxZoom(), z));
  applyCanvasDisplaySize();
  zoomLabel.textContent = Math.round(zoom * 100) + '%';
  statZoom.textContent = zoomLabel.textContent;
  updateGridOverlay(); // 1マスの表示サイズが変わるのでグリッド線も追従させる
  updateScrollPadding();
}
// 指定した画面上の点（clientX, clientY）の下にあるマスが、拡大縮小のあとも同じ場所に留まるようにする
// パディング量がzoomに応じて非線形に変わる（updateScrollPadding参照）ため、
// スクロール量を比率計算で求めることはできない。ズーム前後で実際に
// レイアウトされたwrapの画面上の位置を測定し、スクロール位置を補正する。
function zoomAround(newZoom, clientX, clientY) {
  const oldZoom = zoom;
  clientX = unflipX(clientX);
  const wrapRectBefore = unflippedRect(wrap);
  // その点の下のセル座標（zoomに依存しない値）を記録
  const contentX = (clientX - wrapRectBefore.left) / oldZoom;
  const contentY = (clientY - wrapRectBefore.top) / oldZoom;

  setZoom(newZoom); // zoomは内部でMIN_ZOOM〜maxZoom()にクランプされる

  const wrapRectAfter = unflippedRect(wrap);
  canvasArea.scrollLeft += wrapRectAfter.left - (clientX - contentX * zoom);
  canvasArea.scrollTop  += wrapRectAfter.top - (clientY - contentY * zoom);
}
// ボタンやキーでの拡大縮小は、見えている範囲の真ん中を中心にする
function zoomAroundCenter(newZoom) {
  const r = canvasArea.getBoundingClientRect();
  zoomAround(newZoom, r.left + canvasArea.clientWidth / 2, r.top + canvasArea.clientHeight / 2);
}
// 全体表示：キャンバス全体が見える大きさにして、真ん中に置く
function fitAndCenter() {
  fitCanvasToView();
  centerCanvas();
}
document.getElementById('btn-zoom-in').addEventListener('click',  () => zoomAroundCenter(zoom * 1.5));
document.getElementById('btn-zoom-out').addEventListener('click', () => zoomAroundCenter(zoom / 1.5));
document.getElementById('btn-zoom-fit').addEventListener('click', fitAndCenter);
// 倍率の数字を押すと100%に戻す
zoomLabel.addEventListener('click', () => zoomAroundCenter(1));

// Ctrl＋0：全体表示／Ctrl＋1：100%／Ctrl＋＋・Ctrl＋−：拡大・縮小（ブラウザ自体の拡大縮小の代わりに効かせる）
// 日本語キーボードの「＋」は「;」のキーなので、それも拡大として扱う
const ZOOM_KEYS = {
  Equal: 'in', Semicolon: 'in', NumpadAdd: 'in',
  Minus: 'out', NumpadSubtract: 'out',
  Digit0: 'fit', Numpad0: 'fit',
  Digit1: 'reset', Numpad1: 'reset',
};
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || !started) return;
  if (isTypingTarget(e.target)) return;
  const act = ZOOM_KEYS[e.code];
  if (!act) return;
  e.preventDefault();
  if (act === 'in') zoomAroundCenter(zoom * 1.5);
  else if (act === 'out') zoomAroundCenter(zoom / 1.5);
  else if (act === 'fit') fitAndCenter();
  else zoomAroundCenter(1);
});

// マウスホイールズーム（カーソル位置を中心に拡縮する）
// パソコンのタッチパッドのピンチもCtrl付きのホイールとして届くので、ここで扱う。
// 定規の上でも効くよう、定規を含むキャンバス全体（canvas-stage）で受け取る。
// Shift＋クリックの直線を予告している間は、ホイールで線を曲げる（Shift＋ホイールの横スクロールの代わりに）
let bendWheelAcc = 0;
const BEND_STEP = 0.05, BEND_MAX = 1;
function bendShiftLine(e) {
  // Shift を押すと、ブラウザによってはホイールが横向き（deltaX）で届く
  const raw = e.deltaY || e.deltaX;
  const delta = raw * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 100 : 1);
  let notches;
  if (Math.abs(delta) >= 50) { notches = Math.sign(delta); bendWheelAcc = 0; } // マウスのホイールは1目盛りずつ
  else { // タッチパッドの細かい動きはためてから
    bendWheelAcc += delta;
    notches = Math.trunc(bendWheelAcc / 50);
    bendWheelAcc -= notches * 50;
  }
  if (!notches) return;
  const next = Math.round((shiftBend + notches * BEND_STEP) * 100) / 100;
  shiftBend = Math.max(-BEND_MAX, Math.min(BEND_MAX, next));
  refreshModifierPreview();
}
document.getElementById('canvas-stage').addEventListener('wheel', e => {
  if (!e.ctrlKey && !e.metaKey && e.shiftKey && e.target === cOv && shiftLineActive(e)) {
    e.preventDefault();
    bendShiftLine(e);
    return;
  }
  if (!e.ctrlKey && !e.metaKey) {
    // 定規はスクロールしない要素なので、上での2本指スクロールやホイールをキャンバスに回す
    if (e.target.closest('.ruler, .ruler-corner')) {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 20 : 1;
      canvasArea.scrollLeft += (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit;
      canvasArea.scrollTop += (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit;
    }
    return;
  }
  e.preventDefault();
  const delta = -e.deltaY * (e.deltaMode === 1 ? 20 : 1);
  const factor = 1 + Math.min(Math.abs(delta) * 0.002, 0.15);
  zoomAround(delta > 0 ? zoom * factor : zoom / factor, e.clientX, e.clientY);
}, {passive: false});

// ── 右クリックドラッグでパン ──────────────────────────
let isPanning = false;
let panStartX = 0, panStartY = 0;
let scrollStartX = 0, scrollStartY = 0;

canvasArea.addEventListener('mousedown', e => {
  if (e.button !== 2) return;
  e.preventDefault();
  isPanning = true;
  panStartX = e.clientX;
  panStartY = e.clientY;
  scrollStartX = canvasArea.scrollLeft;
  scrollStartY = canvasArea.scrollTop;
  canvasArea.style.cursor = 'grabbing';
});

document.addEventListener('mousemove', e => {
  if (!isPanning) return;
  canvasArea.scrollLeft = scrollStartX - (e.clientX - panStartX) * (canvasFlipped ? -1 : 1);
  canvasArea.scrollTop  = scrollStartY - (e.clientY - panStartY);
});

document.addEventListener('mouseup', e => {
  if (e.button !== 2 || !isPanning) return;
  isPanning = false;
  canvasArea.style.cursor = '';
});

canvasArea.addEventListener('contextmenu', e => e.preventDefault());

// ── クリア ────────────────────────────────────────────
// 「編集」メニューの「今のレイヤーをクリア」と、上の2段目の「レイヤーをクリア」
document.getElementById('btn-opt-clear').addEventListener('click', () => document.getElementById('btn-clear').click());
document.getElementById('btn-clear').addEventListener('click', () => {
  if (!started || activeLayerLocked()) return;
  pushHistory();
  const layer = layers[activeLayerIndex];
  layer.cells = makeCells(cols, rows);
  syncActiveCells();
  drawCells();
  updateLayerPanel();
});

// ── ファイルメニュー ──────────────────────────────────
// 「保存」「クラウド保存」のように入れ子のサブメニューを持つドロップダウン。
// cloud.js（クラウド保存・ギャラリー・ログイン）からも window.closeFileMenu()
// として呼び出され、操作後にメニュー全体を閉じるのに使われる。
const fileMenu = document.getElementById('file-menu');
const btnFileMenu = document.getElementById('btn-file-menu');
const fileDropdown = document.getElementById('file-dropdown');
const btnMenuSave = document.getElementById('btn-menu-save');
const saveSubdropdown = document.getElementById('save-subdropdown');

const btnCloudSaveMenu = document.getElementById('btn-cloud-save');
const cloudSaveDropdown = document.getElementById('cloud-save-dropdown');

// サブメニュー（保存・クラウド保存）を出す・しまう。出している間は親の項目に色を付ける
function setSubmenuOpen(trigger, sub, open) {
  sub.style.display = open ? 'flex' : 'none';
  trigger.classList.toggle('open', open);
  if (!open && sub === saveSubdropdown) setSubmenuOpen(btnCloudSaveMenu, cloudSaveDropdown, false);
}
window.setSubmenuOpen = setSubmenuOpen; // cloud.js（クラウド保存）からも使う

function closeFileMenu() {
  fileDropdown.style.display = 'none';
  setSubmenuOpen(btnMenuSave, saveSubdropdown, false);
}
window.closeFileMenu = closeFileMenu;

// マウスでは、親の項目に乗せるだけで右横に中身を出し、同じ並びのほかの項目に移ったらしまう
// （指・Pencil では今までどおり押して開け閉めする）
function hoverSubmenu(trigger, sub, siblings) {
  trigger.addEventListener('pointerenter', e => {
    if (e.pointerType === 'mouse') setSubmenuOpen(trigger, sub, true);
  });
  siblings.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    const item = e.target.closest('.menu-item');
    if (item && item !== trigger && !sub.contains(item)) setSubmenuOpen(trigger, sub, false);
  });
}
hoverSubmenu(btnMenuSave, saveSubdropdown, fileDropdown);
hoverSubmenu(btnCloudSaveMenu, cloudSaveDropdown, saveSubdropdown);
// マウスで押したときは、乗せて開いた中身を閉じないようにする（指などでは開け閉めを切り替える）
function submenuClick(e, trigger, sub) {
  e.stopPropagation();
  const open = e.pointerType === 'mouse' ? true : sub.style.display === 'none';
  setSubmenuOpen(trigger, sub, open);
}
window.submenuClick = submenuClick;

btnFileMenu.addEventListener('click', e => {
  e.stopPropagation();
  if (fileDropdown.style.display === 'none') {
    fileDropdown.style.display = 'flex';
  } else {
    closeFileMenu();
  }
});

btnMenuSave.addEventListener('click', e => submenuClick(e, btnMenuSave, saveSubdropdown));

document.addEventListener('click', e => {
  if (!fileMenu.contains(e.target)) closeFileMenu();
});

// ── ダウンロード（PNG保存） ───────────────────────────
// 保存時に倍率を選ぶ。×1は1ドット＝1ピクセルで、ゲーム素材などにそのまま使える。
// ドット絵を半端な倍率で拡大するとドットの大きさが不ぞろいになったりぼやけたりするため、
// 倍率は整数に限る。選んだ倍率はこのブラウザに記憶する。
const PNG_SCALES = [1, 2, 4, 8, 16, 32];
const PNG_SCALE_KEY = 'pixelart-png-scale';
// 端末によっては大きすぎる画像を作れない（iPhoneのSafariは面積の上限が特に小さい）ため、
// どの端末でも作れる大きさまでに制限する
const PNG_MAX_SIDE = 8192;
const PNG_MAX_AREA = 4096 * 4096;
const pngExportModal = document.getElementById('png-export-modal');
const pngScaleGrid = document.getElementById('png-scale-grid');
let pngExportTransparent = false;
let pngExportScale = 1;
// 同じ倍率の選び方で、レイヤー付きの PSD も保存する（psd.js）。PSD の倍率は PNG とは別に覚える
let pngExportFormat = 'png'; // 'png' か 'psd'
const PSD_SCALE_KEY = 'pixelart-psd-scale';

// ── 選択範囲だけを保存する ──
// 範囲を選んでいるときは、保存の画面に「選択範囲だけ」が出る（最初はオン）。
// 選んだ所を囲む四角の大きさで書き出し、四角でない選択では、選んでいない所を透明（背景が白なら白）にする
const pngExportSelRow = document.getElementById('png-export-sel-row');
const pngExportSel = document.getElementById('png-export-sel');
const pngExportSelText = document.getElementById('png-export-sel-text');
// 書き出す範囲 { x, y, w, h, mask }（マスの単位）。mask は選択範囲（全体なら null）
function exportArea() {
  if (selectionMask && pngExportSel.checked) {
    const b = selectionBounds(selectionMask);
    if (b) return { ...b, mask: selectionMask };
  }
  return { x: 0, y: 0, w: cols, h: rows, mask: null };
}
const inExportArea = (area, r, c) => !area.mask || area.mask[area.y + r][area.x + c];

// 合成後の絵を1ドット＝1ピクセルで描いたキャンバスを作る（area を渡すとその範囲だけ）
function compositeCanvas(area = { x: 0, y: 0, w: cols, h: rows, mask: null }) {
  const cv = document.createElement('canvas');
  cv.width = area.w;
  cv.height = area.h;
  const ctx = cv.getContext('2d');
  for (let r = 0; r < area.h; r++) {
    for (let c = 0; c < area.w; c++) {
      if (!inExportArea(area, r, c)) continue;
      const color = compositeAt(area.y + r, area.x + c);
      if (color) {
        ctx.fillStyle = color;
        ctx.fillRect(c, r, 1, 1);
      }
    }
  }
  return cv;
}

function pngScaleAllowed(scale) {
  const a = exportArea();
  const w = a.w * scale, h = a.h * scale;
  return w <= PNG_MAX_SIDE && h <= PNG_MAX_SIDE && w * h <= PNG_MAX_AREA;
}

// 前回選んだ倍率。初めてのときは、PNG はこれまでの保存サイズ（約512px）、
// PSD は Live2D などで動かしやすい大きさ（約1024px）に近い倍率にする
function initialPngScale(key = PNG_SCALE_KEY, target = 512) {
  let saved = NaN;
  try { saved = parseInt(localStorage.getItem(key), 10); } catch (err) { /* 読めなければ既定値 */ }
  const a = exportArea();
  const side = Math.max(a.w, a.h);
  const wanted = PNG_SCALES.includes(saved)
    ? saved
    : PNG_SCALES.reduce((best, s) => Math.abs(side * s - target) < Math.abs(side * best - target) ? s : best);
  // 今のキャンバスでは大きすぎる場合は、作れる中で一番近い倍率にする
  return [...PNG_SCALES].reverse().find(s => s <= wanted && pngScaleAllowed(s)) || 1;
}

function buildPngScaleButtons() {
  pngScaleGrid.innerHTML = '';
  const area = exportArea();
  // 今の倍率が、選んだ範囲を変えたことで作れない大きさになったら、作れる中で一番大きい倍率にする
  if (!pngScaleAllowed(pngExportScale)) {
    pngExportScale = [...PNG_SCALES].reverse().find(s => s <= pngExportScale && pngScaleAllowed(s)) || 1;
  }
  PNG_SCALES.forEach(scale => {
    const b = document.createElement('button');
    const allowed = pngScaleAllowed(scale);
    b.className = scale === pngExportScale ? 'active' : '';
    b.disabled = !allowed;
    b.title = allowed ? '' : 'この端末では作れない大きさのため選べません';
    b.textContent = `×${scale}`;
    const size = document.createElement('span');
    size.textContent = `${area.w * scale}×${area.h * scale}px`;
    b.appendChild(size);
    b.addEventListener('click', () => {
      pngExportScale = scale;
      buildPngScaleButtons();
    });
    pngScaleGrid.appendChild(b);
  });
}

const pngExportHint = document.getElementById('png-export-hint');
function openPngExport(transparent, format = 'png') {
  closeFileMenu();
  if (!started) return;
  pngExportTransparent = transparent;
  pngExportFormat = format;
  // 範囲を選んでいるときだけ「選択範囲だけ」を出す（開くたびにオンに戻す）
  const selB = selectionMask ? selectionBounds(selectionMask) : null;
  pngExportSelRow.style.display = selB ? '' : 'none';
  pngExportSel.checked = !!selB;
  if (selB) pngExportSelText.textContent = `選択範囲だけ保存する（${selB.w}×${selB.h}）`;
  if (format === 'psd') {
    pngExportScale = initialPngScale(PSD_SCALE_KEY, 1024);
    document.getElementById('png-export-title').textContent = 'PSD保存（レイヤー付き）';
    pngExportHint.textContent = frames.length > 1
      ? 'Live2D に使うなら ×8 以上がおすすめです。保存するのは今のコマのレイヤーです'
      : 'Live2D に使うなら ×8 以上がおすすめです（小さいと動かしにくいため）';
  } else {
    pngExportScale = initialPngScale();
    document.getElementById('png-export-title').textContent = transparent ? 'PNG保存（背景を透明にする）' : 'PNG保存（背景は白）';
    pngExportHint.textContent = 'ゲーム素材には ×1（1ドット＝1ピクセル）がおすすめです';
  }
  buildPngScaleButtons();
  pngExportModal.style.display = 'flex';
}

// 作ったファイルをダウンロードさせる
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.download = name;
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// レイヤー付きの PSD を保存する。レイヤーの名前・順番・表示/非表示・不透明度をそのまま入れ、
// 1ドットを scale×scale ピクセルにぼかさず拡大する（psd.js）
function exportPsd(scale) {
  try { localStorage.setItem(PSD_SCALE_KEY, String(scale)); } catch (err) { /* 記憶できなくても保存はできる */ }
  const ctx = document.createElement('canvas').getContext('2d');
  const area = exportArea();
  // 各レイヤーから、書き出す範囲だけを切り出す（選んでいない所は透明）
  const crop = full => {
    if (area.w === cols && area.h === rows && !area.mask) return full;
    const out = new Uint32Array(area.w * area.h);
    for (let r = 0; r < area.h; r++) {
      for (let c = 0; c < area.w; c++) {
        if (inExportArea(area, r, c)) out[r * area.w + c] = full[(area.y + r) * cols + area.x + c];
      }
    }
    return out;
  };
  const psdLayers = layers.map(l => ({
    name: l.name,
    visible: l.visible,
    opacity: l.opacity,
    pixels: crop(new Uint32Array(layerImageData(ctx, l.cells).data.buffer)),
  }));
  const data = window.psdWriter.makeLayeredPsd({ width: area.w, height: area.h, scale, layers: psdLayers });
  const sel = area.mask ? '-selection' : '';
  downloadBlob(new Blob([data], { type: 'image/vnd.adobe.photoshop' }), `pixel-art${sel}_${area.w * scale}x${area.h * scale}.psd`);
  markProjectSaved();
}

function exportPng() {
  pngExportModal.style.display = 'none';
  const scale = pngExportScale;
  if (pngExportFormat === 'psd') { exportPsd(scale); return; }
  try { localStorage.setItem(PNG_SCALE_KEY, String(scale)); } catch (err) { /* 記憶できなくても保存はできる */ }
  const area = exportArea();
  const out = document.createElement('canvas');
  out.width = area.w * scale;
  out.height = area.h * scale;
  const ctx = out.getContext('2d');
  if (!pngExportTransparent) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
  }
  // 等倍の絵を、ぼかさずに（ドットのまま）拡大して描き写す
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(compositeCanvas(area), 0, 0, out.width, out.height);
  const name = `pixel-art${area.mask ? '-selection' : ''}${pngExportTransparent ? '-transparent' : ''}_${out.width}x${out.height}.png`;
  out.toBlob(blob => {
    if (!blob) return; // 作れなかった（メモリ不足など）
    downloadBlob(blob, name);
    markProjectSaved();
  }, 'image/png');
}

document.getElementById('btn-download').addEventListener('click', () => openPngExport(false));
document.getElementById('btn-download-transparent').addEventListener('click', () => openPngExport(true));
document.getElementById('btn-download-psd').addEventListener('click', () => openPngExport(true, 'psd'));
document.getElementById('btn-png-export-ok').addEventListener('click', exportPng);
pngExportSel.addEventListener('change', buildPngScaleButtons); // 範囲が変わると、倍率ごとの大きさも変わる
document.getElementById('btn-png-export-cancel').addEventListener('click', () => {
  pngExportModal.style.display = 'none';
});

// ── 画像変換 ──────────────────────────────────────────
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const convertResizeCanvasCheckbox = document.getElementById('convert-resize-canvas');
const convertRemoveBgCheckbox = document.getElementById('convert-remove-bg');
const convertOutlineCheckbox = document.getElementById('convert-outline');
const convertOutlineOptions = document.getElementById('convert-outline-options');
convertOutlineCheckbox.addEventListener('change', () => {
  convertOutlineOptions.style.display = convertOutlineCheckbox.checked ? '' : 'none';
});
document.querySelectorAll('[data-outline-color]').forEach(b => b.addEventListener('click', () => {
  convertOutlineColorMode = b.dataset.outlineColor;
  document.querySelectorAll('[data-outline-color]').forEach(x => x.classList.toggle('active', x === b));
}));
// 色を選んだら「1色」に切り替える
document.getElementById('convert-outline-hex').addEventListener('input', () => {
  document.querySelector('[data-outline-color="fixed"]').click();
});
document.querySelectorAll('[data-outline-inner]').forEach(b => b.addEventListener('click', () => {
  convertOutlineInner = b.dataset.outlineInner;
  document.querySelectorAll('[data-outline-inner]').forEach(x => x.classList.toggle('active', x === b));
}));

dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.style.background = '#f0f0ee'; });
dropZone.addEventListener('dragleave', () => { dropZone.style.background = ''; });
dropZone.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.style.background = '';
  loadImageFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', e => loadImageFile(e.target.files[0]));

function loadImageFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => {
      uploadedImage = img;
      updateConvertButtonState();
      // SVGアイコンは定数なのでinnerHTMLで挿入するが、file.nameは
      // ユーザー由来なのでテキストノードとして追加する（HTMLとして解釈させない）。
      // 直接innerHTMLに埋め込むと、細工したファイル名によるDOM XSSになる。
      dropZone.innerHTML = '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24" style="display:block;margin:0 auto 4px"><path d="M4 17v2a1 1 0 001 1h14a1 1 0 001-1v-2M12 4v12m-4-4l4-4 4 4"/></svg>';
      dropZone.appendChild(document.createTextNode(file.name));
      if (!started) startEditor();
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

document.querySelectorAll('.method-btn').forEach(b => {
  b.addEventListener('click', () => {
    convertMethod = b.dataset.method;
    document.querySelectorAll('.method-btn').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
  });
});

document.querySelectorAll('.cc-btn').forEach(b => {
  b.addEventListener('click', () => {
    convertColorCount = parseInt(b.dataset.colors);
    document.querySelectorAll('.cc-btn').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
  });
});

document.getElementById('btn-convert').addEventListener('click', () => {
  if (!uploadedImage) return;
  pushHistory();
  convertImage(uploadedImage);
});

function syncSlidersToGrid() {
  colsSlider.value = cols; colsVal.value = cols;
  rowsSlider.value = rows; rowsVal.value = rows;
  syncBothDisplay();
  updatePresetHighlight();
}

// ── トレース（下描き用の参考画像） ────────────────────
// ドット絵に変換せず、選んだ画像をそのままキャンバスの裏に薄く表示するだけの機能。
// レイヤー・履歴（Undo）・保存（PNG/クラウド）のいずれにも含まれない、
// あくまで画面上の下描きガイド。
let traceImage = null;
let traceOpacity = 0.5;

const traceDropZone = document.getElementById('trace-drop-zone');
const traceFileInput = document.getElementById('trace-file-input');
const traceResizeCheckbox = document.getElementById('trace-resize-canvas');
const traceOpacitySlider = document.getElementById('trace-opacity');
const traceOpacityVal = document.getElementById('trace-opacity-val');
const btnTraceRemove = document.getElementById('btn-trace-remove');

// レターボックス（縦横比を保ってキャンバス内に収める）で描画する。
// resizeCanvasesでキャンバスの実ピクセルサイズが変わると内容が消えるため、
// リサイズ後は必ず呼び直す想定。
function drawTraceImage() {
  const ctx = cTrace.getContext('2d');
  ctx.clearRect(0, 0, cTrace.width, cTrace.height);
  if (!traceImage) return;
  const scale = Math.min(cTrace.width / traceImage.width, cTrace.height / traceImage.height);
  const w = traceImage.width * scale;
  const h = traceImage.height * scale;
  ctx.globalAlpha = traceOpacity;
  ctx.drawImage(traceImage, (cTrace.width - w) / 2, (cTrace.height - h) / 2, w, h);
  ctx.globalAlpha = 1;
}

function updateTraceUI() {
  btnTraceRemove.style.display = traceImage ? '' : 'none';
}

function clearTraceImage() {
  traceImage = null;
  drawTraceImage();
  updateTraceUI();
}

// チェックが入っている場合、画像のアスペクト比に合わせてキャンバスサイズを
// 変更する（既存の描画内容は保持したまま。画像から変換の同名チェックボックスとは異なり、
// トレースは絵を消す機能ではないためkeepOld=trueにする）。
function applyTraceCanvasResize() {
  if (!traceImage) return;
  const maxDim = Math.max(cols, rows);
  const aspect = traceImage.width / traceImage.height;
  let newCols, newRows;
  if (aspect >= 1) {
    newCols = maxDim;
    newRows = Math.max(1, Math.round(maxDim / aspect));
  } else {
    newRows = maxDim;
    newCols = Math.max(1, Math.round(maxDim * aspect));
  }
  newCols = Math.min(MAX_GRID, newCols);
  newRows = Math.min(MAX_GRID, newRows);
  pushFramesHistory(); // 大きさは全部のコマに関わる
  initCells(newCols, newRows, true);
  resizeCanvases();
  syncSlidersToGrid();
}

function loadTraceImageFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => {
      traceImage = img;
      if (!started) startEditor();
      if (traceResizeCheckbox.checked) applyTraceCanvasResize();
      // アイコン(定数)とファイル名(ユーザー由来)を分ける。file.nameをinnerHTMLに
      // 直接埋め込むとDOM XSSになるため、テキストノードとして追加する。
      traceDropZone.innerHTML = '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24" style="display:block;margin:0 auto 4px"><path d="M4 17v2a1 1 0 001 1h14a1 1 0 001-1v-2M12 4v12m-4-4l4-4 4 4"/></svg>';
      traceDropZone.appendChild(document.createTextNode(file.name));
      drawTraceImage();
      updateTraceUI();
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

traceDropZone.addEventListener('click', () => traceFileInput.click());
traceDropZone.addEventListener('dragover', e => { e.preventDefault(); traceDropZone.style.background = '#f0f0ee'; });
traceDropZone.addEventListener('dragleave', () => { traceDropZone.style.background = ''; });
traceDropZone.addEventListener('drop', e => {
  e.preventDefault();
  traceDropZone.style.background = '';
  loadTraceImageFile(e.dataTransfer.files[0]);
});
traceFileInput.addEventListener('change', e => loadTraceImageFile(e.target.files[0]));

traceResizeCheckbox.addEventListener('change', () => {
  if (traceResizeCheckbox.checked && traceImage) applyTraceCanvasResize();
});

traceOpacitySlider.addEventListener('input', () => {
  traceOpacity = parseInt(traceOpacitySlider.value) / 100;
  traceOpacityVal.textContent = traceOpacitySlider.value;
  drawTraceImage();
});

// 重ね順の切替。実際の前後関係はCSSのz-index（.above-layers）で決まる。
document.querySelectorAll('.trace-pos-btn').forEach(b => {
  b.addEventListener('click', () => {
    const above = b.dataset.tracePos === 'above';
    cTrace.classList.toggle('above-layers', above);
    document.querySelectorAll('.trace-pos-btn').forEach(x => {
      x.classList.toggle('active', x === b);
    });
  });
});

btnTraceRemove.addEventListener('click', clearTraceImage);

function convertImage(img) {
  if (!started) startEditor();
  // destC0,destR0,destW,destH: 画像を実際に描画する先の範囲（キャンバス座標）。
  // キャンバスサイズを変える場合は全面、変えない場合はアスペクト比を保った
  // まま中央に配置する範囲になる。
  let destC0 = 0, destR0 = 0, destW = cols, destH = rows;
  if (convertResizeCanvasCheckbox.checked) {
    const maxDim = Math.max(cols, rows);
    const aspect = img.width / img.height;
    let newCols, newRows;
    if (aspect >= 1) {
      newCols = maxDim;
      newRows = Math.max(1, Math.round(maxDim / aspect));
    } else {
      newRows = maxDim;
      newCols = Math.max(1, Math.round(maxDim * aspect));
    }
    newCols = Math.min(MAX_GRID, newCols);
    newRows = Math.min(MAX_GRID, newRows);
    initCells(newCols, newRows, true); // 既存レイヤーは残したままサイズだけ変更
    resizeCanvases();
    syncSlidersToGrid();
    destW = cols; destH = rows;
  } else {
    const scale = Math.min(cols / img.width, rows / img.height);
    destW = Math.max(1, Math.round(img.width * scale));
    destH = Math.max(1, Math.round(img.height * scale));
    destC0 = Math.floor((cols - destW) / 2);
    destR0 = Math.floor((rows - destH) / 2);
  }
  // 変換結果は既存の絵を消さず、新しいレイヤーとして重ねる
  addLayerAboveActive();
  const off = document.createElement('canvas');
  off.width = destW; off.height = destH;
  const ctx = off.getContext('2d');
  ctx.drawImage(img, 0, 0, destW, destH);
  const data = ctx.getImageData(0, 0, destW, destH).data;
  for (let r = 0; r < destH; r++) {
    for (let c = 0; c < destW; c++) {
      const i = (r * destW + c) * 4;
      if (data[i+3] < 128) { cells[destR0 + r][destC0 + c] = null; continue; }
      cells[destR0 + r][destC0 + c] = `#${[data[i],data[i+1],data[i+2]].map(v=>v.toString(16).padStart(2,'0')).join('')}`;
    }
  }
  if (convertMethod === 'avg') {
    // 平均色はすでに縮小時に自動でブレンドされている
  } else {
    // 最頻色：より高解像度から集計
    const hi = document.createElement('canvas');
    const sx = Math.min(1024, img.width);
    const sy = Math.round(img.height * (sx / img.width));
    hi.width = sx; hi.height = sy;
    const hctx = hi.getContext('2d');
    hctx.drawImage(img, 0, 0, sx, sy);
    const hdata = hctx.getImageData(0, 0, sx, sy).data;
    const cw = sx / destW, ch = sy / destH;
    for (let r = 0; r < destH; r++) {
      for (let c = 0; c < destW; c++) {
        const x = Math.round(c * cw), y = Math.round(r * ch);
        const w = Math.round(cw), h = Math.round(ch);
        const map = {};
        let best = 0, bestColor = null;
        let alphaSum = 0, alphaCount = 0;
        for (let py = y; py < y+h && py < sy; py++) {
          for (let px = x; px < x+w && px < sx; px++) {
            const i = (py * sx + px) * 4;
            alphaSum += hdata[i+3]; alphaCount++;
            if (hdata[i+3] < 128) continue;
            const key = ((hdata[i]>>4)<<8)|((hdata[i+1]>>4)<<4)|(hdata[i+2]>>4);
            map[key] = (map[key]||0) + 1;
            if (map[key] > best) { best = map[key]; bestColor = [hdata[i],hdata[i+1],hdata[i+2]]; }
          }
        }
        if (alphaCount > 0 && alphaSum / alphaCount < 128) { cells[destR0 + r][destC0 + c] = null; }
        else if (bestColor) cells[destR0 + r][destC0 + c] = `#${bestColor.map(v=>v.toString(16).padStart(2,'0')).join('')}`;
      }
    }
  }
  // 「指定した色だけで変換する」がオンなら減色ではなく指定パレットへ寄せる
  const fixedPalette = convertUsePaletteCheckbox.checked
    ? convertPaletteColors.filter(Boolean)
    : null;
  if (fixedPalette && fixedPalette.length) {
    applyFixedPalette(fixedPalette);
  } else {
    quantizeColors(convertColorCount);
  }
  const removeBg = convertRemoveBgCheckbox.checked;
  const outline = convertOutlineCheckbox.checked;
  if (removeBg || outline) {
    const { hasBackground } = finishConvertedArt(img, destC0, destR0, destW, destH, { removeBg, outline });
    // 線の色も「指定した色だけ」に合わせる
    if (outline && fixedPalette && fixedPalette.length) applyFixedPalette(fixedPalette);
    if (!hasBackground) {
      showToast(removeBg && outline
        ? '背景が1色ではないため、背景を消せず、外側の輪郭線も付けませんでした'
        : removeBg ? '背景が1色ではないため、背景を消せませんでした'
        : '背景が透明でも1色でもないため、外側の輪郭線は付けませんでした');
    }
  }
  drawCells();
  updateLayerThumbnails();
}

// ── 変換した絵の仕上げ（背景を消す・輪郭線を付ける） ──
// 小さく縮めると、元の絵の細い線は周りの色と混ざって消え、キャラが背景に溶けてしまう。
// そこで元の大きな画像から「キャラと背景の境目」と「色がはっきり変わる所」を調べ、
// 変換した絵の対応するマスを直す。
//   背景を消す：背景が1色の画像で、背景のマスを透明にする（透明な画像はもともと透明）
//   外側の線：キャラの外側に1マスの線を付ける（背景が透明か1色の画像だけ）
//   内側の線：髪と顔の境目など、元の画像で色がはっきり変わる所に線を付ける
// 線の色は「隣の色を暗くした色」（なじみやすい）か、決めた1色。
const OUTLINE_INNER_THRESHOLDS = { low: 330, mid: 240, high: 170 }; // 内側の線の量ごとの、色の変わり方のしきい値
let convertOutlineColorMode = 'auto';  // 'auto'（隣の色を暗く）| 'fixed'（1色）
let convertOutlineInner = 'mid';       // 'none' | 'low' | 'mid' | 'high'

function finishConvertedArt(img, x0, y0, w, h, { removeBg, outline }) {
  // 元の画像を、1マスあたり S×S ピクセルの大きさで描いて調べる（大きすぎると重いので上限あり）
  const S = Math.max(1, Math.min(8, Math.floor(2048 / Math.max(w, h))));
  const W = w * S, H = h * S;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;

  // キャラの部分（1）と背景（0）
  const fg = new Uint8Array(W * H);
  let transparent = 0;
  for (let i = 0; i < W * H; i++) {
    if (d[i * 4 + 3] >= 128) fg[i] = 1; else transparent++;
  }
  // ほとんど透明な所が無ければ、画像の端の色を背景として、端からつながる似た色を背景にする
  let hasBackground = transparent >= W * H * 0.01;
  if (!hasBackground) hasBackground = markPlainBackground(d, W, H, fg);

  // マスごとに、キャラの部分かどうか（半分以上がキャラならキャラ）
  const cellFg = new Uint8Array(w * h);
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      let n = 0;
      for (let py = r * S; py < (r + 1) * S; py++) for (let px = c * S; px < (c + 1) * S; px++) n += fg[py * W + px];
      cellFg[r * w + c] = n * 2 >= S * S ? 1 : 0;
    }
  }
  const isFg = (c, r) => c >= 0 && r >= 0 && c < w && r < h && cellFg[r * w + c] === 1;
  if (removeBg && hasBackground) {
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (!cellFg[r * w + c]) cells[y0 + r][x0 + c] = null;
  }
  if (!outline) return { hasBackground };
  const lineHex = document.getElementById('convert-outline-hex').value;
  const darker = (hex, f) => '#' + [1, 3, 5].map(i =>
    Math.round(parseInt(hex.slice(i, i + 2), 16) * f).toString(16).padStart(2, '0')).join('');
  const updates = [];

  // 内側の線：色の変わり方（Sobel）をマスごとにまとめ、線の向きに直角な隣より強いマスだけに引く（太くならないように）
  if (convertOutlineInner !== 'none') {
    const thr = OUTLINE_INNER_THRESHOLDS[convertOutlineInner];
    const score = new Float32Array(w * h);
    const horiz = new Uint8Array(w * h); // 色が左右で変わる（縦の線）なら1
    const rowB = W * 4;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const o = y * W + x;
        // キャラの外枠の近くは外側の線に任せる
        if (!(fg[o - W - 1] & fg[o - W] & fg[o - W + 1] & fg[o - 1] & fg[o] & fg[o + 1] & fg[o + W - 1] & fg[o + W] & fg[o + W + 1])) continue;
        let gx = 0, gy = 0, best = 0;
        for (let ch = 0; ch < 3; ch++) {
          const q = o * 4 + ch; // 真ん中の画素のこの色の位置
          const tl = d[q - rowB - 4], tc = d[q - rowB], tr = d[q - rowB + 4];
          const ml = d[q - 4], mr = d[q + 4];
          const bl = d[q + rowB - 4], bc = d[q + rowB], br = d[q + rowB + 4];
          const sx = tr + 2 * mr + br - tl - 2 * ml - bl;
          const sy = bl + 2 * bc + br - tl - 2 * tc - tr;
          const mag = Math.sqrt(sx * sx + sy * sy);
          if (mag > best) { best = mag; gx = sx; gy = sy; }
        }
        const i = Math.floor(y / S) * w + Math.floor(x / S);
        if (best > score[i]) { score[i] = best; horiz[i] = Math.abs(gx) >= Math.abs(gy) ? 1 : 0; }
      }
    }
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w; c++) {
        const i = r * w + c;
        if (!cellFg[i] || score[i] < thr) continue;
        // キャラの外枠に接するマスは、外側の線と重なって太くなるので引かない
        if (hasBackground && (!isFg(c - 1, r) || !isFg(c + 1, r) || !isFg(c, r - 1) || !isFg(c, r + 1))) continue;
        const [a, b] = horiz[i] ? [[c - 1, r], [c + 1, r]] : [[c, r - 1], [c, r + 1]];
        const sa = isFg(...a) ? score[a[1] * w + a[0]] : 0;
        const sb = isFg(...b) ? score[b[1] * w + b[0]] : 0;
        if (score[i] < sa || score[i] <= sb) continue;
        const own = cells[y0 + r][x0 + c];
        if (!own) continue;
        updates.push([c, r, convertOutlineColorMode === 'auto' ? darker(own, 0.55) : lineHex]);
      }
    }
  }

  // 外側の線：背景のマスのうち、上下左右のどれかがキャラのマス
  if (hasBackground) {
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w; c++) {
        if (cellFg[r * w + c]) continue;
        const nb = [[c - 1, r], [c + 1, r], [c, r - 1], [c, r + 1]].find(([cc, rr]) => isFg(cc, rr));
        if (!nb) continue;
        const base = cells[y0 + nb[1]][x0 + nb[0]];
        updates.push([c, r, convertOutlineColorMode === 'auto' && base ? darker(base, 0.4) : lineHex]);
      }
    }
  }
  for (const [c, r, hex] of updates) cells[y0 + r][x0 + c] = hex;
  return { hasBackground };
}

// 画像の端の色がほぼ1色なら、それを背景の色として、端からつながる似た色を背景（fg=0）にする。
// 端の色がばらばら（写真など）なら背景を見分けられないので false を返す
function markPlainBackground(d, W, H, fg) {
  const border = [];
  for (let x = 0; x < W; x++) border.push(x, (H - 1) * W + x);
  for (let y = 1; y < H - 1; y++) border.push(y * W, y * W + W - 1);
  const ch = (i, k) => d[i * 4 + k];
  // 端の色の中央値を背景の色とする
  const med = [0, 1, 2].map(k => {
    const v = border.map(i => ch(i, k)).sort((a, b) => a - b);
    return v[v.length >> 1];
  });
  const TOL = 48;
  const near = i => Math.abs(ch(i, 0) - med[0]) + Math.abs(ch(i, 1) - med[1]) + Math.abs(ch(i, 2) - med[2]) <= TOL;
  if (border.filter(near).length < border.length * 0.8) return false;
  const seen = new Uint8Array(W * H);
  const stack = border.filter(i => near(i) && !seen[i] && (seen[i] = 1));
  while (stack.length) {
    const i = stack.pop();
    fg[i] = 0;
    const x = i % W, y = (i - x) / W;
    if (x > 0 && !seen[i - 1] && near(i - 1)) { seen[i - 1] = 1; stack.push(i - 1); }
    if (x < W - 1 && !seen[i + 1] && near(i + 1)) { seen[i + 1] = 1; stack.push(i + 1); }
    if (y > 0 && !seen[i - W] && near(i - W)) { seen[i - W] = 1; stack.push(i - W); }
    if (y < H - 1 && !seen[i + W] && near(i + W)) { seen[i + W] = 1; stack.push(i + W); }
  }
  return true;
}

function quantizeColors(maxColors) {
  const colorMap = {};
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (cells[r][c]) colorMap[cells[r][c]] = true;
    }
  }
  const uniqueColors = Object.keys(colorMap).map(hex => {
    const r = parseInt(hex.slice(1,3),16);
    const g = parseInt(hex.slice(3,5),16);
    const b = parseInt(hex.slice(5,7),16);
    return [r, g, b, hex];
  });
  if (uniqueColors.length <= maxColors) return;

  const palette = medianCut(uniqueColors.map(c => [c[0],c[1],c[2]]), maxColors);
  const lookup = {};
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const hex = cells[r][c];
      if (!hex) continue;
      if (lookup[hex]) { cells[r][c] = lookup[hex]; continue; }
      const cr = parseInt(hex.slice(1,3),16);
      const cg = parseInt(hex.slice(3,5),16);
      const cb = parseInt(hex.slice(5,7),16);
      let bestDist = Infinity, bestHex = hex;
      for (const p of palette) {
        const dr = cr-p[0], dg = cg-p[1], db = cb-p[2];
        const d = dr*dr + dg*dg + db*db;
        if (d < bestDist) { bestDist = d; bestHex = `#${p.map(v=>v.toString(16).padStart(2,'0')).join('')}`; }
      }
      lookup[hex] = bestHex;
      cells[r][c] = bestHex;
    }
  }
}

function medianCut(colors, maxColors) {
  if (colors.length === 0) return [];
  let buckets = [colors];
  while (buckets.length < maxColors) {
    let longest = -1, longestIdx = 0;
    for (let i = 0; i < buckets.length; i++) {
      if (buckets[i].length <= 1) continue;
      const ranges = [0,1,2].map(ch => {
        let mn = 255, mx = 0;
        for (const c of buckets[i]) { mn = Math.min(mn, c[ch]); mx = Math.max(mx, c[ch]); }
        return mx - mn;
      });
      const maxRange = Math.max(...ranges);
      if (maxRange > longest) { longest = maxRange; longestIdx = i; }
    }
    if (longest <= 0) break;
    const bucket = buckets[longestIdx];
    const ranges = [0,1,2].map(ch => {
      let mn = 255, mx = 0;
      for (const c of bucket) { mn = Math.min(mn, c[ch]); mx = Math.max(mx, c[ch]); }
      return mx - mn;
    });
    const splitCh = ranges.indexOf(Math.max(...ranges));
    bucket.sort((a, b) => a[splitCh] - b[splitCh]);
    const mid = Math.floor(bucket.length / 2);
    buckets.splice(longestIdx, 1, bucket.slice(0, mid), bucket.slice(mid));
  }
  return buckets.map(b => {
    const avg = [0,1,2].map(ch => Math.round(b.reduce((s,c) => s+c[ch], 0) / b.length));
    return avg;
  });
}

// ── スタート ──────────────────────────────────────────
function centerCanvas() {
  const padEl = document.querySelector('.canvas-scroll-pad');
  const {w, h} = canvasSize();
  const cw = w * zoom, ch = h * zoom;
  const padX = parseFloat(padEl.style.paddingLeft) || 0;
  const padY = parseFloat(padEl.style.paddingTop) || 0;
  canvasArea.scrollLeft = padX + cw / 2 - canvasArea.clientWidth / 2;
  canvasArea.scrollTop  = padY + ch / 2 - canvasArea.clientHeight / 2;
}

// キャンバスが小さかったり画面からはみ出したりすると描きにくいので、
// 開いたときは画面いっぱい近くの大きさに合わせて表示する（道具バーの「全体表示」・Ctrl＋0 も同じ）
function fitCanvasToView() {
  const {w, h} = canvasSize();
  setZoom(Math.min(canvasArea.clientWidth * 0.9 / w, canvasArea.clientHeight * 0.9 / h));
}

function startEditor() {
  started = true;
  overlay.style.display = 'none';
  initCells(cols, rows, false);
  resizeCanvases();
  fitCanvasToView();
  centerCanvas();
}

document.getElementById('btn-new').addEventListener('click', () => {
  startEditor();
});
document.getElementById('btn-load-img').addEventListener('click', () => {
  fileInput.click();
});

// ── 新規キャンバス（ファイルメニュー） ─────────────────
// サイトを開いた直後・「白紙で始める」を押した直後と同じ状態
// （32×32・単一の空レイヤー・全体表示・履歴なし）に戻す。
function resetToNewCanvas() {
  initCells(32, 32, false);
  clearHistory();
  resetChangeTracking();
  clearSelection();
  clearTraceImage();
  resizeCanvases();
  syncSlidersToGrid();
  updatePresetHighlight();
  fitCanvasToView();
  centerCanvas();
  if (window.clearCurrentArtwork) window.clearCurrentArtwork();
  if (window.clearLocalWork) window.clearLocalWork();
}

const newCanvasConfirmModal = document.getElementById('new-canvas-confirm-modal');
document.getElementById('btn-new-canvas').addEventListener('click', () => {
  if (!started) return;
  closeFileMenu();
  newCanvasConfirmModal.style.display = 'flex';
});
document.getElementById('btn-new-canvas-ok').addEventListener('click', () => {
  newCanvasConfirmModal.style.display = 'none';
  resetToNewCanvas();
});
document.getElementById('btn-new-canvas-cancel').addEventListener('click', () => {
  newCanvasConfirmModal.style.display = 'none';
});

// ── キャンバスの位置を保つ ────────────────────────────
// 右のパネルの出し入れなどでキャンバスエリアの大きさが変わっても、
// キャンバスが画面上で動いて見えないよう、スクロール位置を補正する（layout.js から使う）
function canvasScreenPos() {
  const r = unflippedRect(wrap);
  return { x: r.left, y: r.top };
}

function restoreCanvasScreenPos(target) {
  const now = canvasScreenPos();
  canvasArea.scrollLeft += now.x - target.x;
  canvasArea.scrollTop  += now.y - target.y;
}

// ── 市松模様の表示切替（「表示」メニュー） ────────────
// 出す・消すは、このブラウザに記憶して次に開いたときも同じにする
const SHOW_CHECKER_KEY = 'pixelart-show-checker';
const showCheckerCheckbox = document.getElementById('show-checker');
function applyCheckerVisible() { cBg.style.visibility = showCheckerCheckbox.checked ? 'visible' : 'hidden'; }
try {
  if (localStorage.getItem(SHOW_CHECKER_KEY) === '0') { showCheckerCheckbox.checked = false; applyCheckerVisible(); }
} catch (err) { /* 読めなければ表示する */ }
showCheckerCheckbox.addEventListener('change', () => {
  try { localStorage.setItem(SHOW_CHECKER_KEY, showCheckerCheckbox.checked ? '1' : '0'); } catch (err) { /* 覚えられなくても切り替えはできる */ }
  applyCheckerVisible();
});

// ── 縦横比ガイド（「キャンバス」メニュー） ─────────────
// 1:1・16:9 などの比率の範囲をキャンバスの上に枠で示し、外側のマスを薄くする（見るためだけ。絵は変えない）。
// 範囲は「比率をそのまま整数倍した大きさ」のうち、キャンバスに入る一番大きいもの（16:9 なら 16×9、32×18 …）。
// それも入らないときは、入る中で一番近い大きさにする。設定はこのブラウザに覚えておく
const ASPECT_KEY = 'pixelart-aspect-guide';
const aspectGuide = document.getElementById('aspect-guide');
const aspectArea = document.getElementById('aspect-area');
const aspectTag = document.getElementById('aspect-tag');
const aspectResult = document.getElementById('aspect-result');
const aspectW = document.getElementById('aspect-w');
const aspectH = document.getElementById('aspect-h');
const aspectDim = document.getElementById('aspect-dim');
let aspect = { on: false, w: 16, h: 9, orient: 'land', anchor: 'tl', dim: true };
try { aspect = { ...aspect, ...JSON.parse(localStorage.getItem(ASPECT_KEY)) }; } catch (err) { /* 読めなければ初期値 */ }

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
// 向きを当てはめた比率（横長なら大きいほうが横）
function aspectRatio() {
  const big = Math.max(aspect.w, aspect.h), small = Math.min(aspect.w, aspect.h);
  return aspect.orient === 'port' ? [small, big] : [big, small];
}
// 選んだ比率の範囲（マス）。{ x, y, w, h, exact }
function aspectRect() {
  const [a, b] = aspectRatio();
  const g = gcd(a, b), ua = a / g, ub = b / g;
  const k = Math.min(Math.floor(cols / ua), Math.floor(rows / ub));
  let w, h, exact = true;
  if (k >= 1) { w = ua * k; h = ub * k; }
  else {
    exact = false; // 比率のいちばん小さい形も入らない → 入る中で近い大きさ
    if (cols / rows > a / b) { h = rows; w = Math.max(1, Math.min(cols, Math.round(rows * a / b))); }
    else { w = cols; h = Math.max(1, Math.min(rows, Math.round(cols * b / a))); }
  }
  const x = aspect.anchor === 'center' ? Math.floor((cols - w) / 2) : 0;
  const y = aspect.anchor === 'center' ? Math.floor((rows - h) / 2) : 0;
  return { x, y, w, h, exact, label: `${a}:${b}` };
}
function updateAspectGuide() {
  // 設定の画面のボタンの状態
  const key = aspect.on ? `${aspect.w}:${aspect.h}` : 'off';
  const presetKeys = [...document.querySelectorAll('.aspect-btn[data-ratio]')].map(b => b.dataset.ratio);
  const isPreset = presetKeys.includes(key) || presetKeys.includes(`${aspect.h}:${aspect.w}`);
  document.querySelectorAll('.aspect-btn[data-ratio]').forEach(b => {
    const r = b.dataset.ratio;
    b.classList.toggle('active', r === 'off' ? !aspect.on
      : aspect.on && (r === `${aspect.w}:${aspect.h}` || r === `${aspect.h}:${aspect.w}`));
  });
  document.getElementById('btn-aspect-custom').classList.toggle('active', aspect.on && !isPreset);
  document.querySelectorAll('[data-aspect-orient]').forEach(b => b.classList.toggle('active', b.dataset.aspectOrient === aspect.orient));
  document.querySelectorAll('[data-aspect-anchor]').forEach(b => b.classList.toggle('active', b.dataset.aspectAnchor === aspect.anchor));
  aspectDim.checked = aspect.dim;
  if (!aspect.on) {
    aspectGuide.style.display = 'none';
    aspectResult.textContent = 'ガイドは出していません';
    return;
  }
  const r = aspectRect();
  aspectGuide.style.display = '';
  aspectGuide.classList.toggle('dim', aspect.dim);
  aspectArea.style.left = `${r.x / cols * 100}%`;
  aspectArea.style.top = `${r.y / rows * 100}%`;
  aspectArea.style.width = `${r.w / cols * 100}%`;
  aspectArea.style.height = `${r.h / rows * 100}%`;
  aspectTag.textContent = `${r.label}　${r.w}×${r.h}`;
  aspectResult.textContent = `${r.label}：${r.w}×${r.h} マス`
    + (r.exact ? '' : '（キャンバスが小さいので、ぴったりの比率ではありません）');
}
function setAspect(change) {
  aspect = { ...aspect, ...change };
  try { localStorage.setItem(ASPECT_KEY, JSON.stringify(aspect)); } catch (err) { /* 覚えられなくても使える */ }
  updateAspectGuide();
}
document.querySelectorAll('.aspect-btn[data-ratio]').forEach(b => {
  b.addEventListener('click', () => {
    if (b.dataset.ratio === 'off') { setAspect({ on: false }); return; }
    const [w, h] = b.dataset.ratio.split(':').map(Number);
    aspectW.value = w; aspectH.value = h;
    setAspect({ on: true, w, h });
  });
});
// 自分で決める比率（入れた数を「使う」、または Enter）
function useCustomAspect() {
  const w = Math.round(Number(aspectW.value)), h = Math.round(Number(aspectH.value));
  if (!(w >= 1 && w <= 999 && h >= 1 && h <= 999)) { showToast('比率は 1〜999 の数で入れてください', true); return; }
  // 入れた向きのとおりに出す（5:4 なら横長、4:5 なら縦長）
  setAspect({ on: true, w, h, orient: w >= h ? 'land' : 'port' });
}
document.getElementById('btn-aspect-custom').addEventListener('click', useCustomAspect);
[aspectW, aspectH].forEach(inp => inp.addEventListener('keydown', e => { if (e.key === 'Enter') useCustomAspect(); }));
document.querySelectorAll('[data-aspect-orient]').forEach(b => b.addEventListener('click', () => setAspect({ orient: b.dataset.aspectOrient })));
document.querySelectorAll('[data-aspect-anchor]').forEach(b => b.addEventListener('click', () => setAspect({ anchor: b.dataset.aspectAnchor })));
aspectDim.addEventListener('change', () => setAspect({ dim: aspectDim.checked }));
aspectW.value = aspect.w; aspectH.value = aspect.h;
window.aspectGuideReady = true;
updateAspectGuide();

// ── 市松模様の大きさ（「表示」メニュー）：横と縦を別々に決められる（2×3、16×32 など） ──
const checkerWInput = document.getElementById('checker-size-w');
const checkerHInput = document.getElementById('checker-size-h');
checkerWInput.value = checkerW;
checkerHInput.value = checkerH;
function setCheckerSize(w, h) {
  checkerW = clampChecker(w);
  checkerH = clampChecker(h);
  drawBg();
  try { localStorage.setItem(CHECKER_SIZE_KEY, checkerW + 'x' + checkerH); } catch (err) { /* 覚えられなくても変えられる */ }
}
[[checkerWInput, 'w'], [checkerHInput, 'h']].forEach(([input, side]) => {
  const apply = n => side === 'w' ? setCheckerSize(n, checkerH) : setCheckerSize(checkerW, n);
  // 入力の途中（空や範囲外）では書き直さず、入れ終えたときに範囲に収める
  input.addEventListener('input', () => {
    const n = parseInt(input.value, 10);
    if (n >= 1 && n <= CHECKER_MAX) apply(n);
  });
  input.addEventListener('change', () => {
    apply(parseInt(input.value, 10));
    input.value = side === 'w' ? checkerW : checkerH;
  });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
});

// ── 周りの色（「表示」メニュー） ──────────────────────
// 白・灰・黒のほか、好きな色も選べる。選んだ色はこのブラウザに覚えておく
const SURROUND_KEY = 'pixelart-surround';
const bgCustom = document.getElementById('bg-custom');
const bgCustomColor = document.getElementById('bg-custom-color');
// color: '#rrggbb'、custom: 好きな色として選んだか
function setSurroundColor(color, custom, remember = true) {
  document.querySelectorAll('.bg-btn').forEach(x => {
    x.classList.toggle('active', custom ? x === bgCustom : x.dataset.bg === color);
  });
  if (custom) setCustomSwatch(color);
  canvasArea.style.background = color;
  if (remember) {
    // 白などに戻しても、好きな色の丸には前に選んだ色を残しておく
    const customColor = bgCustom.classList.contains('chosen') ? bgCustomColor.value : null;
    try { localStorage.setItem(SURROUND_KEY, JSON.stringify({ color, custom, customColor })); } catch (err) { /* 覚えられなくても変えられる */ }
  }
}
// 好きな色の丸を、その色で塗る
function setCustomSwatch(color) {
  bgCustom.classList.add('chosen');
  bgCustom.style.setProperty('--custom-bg', color);
  bgCustomColor.value = color;
}
document.querySelectorAll('.bg-btn[data-bg]').forEach(b => {
  b.addEventListener('click', () => setSurroundColor(b.dataset.bg, false));
});
// 色を選んでいる間も、その場で周りの色を変える
bgCustomColor.addEventListener('input', () => setSurroundColor(bgCustomColor.value, true));
// 前に好きな色を選んでいれば、押したときにまずその色に戻す（色を選ぶ画面はそのまま出る）
bgCustom.addEventListener('click', () => {
  if (bgCustom.classList.contains('chosen')) setSurroundColor(bgCustomColor.value, true);
});
try {
  const saved = JSON.parse(localStorage.getItem(SURROUND_KEY));
  if (saved && /^#[0-9a-f]{6}$/i.test(saved.customColor || '')) setCustomSwatch(saved.customColor);
  if (saved && /^#[0-9a-f]{6}$/i.test(saved.color)) {
    if (saved.custom) setSurroundColor(saved.color, true, false);
    else setSurroundColor(saved.color, false, false);
  }
} catch (err) { /* 読めなければ白のまま */ }

// ── クラウド保存用のシリアライズ（cloud.jsから利用） ──
// 保存容量・転送量を抑えるため、各レイヤーのセルは
// 「パレット＋ランレングス圧縮した文字列」に変換する。
// 値0は透明、1以降はpalette[値-1]の色を表す。ランは「値*連続数」で表記。
// コマが1つなら今までと同じ形（version 1）で保存し、2つ以上なら全部のコマを入れる（version 2）
function serializeProject() {
  frames[currentFrame].active = activeLayerIndex;
  const rig = window.boneApi ? window.boneApi.exportRig() : null;
  const withRig = obj => (rig ? { ...obj, rig } : obj); // 骨が無いときは今までと同じ形
  if (frames.length <= 1) return withRig({ version: 1, cols, rows, layers: serializeLayers(layers) });
  return withRig({
    version: 2,
    cols, rows,
    fps: animFps,
    current: currentFrame,
    frames: frames.map(f => ({
      active: f.active,
      ...(f.delay ? { delay: f.delay } : {}),
      layers: serializeLayers(f.layers),
    })),
  });
}

function serializeLayers(list) {
  return list.map(l => {
    const palette = [];
    const paletteMap = new Map();
    const flat = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = l.cells[r][c];
        if (!v) { flat.push(0); continue; }
        let idx = paletteMap.get(v);
        if (idx === undefined) {
          palette.push(v);
          idx = palette.length;
          paletteMap.set(v, idx);
        }
        flat.push(idx);
      }
    }
    const runs = [];
    let run = 1;
    for (let i = 1; i <= flat.length; i++) {
      if (i < flat.length && flat[i] === flat[i - 1]) { run++; continue; }
      runs.push(run > 1 ? `${flat[i - 1]}*${run}` : `${flat[i - 1]}`);
      run = 1;
    }
    return {
      name: l.name,
      visible: l.visible,
      opacity: l.opacity,
      locked: l.locked,
      palette,
      data: runs.join(','),
    };
  });
}

function decodeLayerCells(sl, c, r) {
  const cells = makeCells(c, r);
  if (!sl.data) return cells;
  let p = 0;
  const put = idx => {
    if (p >= c * r) return;
    if (idx > 0) cells[Math.floor(p / c)][p % c] = sl.palette[idx - 1] || null;
    p++;
  };
  for (const token of sl.data.split(',')) {
    if (p >= c * r) break;
    const [v, n] = token.split('*');
    const idx = parseInt(v, 10) || 0;
    const count = n ? parseInt(n, 10) : 1;
    // 壊れたファイルで連続数が極端に大きくても固まらないよう、キャンバスの残りマス数までにする
    for (let i = 0; i < count && p < c * r; i++) put(idx);
  }
  return cells;
}

// 保存データからエディタの状態を丸ごと復元する
function loadProjectData(p) {
  cols = Math.max(4, Math.min(MAX_GRID, p.cols));
  rows = Math.max(4, Math.min(MAX_GRID, p.rows));
  const decodeLayers = list => {
    const out = (list || []).map(sl => ({
      name: sl.name || 'レイヤー',
      visible: sl.visible !== false,
      opacity: typeof sl.opacity === 'number' ? sl.opacity : 1,
      locked: !!sl.locked,
      cells: decodeLayerCells(sl, cols, rows),
    }));
    return out.length ? out : [makeLayer('レイヤー1')];
  };
  // コマのある保存データ（version 2）と、コマの無い今までの保存データ（version 1）の両方を読める
  const savedFrames = Array.isArray(p.frames) && p.frames.length ? p.frames : [{ layers: p.layers }];
  frames = savedFrames.map(sf => {
    const fl = decodeLayers(sf.layers);
    const active = Number.isInteger(sf.active) ? Math.max(0, Math.min(fl.length - 1, sf.active)) : fl.length - 1;
    const frame = { layers: fl, active };
    if (Number.isFinite(sf.delay)) frame.delay = Math.max(MIN_FRAME_DELAY, Math.min(MAX_FRAME_DELAY, Math.round(sf.delay)));
    return frame;
  });
  currentFrame = Number.isInteger(p.current) ? Math.max(0, Math.min(frames.length - 1, p.current)) : 0;
  animFps = Number.isFinite(p.fps) ? Math.max(1, Math.min(MAX_FPS, Math.round(p.fps))) : 8;
  layers = frames[currentFrame].layers;
  activeLayerIndex = frames[currentFrame].active;
  layerNameCounter = Math.max(...frames.map(f => f.layers.length)) + 1;
  syncActiveCells();
  if (typeof onFramesLoaded === 'function') onFramesLoaded();
  if (window.boneApi) window.boneApi.importRig(p.rig || null);
  clearHistory();
  resetChangeTracking();
  floating = null;
  selectionMask = null;
  updateSelectionButtons();
  started = true;
  overlay.style.display = 'none';
  document.getElementById('stat-grid').textContent = `${cols}×${rows}`;
  clearTraceImage();
  resizeCanvases();
  syncSlidersToGrid();
  updateLayerPanel();
  fitCanvasToView();
  centerCanvas();
}

// ギャラリー一覧用のサムネイル（合成後の絵の等倍PNG）
function projectThumbnailDataURL() {
  return compositeCanvas().toDataURL('image/png');
}

function isEditorStarted() {
  return started;
}

// ── 自動保存と未保存の警告 ────────────────────────────
// 変更があるたびに少し待ってからブラウザ（localStorage）へ保存し、
// 次に開いたときスタート画面の「前回の続きから」で復元できるようにする。
// また、PNG保存・クラウド保存をしていない変更がある状態でタブを
// 閉じようとしたら、ブラウザの確認ダイアログを出す。
const AUTOSAVE_KEY = 'pixelart-autosave-v1';
const AUTOSAVE_DELAY = 1000;
let hasUnsavedChanges = false; // PNG保存・クラウド保存以降に変更があるか
let autosavePending = false;   // まだ自動保存していない変更があるか
let autosaveTimer = null;

// 履歴を積む操作（＝絵が変わる操作）のたびに呼ばれる
function markChanged() {
  if (!started) return;
  hasUnsavedChanges = true;
  autosavePending = true;
  scheduleAutosave();
}

function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => flushAutosave(false), AUTOSAVE_DELAY);
}

// force: タブを閉じる直前など、描いている途中でも今すぐ保存したいとき
function flushAutosave(force) {
  clearTimeout(autosaveTimer);
  if (!autosavePending || !started) return;
  if (!force && (isPainting || moveDrag || scaleDrag)) { scheduleAutosave(); return; } // 描き終わるまで待つ
  autosavePending = false;
  try {
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({
      savedAt: Date.now(),
      unsaved: hasUnsavedChanges,
      artwork: window.getCurrentArtwork ? window.getCurrentArtwork() : null,
      localWork: window.getLocalWork ? window.getLocalWork() : null, // 開いていたギャラリー（この端末）の作品
      project: serializeProject(),
    }));
  } catch (err) {
    // 容量オーバーやプライベートブラウズでは保存できないことがある
    console.warn('自動保存に失敗しました', err);
  }
}

// 作品を開き直した・新規にしたときは「変更なし」の状態から数え直す
function resetChangeTracking() {
  clearTimeout(autosaveTimer);
  hasUnsavedChanges = false;
  autosavePending = false;
}

// PNG保存・クラウド保存に成功したら呼ぶ（cloud.jsからも利用）
function markProjectSaved() {
  hasUnsavedChanges = false;
  if (!started) return;
  autosavePending = true; // 「保存済み」になったことも自動保存に反映する
  scheduleAutosave();
}
window.markProjectSaved = markProjectSaved;

// ── 作品ファイル（自分のフォルダに保存・開く） ─────────
// レイヤーなども含めた作品を1つのファイルとして保存し、あとで開いて続きを編集できるようにする。
// 中身はクラウド保存と同じ形式（serializeProject）を包んだJSON。
// 保存先を選べるブラウザ（パソコンのChrome・Edgeなど）では保存場所を選ぶ画面を出し、
// それ以外では通常のダウンロードとして保存する。
const PROJECT_FILE_APP = 'SuperDotEditor-KAI';
const PROJECT_FILE_EXT = '.dotkai.json';
const toastEl = document.getElementById('cloud-toast');
let toastTimer = null;
function showToast(msg, isError) {
  toastEl.textContent = msg;
  toastEl.classList.toggle('error', !!isError);
  toastEl.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.style.display = 'none'; }, 3000);
}

function projectFileName() {
  const art = (window.getCurrentArtwork && window.getCurrentArtwork())
    || (window.getLocalWork && window.getLocalWork());
  const base = (art && art.name) || `dot-art_${cols}x${rows}`;
  return base.replace(/[\\/:*?"<>|]/g, '_') + PROJECT_FILE_EXT; // ファイル名に使えない文字は置き換える
}

async function saveProjectFile() {
  closeFileMenu();
  if (!started) return;
  const text = JSON.stringify({ app: PROJECT_FILE_APP, format: 1, project: serializeProject() });
  const name = projectFileName();
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: 'スーパードットエディター・改の作品', accept: { 'application/json': ['.json'] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(text);
      await writable.close();
      markProjectSaved();
      showToast(`「${handle.name}」に保存しました`);
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // 保存先の選択をキャンセルした
      // それ以外で使えなかったときは、通常のダウンロードで保存する
    }
  }
  downloadText(name, text, 'application/json');
  markProjectSaved();
}

// 作品ファイルの中身を確かめて、読み込める形に整える（壊れたファイルや別のJSONならnull）
// コマの無い作品（version 1：layers）と、コマのある作品（version 2：frames）の両方を読める。ボーン（rig）もそのまま渡す
function sanitizeProjectFile(data) {
  const p = data && data.app === PROJECT_FILE_APP ? data.project : null;
  if (!p || !Number.isFinite(p.cols) || !Number.isFinite(p.rows)) return null;
  const cleanLayers = list => list.slice(0, 100).map(l => ({
    name: typeof l.name === 'string' ? l.name.slice(0, 50) : 'レイヤー',
    visible: l.visible !== false,
    opacity: typeof l.opacity === 'number' && l.opacity >= 0 && l.opacity <= 1 ? l.opacity : 1,
    locked: !!l.locked,
    // 色として使えない値は透明として扱う
    palette: Array.isArray(l.palette)
      ? l.palette.map(h => (typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h) ? h.toLowerCase() : null))
      : [],
    data: typeof l.data === 'string' ? l.data : '',
  }));
  const out = { cols: Math.round(p.cols), rows: Math.round(p.rows) };
  if (Array.isArray(p.frames) && p.frames.length) {
    const frames = p.frames.slice(0, 1000).filter(f => f && Array.isArray(f.layers));
    if (!frames.length) return null;
    out.version = 2;
    out.frames = frames.map(f => ({
      layers: cleanLayers(f.layers),
      ...(Number.isInteger(f.active) ? { active: f.active } : {}),
      ...(Number.isFinite(f.delay) ? { delay: f.delay } : {}),
    }));
    if (Number.isInteger(p.current)) out.current = p.current;
    if (Number.isFinite(p.fps)) out.fps = p.fps;
  } else if (Array.isArray(p.layers)) {
    out.layers = cleanLayers(p.layers);
  } else {
    return null;
  }
  if (p.rig && typeof p.rig === 'object' && Array.isArray(p.rig.bones)) out.rig = p.rig;
  return out;
}
// ほかのファイル（local-gallery.js）からも使う
window.sanitizeProjectFile = sanitizeProjectFile;
window.PROJECT_FILE_APP = PROJECT_FILE_APP;

const projectFileInput = document.getElementById('project-file-input');
function openProjectFile() {
  closeFileMenu();
  projectFileInput.value = ''; // 同じファイルを続けて選んでも読み込まれるように
  projectFileInput.click();
}
projectFileInput.addEventListener('change', async () => {
  const file = projectFileInput.files[0];
  if (!file) return;
  let project = null;
  try {
    project = sanitizeProjectFile(JSON.parse(await file.text()));
  } catch (err) { /* JSONとして読めない */ }
  if (!project) {
    showToast('作品ファイルとして読み込めませんでした', true);
    return;
  }
  loadProjectData(project);
  if (window.clearCurrentArtwork) window.clearCurrentArtwork(); // クラウド作品との紐付けは外す
  if (window.clearLocalWork) window.clearLocalWork();             // ギャラリーの作品との紐付けも外す
  markProjectSaved(); // 開いた直後は保存済みの状態。自動保存にも反映する
  showToast(`「${file.name}」を開きました`);
});

document.getElementById('btn-save-file').addEventListener('click', saveProjectFile);
document.getElementById('btn-open-file').addEventListener('click', openProjectFile);
document.getElementById('btn-start-open-file').addEventListener('click', openProjectFile);

function readAutosave() {
  try {
    const rec = JSON.parse(localStorage.getItem(AUTOSAVE_KEY));
    const p = rec && rec.project;
    // コマが1つの作品は layers、2つ以上の作品は frames に絵が入っている（serializeProject）
    return p && (Array.isArray(p.layers) || (Array.isArray(p.frames) && p.frames.length)) ? rec : null;
  } catch (err) {
    return null;
  }
}

const btnRestore = document.getElementById('btn-restore');

function setupRestoreButton() {
  const rec = readAutosave();
  if (!rec) return;
  document.getElementById('restore-time').textContent = new Date(rec.savedAt).toLocaleString('ja-JP', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  btnRestore.style.display = '';
  document.getElementById('btn-new').classList.remove('primary'); // 続きからを一番目立たせる
}

btnRestore.addEventListener('click', () => {
  const rec = readAutosave();
  if (!rec) return;
  try {
    loadProjectData(rec.project);
  } catch (err) {
    console.warn('自動保存データの復元に失敗しました', err);
    return;
  }
  // 開いていたクラウド作品の紐付け（上書き保存先）も戻す
  if (rec.artwork && window.setCurrentArtwork) window.setCurrentArtwork(rec.artwork.id, rec.artwork.name);
  if (rec.localWork && window.setLocalWork) window.setLocalWork(rec.localWork.id, rec.localWork.name);
  hasUnsavedChanges = !!rec.unsaved;
});

window.addEventListener('beforeunload', e => {
  flushAutosave(true);
  if (started && hasUnsavedChanges) {
    e.preventDefault();
    e.returnValue = ''; // 古いブラウザ向け
  }
});
// スマホではbeforeunloadが来ないまま閉じられることがあるため、
// 画面が隠れた時点でも保存しておく
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushAutosave(true);
});

// ── 参考画像ウィンドウ ────────────────────────────────
// キャンバスとは別に、画面上に参考画像を小さく浮かべて表示する。
// トレースと違って絵を描いても隠れない。
// ・ウィンドウ：ドラッグで移動、右下の角で幅と高さを別々に変更できる。
//   位置と大きさはこのブラウザに記憶する（画像そのものは容量が大きくなりうるため記憶しない）。
// ・画像：ピンチ（トラックパッド・2本指）やホイールで拡大縮小し、拡大中はドラッグで見る場所を動かせる。
//   ダブルクリックか、ヘッダーの倍率表示を押すと全体表示に戻る。
const refWindow = document.getElementById('ref-window');
const refBody = document.getElementById('ref-body');
const refImg = document.getElementById('ref-img');
const refEmpty = document.getElementById('ref-empty');
const refResize = document.getElementById('ref-resize');
const refFileInput = document.getElementById('ref-file-input');
const btnRefToggle = document.getElementById('btn-ref-toggle');
const btnRefFit = document.getElementById('btn-ref-fit');
const REF_GEOMETRY_KEY = 'pixelart-ref-window';
const REF_HEADER_H = 28;
const REF_MIN_W = 120;
const REF_MIN_BODY_H = 60;
const REF_DEFAULT_ASPECT = 4 / 3; // 画像を選ぶ前の枠の縦横比
const REF_MAX_ZOOM = 32;          // 全体表示に対する最大倍率

// x, y: ウィンドウ左上の画面座標、w, h: ウィンドウ全体の幅と高さ（ヘッダー込み）
let refGeom = null;
// 画像の表示状態。scale: 画像1pxあたりの画面上の大きさ、
// ox, oy: 表示領域の左上から見た画像の左上の位置、fitted: 全体表示中か
let refView = { scale: 1, ox: 0, oy: 0, fitted: true };

function loadRefGeometry() {
  try {
    const g = JSON.parse(localStorage.getItem(REF_GEOMETRY_KEY));
    if (g && [g.x, g.y, g.w].every(Number.isFinite)) {
      // 高さを記憶していない古い形式なら、幅から決める
      if (!Number.isFinite(g.h)) g.h = Math.round(g.w / REF_DEFAULT_ASPECT) + REF_HEADER_H;
      return g;
    }
  } catch (err) { /* 読めなければ既定の位置にする */ }
  const w = Math.min(240, Math.round(window.innerWidth * 0.6));
  return { x: window.innerWidth - w - 28, y: 100, w, h: Math.round(w / REF_DEFAULT_ASPECT) + REF_HEADER_H };
}

function saveRefGeometry() {
  try { localStorage.setItem(REF_GEOMETRY_KEY, JSON.stringify(refGeom)); } catch (err) { /* 記憶できなくても動作に支障はない */ }
}

// 小窓を、画面からはみ出さない大きさと位置に収める。g は書き換えず、収めたものを返す
// （画面が一時的に狭いだけで、覚えている位置が変わってしまわないように。参考画像・プレビューで使う）
function fitWindowGeom(g, minW, minH) {
  const w = Math.round(Math.max(minW, Math.min(window.innerWidth - 16, g.w)));
  const h = Math.round(Math.max(minH, Math.min(window.innerHeight - 16, g.h)));
  const x = Math.round(Math.max(0, Math.min(window.innerWidth - w, g.x)));
  const y = Math.round(Math.max(0, Math.min(window.innerHeight - h, g.y)));
  return { x, y, w, h };
}

// 画面からはみ出さないように収めて反映する。
// keep: 今見えている位置と大きさを、覚える位置にする（自分で動かしたとき・大きさを変えたとき）
function layoutRefWindow(keep = false) {
  const g = fitWindowGeom(refGeom, REF_MIN_W, REF_HEADER_H + REF_MIN_BODY_H);
  if (keep) Object.assign(refGeom, g);
  refWindow.style.left = g.x + 'px';
  refWindow.style.top = g.y + 'px';
  refWindow.style.width = g.w + 'px';
  refWindow.style.height = g.h + 'px';
  // 全体表示中はウィンドウに合わせて画像も伸び縮みさせ、動かした後は倍率と位置を保つ
  if (refView.fitted) fitRefView();
  applyRefView();
}

// ── 画像の拡大縮小・移動 ──
function refFitScale() {
  if (!refSampleCtx) return 1;
  const { width: nw, height: nh } = refSampleCtx.canvas;
  return Math.min(refBody.clientWidth / nw, refBody.clientHeight / nh);
}

function fitRefView() {
  if (!refSampleCtx) return;
  const { width: nw, height: nh } = refSampleCtx.canvas;
  const s = refFitScale();
  refView = {
    scale: s,
    ox: (refBody.clientWidth - nw * s) / 2,
    oy: (refBody.clientHeight - nh * s) / 2,
    fitted: true,
  };
}

// 画像は窓の外へも自由に動かせる（見失ったら、ダブルクリックか倍率のボタンで全体表示に戻る）

function applyRefView() {
  if (!refSampleCtx) return;
  const { width: nw, height: nh } = refSampleCtx.canvas;
  refImg.style.width = nw * refView.scale + 'px';
  refImg.style.height = nh * refView.scale + 'px';
  refImg.style.transform = `translate(${refView.ox}px, ${refView.oy}px)`;
  // 拡大表示のときはぼかさずにドットをくっきり見せる
  refImg.style.imageRendering = refView.scale > 1 ? 'pixelated' : 'auto';
  refBody.classList.add('zoomed'); // 画像はいつでもドラッグで動かせる（つかむ形のカーソル）
  btnRefFit.style.display = refView.fitted ? 'none' : '';
  btnRefFit.textContent = Math.round(refView.scale / refFitScale() * 100) + '%';
  saveRefStateSoon(); // 画像ごとの倍率と位置を覚えておく
}

// 倍率を変える。(cx, cy)は表示領域内の基準点で、その下にある画像上の点が動かないようにする。
// 基準点を別の位置(tx, ty)へ移したいとき（2本指で拡大しながら動かす）はそれも指定する。
// 小さくするのは全体表示の 1/5 まで、大きくするのは REF_MAX_ZOOM 倍まで
function clampRefScale(s) {
  const fit = refFitScale();
  return Math.max(fit * 0.2, Math.min(fit * REF_MAX_ZOOM, s));
}
function setRefScale(newScale, cx, cy, base = refView, tx = cx, ty = cy) {
  const s = clampRefScale(newScale);
  refView = {
    scale: s,
    ox: tx - (cx - base.ox) * (s / base.scale),
    oy: ty - (cy - base.oy) * (s / base.scale),
    fitted: false, // 全体表示に戻すのは、ダブルクリックか倍率のボタンで
  };
  applyRefView();
}

// ── ホイールでの拡大縮小を、なめらかに ──
// ホイールを回すたびに目標の倍率を決め、毎フレーム少しずつ近づける（カーソルの下の点は動かさない）
let refZoomAnim = null; // { target, cx, cy, raf }
function stopRefZoomAnim() {
  if (refZoomAnim) cancelAnimationFrame(refZoomAnim.raf);
  refZoomAnim = null;
}
function smoothRefZoom(factor, cx, cy) {
  const from = refZoomAnim ? refZoomAnim.target : refView.scale;
  const target = clampRefScale(from * factor);
  if (refZoomAnim) { Object.assign(refZoomAnim, { target, cx, cy }); return; }
  refZoomAnim = { target, cx, cy, raf: 0 };
  const step = () => {
    const a = refZoomAnim;
    if (!a) return;
    const gap = Math.log(a.target / refView.scale);
    if (Math.abs(gap) < 0.003) { setRefScale(a.target, a.cx, a.cy); refZoomAnim = null; return; }
    setRefScale(refView.scale * Math.exp(gap * 0.3), a.cx, a.cy); // 残りの3割ずつ近づける
    a.raf = requestAnimationFrame(step);
  };
  refZoomAnim.raf = requestAnimationFrame(step);
}

function refBodyPoint(clientX, clientY) {
  const r = refBody.getBoundingClientRect();
  return { x: clientX - r.left, y: clientY - r.top };
}

function setRefWindowOpen(open) {
  // 閉じる前に、見ていた倍率と位置を覚えておく（閉じると窓の大きさが読めなくなる）
  if (!open && refWindow.style.display !== 'none' && refImages[refIndex]) refImages[refIndex].view = captureRefView();
  if (open) {
    if (!refGeom) refGeom = loadRefGeometry();
    refWindow.style.display = 'flex';
    layoutRefWindow();
  } else {
    refWindow.style.display = 'none';
  }
  btnRefToggle.classList.toggle('active', open);
  btnRefToggle.title = open ? '参考画像を閉じる' : '参考画像を表示';
  saveRefState(); // 開いているかどうかも、次に開いたときのために覚えておく
}

// ── 参考画像は何枚でも持てる。「＜」「＞」（←→キー）で切り替え、🗑 で表示中の画像を消す ──
let refImages = []; // { id, img（読み込んだ画像）, name, view（見ていた倍率と位置。全体表示なら null） }
let refIndex = -1;  // 表示している画像（無ければ -1）
let refRestoring = false; // 前に入れた画像を読み直している間（その間は覚え直さない）
const btnRefPrev = document.getElementById('btn-ref-prev');
const btnRefNext = document.getElementById('btn-ref-next');
const btnRefDelete = document.getElementById('btn-ref-delete');
const refCount = document.getElementById('ref-count');

// i 枚目を表示する。その画像を前に見ていた倍率と位置に戻す（初めてなら全体表示）。
// remember: 今出している画像の倍率と位置を覚えてから切り替えるか（消したあとは覚えない）
function showRefImage(i, remember = true) {
  const title = refWindow.querySelector('.ref-title');
  if (remember && refImages[refIndex]) refImages[refIndex].view = captureRefView();
  const many = refImages.length > 1;
  [btnRefPrev, btnRefNext, refCount].forEach(el => { el.style.display = many ? '' : 'none'; });
  btnRefDelete.style.display = refImages.length ? '' : 'none';
  if (!refImages.length) {
    // 1枚も無い：画像を選ぶ前の表示に戻す
    refIndex = -1;
    saveRefState();
    refSampleCtx = null;
    refImg.removeAttribute('src');
    refImg.style.display = 'none';
    refEmpty.style.display = '';
    refBody.classList.remove('has-image', 'zoomed');
    btnRefFit.style.display = 'none';
    title.textContent = '参考画像';
    refWindow.title = '';
    return;
  }
  const firstImage = refIndex < 0 && !refRestoring; // 画像が無かった窓に、初めて画像を出すところか
  refIndex = (i + refImages.length) % refImages.length; // 端まで行ったら反対の端へ回る
  const { img, name, view } = refImages[refIndex];
  refImg.src = img.src;
  refImg.style.display = '';
  refEmpty.style.display = 'none';
  refBody.classList.add('has-image');
  prepareRefSampling(img);
  if (!refGeom) refGeom = loadRefGeometry();
  // 窓の大きさは、初めて画像を出すときだけ画像の縦横比に合わせる（切り替えるたびには変えない）
  if (firstImage) refGeom.h = Math.round(refGeom.w * img.naturalHeight / img.naturalWidth) + REF_HEADER_H;
  stopRefZoomAnim();
  refView.fitted = true;
  // タイトルにファイル名を出す（textContentなのでHTMLとして解釈されない）
  title.textContent = name;
  refWindow.title = name;
  refCount.textContent = `${refIndex + 1}/${refImages.length}`;
  setRefWindowOpen(true);
  if (view) { restoreRefView(view); applyRefView(); }
  saveRefGeometry();
  saveRefState();
}

// 見ている倍率と位置を、窓の大きさに左右されない形で取り出す
// （全体表示に対する倍率と、窓のまん中に来ている画像上の点）。全体表示なら null
function captureRefView() {
  if (!refBody.clientWidth) return refImages[refIndex] ? refImages[refIndex].view : null; // 窓を閉じている間は、覚えている値のまま
  if (!refSampleCtx || refView.fitted) return null;
  return {
    rel: refView.scale / refFitScale(),
    cx: (refBody.clientWidth / 2 - refView.ox) / refView.scale,
    cy: (refBody.clientHeight / 2 - refView.oy) / refView.scale,
  };
}
function restoreRefView(v) {
  if (!v || ![v.rel, v.cx, v.cy].every(Number.isFinite)) { fitRefView(); return; }
  const s = clampRefScale(v.rel * refFitScale());
  refView = {
    scale: s,
    ox: refBody.clientWidth / 2 - v.cx * s,
    oy: refBody.clientHeight / 2 - v.cy * s,
    fitted: false,
  };
}

// ── 参考画像を覚えておく ──
// 入れた画像は、閉じても（アプリを終えても）このブラウザ（アプリ）の中に残し、次に開いたときにすぐ出す。
// 画像そのものは IndexedDB に、並び・見ていた画像・画像ごとの倍率と位置・窓を開いていたかは localStorage に置く
const REF_STATE_KEY = 'pixelart-ref-images';
const refStore = (() => {
  let dbPromise = null;
  const open = () => dbPromise || (dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open('superdot-ref-images', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('images', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
  const run = (mode, fn) => open().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction('images', mode);
    const req = fn(tx.objectStore('images'));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  }));
  return {
    put: rec => run('readwrite', st => st.put(rec)),
    get: id => run('readonly', st => st.get(id)),
    del: id => run('readwrite', st => st.delete(id)),
  };
})();
let refStateTimer = 0;
function saveRefState() {
  if (refRestoring) return;
  clearTimeout(refStateTimer);
  refStateTimer = 0;
  const views = {};
  refImages.forEach((r, k) => {
    const v = k === refIndex ? captureRefView() : r.view;
    if (v) views[r.id] = v;
  });
  try {
    localStorage.setItem(REF_STATE_KEY, JSON.stringify({
      ids: refImages.map(r => r.id),
      index: refIndex,
      open: refWindow.style.display !== 'none',
      views,
    }));
  } catch (err) { /* 覚えられなくても使うのに支障はない */ }
}
// 動かしたり拡大したりしている間は、止まってから覚える
function saveRefStateSoon() {
  if (refRestoring) return;
  clearTimeout(refStateTimer);
  refStateTimer = setTimeout(saveRefState, 400);
}
window.addEventListener('pagehide', () => { if (refStateTimer) saveRefState(); });

// 前に入れた画像を読み直す（起動したとき）
async function restoreRefImages() {
  let state = null;
  try { state = JSON.parse(localStorage.getItem(REF_STATE_KEY)); } catch (err) { /* 読めなければ何もしない */ }
  if (!state || !Array.isArray(state.ids) || !state.ids.length) return;
  refRestoring = true;
  try {
    for (const id of state.ids) {
      const rec = await refStore.get(id).catch(() => null);
      if (!rec || !rec.blob) continue;
      const img = await blobToImage(rec.blob).catch(() => null);
      if (!img) continue;
      const v = state.views && state.views[id];
      refImages.push({ id, img, name: rec.name || '参考画像', view: v || null });
    }
    if (refImages.length) {
      const idx = Math.max(0, state.ids.filter(id => refImages.some(r => r.id === id)).indexOf(state.ids[state.index]));
      showRefImage(idx, false);
      if (!state.open) setRefWindowOpen(false);
    }
  } finally {
    refRestoring = false;
  }
  saveRefState(); // 読めなかった画像を並びから外しておく
}
function blobToImage(blob) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = URL.createObjectURL(blob);
  });
}

// 画像を足す（いくつでも）。足し終えたら、最後に足した画像を表示する。
// 画像はこのブラウザ（アプリ）の中にも入れておき、次に開いたときに読み直す
function loadRefImageFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  blobToImage(file).then(img => {
    const id = `ref-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const name = file.name || '参考画像';
    refImages.push({ id, img, name, view: null });
    showRefImage(refImages.length - 1);
    refStore.put({ id, name, blob: file, added: Date.now() }).catch(() => { /* 入れておけなくても、今は見られる */ });
  }).catch(() => { /* 読めない画像は足さない */ });
}
function loadRefImageFiles(files) {
  [...(files || [])].filter(f => f.type.startsWith('image/')).forEach(loadRefImageFile);
}
function deleteRefImage() {
  if (refIndex < 0) return;
  const [gone] = refImages.splice(refIndex, 1);
  refStore.del(gone.id).catch(() => {});
  URL.revokeObjectURL(gone.img.src);
  // 消したあとは、同じ位置（＝次の画像）を出す。最後の画像を消したら1つ前
  showRefImage(Math.min(refIndex, refImages.length - 1), false);
}
btnRefPrev.addEventListener('click', () => showRefImage(refIndex - 1));
btnRefNext.addEventListener('click', () => showRefImage(refIndex + 1));
btnRefDelete.addEventListener('click', deleteRefImage);
// マウスが参考画像の上にあるときは、←→キーでも切り替える（移動ツールの矢印キーとぶつからないように）
let refHovered = false;
refWindow.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') refHovered = true; });
refWindow.addEventListener('pointerleave', () => { refHovered = false; });
document.addEventListener('keydown', e => {
  if (!refHovered || refImages.length < 2 || refWindow.style.display === 'none') return;
  if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault();
  e.stopImmediatePropagation(); // 移動ツールの矢印キーとして使わない
  showRefImage(refIndex + (e.key === 'ArrowRight' ? 1 : -1));
}, true);

// ── 参考画像からのスポイト ──
// スポイトツールを選んでいるときに参考画像をクリックすると、その位置の色を取る。
// 色を読むために、画像を原寸で作業用キャンバスに描いておく。
let refSampleCtx = null;

function prepareRefSampling(img) {
  const cv = document.createElement('canvas');
  cv.width = img.naturalWidth;
  cv.height = img.naturalHeight;
  refSampleCtx = cv.getContext('2d', { willReadFrequently: true });
  refSampleCtx.drawImage(img, 0, 0);
}

// 画面座標 → 画像上の色（'#rrggbb'）。画像の外や透明な部分ならnull。
function refColorAt(clientX, clientY) {
  if (!refSampleCtx) return null;
  const { width: nw, height: nh } = refSampleCtx.canvas;
  const p = refBodyPoint(clientX, clientY);
  const x = Math.floor((p.x - refView.ox) / refView.scale);
  const y = Math.floor((p.y - refView.oy) / refView.scale);
  if (x < 0 || y < 0 || x >= nw || y >= nh) return null;
  const [r, g, b, a] = refSampleCtx.getImageData(x, y, 1, 1).data;
  if (a < 128) return null; // キャンバスのスポイトと同じく、透明な所では色を変えない
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}

function isRefPicking(e) {
  return currentTool === 'pick' && refSampleCtx && refBody.contains(e.target);
}

// スポイト中は、カーソルの下の色をステータスバーに表示する
refBody.addEventListener('pointermove', e => {
  if (currentTool !== 'pick') return;
  statColor.textContent = refColorAt(e.clientX, e.clientY) || '—';
  if (!refSampleCtx || e.pointerType !== 'mouse') return;
  // 拡大鏡には画像の原寸のピクセルを並べる
  const { width: nw, height: nh } = refSampleCtx.canvas;
  const p = refBodyPoint(e.clientX, e.clientY);
  const x = Math.floor((p.x - refView.ox) / refView.scale);
  const y = Math.floor((p.y - refView.oy) / refView.scale);
  if (x < 0 || y < 0 || x >= nw || y >= nh) { hidePickLoupe(); return; }
  const h = (LOUPE_CELLS - 1) / 2;
  const sx = Math.max(0, x - h), sy = Math.max(0, y - h);
  const sw = Math.min(nw, x + h + 1) - sx, sh = Math.min(nh, y + h + 1) - sy;
  const data = refSampleCtx.getImageData(sx, sy, sw, sh).data;
  showPickLoupe(e.clientX, e.clientY, (dx, dy) => {
    const ix = x + dx - sx, iy = y + dy - sy;
    if (ix < 0 || iy < 0 || ix >= sw || iy >= sh) return undefined;
    const k = (iy * sw + ix) * 4;
    if (data[k + 3] < 128) return null;
    return '#' + [data[k], data[k + 1], data[k + 2]].map(v => v.toString(16).padStart(2, '0')).join('');
  });
});
refBody.addEventListener('pointerleave', () => {
  if (currentTool === 'pick') statColor.textContent = '—';
  hidePickLoupe();
});

btnRefToggle.addEventListener('click', () => {
  setRefWindowOpen(refWindow.style.display === 'none');
});
document.getElementById('btn-ref-close').addEventListener('click', () => setRefWindowOpen(false));
document.getElementById('btn-ref-change').addEventListener('click', () => refFileInput.click());
refFileInput.addEventListener('change', e => {
  loadRefImageFiles(e.target.files);
  refFileInput.value = ''; // 同じ画像をもう一度選んでも読み込めるようにする
});

function resetRefView() {
  stopRefZoomAnim();
  fitRefView();
  applyRefView();
}
btnRefFit.addEventListener('click', resetRefView);
refBody.addEventListener('dblclick', () => { if (refSampleCtx) resetRefView(); });

refBody.addEventListener('dragover', e => { e.preventDefault(); refBody.classList.add('drag-over'); });
refBody.addEventListener('dragleave', () => refBody.classList.remove('drag-over'));
refBody.addEventListener('drop', e => {
  e.preventDefault();
  refBody.classList.remove('drag-over');
  loadRefImageFiles(e.dataTransfer.files);
});

// ホイール・トラックパッドのピンチで拡大縮小（カーソル位置を中心にする）。
// トラックパッドのピンチはCtrl付きの細かいホイールとして届くので感度を上げる。
refWindow.addEventListener('wheel', e => {
  e.preventDefault(); // ブラウザ自体の拡大（Ctrl+ホイール）を防ぐ
  if (!refSampleCtx) return;
  const unit = e.deltaMode === 1 ? 20 : 1;
  const factor = Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.002));
  const p = refBodyPoint(e.clientX, e.clientY);
  if (e.ctrlKey) { stopRefZoomAnim(); setRefScale(refView.scale * factor, p.x, p.y); } // ピンチはもともとなめらか
  else smoothRefZoom(factor, p.x, p.y);
}, { passive: false });

// ── ウィンドウ上のドラッグ操作 ──
// 1本指（マウス）：拡大中の画像の上なら見る場所の移動、それ以外はウィンドウの移動。
// 2本指：画像の拡大縮小（ピンチ）と移動。
// 画像が未選択のときは、動かさずに離したら画像選択を開く。
const refPointers = new Map(); // pointerId → {x, y}
let refGesture = null;

function beginRefSingle(clientX, clientY, target) {
  // 画像の上をドラッグしたら、いつでも画像を動かす（窓は見出しをつかんで動かす）
  const pan = refBody.contains(target) && refSampleCtx;
  if (pan) stopRefZoomAnim();
  const shown = fitWindowGeom(refGeom, REF_MIN_W, REF_HEADER_H + REF_MIN_BODY_H); // 今見えている位置から動かす
  refGesture = {
    mode: pan ? 'pan' : 'move',
    px: clientX, py: clientY,
    x: shown.x, y: shown.y, ox: refView.ox, oy: refView.oy,
    moved: false, target,
  };
}

function beginRefPinch() {
  const [a, b] = [...refPointers.values()];
  const c = refBodyPoint((a.x + b.x) / 2, (a.y + b.y) / 2);
  refGesture = {
    mode: 'pinch',
    dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
    cx: c.x, cy: c.y,
    base: { ...refView },
    moved: true,
  };
}

refWindow.addEventListener('pointerdown', e => {
  if (e.button !== 0 || e.target.closest('button') || e.target === refResize) return;
  e.preventDefault();
  if (isRefPicking(e) && !refPointers.size) {
    // スポイト中は画像部分では移動せず色を取る（ヘッダーをつかめば移動できる）
    const color = refColorAt(e.clientX, e.clientY);
    if (color) setColor(color);
    return;
  }
  try { refWindow.setPointerCapture(e.pointerId); } catch (err) { /* 捕捉できなくても操作は続けられる */ }
  refPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (refPointers.size === 1) beginRefSingle(e.clientX, e.clientY, e.target);
  else if (refPointers.size === 2 && refSampleCtx) beginRefPinch();
});

refWindow.addEventListener('pointermove', e => {
  if (!refPointers.has(e.pointerId)) return;
  refPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const g = refGesture;
  if (!g) return;
  if (g.mode === 'pinch') {
    if (refPointers.size < 2) return;
    const [a, b] = [...refPointers.values()];
    const c = refBodyPoint((a.x + b.x) / 2, (a.y + b.y) / 2);
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    // 開始時に指の中心にあった画像上の点を、今の指の中心へ合わせる
    setRefScale(g.base.scale * dist / g.dist, g.cx, g.cy, g.base, c.x, c.y);
    return;
  }
  const dx = e.clientX - g.px, dy = e.clientY - g.py;
  if (!g.moved && Math.abs(dx) + Math.abs(dy) < 4) return; // 小さな手ぶれはクリック扱い
  g.moved = true;
  if (g.mode === 'pan') {
    refView.ox = g.ox + dx;
    refView.oy = g.oy + dy;
    refView.fitted = false; // 動かしたら、窓の大きさを変えても位置と倍率を保つ
    applyRefView();
  } else if (g.mode === 'move') {
    refGeom.x = g.x + dx;
    refGeom.y = g.y + dy;
    layoutRefWindow(true);
  }
});

function endRefPointer(e) {
  if (!refPointers.has(e.pointerId)) return;
  refPointers.delete(e.pointerId);
  const g = refGesture;
  if (refPointers.size === 1 && g && g.mode === 'pinch') {
    // ピンチの途中で1本離したら、残った指では拡大中の画像の移動だけを続ける
    // （いきなりウィンドウが動き出さないようにする）
    const [p] = [...refPointers.values()];
    beginRefSingle(p.x, p.y, refBody);
    if (refGesture.mode !== 'pan') refGesture.mode = 'none';
    refGesture.moved = true;
    return;
  }
  if (refPointers.size) return;
  refGesture = null;
  if (!g) return;
  if (g.mode === 'move' && g.moved) saveRefGeometry();
  else if (!g.moved && refEmpty.style.display !== 'none' && refBody.contains(g.target)) refFileInput.click();
}
refWindow.addEventListener('pointerup', endRefPointer);
refWindow.addEventListener('pointercancel', endRefPointer);

// 右下のつまみで大きさを変える（左上の位置は固定し、幅と高さは別々に動かせる）
refResize.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  layoutRefWindow(true); // 今見えている大きさから変える
  const start = { px: e.clientX, py: e.clientY, w: refGeom.w, h: refGeom.h };
  refResize.setPointerCapture(e.pointerId);
  const onMove = ev => {
    // 画面の右端・下端を越えて広げた分は、ウィンドウを動かさずに切り捨てる
    refGeom.w = Math.min(start.w + ev.clientX - start.px, window.innerWidth - refGeom.x);
    refGeom.h = Math.min(start.h + ev.clientY - start.py, window.innerHeight - refGeom.y);
    layoutRefWindow(true);
  };
  const onUp = () => {
    refResize.removeEventListener('pointermove', onMove);
    refResize.removeEventListener('pointerup', onUp);
    refResize.removeEventListener('pointercancel', onUp);
    saveRefGeometry();
  };
  refResize.addEventListener('pointermove', onMove);
  refResize.addEventListener('pointerup', onUp);
  refResize.addEventListener('pointercancel', onUp);
});

window.addEventListener('resize', () => {
  if (refWindow.style.display !== 'none') layoutRefWindow();
});

// ── パレットの切り出し ──
// 「カラー」「カスタムカラー」の見出しの右のボタンを押すと、中身（.popout-body）を画面上の小窓に移す。
// 小窓は見出しをつかんで動かし、右下のつまみで幅を変えられる。もう一度ボタンを押すか、小窓の ✕ でパネルに戻る。
// 位置・幅・切り出しているかどうかは、次に開いたときのために覚えておく。
const FLOAT_PALETTE_KEY = 'pixelart-float-palettes';
const FLOAT_PALETTE_MIN_W = 160;
let floatPaletteState = {}; // key → {open, x, y, w}
try {
  floatPaletteState = JSON.parse(localStorage.getItem(FLOAT_PALETTE_KEY)) || {};
} catch (err) { /* 読めなければ何も覚えていない状態から始める */ }
function saveFloatPalettes() {
  try { localStorage.setItem(FLOAT_PALETTE_KEY, JSON.stringify(floatPaletteState)); } catch (err) { /* 記憶できなくても動作に支障はない */ }
}

const floatPalettes = {}; // key → {section, body, btn, win, winBody}

// パレットから開くモーダルは、左パネルの中にあると切り出した小窓より奥に出てしまうため、パネルの外へ出しておく
['palette-export-modal', 'color-pick-modal', 'confirm-delete-all'].forEach(id => {
  document.body.appendChild(document.getElementById(id));
});

// 画面からはみ出さないように収めて反映する。
// keep: 今見えている位置と幅を、覚える位置にする（自分で動かしたとき・幅を変えたとき）
function layoutFloatPalette(fp, keep = false) {
  const g = floatPaletteState[fp.key];
  const w = Math.round(Math.max(FLOAT_PALETTE_MIN_W, Math.min(window.innerWidth - 16, g.w)));
  fp.win.style.width = w + 'px';
  const h = fp.win.offsetHeight;
  const x = Math.round(Math.max(0, Math.min(window.innerWidth - w, g.x)));
  const y = Math.round(Math.max(0, Math.min(window.innerHeight - h, g.y)));
  fp.win.style.left = x + 'px';
  fp.win.style.top = y + 'px';
  if (keep) Object.assign(g, { x, y, w });
}

// 最後に触った小窓をもう一方より手前に出す
function bringFloatPaletteToFront(fp) {
  Object.values(floatPalettes).forEach(o => o.win.classList.toggle('front', o === fp));
}

function setPalettePoppedOut(key, out) {
  const fp = floatPalettes[key];
  if (out) {
    if (!floatPaletteState[key] || floatPaletteState[key].w == null) {
      // 初めて切り出すときは、右のパネルのすぐ左、パネルにあったのと同じ高さに置く
      const r = fp.section.getBoundingClientRect();
      const dockLeft = document.getElementById('color-dock').getBoundingClientRect().left;
      const w = Math.max(r.width - 8, FLOAT_PALETTE_MIN_W);
      floatPaletteState[key] = { x: Math.max(dockLeft - w - 12, 0), y: r.top, w };
    }
    fp.winBody.appendChild(fp.body);
    fp.win.style.display = 'flex';
    layoutFloatPalette(fp);
    bringFloatPaletteToFront(fp);
  } else {
    fp.section.appendChild(fp.body);
    fp.win.style.display = 'none';
  }
  floatPaletteState[key].open = out;
  fp.section.classList.toggle('popped-out', out);
  fp.btn.classList.toggle('active', out);
  fp.btn.title = out ? 'パネルに戻す' : 'パネルから切り出して、画面の好きな場所に置く';
  saveFloatPalettes();
}

document.querySelectorAll('.panel-section[data-popout]').forEach(section => {
  const key = section.dataset.popout;
  const win = document.createElement('div');
  win.className = 'float-palette';
  win.style.display = 'none';
  win.innerHTML = `
    <div class="ref-header">
      <span class="ref-title"></span>
      <button class="ref-header-btn" title="パネルに戻す">✕</button>
    </div>
    <div class="float-palette-body"></div>
    <div class="float-palette-resize" title="ドラッグで幅を変更"></div>`;
  win.querySelector('.ref-title').textContent = section.dataset.popoutTitle;
  document.body.appendChild(win);
  const fp = {
    key, section, win,
    body: section.querySelector('.popout-body'),
    btn: section.querySelector('.popout-btn'),
    winBody: win.querySelector('.float-palette-body'),
  };
  floatPalettes[key] = fp;

  fp.btn.addEventListener('click', () => setPalettePoppedOut(key, !section.classList.contains('popped-out')));
  win.querySelector('.ref-header-btn').addEventListener('click', () => setPalettePoppedOut(key, false));
  win.addEventListener('pointerdown', () => bringFloatPaletteToFront(fp));

  // 見出しをつかんで動かす
  const header = win.querySelector('.ref-header');
  header.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    const g = floatPaletteState[key];
    layoutFloatPalette(fp, true); // 今見えている位置から動かす
    const start = { px: e.clientX, py: e.clientY, x: g.x, y: g.y };
    header.setPointerCapture(e.pointerId);
    const onMove = ev => {
      g.x = start.x + ev.clientX - start.px;
      g.y = start.y + ev.clientY - start.py;
      layoutFloatPalette(fp, true);
    };
    const onUp = () => {
      header.removeEventListener('pointermove', onMove);
      header.removeEventListener('pointerup', onUp);
      header.removeEventListener('pointercancel', onUp);
      saveFloatPalettes();
    };
    header.addEventListener('pointermove', onMove);
    header.addEventListener('pointerup', onUp);
    header.addEventListener('pointercancel', onUp);
  });

  // 右下のつまみで幅を変える（色の四角は幅に合わせて大きくなる）
  const grip = win.querySelector('.float-palette-resize');
  grip.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const g = floatPaletteState[key];
    layoutFloatPalette(fp, true);
    const start = { px: e.clientX, w: g.w };
    grip.setPointerCapture(e.pointerId);
    const onMove = ev => {
      g.w = Math.min(start.w + ev.clientX - start.px, window.innerWidth - g.x);
      layoutFloatPalette(fp, true);
    };
    const onUp = () => {
      grip.removeEventListener('pointermove', onMove);
      grip.removeEventListener('pointerup', onUp);
      grip.removeEventListener('pointercancel', onUp);
      saveFloatPalettes();
    };
    grip.addEventListener('pointermove', onMove);
    grip.addEventListener('pointerup', onUp);
    grip.addEventListener('pointercancel', onUp);
  });
});

// 前回切り出していたパレットは、また切り出した状態で始める（タブレットは色パネルがあるので切り出さない）
function restoreFloatPalettes() {
  if (tabletUI) return;
  for (const key in floatPalettes) {
    if (floatPaletteState[key] && floatPaletteState[key].open) setPalettePoppedOut(key, true);
  }
}

window.addEventListener('resize', () => {
  Object.values(floatPalettes).forEach(fp => {
    if (fp.win.style.display !== 'none') layoutFloatPalette(fp);
  });
});

// ── 長押しでボタンの説明を出す（スマホ・タブレット） ──
// パソコンではマウスを乗せると title の説明が出るが、タッチでは出ないため、
// ボタンを長押ししたら title の内容を吹き出しで出す。長押しした後に離しても、押したことにはしない。
// 押している間だけ働くボタン（👁 など）は data-no-tip で外す。
const TIP_PRESS_MS = 500;
const touchTip = document.createElement('div');
touchTip.className = 'touch-tip';
touchTip.style.display = 'none';
document.body.appendChild(touchTip);
let tipPress = null;      // 押している途中 {target, x, y, timer, shown}
let tipHideTimer = null;
let tipSuppressClick = null; // 長押しの後に来るクリックを止める {target, until}

function hideTouchTip() {
  clearTimeout(tipHideTimer);
  touchTip.style.display = 'none';
}

function showTouchTip(target) {
  const text = target.getAttribute('title');
  if (!text) return false;
  touchTip.textContent = text;
  touchTip.style.display = 'block';
  // ボタンの上に出す。上に場所が無ければ下に出し、左右は画面からはみ出さないようにする
  const r = target.getBoundingClientRect();
  const w = touchTip.offsetWidth, h = touchTip.offsetHeight;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
  let top = r.top - h - 8;
  if (top < 8) top = r.bottom + 8;
  touchTip.style.left = left + 'px';
  touchTip.style.top = top + 'px';
  return true;
}

document.addEventListener('pointerdown', e => {
  hideTouchTip();
  tipSuppressClick = null;
  if (e.pointerType === 'mouse') return;
  const target = e.target.closest('button[title], .color-dot[title], .cube-face[title]');
  if (!target || target.closest('[data-no-tip]')) return;
  const press = { target, x: e.clientX, y: e.clientY, shown: false };
  press.timer = setTimeout(() => { press.shown = showTouchTip(target); }, TIP_PRESS_MS);
  tipPress = press;
}, true);

document.addEventListener('pointermove', e => {
  // 指がずれたら（スクロールなど）長押しではない
  if (tipPress && !tipPress.shown && Math.hypot(e.clientX - tipPress.x, e.clientY - tipPress.y) > 10) {
    clearTimeout(tipPress.timer);
    tipPress = null;
  }
}, true);

['pointerup', 'pointercancel'].forEach(type => {
  document.addEventListener(type, () => {
    if (!tipPress) return;
    clearTimeout(tipPress.timer);
    if (tipPress.shown) {
      tipSuppressClick = { target: tipPress.target, until: performance.now() + 800 };
      tipHideTimer = setTimeout(hideTouchTip, 2500); // 読めるよう、離した後もしばらく出しておく
    }
    tipPress = null;
  }, true);
});

document.addEventListener('click', e => {
  const s = tipSuppressClick;
  if (!s || performance.now() > s.until || !s.target.contains(e.target)) return;
  tipSuppressClick = null;
  e.preventDefault();
  e.stopPropagation();
}, true);

// スマホの長押しメニューを出さない（説明を出している所だけ）
document.addEventListener('contextmenu', e => {
  if (tipPress || touchTip.style.display !== 'none') e.preventDefault();
}, true);

// ── 起動 ─────────────────────────────────────────────
buildPalette();
buildCustomPalette();
buildConvertPalette();
restoreFloatPalettes();
setColor('#3a3a38');
setupRestoreButton();
restoreRefImages(); // 前に入れた参考画像を読み直す（開いていたら窓も出す）
initCells(cols, rows, false);
resizeCanvases();
// 初期表示でもキャンバスを中央に配置する。読み込み直後はレイアウトが
// 確定しきっていないことがあるため、タスクを分けて余白を再計算してから
// 中央へスクロールする。requestAnimationFrameは非表示タブで発火しないため
// 使わない（バックグラウンドで開かれた場合に中央にならなくなる）。
function centerCanvasOnBoot() {
  updateScrollPadding();
  centerCanvas();
}
setTimeout(centerCanvasOnBoot, 0);
window.addEventListener('load', centerCanvasOnBoot);
