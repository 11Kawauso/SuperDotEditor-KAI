// ── PSD 書き出し（レイヤー付き） ─────────────────────────
// Live2D Cubism Editor・Photoshop・CLIP STUDIO PAINT・Krita などで開ける、レイヤーを保ったままの PSD を作る。
// レイヤーの名前（日本語も）・順番・表示/非表示・不透明度をそのまま入れる。
// ドット絵は「1ドット＝scale×scaleピクセル」にぼかさず拡大して書く。
// 各レイヤーは絵のある範囲だけを入れ（Cubism ではその範囲が1つのパーツになる）、
// 中身は PackBits（PSD 標準の圧縮）で縮める。拡大した行は同じ並びのくり返しなので、とてもよく縮む。
//
// makeLayeredPsd({ width, height, scale, layers, background })
//   width, height: 1ドット＝1ピクセルのときの大きさ
//   layers: 下から順に { name, visible, opacity(0〜1), pixels: Uint32Array（width×height。0 は透明、ほかは 0xAABBGGRR） }
//   background: PSD の「統合した絵」（レイヤーを読まないソフト向け）を置く下地の色 [r, g, b]
// 戻り値: PSD ファイルの中身（Uint8Array）
(() => {
  // 書いたバイトをためていく
  function makeWriter() {
    let buf = new Uint8Array(1 << 16), len = 0;
    const ensure = n => {
      if (len + n <= buf.length) return;
      let size = buf.length;
      while (size < len + n) size *= 2;
      const next = new Uint8Array(size);
      next.set(buf.subarray(0, len));
      buf = next;
    };
    return {
      get length() { return len; },
      u8(v) { ensure(1); buf[len++] = v & 255; },
      u16(v) { ensure(2); buf[len++] = (v >> 8) & 255; buf[len++] = v & 255; },
      u32(v) { ensure(4); buf[len++] = (v >>> 24) & 255; buf[len++] = (v >> 16) & 255; buf[len++] = (v >> 8) & 255; buf[len++] = v & 255; },
      ascii(s) { for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i)); },
      bytes(a) { ensure(a.length); buf.set(a, len); len += a.length; },
      zeros(n) { ensure(n); buf.fill(0, len, len + n); len += n; },
      // 4バイトの長さの場所を空けておき、あとで埋める
      reserveU32() { const at = len; this.u32(0); return at; },
      fillU32(at, v) { buf[at] = (v >>> 24) & 255; buf[at + 1] = (v >> 16) & 255; buf[at + 2] = (v >> 8) & 255; buf[at + 3] = v & 255; },
      result() { return buf.slice(0, len); },
    };
  }

  // PackBits 圧縮（1行ぶん）
  function packBits(src) {
    const out = [];
    const n = src.length;
    let i = 0;
    while (i < n) {
      // 同じ値が続く所
      let run = 1;
      while (i + run < n && run < 128 && src[i + run] === src[i]) run++;
      if (run >= 2) {
        out.push((257 - run) & 255, src[i]);
        i += run;
        continue;
      }
      // ばらばらの値が続く所（2つ以上同じ値が続く手前まで）
      const start = i;
      let lit = 0;
      while (i < n && lit < 128) {
        if (i + 1 < n && src[i + 1] === src[i]) break;
        i++; lit++;
      }
      out.push(lit - 1);
      for (let k = start; k < start + lit; k++) out.push(src[k]);
    }
    return Uint8Array.from(out);
  }

  // 1ドット＝1ピクセルの1行（x0〜x1 の範囲）を、横に scale 倍した1チャンネルの行にする
  function scaledRow(pixels, width, y, x0, x1, scale, shift, row) {
    let k = 0;
    for (let x = x0; x < x1; x++) {
      const v = (pixels[y * width + x] >>> shift) & 255;
      for (let s = 0; s < scale; s++) row[k++] = v;
    }
    return row;
  }

  // 1チャンネルぶんの絵を PackBits で縮める。拡大で縦にも同じ行がくり返すので、1ドットの行ごとに1回だけ縮めて使い回す。
  // 戻り値: { counts: 各行のバイト数, data: 縮めた行の並び }
  function packChannel(pixels, width, box, scale, shift) {
    const w = (box.x1 - box.x0) * scale;
    const row = new Uint8Array(w);
    const counts = [], chunks = [];
    for (let y = box.y0; y < box.y1; y++) {
      const packed = packBits(scaledRow(pixels, width, y, box.x0, box.x1, scale, shift, row));
      for (let s = 0; s < scale; s++) { counts.push(packed.length); chunks.push(packed); }
    }
    return { counts, chunks, size: chunks.reduce((a, c) => a + c.length, 0) };
  }

  // 絵のある範囲（1ドット＝1ピクセルの座標）。何も無ければ null
  function contentBox(pixels, width, height) {
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (pixels[y * width + x] >>> 24) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
  }

  // レイヤーの名前（英数字だけの古い形式。日本語は下の luni で正しく入る）
  function pascalName(name) {
    let s = '';
    for (const ch of name) s += /[\x20-\x7e]/.test(ch) ? ch : '_';
    s = s.slice(0, 255);
    const bytes = [s.length, ...[...s].map(c => c.charCodeAt(0))];
    while (bytes.length % 4) bytes.push(0); // 長さの1バイトも含めて4の倍数にそろえる
    return bytes;
  }

  // チャンネル: 赤・緑・青・透明度（PSD のチャンネル番号と、0xAABBGGRR の中の位置）
  const CHANNELS = [{ id: 0, shift: 0 }, { id: 1, shift: 8 }, { id: 2, shift: 16 }, { id: -1, shift: 24 }];

  function makeLayeredPsd({ width, height, scale = 1, layers, background = [255, 255, 255] }) {
    const W = width * scale, H = height * scale;
    const w = makeWriter();

    // ── ファイルの頭 ──
    w.ascii('8BPS'); w.u16(1); w.zeros(6);
    w.u16(3);              // 統合した絵のチャンネル数（RGB）
    w.u32(H); w.u32(W);
    w.u16(8);              // 1チャンネル8ビット
    w.u16(3);              // RGB カラー
    w.u32(0);              // カラーモードのデータ（無し）
    w.u32(0);              // 画像リソース（無し）

    // ── レイヤー ──
    const prepared = layers.map(l => {
      const box = contentBox(l.pixels, width, height);
      const channels = CHANNELS.map(ch => box
        ? { ...ch, ...packChannel(l.pixels, width, box, scale, ch.shift) }
        : { ...ch, counts: [], chunks: [], size: 0 });
      return { layer: l, box, channels };
    });

    const sectionAt = w.reserveU32(); // レイヤーとマスクの情報 全体の長さ
    const infoAt = w.reserveU32();    // レイヤー情報の長さ
    w.u16(prepared.length);
    prepared.forEach(({ layer, box, channels }) => {
      // 範囲：上・左・下・右（拡大後のピクセル）
      if (box) { w.u32(box.y0 * scale); w.u32(box.x0 * scale); w.u32(box.y1 * scale); w.u32(box.x1 * scale); }
      else { w.u32(0); w.u32(0); w.u32(0); w.u32(0); }
      w.u16(channels.length);
      channels.forEach(ch => {
        w.u16(ch.id & 0xffff);
        // 圧縮の種類(2) + 各行のバイト数(2×行数) + 中身
        w.u32(box ? 2 + ch.counts.length * 2 + ch.size : 2);
      });
      w.ascii('8BIM'); w.ascii('norm');                // 合成モード：通常
      w.u8(Math.round(Math.max(0, Math.min(1, layer.opacity)) * 255));
      w.u8(0);                                         // クリッピングしない
      w.u8((layer.visible ? 0 : 2) | 8);               // 2: 非表示
      w.u8(0);
      const extraAt = w.reserveU32();
      const extraStart = w.length;
      w.u32(0);                                        // レイヤーマスク（無し）
      w.u32(0);                                        // 合成範囲（無し）
      pascalName(layer.name).forEach(b => w.u8(b));
      // 日本語の名前（Unicode）
      const name = String(layer.name);
      w.ascii('8BIM'); w.ascii('luni');
      const chars = [...name].join('');
      let units = [];
      for (let i = 0; i < chars.length; i++) units.push(chars.charCodeAt(i));
      let luniLen = 4 + units.length * 2;
      const pad = luniLen % 4 ? 4 - (luniLen % 4) : 0;
      w.u32(luniLen + pad);
      w.u32(units.length);
      units.forEach(u => w.u16(u));
      w.zeros(pad);
      w.fillU32(extraAt, w.length - extraStart);
    });
    // 各レイヤーの絵（チャンネルごと）
    prepared.forEach(({ box, channels }) => {
      channels.forEach(ch => {
        if (!box) { w.u16(0); return; } // 空のレイヤー：中身なし
        w.u16(1); // PackBits
        ch.counts.forEach(c => w.u16(c));
        ch.chunks.forEach(c => w.bytes(c));
      });
    });
    if ((w.length - infoAt - 4) % 2) w.u8(0); // レイヤー情報は2の倍数の長さにそろえる
    w.fillU32(infoAt, w.length - infoAt - 4);
    w.u32(0); // 全体のマスク（無し）
    w.fillU32(sectionAt, w.length - sectionAt - 4);

    // ── 統合した絵（レイヤーを読まないソフトや、サムネイル用） ──
    // 見えているレイヤーを不透明度込みで重ね、下地の色の上に置く
    const merged = new Uint32Array(width * height);
    for (let i = 0; i < merged.length; i++) {
      let r = background[0], g = background[1], b = background[2];
      for (const l of layers) {
        const p = l.pixels[i];
        if (!l.visible || !(p >>> 24)) continue;
        const a = ((p >>> 24) / 255) * Math.max(0, Math.min(1, l.opacity));
        r = Math.round((p & 255) * a + r * (1 - a));
        g = Math.round(((p >>> 8) & 255) * a + g * (1 - a));
        b = Math.round(((p >>> 16) & 255) * a + b * (1 - a));
      }
      merged[i] = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
    }
    const full = { x0: 0, y0: 0, x1: width, y1: height };
    const mergedChannels = CHANNELS.slice(0, 3).map(ch => packChannel(merged, width, full, scale, ch.shift));
    w.u16(1); // PackBits
    mergedChannels.forEach(ch => ch.counts.forEach(c => w.u16(c)));
    mergedChannels.forEach(ch => ch.chunks.forEach(c => w.bytes(c)));
    return w.result();
  }

  const api = { makeLayeredPsd, packBits };
  if (typeof window !== 'undefined') window.psdWriter = api;
  if (typeof module !== 'undefined') module.exports = api; // テスト用（Node から読み込む）
})();
