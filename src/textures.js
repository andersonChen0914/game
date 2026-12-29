// ==================== 2.5 程序化 PBR 貼圖工廠（快取與各向異性過濾） ====================
const TextureFactory = {
  maxAniso: 4,
  cache: {},
  facadeClones: {},

  init(renderer) {
    this.maxAniso = Math.max(1, renderer.capabilities.getMaxAnisotropy());
  },

  _makeTex(canvas, isSRGB = true) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = this.maxAniso;
    tex.encoding = isSRGB ? THREE.sRGBEncoding : THREE.LinearEncoding;
    tex.needsUpdate = true;
    return tex;
  },

  _seedRand(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  },

  asphalt() {
    if (this.cache.asphalt) return this.cache.asphalt;
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d');
    const rnd = this._seedRand(101);
    ctx.fillStyle = '#2a2c30';
    ctx.fillRect(0, 0, 512, 512);

    // 較暗磨損與油漬補丁
    for (let i = 0; i < 28; i++) {
      const x = rnd() * 512, y = rnd() * 512, r = 22 + rnd() * 68;
      const g = ctx.createRadialGradient(x, y, 2, x, y, r);
      const dark = rnd() > 0.4;
      g.addColorStop(0, dark ? 'rgba(18, 20, 23, 0.28)' : 'rgba(66, 70, 76, 0.16)');
      g.addColorStop(1, 'rgba(42, 44, 48, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 細密瀝青骨料顆粒
    for (let i = 0; i < 22000; i++) {
      const v = 24 + Math.floor(rnd() * 44);
      ctx.fillStyle = `rgb(${v},${v + 1},${v + 2})`;
      ctx.fillRect(rnd() * 512, rnd() * 512, rnd() > 0.85 ? 2 : 1, rnd() > 0.85 ? 2 : 1);
    }

    // 細微路面裂縫
    ctx.strokeStyle = 'rgba(12, 14, 17, 0.65)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 7; i++) {
      let x = rnd() * 512, y = rnd() * 512;
      ctx.beginPath();
      ctx.moveTo(x, y);
      const steps = 6 + Math.floor(rnd() * 8);
      for (let k = 0; k < steps; k++) {
        x += (rnd() - 0.5) * 44;
        y += (rnd() - 0.5) * 44;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    this.cache.asphalt = this._makeTex(c, true);
    return this.cache.asphalt;
  },

  grass() {
    if (this.cache.grass) return this.cache.grass;
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d');
    const rnd = this._seedRand(202);
    ctx.fillStyle = '#34502a';
    ctx.fillRect(0, 0, 512, 512);

    // 土壤與深淺草斑變化
    for (let i = 0; i < 40; i++) {
      const x = rnd() * 512, y = rnd() * 512, r = 26 + rnd() * 75;
      const g = ctx.createRadialGradient(x, y, 4, x, y, r);
      const tone = rnd() > 0.5 ? 'rgba(34, 56, 26, 0.35)' : 'rgba(76, 98, 52, 0.24)';
      g.addColorStop(0, tone);
      g.addColorStop(1, 'rgba(52, 80, 42, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 多層次草葉筆觸
    const greens = ['#263e1e', '#2f4b25', '#3e5e2e', '#4c6d36', '#5a733b', '#385129'];
    for (let i = 0; i < 18000; i++) {
      ctx.fillStyle = greens[Math.floor(rnd() * greens.length)];
      const x = rnd() * 512, y = rnd() * 512;
      ctx.fillRect(x, y, 1 + rnd() * 1.5, 2 + rnd() * 4);
    }

    this.cache.grass = this._makeTex(c, true);
    return this.cache.grass;
  },

  tiles() {
    if (this.cache.tiles) return this.cache.tiles;
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d');
    const rnd = this._seedRand(303);
    ctx.fillStyle = '#6f747b';
    ctx.fillRect(0, 0, 512, 512);

    const cols = 8, rows = 8;
    const tw = 512 / cols, th = 512 / rows;
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (tw * 0.5);
      for (let col = -1; col <= cols; col++) {
        const x = col * tw + offset;
        const y = r * th;
        const shade = 152 + Math.floor((rnd() - 0.5) * 26);
        ctx.fillStyle = `rgb(${shade},${shade - 1},${shade - 4})`;
        ctx.fillRect(x + 2, y + 2, tw - 4, th - 4);
      }
    }
    // 石材表面細紋
    for (let i = 0; i < 12000; i++) {
      const v = 115 + Math.floor(rnd() * 65);
      ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
      ctx.fillRect(rnd() * 512, rnd() * 512, 2, 2);
    }

    this.cache.tiles = this._makeTex(c, true);
    return this.cache.tiles;
  },

  facade() {
    if (this.cache.facade) return this.cache.facade;
    const cMap = document.createElement('canvas');
    const cEmi = document.createElement('canvas');
    const cRM = document.createElement('canvas');
    cMap.width = cMap.height = 512;
    cEmi.width = cEmi.height = 512;
    cRM.width = cRM.height = 512;
    const mCtx = cMap.getContext('2d');
    const eCtx = cEmi.getContext('2d');
    const rCtx = cRM.getContext('2d');
    const rnd = this._seedRand(404);

    // 基底牆面
    mCtx.fillStyle = '#d9d6d0';
    mCtx.fillRect(0, 0, 512, 512);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, 512, 512);
    // R/M 貼圖：G=230(粗糙), B=0(非金屬)
    rCtx.fillStyle = 'rgb(0, 230, 0)';
    rCtx.fillRect(0, 0, 512, 512);

    // 牆面水泥顆粒雜訊
    for (let i = 0; i < 14000; i++) {
      const v = 198 + Math.floor((rnd() - 0.5) * 30);
      mCtx.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
      mCtx.fillRect(rnd() * 512, rnd() * 512, 2, 2);
    }

    // 4 欄 x 4 層樓窗戶佈局
    const cols = 4, floors = 4;
    const cw = 512 / cols, ch = 512 / floors;
    for (let f = 0; f < floors; f++) {
      // 樓層水平線腳
      mCtx.fillStyle = 'rgba(95, 92, 86, 0.35)';
      mCtx.fillRect(0, f * ch, 512, 6);
      mCtx.fillStyle = 'rgba(245, 242, 236, 0.45)';
      mCtx.fillRect(0, f * ch + 6, 512, 3);

      for (let col = 0; col < cols; col++) {
        const wx = col * cw + 22;
        const wy = f * ch + 22;
        const ww = cw - 44;
        const wh = ch - 42;

        // 窗框陰影與外框
        mCtx.fillStyle = '#525861';
        mCtx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
        mCtx.fillStyle = '#8b8a85';
        mCtx.fillRect(wx - 6, wy + wh + 2, ww + 12, 6);
        rCtx.fillStyle = 'rgb(0, 155, 75)';
        rCtx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);

        // 玻璃面：深藍灰漸層
        const gGrad = mCtx.createLinearGradient(wx, wy, wx, wy + wh);
        gGrad.addColorStop(0, '#182433');
        gGrad.addColorStop(0.55, '#243548');
        gGrad.addColorStop(1, '#111a26');
        mCtx.fillStyle = gGrad;
        mCtx.fillRect(wx, wy, ww, wh);

        // 玻璃 PBR：光滑且高反射 (G=30, B=220)
        rCtx.fillStyle = 'rgb(0, 30, 220)';
        rCtx.fillRect(wx, wy, ww, wh);

        // 中央窗格分條
        mCtx.fillStyle = '#474e58';
        mCtx.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
        mCtx.fillRect(wx, wy + wh * 0.52 - 2, ww, 4);
        rCtx.fillStyle = 'rgb(0, 175, 45)';
        rCtx.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
        rCtx.fillRect(wx, wy + wh * 0.52 - 2, ww, 4);

        // 約 45% 窗戶夜晚透出暖黃室內燈光
        if (rnd() < 0.45) {
          const eGrad = eCtx.createLinearGradient(wx, wy, wx, wy + wh);
          const warm = rnd() > 0.35 ? '#ffcf8a' : '#ffe4b5';
          eGrad.addColorStop(0, warm);
          eGrad.addColorStop(1, '#c88a42');
          eCtx.fillStyle = eGrad;
          eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
          // 窗格遮擋發光
          eCtx.fillStyle = '#000000';
          eCtx.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
          eCtx.fillRect(wx, wy + wh * 0.52 - 2, ww, 4);
        }
      }
    }

    this.cache.facade = {
      map: this._makeTex(cMap, true),
      emissiveMap: this._makeTex(cEmi, true),
      rmMap: this._makeTex(cRM, false)
    };
    return this.cache.facade;
  },

  facadeFor(repX, repY) {
    const key = `${repX}x${repY}`;
    if (this.facadeClones[key]) return this.facadeClones[key];
    const base = this.facade();
    const clone = (t) => {
      const c = t.clone();
      c.repeat.set(repX, repY);
      c.anisotropy = this.maxAniso;
      c.needsUpdate = true;
      return c;
    };
    this.facadeClones[key] = {
      map: clone(base.map),
      emissiveMap: clone(base.emissiveMap),
      rmMap: clone(base.rmMap)
    };
    return this.facadeClones[key];
  },

  // 台灣街頭直立/橫式霓虹招牌貼圖（繁體中文發光燈箱）
  neonSign(text, bgCss = '#831843', fgCss = '#fde047', vertical = true) {
    const key = `sign_${vertical ? 'V' : 'H'}_${text}_${bgCss}_${fgCss}`;
    if (this.cache[key]) return this.cache[key];
    const c = document.createElement('canvas');
    c.width = vertical ? 128 : 384;
    c.height = vertical ? 384 : 128;
    const ctx = c.getContext('2d');

    ctx.fillStyle = bgCss;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = fgCss;
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, c.width - 16, c.height - 16);

    ctx.fillStyle = fgCss;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const chars = Array.from(text);
    if (vertical) {
      const fontSize = Math.min(72, Math.floor((c.height - 56) / Math.max(1, chars.length) * 0.82));
      ctx.font = `900 ${fontSize}px "Noto Sans TC", sans-serif`;
      const step = (c.height - 52) / Math.max(1, chars.length);
      chars.forEach((ch, idx) => {
        ctx.fillText(ch, c.width / 2, 26 + step * (idx + 0.5));
      });
    } else {
      ctx.font = '900 58px "Noto Sans TC", sans-serif';
      ctx.fillText(text, c.width / 2, c.height / 2 + 2);
    }

    const tex = this._makeTex(c, true);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    this.cache[key] = tex;
    return tex;
  },

  // 台灣街頭經典白字綠底路名牌（掛於路口紅綠燈橫臂）
  streetSign(name) {
    const key = `stSign_${name}`;
    if (this.cache[key]) return this.cache[key];
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 72;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#047857';
    ctx.fillRect(0, 0, 256, 72);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.strokeRect(5, 5, 246, 62);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 34px "Noto Sans TC", sans-serif';
    ctx.fillText(name, 128, 38);
    const tex = this._makeTex(c, true);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    this.cache[key] = tex;
    return tex;
  },

  // ==================== 台北西門町寫實多風格建築 PBR 貼圖（6 種截然不同的在地立面） ====================
  // 注意：THREE.ExtrudeGeometry 側面 UV 單位為「3D 世界公尺」，因此 repeat 約 0.11~0.12（每層樓 ~2.1 單位，比例真實不密集！）
  taipeiFacade(styleIdx = 0) {
    const idx = ((styleIdx % 6) + 6) % 6;
    const key = `taipeiFacade_${idx}`;
    if (this.cache[key]) return this.cache[key];

    const cMap = document.createElement('canvas');
    const cEmi = document.createElement('canvas');
    const cRM = document.createElement('canvas');
    cMap.width = cMap.height = 512;
    cEmi.width = cEmi.height = 512;
    cRM.width = cRM.height = 512;
    const mCtx = cMap.getContext('2d');
    const eCtx = cEmi.getContext('2d');
    const rCtx = cRM.getContext('2d');
    const rnd = this._seedRand(7100 + idx * 97);

    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, 512, 512);
    // 預設粗糙非金屬 (G=232, B=0)
    rCtx.fillStyle = 'rgb(0, 232, 0)';
    rCtx.fillRect(0, 0, 512, 512);

    const drawWindowGlow = (wx, wy, ww, wh, prob, warmBias = 0.7) => {
      if (rnd() >= prob) return;
      const g = eCtx.createLinearGradient(wx, wy, wx, wy + wh);
      const isWarm = rnd() < warmBias;
      g.addColorStop(0, isWarm ? '#ffd28a' : '#dbeafe');
      g.addColorStop(1, isWarm ? '#b87430' : '#7ea8cf');
      eCtx.fillStyle = g;
      eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
    };

    if (idx === 0) {
      // 【風格 0】西門紅樓辰野式紅磚歷史洋樓（紅磚砌牆 + 白色水平石飾帶 + 拱形深色多格木窗）
      mCtx.fillStyle = '#9c4330';
      mCtx.fillRect(0, 0, 512, 512);
      // 交錯紅磚與灰縫
      const bh = 16, bw = 42;
      for (let row = 0; row < 32; row++) {
        const y = row * bh;
        const off = (row % 2) * (bw * 0.5);
        for (let col = -1; col <= 13; col++) {
          const x = col * bw + off;
          const r = 138 + Math.floor((rnd() - 0.5) * 34);
          const g = 60 + Math.floor((rnd() - 0.5) * 20);
          const b = 44 + Math.floor((rnd() - 0.5) * 16);
          mCtx.fillStyle = `rgb(${r},${g},${b})`;
          mCtx.fillRect(x + 1, y + 1, bw - 2, bh - 2);
        }
        // 灰白磚縫
        mCtx.fillStyle = 'rgba(205, 194, 180, 0.42)';
        mCtx.fillRect(0, y, 512, 1.5);
      }
      // 辰野式經典白色水平飾帶（每層樓上下各兩條白帶）
      const floors = 4, fh = 512 / floors;
      for (let f = 0; f < floors; f++) {
        const fy = f * fh;
        mCtx.fillStyle = '#ddd7cc';
        mCtx.fillRect(0, fy, 512, 11);
        mCtx.fillStyle = 'rgba(92, 50, 38, 0.45)';
        mCtx.fillRect(0, fy + 11, 512, 3);
        mCtx.fillStyle = '#d6cfc2';
        mCtx.fillRect(0, fy + fh - 16, 512, 8);
        // 3 扇古典拱窗
        const cols = 3, cw = 512 / cols;
        for (let c = 0; c < cols; c++) {
          const wx = c * cw + 36, wy = fy + 24, ww = cw - 72, wh = fh - 46;
          // 拱形白磚窗楣
          mCtx.fillStyle = '#dfd8cc';
          mCtx.beginPath();
          mCtx.arc(wx + ww / 2, wy + 16, ww / 2 + 6, Math.PI, 0);
          mCtx.fill();
          // 深木窗框與玻璃
          mCtx.fillStyle = '#241a15';
          mCtx.fillRect(wx - 4, wy + 12, ww + 8, wh - 10);
          const gl = mCtx.createLinearGradient(wx, wy, wx, wy + wh);
          gl.addColorStop(0, '#19222d');
          gl.addColorStop(1, '#0e1319');
          mCtx.fillStyle = gl;
          mCtx.beginPath();
          mCtx.arc(wx + ww / 2, wy + 16, ww / 2, Math.PI, 0);
          mCtx.lineTo(wx + ww, wy + wh);
          mCtx.lineTo(wx, wy + wh);
          mCtx.closePath();
          mCtx.fill();
          rCtx.fillStyle = 'rgb(0, 36, 195)';
          rCtx.fillRect(wx, wy + 6, ww, wh - 6);
          // 十字細窗格
          mCtx.fillStyle = '#2f241f';
          mCtx.fillRect(wx + ww * 0.5 - 2, wy + 4, 4, wh - 4);
          mCtx.fillRect(wx, wy + wh * 0.42, ww, 3);
          mCtx.fillRect(wx, wy + wh * 0.72, ww, 3);
          // 白石窗台
          mCtx.fillStyle = '#e2dcd0';
          mCtx.fillRect(wx - 8, wy + wh, ww + 16, 7);
          drawWindowGlow(wx + 2, wy + 12, ww - 4, wh - 14, 0.52, 0.9);
          eCtx.fillStyle = '#000000';
          eCtx.fillRect(wx + ww * 0.5 - 2, wy + 4, 4, wh - 4);
          eCtx.fillRect(wx, wy + wh * 0.42, ww, 3);
          eCtx.fillRect(wx, wy + wh * 0.72, ww, 3);
        }
      }
    } else if (idx === 1) {
      // 【風格 1】台灣經典二丁掛米黃磁磚公寓（米黃磁磚 + 陽台欄杆 + 白色冷氣室外機 + 細微雨漬）
      mCtx.fillStyle = '#d7ccb6';
      mCtx.fillRect(0, 0, 512, 512);
      // 細密二丁掛長條磁磚
      for (let y = 0; y < 512; y += 12) {
        for (let x = 0; x < 512; x += 28) {
          const v = (rnd() - 0.5) * 16;
          mCtx.fillStyle = `rgb(${214 + v},${203 + v},${181 + v})`;
          mCtx.fillRect(x + 1, y + 1, 26, 10);
        }
      }
      // 台北建築雨水暗漬紋理
      for (let i = 0; i < 42; i++) {
        const sx = rnd() * 512, sy = rnd() * 440, sh = 24 + rnd() * 75;
        mCtx.fillStyle = 'rgba(72, 66, 58, 0.14)';
        mCtx.fillRect(sx, sy, 4 + rnd() * 10, sh);
      }
      const floors = 4, fh = 512 / floors;
      for (let f = 0; f < floors; f++) {
        const fy = f * fh;
        // 樓層遮簷混凝土線
        mCtx.fillStyle = '#b4aa96';
        mCtx.fillRect(0, fy, 512, 10);
        mCtx.fillStyle = 'rgba(40,36,30,0.28)';
        mCtx.fillRect(0, fy + 10, 512, 4);
        // 2 組大型寬窗＋陽台
        const cols = 2, cw = 512 / cols;
        for (let c = 0; c < cols; c++) {
          const bx = c * cw + 22, by = fy + 20, bw = cw - 44, bh = fh - 28;
          // 陽台凹室背景陰影
          mCtx.fillStyle = '#3f3d39';
          mCtx.fillRect(bx, by, bw, bh);
          // 鋁門窗玻璃
          const gl = mCtx.createLinearGradient(bx, by, bx, by + bh * 0.68);
          gl.addColorStop(0, '#1e2c3b');
          gl.addColorStop(1, '#121b25');
          mCtx.fillStyle = gl;
          mCtx.fillRect(bx + 8, by + 6, bw - 16, bh * 0.62);
          rCtx.fillStyle = 'rgb(0, 32, 200)';
          rCtx.fillRect(bx + 8, by + 6, bw - 16, bh * 0.62);
          drawWindowGlow(bx + 10, by + 8, bw - 20, bh * 0.58, 0.48, 0.78);
          // 鋁框直條
          mCtx.fillStyle = '#737982';
          mCtx.fillRect(bx + bw * 0.5 - 2, by + 6, 4, bh * 0.62);
          eCtx.fillStyle = '#000000';
          eCtx.fillRect(bx + bw * 0.5 - 2, by + 6, 4, bh * 0.62);
          // 陽台下半部深色欄杆與女兒牆
          const railY = by + bh * 0.62;
          mCtx.fillStyle = '#c4b8a2';
          mCtx.fillRect(bx, railY + 12, bw, bh * 0.38 - 12);
          mCtx.fillStyle = '#2d333b';
          mCtx.fillRect(bx, railY, bw, 4);
          for (let rx = bx + 8; rx < bx + bw - 4; rx += 14) {
            mCtx.fillRect(rx, railY, 3, 14);
          }
          // 經典台灣冷氣室外機（右角）
          if (rnd() < 0.65) {
            const ax = bx + bw - 34, ay = railY - 12;
            mCtx.fillStyle = '#e5e7eb';
            mCtx.fillRect(ax, ay, 28, 20);
            mCtx.fillStyle = '#4b5563';
            mCtx.beginPath();
            mCtx.arc(ax + 10, ay + 10, 6.5, 0, Math.PI * 2);
            mCtx.fill();
            mCtx.fillStyle = '#9ca3af';
            mCtx.fillRect(ax + 20, ay + 4, 5, 12);
          }
        }
      }
    } else if (idx === 2) {
      // 【風格 2】台北現代藍灰玻璃帷幕商辦大樓（高反射玻璃＋鋁合金骨架＋辦公樓層燈光）
      mCtx.fillStyle = '#2d3b4c';
      mCtx.fillRect(0, 0, 512, 512);
      rCtx.fillStyle = 'rgb(0, 34, 215)';
      rCtx.fillRect(0, 0, 512, 512);
      const floors = 4, cols = 6;
      const fh = 512 / floors, cw = 512 / cols;
      for (let f = 0; f < floors; f++) {
        const fy = f * fh;
        // 樓層深色層間板（Spandrel）
        mCtx.fillStyle = '#1b2634';
        mCtx.fillRect(0, fy, 512, 26);
        rCtx.fillStyle = 'rgb(0, 95, 165)';
        rCtx.fillRect(0, fy, 512, 26);
        // 銀色金屬橫梁
        mCtx.fillStyle = '#9aa8b8';
        mCtx.fillRect(0, fy + 25, 512, 4);
        mCtx.fillRect(0, fy + fh - 4, 512, 4);
        const floorLit = rnd() < 0.42;
        for (let c = 0; c < cols; c++) {
          const wx = c * cw + 3, wy = fy + 29, ww = cw - 6, wh = fh - 33;
          const tint = (rnd() - 0.5) * 14;
          const gl = mCtx.createLinearGradient(wx, wy, wx + ww, wy + wh);
          gl.addColorStop(0, `rgb(${48 + tint},${78 + tint},${108 + tint})`);
          gl.addColorStop(0.5, `rgb(${64 + tint},${98 + tint},${128 + tint})`);
          gl.addColorStop(1, `rgb(${32 + tint},${52 + tint},${74 + tint})`);
          mCtx.fillStyle = gl;
          mCtx.fillRect(wx, wy, ww, wh);
          if (floorLit && rnd() < 0.8) {
            drawWindowGlow(wx + 2, wy + 4, ww - 4, wh - 8, 1.0, 0.35);
          }
          // 銀色鋁垂直窗框
          mCtx.fillStyle = '#8b99a8';
          mCtx.fillRect(c * cw, fy, 4, fh);
          rCtx.fillStyle = 'rgb(0, 110, 175)';
          rCtx.fillRect(c * cw, fy, 4, fh);
        }
      }
    } else if (idx === 3) {
      // 【風格 3】台灣洗石子／灰藍馬賽克老大樓（洗石子灰牆 + 鋁窗 + 白色防盜鐵窗）
      mCtx.fillStyle = '#939da8';
      mCtx.fillRect(0, 0, 512, 512);
      // 細小灰藍馬賽克顆粒
      for (let i = 0; i < 16000; i++) {
        const v = 132 + Math.floor((rnd() - 0.5) * 34);
        mCtx.fillStyle = `rgb(${v - 4},${v + 2},${v + 10})`;
        mCtx.fillRect(rnd() * 512, rnd() * 512, 3, 3);
      }
      const floors = 4, cols = 4;
      const fh = 512 / floors, cw = 512 / cols;
      for (let f = 0; f < floors; f++) {
        const fy = f * fh;
        mCtx.fillStyle = '#6f7984';
        mCtx.fillRect(0, fy, 512, 8);
        mCtx.fillStyle = '#b4bdc6';
        mCtx.fillRect(0, fy + 8, 512, 4);
        for (let c = 0; c < cols; c++) {
          const wx = c * cw + 18, wy = fy + 24, ww = cw - 36, wh = fh - 42;
          mCtx.fillStyle = '#47525e';
          mCtx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
          mCtx.fillStyle = '#192431';
          mCtx.fillRect(wx, wy, ww, wh);
          rCtx.fillStyle = 'rgb(0, 38, 185)';
          rCtx.fillRect(wx, wy, ww, wh);
          drawWindowGlow(wx + 2, wy + 2, ww - 4, wh - 4, 0.45, 0.65);
          // 鋁窗中線與部分窗戶加裝台灣白色防盜鐵窗
          mCtx.fillStyle = '#8b95a0';
          mCtx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
          if (rnd() < 0.55) {
            mCtx.fillStyle = 'rgba(226, 232, 240, 0.62)';
            for (let gx = wx + 10; gx < wx + ww - 6; gx += 12) mCtx.fillRect(gx, wy, 2, wh);
            mCtx.fillRect(wx, wy + wh * 0.35, ww, 2);
            mCtx.fillRect(wx, wy + wh * 0.7, ww, 2);
          }
        }
      }
    } else if (idx === 4) {
      // 【風格 4】西門町暖陶磚／赭紅商業透天大樓（暖陶橘磚＋深銅框大開窗＋明亮商業櫥窗）
      mCtx.fillStyle = '#c48664';
      mCtx.fillRect(0, 0, 512, 512);
      for (let y = 0; y < 512; y += 16) {
        for (let x = 0; x < 512; x += 32) {
          const v = (rnd() - 0.5) * 20;
          mCtx.fillStyle = `rgb(${194 + v},${132 + v * 0.8},${98 + v * 0.6})`;
          mCtx.fillRect(x + 1, y + 1, 30, 14);
        }
      }
      const floors = 4, cols = 3;
      const fh = 512 / floors, cw = 512 / cols;
      for (let f = 0; f < floors; f++) {
        const fy = f * fh;
        mCtx.fillStyle = '#e7d7c3';
        mCtx.fillRect(0, fy, 512, 10);
        mCtx.fillStyle = '#7c4d36';
        mCtx.fillRect(0, fy + 10, 512, 4);
        for (let c = 0; c < cols; c++) {
          const wx = c * cw + 16, wy = fy + 22, ww = cw - 32, wh = fh - 38;
          mCtx.fillStyle = '#33251e';
          mCtx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
          const gl = mCtx.createLinearGradient(wx, wy, wx, wy + wh);
          gl.addColorStop(0, '#1f2b38');
          gl.addColorStop(1, '#121821');
          mCtx.fillStyle = gl;
          mCtx.fillRect(wx, wy, ww, wh);
          rCtx.fillStyle = 'rgb(0, 30, 210)';
          rCtx.fillRect(wx, wy, ww, wh);
          drawWindowGlow(wx + 2, wy + 2, ww - 4, wh - 4, 0.62, 0.88);
          mCtx.fillStyle = '#47362e';
          mCtx.fillRect(wx + ww * 0.33, wy, 3, wh);
          mCtx.fillRect(wx + ww * 0.66, wy, 3, wh);
        }
      }
    } else {
      // 【風格 5】台北現代粉白石材住宅大樓（白灰石板＋深灰樓層水平線＋玻璃陽台，呼應街景右後方大樓）
      mCtx.fillStyle = '#dcdad4';
      mCtx.fillRect(0, 0, 512, 512);
      // 大片現代建築石材拼縫
      for (let y = 0; y < 512; y += 32) {
        for (let x = 0; x < 512; x += 64) {
          const v = (rnd() - 0.5) * 14;
          mCtx.fillStyle = `rgb(${218 + v},${216 + v},${210 + v})`;
          mCtx.fillRect(x + 1, y + 1, 62, 30);
        }
      }
      const floors = 4, cols = 2;
      const fh = 512 / floors, cw = 512 / cols;
      for (let f = 0; f < floors; f++) {
        const fy = f * fh;
        // 深炭灰樓板線條
        mCtx.fillStyle = '#4b5563';
        mCtx.fillRect(0, fy, 512, 12);
        mCtx.fillStyle = '#f3f4f6';
        mCtx.fillRect(0, fy + 12, 512, 4);
        for (let c = 0; c < cols; c++) {
          const wx = c * cw + 20, wy = fy + 24, ww = cw - 40, wh = fh - 32;
          // 落地窗＋深灰框架
          mCtx.fillStyle = '#374151';
          mCtx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
          const gl = mCtx.createLinearGradient(wx, wy, wx, wy + wh);
          gl.addColorStop(0, '#203042');
          gl.addColorStop(1, '#111924');
          mCtx.fillStyle = gl;
          mCtx.fillRect(wx, wy, ww, wh);
          rCtx.fillStyle = 'rgb(0, 32, 205)';
          rCtx.fillRect(wx, wy, ww, wh);
          drawWindowGlow(wx + 4, wy + 4, ww - 8, wh * 0.65, 0.5, 0.72);
          // 現代玻璃陽台欄杆（下方 35%）
          const balY = wy + wh * 0.64;
          mCtx.fillStyle = 'rgba(148, 163, 184, 0.42)';
          mCtx.fillRect(wx, balY, ww, wh * 0.36);
          mCtx.fillStyle = '#1f2937';
          mCtx.fillRect(wx, balY, ww, 4);
          mCtx.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
        }
      }
    }

    const rep = idx === 2 ? 0.125 : 0.115;
    const map = this._makeTex(cMap, true);
    const emi = this._makeTex(cEmi, true);
    const rm = this._makeTex(cRM, false);
    [map, emi, rm].forEach((t) => {
      t.repeat.set(rep, rep);
      t.needsUpdate = true;
    });
    this.cache[key] = { map, emissiveMap: emi, rmMap: rm };
    return this.cache[key];
  },

  // 台北屋頂寫實水泥／防水 PU 貼圖
  taipeiRoof() {
    if (this.cache.taipeiRoof) return this.cache.taipeiRoof;
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d');
    const rnd = this._seedRand(8201);
    ctx.fillStyle = '#5c6662';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 6500; i++) {
      const v = 78 + Math.floor((rnd() - 0.5) * 32);
      ctx.fillStyle = `rgb(${v},${v + 6},${v + 2})`;
      ctx.fillRect(rnd() * 256, rnd() * 256, 2, 2);
    }
    ctx.strokeStyle = 'rgba(35, 42, 40, 0.45)';
    ctx.lineWidth = 2;
    for (let g = 0; g < 256; g += 64) {
      ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, 256); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(256, g); ctx.stroke();
    }
    const tex = this._makeTex(c, true);
    tex.repeat.set(0.18, 0.18);
    this.cache.taipeiRoof = tex;
    return tex;
  },

  // 西門紅樓／徒步區紅磚與灰石拼花鋪面貼圖（直接呼應成都路 10 巷真實街景）
  taipeiPaving() {
    if (this.cache.taipeiPaving) return this.cache.taipeiPaving;
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d');
    const rnd = this._seedRand(8302);
    ctx.fillStyle = '#7e848b';
    ctx.fillRect(0, 0, 512, 512);

    const cols = 8, rows = 8;
    const tw = 512 / cols, th = 512 / rows;
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const x = col * tw, y = r * th;
        // 交錯灰石地磚與紅磚走道帶（呼應西門徒步區粉紅陶磚＋灰岩磚拼花）
        const isRedBand = (col === 2 || col === 3 || col === 6) || (r === 3 && col < 5);
        if (isRedBand) {
          const v = (rnd() - 0.5) * 22;
          ctx.fillStyle = `rgb(${156 + v},${112 + v * 0.8},${106 + v * 0.7})`;
        } else {
          const v = (rnd() - 0.5) * 24;
          ctx.fillStyle = `rgb(${152 + v},${156 + v},${162 + v})`;
        }
        ctx.fillRect(x + 2, y + 2, tw - 4, th - 4);
      }
    }
    // 細緻石磚風化與鞋印水漬質感
    for (let i = 0; i < 16; i++) {
      const x = rnd() * 512, y = rnd() * 512, rad = 24 + rnd() * 64;
      const g = ctx.createRadialGradient(x, y, 4, x, y, rad);
      g.addColorStop(0, rnd() > 0.5 ? 'rgba(62, 58, 56, 0.16)' : 'rgba(218, 212, 206, 0.14)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 14000; i++) {
      const v = 105 + Math.floor(rnd() * 75);
      ctx.fillStyle = `rgba(${v},${v},${v},0.28)`;
      ctx.fillRect(rnd() * 512, rnd() * 512, 2, 2);
    }
    this.cache.taipeiPaving = this._makeTex(c, true);
    return this.cache.taipeiPaving;
  },

  // 台灣騎樓店面條紋帆布遮雨棚貼圖
  taipeiAwning() {
    if (this.cache.taipeiAwning) return this.cache.taipeiAwning;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const stripes = 8, sw = 128 / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = (i % 2 === 0) ? '#7c2d2d' : '#ded6c8';
      ctx.fillRect(i * sw, 0, sw, 128);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, 108, 128, 20);
    const tex = this._makeTex(c, true);
    tex.repeat.set(2, 1);
    this.cache.taipeiAwning = tex;
    return tex;
  }
};
