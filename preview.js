// ── プレビュー窓（今のキャンバスの絵を小さく見る） ─────────
// 「表示 ▸ プレビュー」で出す、動かせる小窓。描いた絵（見えているレイヤーを重ねたもの）を、
// グリッドや定規なしで表示する。描くたびにすぐ描き直す（アニメーションの再生中もそのコマが出る）。
// 参考画像の窓と同じように、ホイール（なめらかに動く）・ピンチで自由に拡大縮小でき、
// 絵はドラッグでいつでも、窓の外へも自由に動かせる（窓は見出しをつかんで動かす）。
// ダブルクリックで全体表示に戻る。見出しのボタンは「全体」→「×1」→「×2」→「×4」の切り替えで、
// 自由に拡大したときは今の倍率（×2.5 など。1ドット＝画面の何ピクセルか）を表示し、押すと全体に戻る。
// ×1 は1ドット＝画面の1ピクセルで、ゲームなどで実際に表示される大きさの確認に使う。
// 窓の位置・大きさ・倍率・絵を動かした位置・出しているかは、このブラウザに覚えておく。
// script.js の後に読み込むこと（drawCells・cMain・cols・rows などを使う）。
(() => {
  const win = document.getElementById('preview-window');
  const body = document.getElementById('preview-body');
  const cv = document.getElementById('preview-canvas');
  const grip = document.getElementById('preview-resize');
  const btnMode = document.getElementById('btn-preview-mode');
  const btnMenu = document.getElementById('btn-menu-preview');
  const KEY = 'pixelart-preview-window';
  const HEADER_H = 28, MIN_W = 120, MIN_BODY_H = 60;
  const PRESETS = [1, 2, 4];

  // mode: 'fit'（窓に合わせる）か、1ドットの大きさ（画面のCSSピクセル。小数もある）
  // center: 窓のまん中に来ている絵の上の点（マス。窓の大きさが変わっても同じ所を見せる）。真ん中のままなら null
  let state = { open: false, mode: 'fit', center: null, x: null, y: null, w: 220, h: 220 };
  try { state = { ...state, ...JSON.parse(localStorage.getItem(KEY)) }; } catch (err) { /* 読めなければ初期値 */ }
  if (state.mode !== 'fit' && !(Number.isFinite(state.mode) && state.mode > 0)) state.mode = 'fit';
  if (!state.center || ![state.center.x, state.center.y].every(Number.isFinite)) state.center = null;
  if (![state.x, state.y].every(Number.isFinite)) state.x = state.y = null;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (err) { /* 覚えられなくても使える */ } };

  // 今の見え方（キャンバスの実際のピクセル単位）。s: 1ドットの大きさ、ox, oy: 絵の左上の位置。render が毎回入れ直す
  let view = { s: 1, ox: 0, oy: 0 };
  let zoomRaw = 1;        // ホイールやピンチで少しずつ変わる倍率（表示はこれを整数に丸めて、ドットの大きさをそろえる）
  let centerNext = true;  // 次に描くとき、絵を真ん中（動かした位置を覚えていれば、その位置）に置く
  const dpr = () => window.devicePixelRatio || 1;

  // 画面からはみ出さないように置く。画面が狭くて寄せただけのときは、覚えている位置は変えない。
  // keep: 今見えている位置と大きさを、覚える位置にする（自分で動かしたとき・大きさを変えたとき）
  function layout(keep = false) {
    if (state.x === null) { state.x = window.innerWidth - state.w - 300; state.y = 120; } // 初めては右のパネルの左あたり
    const g = fitWindowGeom(state, MIN_W, HEADER_H + MIN_BODY_H);
    if (keep) Object.assign(state, g);
    Object.assign(win.style, { left: g.x + 'px', top: g.y + 'px', width: g.w + 'px', height: g.h + 'px' });
    render();
  }

  function setOpen(open) {
    state.open = open;
    win.style.display = open ? 'flex' : 'none';
    btnMenu.classList.toggle('active', open);
    if (open) { centerNext = true; layout(); }
    save();
  }

  // ── 倍率 ──
  // 全体表示の大きさ。窓に収まる大きさで、1以上なら整数にしてくっきり見せる
  function fitScale() {
    const s = Math.min(cv.width / cols, cv.height / rows);
    return s >= 1 ? Math.floor(s) : s;
  }
  // 小さくするのは全体か ×1 の小さいほうの 1/4 まで、大きくするのは全体の32倍か1ドット64ピクセルの大きいほうまで
  function zoomLimits() {
    const fit = fitScale();
    return { min: Math.min(fit, dpr()) / 4, max: Math.max(fit * 32, 64 * dpr()) };
  }
  // なめらかに拡大縮小できるよう、倍率は整数に丸めない（全体・×1・×2・×4 は整数でくっきり）
  const roundScale = raw => raw;

  function formatZoom(n) {
    return n >= 10 ? String(Math.round(n)) : String(Math.round(n * 10) / 10);
  }
  function updateModeButton() {
    if (state.mode === 'fit') {
      btnMode.textContent = '全体';
      btnMode.title = '窓に合わせて全体を表示中（押すと ×1：1ドット＝1ピクセル）。ホイール・ピンチで自由に拡大できます';
    } else {
      btnMode.textContent = '×' + formatZoom(view.s / dpr());
      btnMode.title = PRESETS.includes(state.mode) && state.mode !== PRESETS[PRESETS.length - 1]
        ? `1ドット＝${btnMode.textContent.slice(1)}ピクセルで表示中（押すと次の大きさ。ダブルクリックで全体）`
        : `1ドット＝${btnMode.textContent.slice(1)}ピクセルで表示中（押すと全体に戻る）`;
    }
    body.classList.toggle('zoomed', canPan());
  }

  // 全体 → ×1 → ×2 → ×4 → 全体。自由に拡大しているときは全体に戻す
  function setPreset(mode) {
    stopZoomAnim();
    state.mode = mode;
    if (mode !== 'fit') zoomRaw = mode * dpr();
    state.center = null; // 真ん中に置き直す
    centerNext = true;
    save();
    render();
  }
  btnMode.addEventListener('click', () => {
    const i = PRESETS.indexOf(state.mode);
    if (state.mode === 'fit') setPreset(PRESETS[0]);
    else if (i >= 0 && i < PRESETS.length - 1) setPreset(PRESETS[i + 1]);
    else setPreset('fit');
  });

  // 倍率を変える。(cx, cy)（キャンバス上の点）の下にある絵の点が動かないようにする。
  // 2本指で拡大しながら動かすときは、その点を (tx, ty) へ移す
  function setZoom(raw, cx, cy, base = view, tx = cx, ty = cy) {
    const { min, max } = zoomLimits();
    zoomRaw = Math.max(min, Math.min(max, raw));
    const s = roundScale(zoomRaw);
    view = { s, ox: tx - (cx - base.ox) * (s / base.s), oy: ty - (cy - base.oy) * (s / base.s) };
    state.mode = s / dpr(); // 全体表示に戻すのは、ダブルクリックか見出しのボタンで
    rememberCenter();
    save();
    render();
  }

  // 今の見え方から、窓のまん中に来ている絵の上の点を覚える
  function rememberCenter() {
    state.center = { x: (cv.width / 2 - view.ox) / view.s, y: (cv.height / 2 - view.oy) / view.s };
  }

  // ── ホイールでの拡大縮小を、なめらかに ──
  // ホイールを回すたびに目標の倍率を決め、毎フレーム少しずつ近づける（カーソルの下の点は動かさない）
  let zoomAnim = null; // { target, cx, cy, raf }
  function stopZoomAnim() {
    if (zoomAnim) cancelAnimationFrame(zoomAnim.raf);
    zoomAnim = null;
  }
  function smoothZoom(factor, cx, cy) {
    const { min, max } = zoomLimits();
    const target = Math.max(min, Math.min(max, (zoomAnim ? zoomAnim.target : zoomRaw) * factor));
    if (zoomAnim) { Object.assign(zoomAnim, { target, cx, cy }); return; }
    zoomAnim = { target, cx, cy, raf: 0 };
    const step = () => {
      const a = zoomAnim;
      if (!a) return;
      const gap = Math.log(a.target / zoomRaw);
      if (Math.abs(gap) < 0.003) { setZoom(a.target, a.cx, a.cy); zoomAnim = null; return; }
      setZoom(zoomRaw * Math.exp(gap * 0.3), a.cx, a.cy); // 残りの3割ずつ近づける
      a.raf = requestAnimationFrame(step);
    };
    zoomAnim.raf = requestAnimationFrame(step);
  }

  // 絵はドラッグでいつでも、窓の外へも自由に動かせる（見失ったら、ダブルクリックで全体表示に戻る）
  const canPan = () => true;

  // ── 描く ──
  // キャンバス（canvas-main）にはもう重ねた絵が描いてあるので、それを写す
  let drawnCols = 0, drawnRows = 0; // 前に描いたときのキャンバスの大きさ
  let checker = null;
  function checkerPattern(ctx) {
    if (!checker) {
      const c = document.createElement('canvas');
      c.width = c.height = 8;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, 8, 8);
      g.fillStyle = '#e4e4e4'; g.fillRect(0, 0, 4, 4); g.fillRect(4, 4, 4, 4);
      checker = c;
    }
    return ctx.createPattern(checker, 'repeat');
  }
  function render() {
    if (!state.open || typeof cMain === 'undefined') return;
    const bw = body.clientWidth, bh = body.clientHeight;
    if (!bw || !bh) return;
    if (cv.width !== Math.round(bw * dpr()) || cv.height !== Math.round(bh * dpr())) {
      cv.width = Math.round(bw * dpr());
      cv.height = Math.round(bh * dpr());
    }
    // キャンバスの大きさが変わったら（別の作品を開いたときなど）、覚えている位置に置き直す
    if (cols !== drawnCols || rows !== drawnRows) { drawnCols = cols; drawnRows = rows; centerNext = true; }
    if (state.mode === 'fit') {
      const s = fitScale();
      zoomRaw = s;
      view = { s, ox: (cv.width - cols * s) / 2, oy: (cv.height - rows * s) / 2 };
    } else {
      if (centerNext) zoomRaw = state.mode * dpr();
      const s = roundScale(zoomRaw);
      if (centerNext) {
        const at = c => ({ s, ox: cv.width / 2 - c.x * s, oy: cv.height / 2 - c.y * s });
        view = at(state.center || { x: cols / 2, y: rows / 2 });
        // 小さいキャンバスに変わって、絵がまったく見えなくなるなら真ん中に置く
        if (view.ox >= cv.width || view.oy >= cv.height || view.ox + cols * s <= 0 || view.oy + rows * s <= 0) {
          view = at({ x: cols / 2, y: rows / 2 });
        }
      }
      else view.s = s;
    }
    centerNext = false;
    const ctx = cv.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    const w = cols * view.s, h = rows * view.s;
    const x = Math.round(view.ox), y = Math.round(view.oy);
    ctx.fillStyle = checkerPattern(ctx); // 透明な所の目印
    ctx.fillRect(x, y, w, h);
    ctx.imageSmoothingEnabled = view.s < 1; // 縮めるときだけなめらかにする
    ctx.drawImage(cMain, 0, 0, cMain.width, cMain.height, x, y, w, h);
    updateModeButton();
  }
  let pending = false;
  function scheduleRender() {
    if (!state.open || pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; render(); });
  }
  // キャンバスを描き直すたびに、プレビューも描き直す
  const originalDrawCells = window.drawCells;
  window.drawCells = function (...args) {
    const r = originalDrawCells.apply(this, args);
    scheduleRender();
    return r;
  };

  // 画面の点 → プレビューのキャンバス上の点（実際のピクセル）
  function canvasPoint(clientX, clientY) {
    const r = body.getBoundingClientRect();
    return { x: (clientX - r.left) * cv.width / (r.width || 1), y: (clientY - r.top) * cv.height / (r.height || 1) };
  }

  // ── ホイール・トラックパッドのピンチで拡大縮小（カーソルの位置を中心にする） ──
  win.addEventListener('wheel', e => {
    e.preventDefault(); // 窓の上でキャンバスを動かさない・ブラウザ自体を拡大しない
    if (!state.open) return;
    const unit = e.deltaMode === 1 ? 20 : 1;
    const factor = Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.002));
    const p = canvasPoint(e.clientX, e.clientY);
    if (e.ctrlKey) { stopZoomAnim(); setZoom(zoomRaw * factor, p.x, p.y); } // ピンチはもともとなめらか
    else smoothZoom(factor, p.x, p.y);
  }, { passive: false });
  body.addEventListener('dblclick', () => setPreset('fit'));

  // ── 窓の上のドラッグ ──
  // 1本指（マウス）：拡大して窓からはみ出した絵の上なら見る場所の移動、右下の角なら大きさ、それ以外は窓の移動。
  // 2本指：拡大縮小（ピンチ）と移動
  const pointers = new Map(); // pointerId → {x, y}
  let gesture = null;

  function beginSingle(clientX, clientY, target) {
    const mode = target === grip ? 'resize' : (body.contains(target) && canPan() ? 'pan' : 'move');
    if (mode === 'pan') {
      stopZoomAnim();
      // 全体表示のまま動かしたら、その大きさのまま自由に動かせる表示にする
      if (state.mode === 'fit') { state.mode = view.s / dpr(); zoomRaw = view.s; }
    }
    if (mode !== 'pan') layout(true); // 今見えている位置・大きさから動かす
    gesture = { mode, px: clientX, py: clientY, x: state.x, y: state.y, w: state.w, h: state.h, ox: view.ox, oy: view.oy };
  }
  function pinchCenter() {
    const [a, b] = [...pointers.values()];
    return { c: canvasPoint((a.x + b.x) / 2, (a.y + b.y) / 2), dist: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
  }

  win.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    try { win.setPointerCapture(e.pointerId); } catch (err) { /* 捕まえられなくても動かせる */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) beginSingle(e.clientX, e.clientY, e.target);
    else if (pointers.size === 2) {
      const { c, dist } = pinchCenter();
      gesture = { mode: 'pinch', dist, cx: c.x, cy: c.y, base: { ...view }, raw: zoomRaw };
    }
  });

  win.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture;
    if (!g) return;
    if (g.mode === 'pinch') {
      if (pointers.size < 2) return;
      const { c, dist } = pinchCenter();
      // 始めに指の間にあった絵の点を、今の指の間へ合わせる
      setZoom(g.raw * dist / g.dist, g.cx, g.cy, g.base, c.x, c.y);
      return;
    }
    const dx = e.clientX - g.px, dy = e.clientY - g.py;
    if (g.mode === 'pan') {
      const k = cv.width / (body.clientWidth || 1);
      view.ox = g.ox + dx * k;
      view.oy = g.oy + dy * k;
      rememberCenter();
      render();
    } else if (g.mode === 'resize') {
      state.w = g.w + dx; state.h = g.h + dy;
      layout(true);
    } else if (g.mode === 'move') {
      state.x = g.x + dx; state.y = g.y + dy;
      layout(true);
    }
  });

  function endPointer(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size === 1 && gesture && gesture.mode === 'pinch') {
      // ピンチの途中で1本離したら、残った指では見る場所の移動だけにする（窓がいきなり動かないように）
      const [p] = [...pointers.values()];
      beginSingle(p.x, p.y, body);
      if (gesture.mode !== 'pan') gesture.mode = 'none';
      return;
    }
    if (pointers.size) return;
    gesture = null;
    save();
  }
  win.addEventListener('pointerup', endPointer);
  win.addEventListener('pointercancel', endPointer);

  document.getElementById('btn-preview-close').addEventListener('click', () => setOpen(false));
  btnMenu.addEventListener('click', () => setOpen(!state.open));
  window.addEventListener('resize', () => { if (state.open) layout(); });

  setOpen(state.open);
  updateModeButton();
  window.previewApi = { setOpen, render, setZoom, setPreset, get view() { return { ...view, mode: state.mode }; } };
})();
