// ── プレビュー窓（今のキャンバスの絵を小さく見る） ─────────
// 「表示 ▸ プレビュー」で出す、動かせる小窓。描いた絵（見えているレイヤーを重ねたもの）を、
// グリッドや定規なしで表示する。描くたびにすぐ描き直す（アニメーションの再生中もそのコマが出る）。
// 見え方は見出しのボタンで「全体」（窓に合わせる）→「×1」→「×2」→「×4」と切り替える。
// ×1 は1ドット＝画面の1ピクセルで、ゲームなどで実際に表示される大きさの確認に使う。
// 窓の位置・大きさ・見え方・出しているかは、このブラウザに覚えておく。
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
  const MODES = ['fit', 1, 2, 4];

  let state = { open: false, mode: 'fit', x: null, y: null, w: 220, h: 220 };
  try { state = { ...state, ...JSON.parse(localStorage.getItem(KEY)) }; } catch (err) { /* 読めなければ初期値 */ }
  if (!MODES.includes(state.mode)) state.mode = 'fit';
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (err) { /* 覚えられなくても使える */ } };

  // 画面からはみ出さないように置く
  function layout() {
    if (state.x === null) { state.x = window.innerWidth - state.w - 300; state.y = 120; } // 初めては右のパネルの左あたり
    state.w = Math.round(Math.max(MIN_W, Math.min(window.innerWidth - 16, state.w)));
    state.h = Math.round(Math.max(HEADER_H + MIN_BODY_H, Math.min(window.innerHeight - 16, state.h)));
    state.x = Math.round(Math.max(0, Math.min(window.innerWidth - state.w, state.x)));
    state.y = Math.round(Math.max(0, Math.min(window.innerHeight - state.h, state.y)));
    Object.assign(win.style, { left: state.x + 'px', top: state.y + 'px', width: state.w + 'px', height: state.h + 'px' });
    render();
  }

  function setOpen(open) {
    state.open = open;
    win.style.display = open ? 'flex' : 'none';
    btnMenu.classList.toggle('active', open);
    if (open) layout();
    save();
  }

  function setMode(mode) {
    state.mode = mode;
    btnMode.textContent = mode === 'fit' ? '全体' : `×${mode}`;
    btnMode.title = mode === 'fit'
      ? '窓に合わせて全体を表示中（押すと ×1：1ドット＝1ピクセル）'
      : `1ドット＝${mode}ピクセルで表示中（押すと次の大きさ）`;
    save();
    render();
  }
  btnMode.addEventListener('click', () => setMode(MODES[(MODES.indexOf(state.mode) + 1) % MODES.length]));

  // ── 描く ──
  // キャンバス（canvas-main）にはもう重ねた絵が描いてあるので、それを縮めて写す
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
    const dpr = window.devicePixelRatio || 1;
    const bw = body.clientWidth, bh = body.clientHeight;
    if (!bw || !bh) return;
    if (cv.width !== Math.round(bw * dpr) || cv.height !== Math.round(bh * dpr)) {
      cv.width = Math.round(bw * dpr);
      cv.height = Math.round(bh * dpr);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    // 1ドットの大きさ（画面の実際のピクセル）。全体のときは窓に収まる大きさで、1以上なら整数にしてくっきり見せる
    let s;
    if (state.mode === 'fit') {
      s = Math.min(cv.width / cols, cv.height / rows);
      if (s >= 1) s = Math.floor(s);
    } else {
      s = state.mode * dpr;
    }
    const w = cols * s, h = rows * s;
    const x = Math.round((cv.width - w) / 2), y = Math.round((cv.height - h) / 2);
    ctx.fillStyle = checkerPattern(ctx); // 透明な所の目印
    ctx.fillRect(x, y, w, h);
    ctx.imageSmoothingEnabled = s < 1; // 縮めるときだけなめらかにする
    ctx.drawImage(cMain, 0, 0, cMain.width, cMain.height, x, y, w, h);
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

  // ── 窓を動かす・大きさを変える ──
  win.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    const resizing = e.target === grip;
    const start = { px: e.clientX, py: e.clientY, x: state.x, y: state.y, w: state.w, h: state.h };
    try { win.setPointerCapture(e.pointerId); } catch (err) { /* 捕まえられなくても動かせる */ }
    const onMove = ev => {
      const dx = ev.clientX - start.px, dy = ev.clientY - start.py;
      if (resizing) { state.w = start.w + dx; state.h = start.h + dy; }
      else { state.x = start.x + dx; state.y = start.y + dy; }
      layout();
    };
    const onUp = () => {
      win.removeEventListener('pointermove', onMove);
      win.removeEventListener('pointerup', onUp);
      win.removeEventListener('pointercancel', onUp);
      save();
    };
    win.addEventListener('pointermove', onMove);
    win.addEventListener('pointerup', onUp);
    win.addEventListener('pointercancel', onUp);
  });
  win.addEventListener('wheel', e => e.preventDefault(), { passive: false }); // 窓の上でキャンバスを動かさない

  document.getElementById('btn-preview-close').addEventListener('click', () => setOpen(false));
  btnMenu.addEventListener('click', () => setOpen(!state.open));
  window.addEventListener('resize', () => { if (state.open) layout(); });

  setMode(state.mode);
  setOpen(state.open);
  window.previewApi = { setOpen, render };
})();
