// ── 画面の並び ────────────────────────────────────────
// 画面は「上にメニューと今の道具の設定・左に道具バー・中央にキャンバス・右に色とレイヤー」。
// このファイルは、その並びを動かす部分をまとめている。
//   ・メニュー（キャンバス・画像・表示）の開け閉め
//   ・メニューから開く設定の小窓（グリッドサイズ・列や行の強調・画像から変換・トレース）
//   ・今の道具の設定の出し分け（updateOptbar）
//   ・道具バーの「選択」の小窓
//   ・右のパネルの出し入れ（スマホでは下から出る）と、欄の折りたたみ
//   ・キャンバスの細いスクロールバー
// 道具そのものの動きは script.js にある。script.js のグローバル（currentTool, selectionMode,
// selectionMask, clipboard, canvasScreenPos など）を使うため、script.js の後に読み込むこと。
(() => {
  const $ = id => document.getElementById(id);
  const body = document.body;
  // スマホの幅（style.css の 640px の境目と揃える）
  const phone = matchMedia('(max-width: 640px)');

  function load(key) {
    try { return localStorage.getItem(key); } catch (err) { return null; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, value); } catch (err) { /* 覚えられなくても使える */ }
  }

  // ── メニュー（編集・選択・キャンバス・画像・表示・ヘルプ） ──
  // ファイルメニューは script.js が開け閉めする。ここではそれ以外のメニューを扱う
  const menus = [...document.querySelectorAll('.menubar .menu')].filter(m => m.id !== 'file-menu');
  const dropdownOf = menu => menu.querySelector('.menu-dropdown');
  function closeMenus(except) {
    menus.forEach(menu => {
      if (menu === except) return;
      dropdownOf(menu).style.display = 'none';
      menu.querySelector('.menubar-btn').classList.remove('open');
    });
  }
  menus.forEach(menu => {
    const btn = menu.querySelector('.menubar-btn');
    btn.addEventListener('click', () => {
      const dd = dropdownOf(menu);
      const open = dd.style.display === 'none';
      closeMenus(menu);
      if (open) syncMenuItems(menu);
      dd.style.display = open ? 'flex' : 'none';
      btn.classList.toggle('open', open);
    });
    // 項目を押したら閉じる（チェックや色の丸は、続けて切り替えられるよう開いたままにする）
    dropdownOf(menu).addEventListener('click', e => {
      if (e.target.closest('.menu-item')) closeMenus();
    });
  });
  // 「元に戻す」「切り取り」などは、同じ働きのボタンがほかの場所にもある。メニューの項目は
  // そのボタンを押すだけにして、使えるかどうか・出しているかどうかの印も、開くたびに合わせる
  function syncMenuItems(menu) {
    menu.querySelectorAll('[data-proxy], [data-mirror]').forEach(item => {
      const target = $(item.dataset.proxy || item.dataset.mirror);
      item.classList.toggle('active', target.classList.contains('active'));
      if (item.dataset.proxy) item.disabled = target.disabled || target.style.display === 'none';
    });
  }
  document.querySelectorAll('.menubar [data-proxy]').forEach(item => {
    item.addEventListener('click', () => $(item.dataset.proxy).click());
  });
  $('btn-menu-select-all').addEventListener('click', () => selectAll());
  // メニューを1つ開いている間は、ほかのメニューの名前にマウスを乗せるだけで切り替わる
  const allMenus = [...document.querySelectorAll('.menubar .menu')];
  const isOpen = menu => dropdownOf(menu).style.display !== 'none';
  allMenus.forEach(menu => {
    const btn = menu.querySelector('.menubar-btn');
    btn.addEventListener('mouseenter', () => {
      if (!isOpen(menu) && allMenus.some(isOpen)) btn.click();
    });
  });
  // Mac では Ctrl ではなく ⌘ を使うので、メニューのキー表示も合わせる（元に戻す・やり直しは script.js）
  if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) {
    document.querySelectorAll('.menu-key:not([data-shortcut])').forEach(k => {
      k.textContent = k.textContent.replace('Ctrl+', '⌘');
    });
  }
  // メニューの外を押したら閉じる
  document.addEventListener('click', e => {
    closeMenus(menus.find(menu => menu.contains(e.target)));
  });
  // ファイルメニューを開いたら、ほかのメニューは閉じる（あちらはクリックを外へ伝えないため）
  $('btn-file-menu').addEventListener('click', () => closeMenus());

  // ── メニューから開く設定の小窓 ──
  // editor.html の #sheet の中の各ページ（グリッドサイズ・列や行の強調・縦横比ガイド・画像から変換・トレース）を、
  // それぞれ別の小窓にして、いくつでも同時に出せるようにする。小窓は見出しをつかんで動かせて、場所は小窓ごとに覚える。
  // 開いている小窓は、上の段の右（ヘッダー）にも名前のボタンを出し、そこからも閉じられる。
  // スマホは場所が無いので、今までどおり1つだけを上に固定して出す
  const sheetTemplate = $('sheet');
  const sheetTabs = $('sheet-tabs');
  const SHEET_POS_KEY = 'pixelart-sheet-pos-v2';
  let sheetPositions = {}; // { ページ名: { x, y } }（キャンバスの範囲の左上から）。無い小窓は決まった位置
  try { sheetPositions = JSON.parse(load(SHEET_POS_KEY)) || {}; } catch (err) { sheetPositions = {}; }
  const saveSheetPositions = () => save(SHEET_POS_KEY, JSON.stringify(sheetPositions));
  const sheets = {}; // ページ名 → { el, header, page, title, pos }
  let sheetZ = 30;    // 前に出すときの重なり順（最後に触ったものが手前）

  [...sheetTemplate.querySelectorAll('.sheet-page')].forEach(page => {
    const name = page.dataset.sheetPage;
    const el = document.createElement('div');
    el.className = 'sheet';
    el.dataset.page = name; // 中身によって横幅を変える（style.css の .sheet[data-page=…]）
    el.style.display = 'none';
    el.innerHTML = '<div class="sheet-header" title="ドラッグで動かせます（ダブルクリックで元の位置に戻ります）">'
      + '<span class="sheet-title"></span><button class="sheet-close" title="閉じる">✕</button></div>'
      + '<div class="sheet-body"></div>';
    el.querySelector('.sheet-title').textContent = page.dataset.sheetTitle;
    page.style.display = '';
    el.querySelector('.sheet-body').appendChild(page);
    sheetTemplate.parentElement.insertBefore(el, sheetTemplate);
    const s = { el, header: el.querySelector('.sheet-header'), page, title: page.dataset.sheetTitle, pos: null };
    sheets[name] = s;
    el.querySelector('.sheet-close').addEventListener('click', () => closeSheet(name));
    // 小窓を触ったら手前に出す
    el.addEventListener('pointerdown', () => bringSheetToFront(name));
    // 小窓の上でホイールを回したときは、キャンバスを動かさず小窓の中をスクロールする
    el.addEventListener('wheel', e => e.stopPropagation());
    setupSheetDrag(name);
  });
  sheetTemplate.remove(); // 中身は全部それぞれの小窓へ移した

  const isSheetOpen = name => !!sheets[name] && sheets[name].el.style.display !== 'none';
  const openSheetNames = () => Object.keys(sheets).filter(isSheetOpen);

  function bringSheetToFront(name) {
    const s = sheets[name];
    if (s && s.el.style.zIndex !== String(sheetZ)) s.el.style.zIndex = String(++sheetZ);
  }

  function openSheet(name) {
    const s = sheets[name];
    if (!s) return;
    if (phone.matches) {
      // スマホは1つだけ（ほかは閉じる）
      openSheetNames().forEach(n => { if (n !== name) closeSheet(n); });
      setDockOpen(false); // 場所が重なるので、右のパネルは閉じる
    }
    if (!isSheetOpen(name)) {
      // 覚えた場所が無い小窓は、開いているほかの小窓と重ならないよう少しずらして出す
      const k = openSheetNames().length;
      s.pos = sheetPositions[name] || { x: 10 + k * 24, y: 10 + k * 24 };
      s.el.style.display = '';
    }
    bringSheetToFront(name);
    placeSheet(name);
    updateSheetTabs();
  }
  // name を省くと、全部の小窓を閉じる
  function closeSheet(name) {
    (name ? [name] : Object.keys(sheets)).forEach(n => {
      if (sheets[n]) sheets[n].el.style.display = 'none';
    });
    updateSheetTabs();
  }

  // 上の段の右に、開いている小窓の名前のボタンを出す（押すとその小窓を閉じる）。
  // メニューの項目には、開いている小窓に印を付ける
  function updateSheetTabs() {
    sheetTabs.innerHTML = '';
    openSheetNames().forEach(name => {
      const b = document.createElement('button');
      b.className = 'sheet-tab';
      b.title = `「${sheets[name].title}」の小窓を閉じる`;
      const label = document.createElement('span');
      label.textContent = sheets[name].title;
      const x = document.createElement('span');
      x.className = 'sheet-tab-x';
      x.textContent = '✕';
      b.append(label, x);
      b.addEventListener('click', () => closeSheet(name));
      sheetTabs.appendChild(b);
    });
    sheetTabs.style.display = sheetTabs.children.length ? '' : 'none';
    document.querySelectorAll('.menu-item[data-sheet]').forEach(item => {
      item.classList.toggle('active', isSheetOpen(item.dataset.sheet));
    });
  }

  document.querySelectorAll('[data-sheet]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (isSheetOpen(btn.dataset.sheet)) closeSheet(btn.dataset.sheet); // 開いている小窓を選んだら閉じる
      else openSheet(btn.dataset.sheet);
    });
  });

  // ── 小窓を動かす（見出しをドラッグ） ──
  // キャンバスの外へは出さない（見出しは必ず見えるようにする）。スマホは上に固定
  function placeSheet(name) {
    const s = sheets[name];
    if (!s || !isSheetOpen(name)) return;
    const el = s.el;
    const area = el.offsetParent; // キャンバスの範囲（canvas-stage）
    if (phone.matches || !area || !s.pos) {
      el.style.left = el.style.top = el.style.maxHeight = '';
      return;
    }
    const margin = 10;
    const x = Math.max(0, Math.min(s.pos.x, area.clientWidth - el.offsetWidth));
    const y = Math.max(0, Math.min(s.pos.y, area.clientHeight - s.header.offsetHeight - margin));
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    el.style.maxHeight = Math.max(s.header.offsetHeight + 40, area.clientHeight - y - margin) + 'px';
  }
  function setupSheetDrag(name) {
    const s = sheets[name];
    const header = s.header;
    header.addEventListener('pointerdown', e => {
      if (phone.matches || e.button !== 0 || e.target.closest('button')) return; // ✕ は押せるように
      e.preventDefault();
      const start = { px: e.clientX, py: e.clientY, x: s.el.offsetLeft, y: s.el.offsetTop };
      try { header.setPointerCapture(e.pointerId); } catch (err) { /* 捕まえられなくても、見出しの上なら動かせる */ }
      header.classList.add('dragging');
      const onMove = ev => {
        s.pos = { x: start.x + ev.clientX - start.px, y: start.y + ev.clientY - start.py };
        placeSheet(name);
      };
      const onUp = () => {
        header.removeEventListener('pointermove', onMove);
        header.removeEventListener('pointerup', onUp);
        header.removeEventListener('pointercancel', onUp);
        header.classList.remove('dragging');
        sheetPositions[name] = { x: s.el.offsetLeft, y: s.el.offsetTop };
        saveSheetPositions();
      };
      header.addEventListener('pointermove', onMove);
      header.addEventListener('pointerup', onUp);
      header.addEventListener('pointercancel', onUp);
    });
    // 見出しをダブルクリックすると、決まった位置（左上）に戻す
    header.addEventListener('dblclick', e => {
      if (e.target.closest('button')) return;
      delete sheetPositions[name];
      saveSheetPositions();
      s.pos = { x: 10, y: 10 };
      placeSheet(name);
    });
  }
  // 画面の大きさが変わったら、はみ出さないように置き直す
  window.addEventListener('resize', () => openSheetNames().forEach(placeSheet));
  phone.addEventListener('change', () => {
    // スマホになったら1つだけにする
    if (phone.matches) openSheetNames().slice(0, -1).forEach(closeSheet);
    openSheetNames().forEach(placeSheet);
  });
  updateSheetTabs();
  // 変換する画像を選んだら（最初の画面の「画像を読み込む」からでも）、変換の小窓を出す
  $('file-input').addEventListener('change', () => openSheet('convert'));
  // スマホでは小窓がキャンバスを隠すので、変換したら閉じて結果を見せる
  $('btn-convert').addEventListener('click', () => { if (phone.matches) closeSheet('convert'); });

  // ── 今の道具の設定の出し分け ──
  const optGroups = {
    history: $('opt-history'), // 元に戻す・やり直し・レイヤーをクリア（いつも出す）
    brush: $('opt-brush'),
    style: $('draw-style-section'),
    symmetry: $('opt-symmetry'), // 左右対称・上下対称（ペン・消しゴム・塗り潰し・図形）
    move: $('move-target-section'),
    scale: $('opt-scale'), // 拡大縮小（移動ツール）
    bone: $('opt-bone'),
    select: $('opt-select'),
  };
  const optHint = $('opt-hint');
  const rail = $('tool-rail');
  const btnRailSelect = $('btn-rail-select');
  const HINTS = {
    fill: 'つながった同じ色の範囲を、今の色で塗ります',
    pick: '押したマスの色を、今の色にします',
    move: '選択範囲があれば、その中だけを動かします。枠の四角をドラッグすると拡大縮小できます',
    shape: 'キャンバスをドラッグして描きます',
    bone: '骨の一覧とポーズは、右のパネルに出ます',
    range: 'キャンバスをドラッグして選びます',
    color: '押したマスと同じ色を、キャンバス全体から選びます',
    flood: '押したマスとつながった同じ色だけを選びます',
  };
  // script.js から、道具・選択・貼り付けられるものが変わるたびに呼ばれる
  window.updateOptbar = () => {
    const selecting = selectionMode !== 'none'; // 選択ボタンを押した直後は、道具より選択が優先される
    const tool = currentTool;
    const drawing = tool === 'pen' || tool === 'erase';
    const show = (el, on) => { el.style.display = on ? '' : 'none'; };
    show(optGroups.history, true);
    show(optGroups.brush, !selecting && (drawing || tool === 'shape'));
    show(optGroups.style, !selecting && drawing);
    show(optGroups.symmetry, !selecting && (drawing || tool === 'fill' || tool === 'shape'));
    show(optGroups.move, !selecting && tool === 'move');
    show(optGroups.scale, !selecting && tool === 'move');
    show(optGroups.bone, !selecting && tool === 'bone');
    show(optGroups.select, selecting || !!selectionMask || !!clipboard);
    // 出している欄のうち先頭のものは、左の区切り線を付けない
    let first = true;
    Object.values(optGroups).forEach(group => {
      const visible = group.style.display !== 'none';
      group.classList.toggle('opt-first', visible && first);
      if (visible) first = false;
    });
    let hint = (selecting ? HINTS[selectionMode] : HINTS[tool]) || '';
    if (!selecting && tool === 'shape') {
      // 図形は、どの図形を選んでいるかも添える
      const shape = document.querySelector(`.shape-opt[data-shape="${shapeType}"][data-fill="${shapeFill ? 1 : 0}"]`);
      if (shape) hint = `${shape.textContent.trim()}：${hint}`;
    }
    optHint.textContent = hint;
    btnRailSelect.classList.toggle('active', selecting);
    rail.classList.toggle('selecting', selecting);
  };

  // ── 道具バーの「選択」の小窓 ──
  const selectPop = $('rail-pop-select');
  function setSelectPopOpen(open) {
    selectPop.classList.toggle('open', open);
    btnRailSelect.classList.toggle('open', open);
  }
  btnRailSelect.addEventListener('click', () => setSelectPopOpen(!selectPop.classList.contains('open')));
  selectPop.addEventListener('click', e => {
    if (e.target.closest('button')) setSelectPopOpen(false); // 選び方を決めたら閉じる
  });
  document.addEventListener('click', e => {
    if (!btnRailSelect.parentElement.contains(e.target)) setSelectPopOpen(false);
  });
  // キャンバスに Pencil で描き始めたときも閉じる（Pencilのタッチはクリックにならないので、pointerdownで受け取る）
  $('canvas-area').addEventListener('pointerdown', () => setSelectPopOpen(false));

  // ── 右のパネル（色とレイヤー）の出し入れ ──
  // パソコン・タブレットでは横（縦向きのタブレットでは下）に並べ、スマホでは下から出す。
  // パソコン・タブレットでの出し入れは覚えておく。スマホでは毎回閉じた状態から始める
  const DOCK_KEY = 'pixelart-dock-open';
  const btnDock = $('btn-dock-toggle');
  function setDockOpen(open, remember) {
    if (body.classList.contains('dock-open') === open) return;
    const anchor = canvasScreenPos(); // 出し入れでキャンバスをずらさない
    body.classList.toggle('dock-open', open);
    btnDock.classList.toggle('active', open);
    if (remember && !phone.matches) save(DOCK_KEY, open ? '1' : '0');
    if (open && phone.matches) closeSheet();
    updateScrollPadding(); // キャンバスエリアの大きさが変わったので余白を取り直す
    restoreCanvasScreenPos(anchor);
    if (open) updateLayerThumbnails();
    placeColorHistory();
  }
  btnDock.addEventListener('click', () => setDockOpen(!body.classList.contains('dock-open'), true));

  // ── 色の履歴の置き場所 ──
  // パソコン・タブレットで右のパネルを出している間は、パネルのいちばん上に横に並べる（大きい今の色が左）。
  // パネルをしまっているときと、スマホ（パネルは下から出す）、縦向きのタブレット（パネルが下で欄が横に並ぶ）では、
  // 今までどおりキャンバスの左下に縦に出す
  const portraitDock = matchMedia('(orientation: portrait) and (min-width: 641px)'); // style.css の縦向きの並びと揃える
  const colorHistory = $('color-history');
  const historySlot = $('history-slot');
  const historyHome = colorHistory.parentElement; // キャンバスの範囲（canvas-stage）
  const historyHomeNext = colorHistory.nextElementSibling;
  function placeColorHistory() {
    const inDock = body.classList.contains('dock-open') && !phone.matches && !portraitDock.matches;
    if (inDock && colorHistory.parentElement !== historySlot) historySlot.appendChild(colorHistory);
    if (!inDock && colorHistory.parentElement !== historyHome) historyHome.insertBefore(colorHistory, historyHomeNext);
    colorHistory.classList.toggle('in-dock', inDock);
    historySlot.style.display = inDock ? '' : 'none';
  }
  $('dock-backdrop').addEventListener('click', () => setDockOpen(false));
  function resetDockForScreen() {
    setDockOpen(phone.matches ? false : load(DOCK_KEY) !== '0');
  }
  phone.addEventListener('change', () => { resetDockForScreen(); placeColorHistory(); });
  resetDockForScreen();
  portraitDock.addEventListener('change', placeColorHistory);
  placeColorHistory();

  // ── 右のパネルの欄の折りたたみ（見出しを押す） ──
  const FOLD_KEY = 'pixelart-dock-folds';
  let folds = {};
  try { folds = JSON.parse(load(FOLD_KEY)) || {}; } catch (err) { folds = {}; }
  document.querySelectorAll('.dock [data-fold]').forEach(section => {
    const key = section.dataset.fold;
    const toggle = section.querySelector('.fold-toggle');
    const apply = () => {
      section.classList.toggle('folded', !!folds[key]);
      toggle.title = folds[key] ? '押すと開きます' : '押すと折りたたみます';
    };
    toggle.addEventListener('click', () => {
      folds[key] = !folds[key];
      save(FOLD_KEY, JSON.stringify(folds));
      apply();
      if (!folds[key] && key === 'layers') updateLayerThumbnails();
    });
    apply();
  });

  // ── 右のパネルの欄の高さ（カラー・カスタムカラーの下の境目をドラッグ） ──
  // 広げた分はレイヤーの欄が縮む。欄の中身が多いときは欄の中でスクロールする。
  // ダブルクリックで元の高さ（カラーは中身に合わせた高さ、カスタムカラーは決まった高さ）に戻す。高さはこのブラウザに覚えておく
  const DOCK_HEIGHTS_KEY = 'pixelart-dock-heights';
  const LAYERS_MIN_H = 200; // style.css の .dock > .dock-layers の min-height と揃える
  let dockHeights = {};
  try { dockHeights = JSON.parse(load(DOCK_HEIGHTS_KEY)) || {}; } catch (err) { dockHeights = {}; }
  const dockSection = key => document.querySelector(`.dock > [data-fold="${key}"]`);
  function applyDockHeight(key) {
    const h = dockHeights[key];
    dockSection(key).style.flexBasis = Number.isFinite(h) ? h + 'px' : '';
  }
  document.querySelectorAll('.dock-splitter').forEach(splitter => {
    const key = splitter.dataset.for;
    const section = dockSection(key);
    applyDockHeight(key);
    splitter.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      try { splitter.setPointerCapture(e.pointerId); } catch (err) { /* つかめなくても、境目の上で動かせば変わる */ }
      splitter.classList.add('dragging');
      const layersEl = $('panel-tab-layers');
      const startH = section.getBoundingClientRect().height;
      // レイヤーの欄を最小の高さまで縮めた分だけ広げられる（たたんでいるときは、パネルの下の空きまで）
      const dockEl = $('color-dock');
      const spare = layersEl.classList.contains('folded')
        ? dockEl.clientHeight - [...dockEl.children].reduce((sum, el) => sum + el.getBoundingClientRect().height, 0)
        : layersEl.getBoundingClientRect().height - LAYERS_MIN_H;
      const maxH = startH + Math.max(0, spare);
      const startY = e.clientY;
      const onMove = ev => {
        dockHeights[key] = Math.round(Math.max(64, Math.min(maxH, startH + ev.clientY - startY)));
        applyDockHeight(key);
      };
      const onUp = () => {
        splitter.removeEventListener('pointermove', onMove);
        splitter.removeEventListener('pointerup', onUp);
        splitter.removeEventListener('pointercancel', onUp);
        splitter.classList.remove('dragging');
        save(DOCK_HEIGHTS_KEY, JSON.stringify(dockHeights));
        updateLayerThumbnails();
      };
      splitter.addEventListener('pointermove', onMove);
      splitter.addEventListener('pointerup', onUp);
      splitter.addEventListener('pointercancel', onUp);
    });
    splitter.addEventListener('dblclick', () => {
      delete dockHeights[key];
      applyDockHeight(key);
      save(DOCK_HEIGHTS_KEY, JSON.stringify(dockHeights));
    });
  });

  // ── 今の道具の設定が入りきらないとき、マウスのホイールで横に送れるようにする ──
  const optbar = $('optbar');
  optbar.addEventListener('wheel', e => {
    if (optbar.scrollWidth <= optbar.clientWidth || e.deltaX) return;
    e.preventDefault();
    optbar.scrollLeft += e.deltaY;
  }, { passive: false });

  // ── キャンバスの細いスクロールバー ──
  // ブラウザ標準のスクロールバーは場所を取るので出さず、キャンバスの枠の端に細いものを重ねる。
  // つまみはドラッグで動かせる。位置と長さは、スクロールや大きさの変更のたびに合わせ直す
  const area = $('canvas-area');
  const stage = $('canvas-stage');
  function makeMiniScroll(horizontal) {
    const track = document.createElement('div');
    track.className = 'mini-scroll ' + (horizontal ? 'mini-scroll-x' : 'mini-scroll-y');
    const thumb = document.createElement('div');
    thumb.className = 'mini-scroll-thumb';
    track.appendChild(thumb);
    stage.appendChild(track);
    // 見えている範囲・全体の長さ・今の位置（横か縦か）
    const view = () => (horizontal ? area.clientWidth : area.clientHeight);
    const total = () => (horizontal ? area.scrollWidth : area.scrollHeight);
    const pos = () => (horizontal ? area.scrollLeft : area.scrollTop);
    const trackLen = () => (horizontal ? track.clientWidth : track.clientHeight);
    let thumbLen = 0;
    function update() {
      const range = total() - view();
      if (range <= 0 || !trackLen()) { thumb.style.display = 'none'; return; }
      thumb.style.display = '';
      thumbLen = Math.max(28, Math.round(trackLen() * view() / total()));
      const at = Math.round((trackLen() - thumbLen) * pos() / range);
      thumb.style[horizontal ? 'width' : 'height'] = thumbLen + 'px';
      thumb.style[horizontal ? 'left' : 'top'] = at + 'px';
    }
    thumb.addEventListener('pointerdown', e => {
      e.preventDefault();
      e.stopPropagation(); // キャンバスに描いたり、再生を止めたりしない
      const startAt = horizontal ? e.clientX : e.clientY;
      const startPos = pos();
      thumb.classList.add('dragging');
      try { thumb.setPointerCapture(e.pointerId); } catch (err) { /* つかめなくても動かせる */ }
      const onMove = ev => {
        const free = trackLen() - thumbLen;
        if (free <= 0) return;
        const moved = (horizontal ? ev.clientX : ev.clientY) - startAt;
        const next = startPos + moved * (total() - view()) / free;
        if (horizontal) area.scrollLeft = next; else area.scrollTop = next;
      };
      const onUp = () => {
        thumb.classList.remove('dragging');
        thumb.removeEventListener('pointermove', onMove);
        thumb.removeEventListener('pointerup', onUp);
        thumb.removeEventListener('pointercancel', onUp);
      };
      thumb.addEventListener('pointermove', onMove);
      thumb.addEventListener('pointerup', onUp);
      thumb.addEventListener('pointercancel', onUp);
    });
    return update;
  }
  const miniScrolls = [makeMiniScroll(true), makeMiniScroll(false)];
  const updateMiniScrolls = () => miniScrolls.forEach(update => update());
  area.addEventListener('scroll', updateMiniScrolls, { passive: true });
  // キャンバスエリアや中身の大きさ（拡大縮小・グリッドサイズ・パネルの出し入れ）が変わったとき
  const miniScrollObserver = new ResizeObserver(updateMiniScrolls);
  miniScrollObserver.observe(area);
  miniScrollObserver.observe(area.firstElementChild);
  updateMiniScrolls();

  // Esc で、開いているメニューと「選択」の小窓を閉じる
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    closeMenus();
    setSelectPopOpen(false);
  });

  window.layoutApi = { openSheet, closeSheet, setDockOpen };
  window.updateOptbar();
})();
