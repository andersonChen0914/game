// ==================== 全台灣真實物理世界引擎（DEM 海拔地形 + IndexedDB 永久快取 + 橋樑水域 + 動態原點 Floating Origin） ====================

// 1. IndexedDB 永久本機快取（遠大於 sessionStorage 5MB，開過的全台縣市路段下次秒載！）
const TaiwanCacheDB = {
  dbPromise: null,
  _open() {
    if (this.dbPromise) return this.dbPromise;
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    this.dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open('taiwan_world_cache_v1', 1);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('osm')) db.createObjectStore('osm');
          if (!db.objectStoreNames.contains('dem')) db.createObjectStore('dem');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
    return this.dbPromise;
  },
  async get(storeName, key) {
    try {
      const db = await this._open();
      if (!db) return null;
      return await new Promise((resolve) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result !== undefined ? req.result : null);
        req.onerror = () => resolve(null);
      });
    } catch (e) {
      return null;
    }
  },
  async put(storeName, key, val) {
    try {
      const db = await this._open();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(val, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (e) {}
  }
};

// 2. 免費開源 AWS Terrarium DEM 全球真實海拔圖磚解碼器（免 API Key，z=11 每張覆蓋 ~18km × 18km）
const TaiwanElevation = {
  zoom: 11,
  tiles: new Map(), // key -> { status: 'loading'|'ready'|'err', data: Float32Array(65536) }
  onTileReady: null,

  latLonToTileFrac(lat, lon, z = this.zoom) {
    const n = Math.pow(2, z);
    const latRad = (lat * Math.PI) / 180;
    const fx = ((lon + 180) / 360) * n;
    const fy = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
    return { tx: Math.floor(fx), ty: Math.floor(fy), u: fx - Math.floor(fx), v: fy - Math.floor(fy) };
  },

  async ensureTile(lat, lon) {
    const { tx, ty } = this.latLonToTileFrac(lat, lon);
    const key = `${this.zoom}/${tx}/${ty}`;
    const cur = this.tiles.get(key);
    if (cur && (cur.status === 'ready' || cur.status === 'loading')) return cur.status === 'ready';

    const rec = { status: 'loading', data: null };
    this.tiles.set(key, rec);

    // 優先讀取 IndexedDB 本機快取
    const cached = await TaiwanCacheDB.get('dem', key);
    if (cached && cached.byteLength === 65536 * 4) {
      rec.data = new Float32Array(cached);
      rec.status = 'ready';
      if (this.onTileReady) this.onTileReady(key);
      return true;
    }

    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${this.zoom}/${tx}/${ty}.png`;
    return await new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = async () => {
        try {
          const c = document.createElement('canvas');
          c.width = 256;
          c.height = 256;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0, 256, 256);
          const rgba = ctx.getImageData(0, 0, 256, 256).data;
          let out = null;
          // 優先將 65,536 像素高程解碼交由多核心 CPU Web Worker（零拷貝 Transferable ArrayBuffer）
          if (typeof HardwareAccel !== 'undefined' && HardwareAccel.workerEnabled) {
            try {
              const buf = rgba.buffer.slice(0);
              const decodedBuf = await HardwareAccel.runTask('decodeTerrariumDEM', { rgbaBuffer: buf }, [buf]);
              if (decodedBuf && decodedBuf.byteLength === 65536 * 4) out = new Float32Array(decodedBuf);
            } catch (e) {}
          }
          if (!out) {
            out = new Float32Array(65536);
            for (let i = 0, p = 0; i < 65536; i++, p += 4) {
              out[i] = (rgba[p] * 256 + rgba[p + 1] + rgba[p + 2] / 256) - 32768;
            }
          }
          rec.data = out;
          rec.status = 'ready';
          TaiwanCacheDB.put('dem', key, out.buffer.slice(0));
          if (this.onTileReady) this.onTileReady(key);
          resolve(true);
        } catch (e) {
          rec.status = 'err';
          resolve(false);
        }
      };
      img.onerror = () => {
        rec.status = 'err';
        resolve(false);
      };
      img.src = url;
    });
  },

  // 預載周圍 3×3 高程圖磚（覆蓋 54km × 54km 全台地勢，開車跨縣市零等待！）
  async ensureSurroundingTiles(lat, lon) {
    const { tx, ty } = this.latLonToTileFrac(lat, lon);
    const centerOk = await this.ensureTile(lat, lon);
    const n = Math.pow(2, this.zoom);
    // 背景非同步補齊周圍 8 格圖磚，絕不阻塞首屏
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        const ntx = tx + dx, nty = ty + dy;
        const lonC = ((ntx + 0.5) / n) * 360 - 180;
        const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (nty + 0.5)) / n)));
        const latC = (latRad * 180) / Math.PI;
        this.ensureTile(latC, lonC);
      }
    }
    return centerOk;
  },

  // 雙線性內插取得精準平滑海拔高度（公尺）
  sampleMeters(lat, lon) {
    const { tx, ty, u, v } = this.latLonToTileFrac(lat, lon);
    const key = `${this.zoom}/${tx}/${ty}`;
    const rec = this.tiles.get(key);
    if (!rec || rec.status !== 'ready' || !rec.data) return null;
    const d = rec.data;
    const px = Math.max(0, Math.min(254.999, u * 255));
    const py = Math.max(0, Math.min(254.999, v * 255));
    const x0 = Math.floor(px), y0 = Math.floor(py);
    const fx = px - x0, fy = py - y0;
    const i00 = y0 * 256 + x0;
    const h00 = d[i00], h10 = d[i00 + 1], h01 = d[i00 + 256], h11 = d[i00 + 257];
    const h0 = h00 + (h10 - h00) * fx;
    const h1 = h01 + (h11 - h01) * fx;
    return h0 + (h1 - h0) * fy;
  }
};

// 3. 掛載至 GameEngine3D 的全台灣真實地形、橋樑、水域與動態原點方法
attachEngineMethods(class TaiwanWorldMixin {
  // 邏輯座標 (x, y) 轉回即時 GPS 經緯度
  _localToLatLon(x, y) {
    const osm = this.osmMapData;
    if (!osm) return { lat: 25.0423, lon: 121.5068 };
    const lon = osm.lon0 + x / (osm.mPerLon * osm.pxPerM);
    const lat = osm.lat0 - y / (osm.mPerLat * osm.pxPerM);
    return { lat, lon };
  }

  // 取得 (x, y) 的真實海拔公尺數（若 DEM 圖磚尚未載完回傳基準海拔）
  getElevationMeters(x, y) {
    const osm = this.osmMapData;
    if (!osm) return 10;
    const { lat, lon } = this._localToLatLon(x, y);
    const m = TaiwanElevation.sampleMeters(lat, lon);
    if (m === null) {
      TaiwanElevation.ensureTile(lat, lon);
      return osm.baseElevM !== undefined ? osm.baseElevM : 10;
    }
    return m;
  }

  // 取得 (x, y) 的 3D 地形高度（公尺轉遊戲 3D Y 軸；支援海平面 0m 一路連續開上合歡山 3,275m 絕不截斷！）
  getTerrainY(x, y) {
    const osm = this.osmMapData;
    if (!osm || this.mode !== 'town') return 0;
    const elevM = this.getElevationMeters(x, y);
    const baseM = osm.baseElevM !== undefined ? osm.baseElevM : elevM;
    return Math.max(-420, Math.min(1450, (elevM - baseM) * 0.36));
  }

  // 檢查 (x, y) 是否位於 OSM 跨河大橋或高架橋橋面上（支援立體雙層高度判定：地面車輛從橋下經過絕不吸上橋面！）
  getBridgeY(x, y, refY = null) {
    const osm = this.osmMapData;
    if (!osm || !osm.bridges || osm.bridges.length === 0) return null;
    let bestY = null;
    for (let i = 0; i < osm.bridges.length; i++) {
      const br = osm.bridges[i];
      if (x < br.minX || x > br.maxX || y < br.minY || y > br.maxY) continue;
      const dx = br.x2 - br.x1, dy = br.y2 - br.y1;
      const len2 = dx * dx + dy * dy;
      if (len2 < 1) continue;
      const t = ((x - br.x1) * dx + (y - br.y1) * dy) / len2;
      if (t < -0.08 || t > 1.08) continue;
      const tc = Math.max(0, Math.min(1, t));
      const px = br.x1 + dx * tc, py = br.y1 + dy * tc;
      const dist = Math.hypot(x - px, y - py);
      if (dist <= br.halfW) {
        const h = br.y1_3d + (br.y2_3d - br.y1_3d) * tc;
        // 立體高度過濾：只有當橋面高度在實體目前高度 +0.55m 內（即從地面引道平滑駛上，或已在橋上）才踩上橋面；上方高架橋絕不把地面車吸上去！
        if (refY !== null && h > refY + 0.55) continue;
        if (bestY === null || h > bestY) bestY = h;
      }
    }
    return bestY;
  }

  // 取得 (x, y) 最終可站立／行駛的 3D 表面高度（依實體目前高度 refY 正確區分「橋下地面道路」與「橋上高架橋面」）
  getSurfaceY(x, y, refY = null) {
    if (this.mode !== 'town' || !this.osmMapData) return 0;
    const by = this.getBridgeY(x, y, refY);
    if (by !== null) return by;
    return this.getTerrainY(x, y);
  }

  // 判斷 (x, y) 是否在深水區域（河川／湖泊／台灣海岸外海，且未行駛於該高度的跨河橋面上）
  isInDeepWater(x, y, refY = null) {
    const osm = this.osmMapData;
    if (!osm || this.mode !== 'town') return false;
    if (this.getBridgeY(x, y, refY) !== null) return false; // 走在跨河大橋或高架橋上安全通行！
    // 1. 檢查真實海平面（海岸線外海，DEM 海拔 <= -0.35m）
    const elevM = this.getElevationMeters(x, y);
    if (elevM <= -0.35) return true;
    // 2. 檢查 OSM 河川／湖泊／水庫多邊形與河道走廊
    if (osm.waters && osm.waters.length > 0) {
      for (let i = 0; i < osm.waters.length; i++) {
        const w = osm.waters[i];
        if (x < w.minX || x > w.maxX || y < w.minY || y > w.maxY) continue;
        if (w.kind === 'poly') {
          if (this._pointInPolygon(x, y, w.pts)) return true;
        } else if (w.kind === 'line') {
          const pts = w.pts;
          for (let k = 0; k < pts.length - 1; k++) {
            const ax = pts[k].x, ay = pts[k].y, bx = pts[k + 1].x, by = pts[k + 1].y;
            const abx = bx - ax, aby = by - ay;
            const l2 = abx * abx + aby * aby;
            if (l2 < 1) continue;
            const t = Math.max(0, Math.min(1, ((x - ax) * abx + (y - ay) * aby) / l2));
            const d = Math.hypot(x - (ax + abx * t), y - (ay + aby * t));
            if (d < w.halfW) return true;
          }
        }
      }
    }
    return false;
  }

  // 計算車輛所在位置沿車頭與車側的真實地形／橋面坡度（嚴格依照車輛目前高度 refY，從橋下經過絕不誤抓上方高架橋坡度！）
  getGroundSlope(x, y, heading, refY = null) {
    if (this.mode !== 'town' || !this.osmMapData) return { fwd: 0, right: 0 };
    const fx = Math.sin(heading), fy = Math.cos(heading);
    const rx = Math.cos(heading), ry = -Math.sin(heading);
    const stepPx = 28; // 邏輯 28px = 1.4 3D 單位
    const step3D = stepPx * SCALE * 2;
    const hf = this.getSurfaceY(x + fx * stepPx, y + fy * stepPx, refY);
    const hb = this.getSurfaceY(x - fx * stepPx, y - fy * stepPx, refY);
    const hr = this.getSurfaceY(x + rx * stepPx, y + ry * stepPx, refY);
    const hl = this.getSurfaceY(x - rx * stepPx, y - ry * stepPx, refY);
    return {
      fwd: Math.max(-0.42, Math.min(0.42, (hf - hb) / step3D)),
      right: Math.max(-0.35, Math.min(0.35, (hr - hl) / step3D))
    };
  }

  // 更新跟隨玩家的 3D 細分地形網格（貼合真實 DEM 山谷與海平面，並依海拔呈現海灘／都市／山林色調）
  updateTerrainMesh(force = false) {
    const osm = this.osmMapData;
    if (!osm || !this.osmGround) return;
    const gx = Math.floor(to3DX(this.player.x) / 10) * 10;
    const gz = Math.floor(to3DZ(this.player.y) / 10) * 10;
    if (!force && this._lastTerrainGx === gx && this._lastTerrainGz === gz && !this._terrainDirty) return;
    this._lastTerrainGx = gx;
    this._lastTerrainGz = gz;
    this._terrainDirty = false;

    this.osmGround.position.set(gx, 0, gz);
    // 依玩家當前真實海拔自動切換「都市紅灰地磚」↔「台灣山林草坡」地表貼圖（陽明山／清境不再整座山鋪紅磚！）
    const playerElevM = this.getElevationMeters(this.player.x, this.player.y);
    if (this._osmMountainGroundTex && this._osmUrbanGroundTex && this.osmGround.material) {
      const wantMtn = this._osmGroundIsMountain ? (playerElevM >= 32) : (playerElevM >= 42);
      if (wantMtn !== this._osmGroundIsMountain) {
        this._osmGroundIsMountain = wantMtn;
        this.osmGround.material.map = wantMtn ? this._osmMountainGroundTex : this._osmUrbanGroundTex;
        this.osmGround.material.needsUpdate = true;
      }
    }
    const geo = this.osmGround.geometry;
    const pos = geo.attributes.position;
    let colAttr = geo.attributes.color;
    if (!colAttr) {
      colAttr = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
      geo.setAttribute('color', colAttr);
    }
    const baseM = osm.baseElevM !== undefined ? osm.baseElevM : 10;
    // PlaneGeometry 已 rotateX(-PI/2)：局部座標 (lx, ly, lz) 中 lx=+X, lz=+Z, ly=高度
    for (let i = 0; i < pos.count; i++) {
      const wx3 = gx + pos.getX(i);
      const wz3 = gz + pos.getZ(i);
      const lx = wx3 / SCALE;
      const ly = wz3 / SCALE;
      const elevM = this.getElevationMeters(lx, ly);
      // 地形底板微降 0.08m 確保山坡三角形面絕不穿出柏油路面造成道路斷裂假象！
      const h3 = Math.max(-420, Math.min(1450, (elevM - baseM) * 0.36)) - 0.08;
      pos.setY(i, h3);

      // 依真實海拔自然過渡台灣地貌色調：海岸沙灘(<=2m) -> 都市鋪面 -> 丘陵山林(>45m)
      if (elevM <= 0.1) {
        colAttr.setXYZ(i, 0.08, 0.24, 0.34); // 台灣海峽／太平洋深藍海面
      } else if (elevM <= 2.5) {
        colAttr.setXYZ(i, 0.72, 0.66, 0.52); // 海岸沙灘
      } else if (elevM >= 55) {
        colAttr.setXYZ(i, 0.28, 0.44, 0.24); // 台灣丘陵與高山翠綠山林
      } else if (elevM >= 25) {
        const t = (elevM - 25) / 30;
        colAttr.setXYZ(i, 0.78 - t * 0.50, 0.77 - t * 0.33, 0.75 - t * 0.51);
      } else {
        colAttr.setXYZ(i, 0.88, 0.87, 0.85); // 都市與平地原色貼圖
      }
    }
    pos.needsUpdate = true;
    colAttr.needsUpdate = true;
    geo.computeVertexNormals();
  }

  // 動態原點重定位（Floating Origin）：與 1,080m 公路網格和 360m 建築網格完全對齊，從基隆一路開到墾丁 400km 零接縫、零抖動！
  rebaseFloatingOriginIfNeeded() {
    const osm = this.osmMapData;
    if (!osm || this.mode !== 'town') return;
    const macroPx = osm.macroPx || (osm.chunkPx * 3);
    const ratio = Math.max(1, Math.round(macroPx / osm.chunkPx));
    if (Math.hypot(this.player.x, this.player.y) < macroPx * 1.9) return;

    const shiftMacroX = Math.round(this.player.x / macroPx);
    const shiftMacroY = Math.round(this.player.y / macroPx);
    if (shiftMacroX === 0 && shiftMacroY === 0) return;

    const shiftChunksX = shiftMacroX * ratio;
    const shiftChunksY = shiftMacroY * ratio;
    const shiftX = shiftMacroX * macroPx;
    const shiftY = shiftMacroY * macroPx;
    const shift3X = to3DX(shiftX);
    const shift3Z = to3DZ(shiftY);

    // 1. 更新經緯度基準原點（同步背景預載新區塊 54km DEM 圖磚）
    osm.lon0 += (shiftChunksX * osm.chunkM) / osm.mPerLon;
    osm.lat0 -= (shiftChunksY * osm.chunkM) / osm.mPerLat;
    osm.mPerLon = 111320 * Math.cos((osm.lat0 * Math.PI) / 180);
    TaiwanElevation.ensureSurroundingTiles(osm.lat0, osm.lon0);

    // 2. 平移玩家、攝影機與所有載具／NPC／物件／子彈／任務／GPS 導航路徑座標
    this.player.x -= shiftX;
    this.player.y -= shiftY;
    this.camLookAt.x -= shift3X;
    this.camLookAt.z -= shift3Z;
    this.camera.position.x -= shift3X;
    this.camera.position.z -= shift3Z;

    for (const v of this.vehicles) {
      v.x -= shiftX; v.y -= shiftY;
      if (v.holder) { v.holder.position.x -= shift3X; v.holder.position.z -= shift3Z; }
    }
    for (const n of this.npcs) {
      n.x -= shiftX; n.y -= shiftY;
      if (n.patrol) n.patrol.forEach(pt => { pt.x -= shiftX; pt.y -= shiftY; });
      if (n.mesh) { n.mesh.position.x -= shift3X; n.mesh.position.z -= shift3Z; }
    }
    for (const p of this.dynamicProps) {
      p.x -= shiftX; p.y -= shiftY;
      if (p.mesh) { p.mesh.position.x -= shift3X; p.mesh.position.z -= shift3Z; }
    }
    if (this.weaponPickups) {
      for (const wp of this.weaponPickups) {
        wp.x -= shiftX; wp.y -= shiftY;
        if (wp.mesh) { wp.mesh.position.x -= shift3X; wp.mesh.position.z -= shift3Z; }
      }
    }
    if (this.bullets) {
      for (const b of this.bullets) {
        b.x -= shiftX; b.y -= shiftY;
        if (b.mesh) { b.mesh.position.x -= shift3X; b.mesh.position.z -= shift3Z; }
      }
    }
    if (this.activeQuest && this.activeQuest.steps) {
      for (const st of this.activeQuest.steps) {
        if (st.targetX !== undefined) { st.targetX -= shiftX; st.targetY -= shiftY; }
      }
    }
    if (this.taiwanNav && this.taiwanNav.routePts) {
      for (const rp of this.taiwanNav.routePts) { rp.x -= shiftX; rp.y -= shiftY; }
    }

    // 3. 同步平移「建築細節區塊」與「1.08km 連續公路骨幹區塊」
    const shiftChunkMap = (mapObj, dCx, dCy) => {
      const nextMap = new Map();
      for (const ch of mapObj.values()) {
        ch.cx -= dCx;
        ch.cy -= dCy;
        ch.key = this._osmChunkKey(ch.cx, ch.cy);
        if (ch.group) {
          ch.group.position.x -= shift3X;
          ch.group.position.z -= shift3Z;
        }
        if (ch.buildings) {
          for (const b of ch.buildings) {
            b.minX -= shiftX; b.maxX -= shiftX; b.minY -= shiftY; b.maxY -= shiftY;
            b.cx -= shiftX; b.cy -= shiftY;
            b.pts.forEach(pt => { pt.x -= shiftX; pt.y -= shiftY; });
          }
        }
        if (ch.colliders) {
          for (const c of ch.colliders) {
            if (c.type === 'poly') {
              c.minX -= shiftX; c.maxX -= shiftX; c.minY -= shiftY; c.maxY -= shiftY;
              c.pts.forEach(pt => { pt.x -= shiftX; pt.y -= shiftY; });
            } else if (c.type === 'circle') {
              c.x -= shiftX; c.y -= shiftY;
            }
          }
        }
        if (ch.roads) {
          for (const r of ch.roads) {
            if (r.minX !== undefined) { r.minX -= shiftX; r.maxX -= shiftX; r.minY -= shiftY; r.maxY -= shiftY; }
            r.pts.forEach(pt => { pt.x -= shiftX; pt.y -= shiftY; });
          }
        }
        if (ch.roadSpots) {
          for (const sp of ch.roadSpots) { sp.x -= shiftX; sp.y -= shiftY; }
        }
        if (ch.bridges) {
          for (const br of ch.bridges) {
            br.x1 -= shiftX; br.y1 -= shiftY; br.x2 -= shiftX; br.y2 -= shiftY;
            br.minX -= shiftX; br.maxX -= shiftX; br.minY -= shiftY; br.maxY -= shiftY;
          }
        }
        if (ch.bridgeRails) {
          for (const rl of ch.bridgeRails) {
            rl.x1 -= shiftX; rl.y1 -= shiftY; rl.x2 -= shiftX; rl.y2 -= shiftY;
            rl.minX -= shiftX; rl.maxX -= shiftX; rl.minY -= shiftY; rl.maxY -= shiftY;
          }
        }
        if (ch.waters) {
          for (const w of ch.waters) {
            w.minX -= shiftX; w.maxX -= shiftX; w.minY -= shiftY; w.maxY -= shiftY;
            w.pts.forEach(pt => { pt.x -= shiftX; pt.y -= shiftY; });
          }
        }
        nextMap.set(ch.key, ch);
      }
      return nextMap;
    };

    osm.chunks = shiftChunkMap(osm.chunks, shiftChunksX, shiftChunksY);
    if (osm.macroChunks) {
      osm.macroChunks = shiftChunkMap(osm.macroChunks, shiftMacroX, shiftMacroY);
    }
    this._rebuildOSMIndexes();
    this.updateTerrainMesh(true);
  }

  // 設定全台灣連續開車 GPS 導航目的地（免傳送，直接沿真實台灣道路與公路一路開過去！）
  async setTaiwanDestination(lat, lon, label) {
    const osm = this.osmMapData;
    if (!osm) return;
    this.taiwanNav = { lat, lon, label, routePts: null, routeKm: null };
    this.showToast(`🧭 已設定全台灣 GPS 連續導航：【${label}】（沿青色路線一路直開，無須傳送！）`, 'teal');
    this.addLog(`🧭 開啟全台灣 GPS 連續導航：前往 ${label}`);
    this.updateHUD();

    // 背景向免費開源 OSRM 公路導航服務取得真實台灣行車路線折線（失敗則自動退回方位直線導航）
    try {
      const cur = this._localToLatLon(this.player.x, this.player.y);
      const url = `https://router.project-osrm.org/route/v1/driving/${cur.lon.toFixed(5)},${cur.lat.toFixed(5)};${lon.toFixed(5)},${lat.toFixed(5)}?overview=simplified&geometries=geojson`;
      const resp = await fetch(url);
      if (!resp.ok) return;
      const data = await resp.json();
      if (!this.taiwanNav || this.taiwanNav.lat !== lat || this.taiwanNav.lon !== lon) return;
      if (data && data.routes && data.routes[0] && data.routes[0].geometry && Array.isArray(data.routes[0].geometry.coordinates)) {
        const coords = data.routes[0].geometry.coordinates;
        this.taiwanNav.routePts = coords.map(([lo, la]) => this._osmProject(this.osmMapData, la, lo));
        this.taiwanNav.routeKm = (data.routes[0].distance || 0) / 1000;
        this.showToast(`🛣️ 已規劃真實台灣公路路線：${label}（全長約 ${this.taiwanNav.routeKm.toFixed(1)} km）`, 'teal');
        this.updateHUD();
      }
    } catch (e) {}
  }

  clearTaiwanDestination() {
    this.taiwanNav = null;
    this.updateHUD();
  }

  // 計算玩家目前位置與全台灣 GPS 導航目的地的即時距離與方位（支援 400km 跨縣市連續行駛）
  getTaiwanNavStatus() {
    const nav = this.taiwanNav;
    const osm = this.osmMapData;
    if (!nav || !osm || this.mode !== 'town') return null;
    const cur = this._localToLatLon(this.player.x, this.player.y);
    const dLat = (nav.lat - cur.lat) * 111320;
    const dLon = (nav.lon - cur.lon) * 111320 * Math.cos(((cur.lat + nav.lat) * 0.5 * Math.PI) / 180);
    const distM = Math.hypot(dLat, dLon);
    // 抵達目的地 75m 內自動完成導航
    if (distM < 75) {
      const doneName = nav.label;
      this.taiwanNav = null;
      this.showToast(`🎉 已親自開車抵達【${doneName}】！`, 'amber');
      this.addLog(`🎉 連續行駛抵達目的地：${doneName}`);
      return null;
    }
    const targetLocal = this._osmProject(osm, nav.lat, nav.lon);
    return {
      label: nav.label,
      distM,
      distText: distM >= 1000 ? `${(distM / 1000).toFixed(1)} km` : `${Math.round(distM)} m`,
      targetX: targetLocal.x,
      targetY: targetLocal.y,
      routePts: nav.routePts
    };
  }

  // 全台灣任意地名／地址搜尋（mode='teleport' 立即空降，mode='drive' 設定連續開車 GPS 導航）
  async searchAndLoadTaiwanPlace(query, mode = 'teleport') {
    const q = (query || '').trim();
    if (!q) return;
    const m = q.match(/(-?\d+(?:\.\d+)?)\s*[,，\s]+\s*(-?\d+(?:\.\d+)?)/);
    if (m) {
      const lat = parseFloat(m[1]), lon = parseFloat(m[2]);
      if (lat >= -85 && lat <= 85 && lon >= -180 && lon <= 180) {
        const lbl = `台灣實景 (${lat.toFixed(4)}, ${lon.toFixed(4)})`;
        if (mode === 'drive') this.setTaiwanDestination(lat, lon, lbl);
        else this.loadOSMArea(lat, lon, lbl);
        return;
      }
    }
    this.showToast(`🔍 正在搜尋全台灣地點「${q}」...`, 'teal');
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=tw&accept-language=zh-TW&q=${encodeURIComponent(q)}`;
      const resp = await fetch(url);
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const list = await resp.json();
      if (Array.isArray(list) && list.length > 0) {
        const hit = list[0];
        const lat = parseFloat(hit.lat), lon = parseFloat(hit.lon);
        const shortLabel = (hit.display_name || q).split(',')[0];
        if (mode === 'drive') this.setTaiwanDestination(lat, lon, shortLabel);
        else this.loadOSMArea(lat, lon, `${shortLabel}（全台灣實景）`);
      } else {
        this.showToast(`找不到台灣地點「${q}」，請嘗試較明確的地標或經緯度。`, 'amber');
      }
    } catch (e) {
      this.showToast('地點搜尋服務暫時忙碌，請改用預設縣市地標或輸入經緯度。', 'amber');
    }
  }
});
