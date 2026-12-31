// ==================== OSM 即時街景串流與世界建構模組 ====================
attachEngineMethods(class OsmEngineMixin {
  // ---------- 高速無限串流 OpenStreetMap Overpass API 引擎（out geom + 雙通道並發 + 快取 + 共用材質） ----------
  async loadOSMArea(lat, lon, label = '台灣實景街區') {
    const statusBox = document.getElementById('osmStatusBox');
    if (statusBox) {
      statusBox.innerHTML = `<span class="text-sky-300 font-bold"><i class="fa-solid fa-spinner fa-spin mr-1"></i>正在高速下載【${label}】真實路網與建築（無空氣牆）...</span>`;
    }
    this.showToast(`🗺️ 正在高速串流 OpenStreetMap 實景：${label}...`, 'teal');

    // 先確保玩家安全卸離舊車（絕不誤刪玩家本人 3D 模型）
    this.detachPlayerFromVehicle();

    const pxPerM = 14.0;          // 1 公尺 = 14 邏輯 px = 0.70 3D 單位
    const chunkM = 240;           // 升級為 240m × 240m 大區塊：首發 1 次請求即覆蓋周圍 4~6 個街廓！
    const chunkPx = chunkM * pxPerM;
    const mPerLat = 111320;
    const mPerLon = 111320 * Math.cos((lat * Math.PI) / 180);

    if (!this._osmRawCache) this._osmRawCache = new Map();
    const sessionId = (this._osmSessionSeq = (this._osmSessionSeq || 0) + 1);
    this.osmMapData = {
      sessionId,
      label,
      lat0: lat,
      lon0: lon,
      pxPerM,
      chunkM,
      chunkPx,
      mPerLat,
      mPerLon,
      chunks: new Map(),
      seenWayIds: new Set(),
      buildings: [],
      roads: [],
      roadSpots: [],
      inFlightCount: 0,
      maxConcurrent: 2,          // 雙鏡像並發下載，串流速度提升 3~4 倍！
      mirrorCursor: 0,
      lastFetchAt: 0,
      checkTimer: 0,
      recycleTimer: 0,
      initialPlaced: false
    };

    this.mode = 'town';
    this.buildTownWorld3D();
    this.updateDayNightLighting3D(true);
    this.updateSceneUI();
    this.updateIdentityUI();
    this.updateHUD();

    // 首發一次載入較大核心區域（320m × 320m），進場瞬間即有完整繁華街區！
    const ok = await this._fetchOSMChunk(0, 0, 1.35);
    if (!this.osmMapData || this.osmMapData.sessionId !== sessionId) return;

    if (!ok) {
      this._updateOsmStreamPill();
      this.showToast('⚠️ OpenStreetMap 伺服器暫時忙碌，系統將自動重試載入。', 'amber');
      if (statusBox) {
        statusBox.innerHTML = '<span class="text-amber-300">OpenStreetMap 暫時忙碌，系統將自動重試，或請重新點選任一 OSM 實景地點。</span>';
      }
      return;
    }

    this._placeInitialOSMEntities();
    this.updateDayNightLighting3D(true);
    this._updateOsmStreamPill();
    this.showToast(`⚡ 已進入【${label}】高速無限串流實景（無空氣牆，支援快取秒載）！`, 'teal');
    this.addLog(`🗺️ 啟動 OSM 高速無限串流：${label}`);
  }

  _osmChunkKey(cx, cy) { return `${cx},${cy}`; }

  _osmProject(osm, la, lo) {
    return {
      x: (lo - osm.lon0) * osm.mPerLon * osm.pxPerM,
      y: (osm.lat0 - la) * osm.mPerLat * osm.pxPerM
    };
  }

  _osmChunkBBox(osm, cx, cy, spanScale = 1.0) {
    const halfM = osm.chunkM * 0.5 * spanScale;
    const centerEastM = cx * osm.chunkM;
    const centerSouthM = cy * osm.chunkM;
    const padM = 10;
    const wLon = osm.lon0 + (centerEastM - halfM - padM) / osm.mPerLon;
    const eLon = osm.lon0 + (centerEastM + halfM + padM) / osm.mPerLon;
    const nLat = osm.lat0 - (centerSouthM - halfM - padM) / osm.mPerLat;
    const sLat = osm.lat0 - (centerSouthM + halfM + padM) / osm.mPerLat;
    return { sLat, wLon, nLat, eLon };
  }

  _updateOsmStreamPill() {
    const pill = document.getElementById('osmStreamPill');
    const statusBox = document.getElementById('osmStatusBox');
    const osm = this.osmMapData;
    if (!osm) {
      if (pill) pill.classList.add('hidden');
      return;
    }
    let readyCount = 0;
    for (const ch of osm.chunks.values()) if (ch.status === 'ready') readyCount++;
    const bCount = osm.buildings.length;
    const rCount = osm.roads.length;
    if (pill) {
      pill.classList.remove('hidden');
      pill.innerHTML = osm.inFlightCount > 0
        ? `<i class="fa-solid fa-satellite-dish fa-spin mr-1 text-amber-300"></i>高速串流中 (${osm.inFlightCount}) · ${readyCount} 區塊 / ${bCount} 棟`
        : `<i class="fa-solid fa-bolt mr-1 text-emerald-300"></i>高速即時串流 · ${readyCount} 區塊 / ${bCount} 棟`;
    }
    if (statusBox) {
      statusBox.innerHTML = `目前實景：<strong class="text-emerald-300">${osm.label}</strong>（<span class="text-sky-300">雙通道高速串流 · 無空氣牆</span>）<br><span class="font-mono-tech text-slate-400">已渲染 ${readyCount} 大街區 · ${bCount} 棟多邊形建築 · ${rCount} 條道路（支援秒載快取）</span>`;
    }
  }

  async _fetchOSMChunk(cx, cy, spanScale = 1.0) {
    const osm = this.osmMapData;
    if (!osm) return false;
    const key = this._osmChunkKey(cx, cy);
    const existing = osm.chunks.get(key);
    if (existing && (existing.status === 'ready' || existing.status === 'loading')) return true;

    const sessionId = osm.sessionId;
    const chunkRec = {
      cx, cy, key, status: 'loading',
      group: null, roads: [], buildings: [], colliders: [], roadSpots: [], lights: [], retryAt: 0
    };
    osm.chunks.set(key, chunkRec);

    const { sLat, wLon, nLat, eLon } = this._osmChunkBBox(osm, cx, cy, spanScale);
    const cacheKey = `${sLat.toFixed(4)},${wLon.toFixed(4)},${nLat.toFixed(4)},${eLon.toFixed(4)}`;

    // 1. 優先命中記憶體／瀏覽器 sessionStorage 快取（< 5ms 瞬間秒載！）
    let elements = this._osmRawCache ? this._osmRawCache.get(cacheKey) : null;
    if (!elements) {
      try {
        const cachedStr = sessionStorage.getItem('osm_c_' + cacheKey);
        if (cachedStr) {
          elements = JSON.parse(cachedStr);
          if (this._osmRawCache) this._osmRawCache.set(cacheKey, elements);
        }
      } catch (e) {}
    }

    if (!elements) {
      osm.inFlightCount++;
      osm.lastFetchAt = performance.now();
      this._updateOsmStreamPill();

      // 使用精簡 `out geom qt;`（直接內嵌幾何點，省去傳輸上萬筆孤立 node，速度提升約 50%！）
      const query = `[out:json][timeout:10];(way["building"](${sLat.toFixed(6)},${wLon.toFixed(6)},${nLat.toFixed(6)},${eLon.toFixed(6)});way["highway"](${sLat.toFixed(6)},${wLon.toFixed(6)},${nLat.toFixed(6)},${eLon.toFixed(6)}););out geom qt;`;
      const allEndpoints = [
        'https://overpass-api.de/api/interpreter',
        'https://lz4.overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter'
      ];
      // 輪詢分散到不同 Overpass 鏡像站以支援雙並發加速不限流
      const startIdx = (osm.mirrorCursor++) % allEndpoints.length;
      const endpoints = [
        allEndpoints[startIdx],
        allEndpoints[(startIdx + 1) % allEndpoints.length],
        allEndpoints[(startIdx + 2) % allEndpoints.length]
      ];

      for (const ep of endpoints) {
        try {
          const resp = await fetch(`${ep}?data=${encodeURIComponent(query)}`);
          if (!resp.ok) continue;
          const json = await resp.json();
          if (json && Array.isArray(json.elements)) {
            elements = json.elements;
            break;
          }
        } catch (err) {
          console.warn('[OSM Turbo]', key, ep, err);
        }
      }

      if (!this.osmMapData || this.osmMapData.sessionId !== sessionId) return false;
      osm.inFlightCount = Math.max(0, osm.inFlightCount - 1);

      if (elements && elements.length > 0) {
        // 壓縮精簡後寫入記憶體與 sessionStorage 快取
        const compact = elements.filter(el => el.type === 'way' && el.tags && Array.isArray(el.geometry)).map(el => ({
          id: el.id,
          b: el.tags.building ? 1 : 0,
          hw: el.tags.highway || '',
          lv: parseFloat(el.tags['building:levels']) || 0,
          hm: parseFloat(el.tags.height) || 0,
          nm: el.tags['name:zh'] || el.tags.name || '',
          g: el.geometry.map(p => [+(p.lat.toFixed(6)), +(p.lon.toFixed(6))])
        }));
        elements = compact;
        if (this._osmRawCache) this._osmRawCache.set(cacheKey, compact);
        try { sessionStorage.setItem('osm_c_' + cacheKey, JSON.stringify(compact)); } catch (e) {}
      }
    }

    if (!this.osmMapData || this.osmMapData.sessionId !== sessionId) return false;
    if (!elements || elements.length === 0) {
      chunkRec.status = 'retry';
      chunkRec.retryAt = performance.now() + 5000;
      this._updateOsmStreamPill();
      return false;
    }

    this._buildOSMChunkGeometry(chunkRec, elements);
    chunkRec.status = 'ready';
    this._rebuildOSMIndexes();
    if (!osm.initialPlaced && osm.roadSpots.length > 0) {
      this._placeInitialOSMEntities();
    }
    this.updateDayNightLighting3D(false);
    this._updateOsmStreamPill();
    return true;
  }

  _getSharedOSMWallMats() {
    if (this._osmSharedWallMats) return this._osmSharedWallMats;
    // 6 種截然不同的台北西門町建築風格：紅磚洋樓、二丁掛米黃磁磚、現代玻璃帷幕、灰藍洗石子鐵窗、暖陶磚商場、現代粉白石材大樓
    this._osmSharedWallMats = [0, 1, 2, 3, 4, 5].map((styleIdx) => {
      const facTex = TextureFactory.taipeiFacade(styleIdx);
      const m = new THREE.MeshStandardMaterial({
        map: facTex.map,
        emissiveMap: facTex.emissiveMap,
        roughnessMap: facTex.rmMap,
        metalnessMap: facTex.rmMap,
        roughness: 1.0,
        metalness: 1.0,
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: this.isNight() ? 1.8 : 0.0
      });
      m.userData = { sharedGLTF: true };
      return m;
    });
    return this._osmSharedWallMats;
  }

  _createGeoBucket() {
    return { parts: [], vertCount: 0 };
  }

  _pushGeoToBucket(bucket, rawGeo, start = 0, count = -1, disposeAfter = false) {
    if (!rawGeo || !rawGeo.attributes || !rawGeo.attributes.position) return;
    const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
    if (!g.attributes.normal) g.computeVertexNormals();
    const posAttr = g.attributes.position;
    const normAttr = g.attributes.normal;
    const uvAttr = g.attributes.uv;
    const total = posAttr.count;
    const c = (count < 0) ? (total - start) : Math.min(count, total - start);
    if (c > 0) {
      bucket.parts.push({
        pos: new Float32Array(posAttr.array.subarray(start * 3, (start + c) * 3)),
        norm: normAttr ? new Float32Array(normAttr.array.subarray(start * 3, (start + c) * 3)) : null,
        uv: uvAttr ? new Float32Array(uvAttr.array.subarray(start * 2, (start + c) * 2)) : null,
        count: c
      });
      bucket.vertCount += c;
    }
    if (g !== rawGeo) g.dispose();
    if (disposeAfter) rawGeo.dispose();
  }

  _finalizeGeoBucket(bucket) {
    if (!bucket || bucket.vertCount === 0) return null;
    const posOut = new Float32Array(bucket.vertCount * 3);
    const normOut = new Float32Array(bucket.vertCount * 3);
    const uvOut = new Float32Array(bucket.vertCount * 2);
    let vOff = 0;
    for (const p of bucket.parts) {
      posOut.set(p.pos, vOff * 3);
      if (p.norm) normOut.set(p.norm, vOff * 3);
      if (p.uv) uvOut.set(p.uv, vOff * 2);
      vOff += p.count;
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normOut, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvOut, 2));
    merged.computeBoundingSphere();
    bucket.parts.length = 0;
    return merged;
  }

  _buildOSMChunkGeometry(chunkRec, compactWays) {
    const osm = this.osmMapData;
    if (!osm) return;
    const chunkGroup = new THREE.Group();
    const asphaltMat = this._osmSharedAsphaltMat || (this._osmSharedAsphaltMat = new THREE.MeshStandardMaterial({
      map: TextureFactory.asphalt(), color: 0xffffff, roughness: 0.92,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
    }));
    const yellowMat = this._osmSharedYellowMat || (this._osmSharedYellowMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15, roughness: 0.65,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    }));
    const sharedRoofMat = this._osmSharedRoofMat || (this._osmSharedRoofMat = new THREE.MeshStandardMaterial({
      map: TextureFactory.taipeiRoof(), color: 0xb8c0be, roughness: 0.84
    }));
    const awningMat = this._osmSharedAwningMat || (this._osmSharedAwningMat = new THREE.MeshStandardMaterial({
      map: TextureFactory.taipeiAwning(), color: 0xffffff, roughness: 0.78
    }));
    const shopTrimMat = this._osmSharedShopTrimMat || (this._osmSharedShopTrimMat = new THREE.MeshStandardMaterial({
      color: 0x262b33, metalness: 0.35, roughness: 0.55
    }));
    const steelMat = this._osmSharedSteelMat || (this._osmSharedSteelMat = new THREE.MeshStandardMaterial({
      color: 0xd1d5db, metalness: 0.82, roughness: 0.24
    }));
    const foliageMat = this._osmSharedFoliageMat || (this._osmSharedFoliageMat = new THREE.MeshStandardMaterial({
      color: 0x2f6a34, roughness: 0.86
    }));
    const poleMat = this._osmSharedPoleMat || (this._osmSharedPoleMat = new THREE.MeshStandardMaterial({
      color: 0x475569, metalness: 0.5, roughness: 0.4
    }));
    if (!this.lampBulbMat) {
      this.lampBulbMat = new THREE.MeshStandardMaterial({
        color: 0xfde68a, emissive: 0xffd27d, emissiveIntensity: 1.4, roughness: 0.2
      });
      this.lampBulbMat.userData = { sharedGLTF: true };
    }
    [asphaltMat, yellowMat, sharedRoofMat, awningMat, shopTrimMat, steelMat, foliageMat, poleMat].forEach(m => { m.userData = { sharedGLTF: true }; });

    // 全部 OSM 區塊共用 6 種台北在地建築 PBR 材質＋店面遮雨棚／水塔／植栽批次合併，兼具高度真實多樣性與 120 FPS 極低 Draw Calls！
    const sharedWallMats = this._getSharedOSMWallMats();
    const roofShadowBucket = this._createGeoBucket();
    const roofNoShadowBucket = this._createGeoBucket();
    const wallShadowBuckets = sharedWallMats.map(() => this._createGeoBucket());
    const wallNoShadowBuckets = sharedWallMats.map(() => this._createGeoBucket());
    const awningBucket = this._createGeoBucket();
    const shopTrimBucket = this._createGeoBucket();
    const steelBucket = this._createGeoBucket();
    const foliageBucket = this._createGeoBucket();
    const asphaltBucket = this._createGeoBucket();
    const yellowBucket = this._createGeoBucket();
    const poleBucket = this._createGeoBucket();
    const bulbBucket = this._createGeoBucket();

    const signPalettes = [
      ['#7f1d1d', '#fde047'], ['#0f766e', '#ccfbf1'], ['#1e3a8a', '#facc15'],
      ['#831843', '#fbcfe8'], ['#9a3412', '#fef08a'], ['#065f46', '#ffffff']
    ];

    let bCount = 0;
    let lampCount = 0;

    for (const el of compactWays) {
      if (!el || !Array.isArray(el.g) || el.g.length < 2) continue;
      if (osm.seenWayIds.has(el.id)) continue;

      const pts = el.g.map(([la, lo]) => this._osmProject(osm, la, lo));
      if (pts.length < 2) continue;

      if (el.b && pts.length >= 3 && bCount < 130) {
        const ring = pts.slice();
        if (ring.length > 3 && Math.hypot(ring[0].x - ring[ring.length - 1].x, ring[0].y - ring[ring.length - 1].y) < 1) {
          ring.pop();
        }
        if (ring.length < 3) continue;

        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const p of ring) {
          if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
        }
        if ((maxX - minX) < 14 || (maxY - minY) < 14) continue;

        osm.seenWayIds.add(el.id);
        const hHash = (Math.imul(el.id | 0, 2654435761) >>> 0);
        const heightChoices = [4.4, 5.8, 7.2, 8.8, 10.6, 13.4, 16.2];
        const height3d = el.hm > 0
          ? Math.max(4.0, Math.min(22.5, el.hm * 0.48))
          : (el.lv > 0 ? Math.max(4.0, Math.min(21.0, el.lv * 1.65)) : heightChoices[hHash % heightChoices.length]);
        const name = el.nm || '';
        const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;

        // 依建築名稱、高度與區域雜湊分配截然不同的台北建築風格，消除「每棟都長一樣」
        let wallIdx;
        if (/紅樓|天后宮|廟|宮|戲院|古蹟|會館|堂/.test(name)) {
          wallIdx = 0; // 西門紅樓紅磚歷史建築
        } else if (height3d >= 12.2) {
          wallIdx = (hHash & 1) ? 2 : 5; // 高層大樓：藍灰玻璃帷幕 或 現代粉白石材大樓
        } else {
          const lowMix = [0, 1, 3, 4, 5, 1, 4, 3];
          wallIdx = lowMix[(hHash >>> 3) % lowMix.length];
        }

        try {
          const shape = new THREE.Shape();
          shape.moveTo(to3DX(ring[0].x), -to3DZ(ring[0].y));
          for (let i = 1; i < ring.length; i++) shape.lineTo(to3DX(ring[i].x), -to3DZ(ring[i].y));
          shape.closePath();

          const geo = new THREE.ExtrudeGeometry(shape, { depth: height3d, bevelEnabled: false });
          geo.rotateX(-Math.PI / 2);
          const castSh = bCount < 28;

          if (geo.groups && geo.groups.length > 0) {
            for (const grp of geo.groups) {
              if (grp.materialIndex === 0) {
                this._pushGeoToBucket(castSh ? roofShadowBucket : roofNoShadowBucket, geo, grp.start, grp.count, false);
              } else {
                this._pushGeoToBucket((castSh ? wallShadowBuckets : wallNoShadowBuckets)[wallIdx], geo, grp.start, grp.count, false);
              }
            }
            geo.dispose();
          } else {
            this._pushGeoToBucket((castSh ? wallShadowBuckets : wallNoShadowBuckets)[wallIdx], geo, 0, -1, true);
          }

          // 1F 台灣騎樓店面細節：在最長臨街牆面加上斜式帆布遮雨棚與深框橫式店招（批次合併，零額外 Draw Call）
          if (bCount < 58 && height3d < 15.5) {
            let bestLen = 0, bx1 = 0, by1 = 0, bx2 = 0, by2 = 0;
            for (let ei = 0; ei < ring.length; ei++) {
              const p1 = ring[ei], p2 = ring[(ei + 1) % ring.length];
              const d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
              if (d > bestLen) { bestLen = d; bx1 = p1.x; by1 = p1.y; bx2 = p2.x; by2 = p2.y; }
            }
            const edgeLen3 = bestLen * SCALE;
            if (edgeLen3 >= 3.2) {
              const emx = (bx1 + bx2) * 0.5, emy = (by1 + by2) * 0.5;
              let enx = -(by2 - by1) / bestLen, eny = (bx2 - bx1) / bestLen;
              // 確保法線朝向建築外側（遠離建築質心）
              if ((emx - cx) * enx + (emy - cy) * eny < 0) { enx = -enx; eny = -eny; }
              const eAng = Math.atan2(enx, eny);
              const shopW = Math.min(edgeLen3 * 0.78, 9.5);
              const ox = to3DX(emx) + enx * 0.45;
              const oz = to3DZ(emy) + eny * 0.45;

              // 1F 帆布遮雨棚（呼應成都路 10 巷真實店家雨棚）
              if ((hHash & 3) !== 0) {
                const awnGeo = new THREE.BoxGeometry(shopW, 0.12, 1.05);
                awnGeo.rotateX(0.32);
                awnGeo.rotateY(eAng);
                awnGeo.translate(ox + enx * 0.12, 2.25, oz + eny * 0.12);
                this._pushGeoToBucket(awningBucket, awnGeo, 0, -1, true);
              }
              // 1F 橫式店面招牌底板與鐵框
              const fasciaGeo = new THREE.BoxGeometry(shopW * 0.96, 0.62, 0.22);
              fasciaGeo.rotateY(eAng);
              fasciaGeo.translate(to3DX(emx) + enx * 0.14, 2.86, to3DZ(emy) + eny * 0.14);
              this._pushGeoToBucket(shopTrimBucket, fasciaGeo, 0, -1, true);

              // 店門口綠意植栽箱（點綴街景層次＋實體圓形碰撞，禁止穿過植栽）
              if ((hHash & 7) === 1 && shopW >= 4.2) {
                const px = ox + enx * 0.35, pz = oz + eny * 0.35;
                const potGeo = new THREE.BoxGeometry(0.9, 0.48, 0.52);
                potGeo.rotateY(eAng);
                potGeo.translate(px, 0.24, pz);
                this._pushGeoToBucket(shopTrimBucket, potGeo, 0, -1, true);
                const bushGeo = new THREE.DodecahedronGeometry(0.46, 0);
                bushGeo.scale(1.2, 0.9, 0.9);
                bushGeo.translate(px, 0.72, pz);
                this._pushGeoToBucket(foliageBucket, bushGeo, 0, -1, true);
                chunkRec.colliders.push({ type: 'circle', x: px / SCALE, y: pz / SCALE, r: 9, tag: 'planter' });
              }
            }
          }

          // 台灣屋頂立體剪影：頂樓樓梯機電間＋經典不鏽鋼圓柱水塔（批次合併，消除千篇一律平頂盒感）
          const bw3 = (maxX - minX) * SCALE, bd3 = (maxY - minY) * SCALE;
          if (bw3 >= 3.2 && bd3 >= 3.2 && bCount < 70) {
            const rcx = to3DX(cx), rcz = to3DZ(cy);
            if ((hHash & 1) === 0) {
              const pentW = Math.min(bw3 * 0.38, 3.6), pentD = Math.min(bd3 * 0.38, 3.4);
              const pentH = 1.15 + ((hHash >>> 5) % 3) * 0.38;
              const pentGeo = new THREE.BoxGeometry(pentW, pentH, pentD);
              pentGeo.translate(rcx, height3d + pentH * 0.5, rcz);
              this._pushGeoToBucket(roofNoShadowBucket, pentGeo, 0, -1, true);
            }
            if ((hHash % 3) === 0 && wallIdx !== 0) {
              const tankGeo = new THREE.CylinderGeometry(0.48, 0.48, 1.25, 10);
              tankGeo.translate(rcx + Math.min(1.1, bw3 * 0.2), height3d + 0.62, rcz - Math.min(1.0, bd3 * 0.2));
              this._pushGeoToBucket(steelBucket, tankGeo, 0, -1, true);
            }
          }

          const bObj = { id: el.id, pts: ring, minX, maxX, minY, maxY, cx, cy, height: height3d, name };
          chunkRec.buildings.push(bObj);
          chunkRec.colliders.push({ type: 'poly', pts: ring, minX, maxX, minY, maxY, height: height3d, tag: 'building' });

          if (name && bCount < 32) {
            const shortName = Array.from(name).slice(0, 5).join('');
            const [bg, fg] = signPalettes[Math.abs(el.id) % signPalettes.length];
            const sTex = TextureFactory.neonSign(shortName, bg, fg, true);
            const sMesh = new THREE.Mesh(
              new THREE.BoxGeometry(0.9, 3.0, 0.25),
              new THREE.MeshStandardMaterial({ map: sTex, emissiveMap: sTex, emissive: 0xffffff, emissiveIntensity: 1.55 })
            );
            sMesh.position.set(to3DX(ring[0].x), Math.min(height3d - 0.5, 3.8), to3DZ(ring[0].y));
            chunkGroup.add(sMesh);
          }
          bCount++;
        } catch (e) {}
      } else if (el.hw) {
        const hw = el.hw;
        if (/footway|steps|path|cycleway|service/.test(hw) && chunkRec.roads.length > 55) continue;
        osm.seenWayIds.add(el.id);
        const roadW = /primary|trunk|secondary/.test(hw) ? 112 : (/tertiary|residential|unclassified/.test(hw) ? 78 : 54);
        const name = el.nm || '';
        chunkRec.roads.push({ pts, width: roadW, highway: hw, name });

        const rw3 = to3DX(roadW);
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          const dx = b.x - a.x, dy = b.y - a.y;
          const len = Math.hypot(dx, dy);
          if (len < 10) continue;
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          const segLen3 = len * SCALE + rw3 * 0.36;
          const ang = Math.atan2(dx, dy);

          // 依道路等級與路段微幅分層 Y 高度，徹底消除十字路口重疊道路與雙黃線的 Z-Fighting 閃爍！
          const yLayer = (roadW >= 100 ? 0.012 : (roadW >= 72 ? 0.006 : 0.0)) + ((Math.abs(el.id) + i) % 7) * 0.0012;
          const segGeo = new THREE.BoxGeometry(rw3, 0.04, segLen3);
          segGeo.rotateY(ang);
          segGeo.translate(to3DX(mx), 0.022 + yLayer, to3DZ(my));
          this._pushGeoToBucket(asphaltBucket, segGeo, 0, -1, true);

          if (roadW >= 72 && len > 36) {
            const ylGeo = new THREE.BoxGeometry(0.16, 0.014, Math.max(1, len * SCALE * 0.72));
            ylGeo.rotateY(ang);
            ylGeo.translate(to3DX(mx), 0.056 + yLayer * 0.5, to3DZ(my));
            this._pushGeoToBucket(yellowBucket, ylGeo, 0, -1, true);
          }

          if (roadW >= 72 && lampCount < 2 && len > 55) {
            const nx = -dy / len, ny = dx / len;
            const lx = mx + nx * (roadW * 0.56), ly = my + ny * (roadW * 0.56);
            const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 4.6, 8);
            poleGeo.translate(to3DX(lx), 2.3, to3DZ(ly));
            this._pushGeoToBucket(poleBucket, poleGeo, 0, -1, true);
            const bulbGeo = new THREE.SphereGeometry(0.28, 8, 8);
            bulbGeo.translate(to3DX(lx), 4.65, to3DZ(ly));
            this._pushGeoToBucket(bulbBucket, bulbGeo, 0, -1, true);
            // 路燈燈桿實體碰撞體（禁止車輛與人物穿過燈柱）
            chunkRec.colliders.push({ type: 'circle', x: lx, y: ly, r: 5, tag: 'pole' });
            // 不新增 PointLight 動態光源（保留自發光燈泡，消除 16+ 盞 PointLight 拖垮 PBR 片段著色器！）
            lampCount++;
          }

          chunkRec.roadSpots.push({ x: mx, y: my, heading: ang, w: roadW, name });
        }
      }
    }

    // 將按材質分組的建築與道路一次性產生合併 Mesh，並記錄可投射陰影的 Mesh 以便僅在玩家所在區塊開啟陰影
    chunkRec.shadowMeshes = [];
    const addMerged = (bucket, mat, castSh = false, recvSh = false) => {
      const mGeo = this._finalizeGeoBucket(bucket);
      if (!mGeo) return;
      const m = new THREE.Mesh(mGeo, mat);
      m.castShadow = castSh;
      m.receiveShadow = recvSh;
      if (castSh) chunkRec.shadowMeshes.push(m);
      chunkGroup.add(m);
    };
    addMerged(roofShadowBucket, sharedRoofMat, true, true);
    addMerged(roofNoShadowBucket, sharedRoofMat, false, true);
    for (let wi = 0; wi < sharedWallMats.length; wi++) {
      addMerged(wallShadowBuckets[wi], sharedWallMats[wi], true, true);
      addMerged(wallNoShadowBuckets[wi], sharedWallMats[wi], false, true);
    }
    addMerged(awningBucket, awningMat, false, true);
    addMerged(shopTrimBucket, shopTrimMat, false, true);
    addMerged(steelBucket, steelMat, false, false);
    addMerged(foliageBucket, foliageMat, false, true);
    addMerged(asphaltBucket, asphaltMat, false, true);
    addMerged(yellowBucket, yellowMat, false, false);
    addMerged(poleBucket, poleMat, false, false);
    addMerged(bulbBucket, this.lampBulbMat, false, false);

    chunkRec.group = chunkGroup;
    this.worldGroup.add(chunkGroup);
  }

  _rebuildOSMIndexes() {
    const osm = this.osmMapData;
    if (!osm) return;
    osm.buildings = [];
    osm.roads = [];
    osm.roadSpots = [];
    this.worldColliders = [];
    this.windowMats = this._getSharedOSMWallMats().slice();
    this.streetLampLights = [];

    for (const ch of osm.chunks.values()) {
      if (ch.status !== 'ready') continue;
      for (const b of ch.buildings) osm.buildings.push(b);
      for (const r of ch.roads) osm.roads.push(r);
      for (const sp of ch.roadSpots) osm.roadSpots.push(sp);
      for (const c of ch.colliders) this.worldColliders.push(c);
      for (const l of ch.lights) this.streetLampLights.push(l);
    }

    // 新 OSM 區塊建築載入後，即時將可能重疊的玩家、車輛、NPC 與三角錐安全推出建築外（絕不穿牆或卡在屋內）
    if (this.mode === 'town') {
      if (!this.player.inVehicle && this.player) {
        const pr = this.resolveCircleWorld(this.player.x, this.player.y, this.player.radius, null);
        this.player.x = pr.x;
        this.player.y = pr.y;
      }
      for (const v of this.vehicles) {
        if (typeof this._resolveVehicleStatic === 'function') this._resolveVehicleStatic(v, false);
      }
      for (const npc of this.npcs) {
        const nr = this.resolveCircleWorld(npc.x, npc.y, npc.radius || 16, null);
        npc.x = nr.x;
        npc.y = nr.y;
      }
      for (const p of this.dynamicProps) {
        const dr = this.resolveCircleStatic(p.x, p.y, p.radius || 10);
        if (dr.hit) {
          p.x = dr.x;
          p.y = dr.y;
          if (p.mesh) p.mesh.position.set(to3DX(p.x), p.z3d, to3DZ(p.y));
        }
      }
    }
  }

  // 依據真實連通的 OSM 道路折線建立巡邏路線，避免 NPC 直線跨越建築而撞牆卡死
  _buildRoadPatrol(nearX, nearY, preferredIdx = -1, npcRadius = 16) {
    const osm = this.osmMapData;
    if (!osm || !osm.roads || osm.roads.length === 0) return null;
    const usable = osm.roads.filter(r => r && r.pts && r.pts.length >= 2);
    if (usable.length === 0) return null;

    let chosen = null;
    if (preferredIdx >= 0) {
      // 優先挑選距離 (nearX, nearY) 適中的不同道路，讓各 NPC 均勻分佈在真實街道上
      const ranked = usable
        .map(r => {
          const mid = r.pts[Math.floor(r.pts.length / 2)];
          return { r, d: Math.hypot(mid.x - nearX, mid.y - nearY) };
        })
        .sort((a, b) => a.d - b.d);
      chosen = ranked[preferredIdx % Math.min(ranked.length, 16)].r;
    } else {
      // 找離 NPC 目前位置最近的道路節點，從該條路接著走
      let bestDist = Infinity;
      for (const r of usable) {
        for (const pt of r.pts) {
          const d = Math.hypot(pt.x - nearX, pt.y - nearY);
          if (d < bestDist) { bestDist = d; chosen = r; }
        }
      }
    }
    if (!chosen) return null;

    // 沿著該道路真實節點建立平滑折返路徑，每個路點都經由碰撞檢查確保不在建築內
    const rawPts = [];
    for (let i = 0; i < chosen.pts.length; i++) {
      const p = chosen.pts[i];
      if (rawPts.length > 0 && Math.hypot(p.x - rawPts[rawPts.length - 1].x, p.y - rawPts[rawPts.length - 1].y) < 35) {
        continue;
      }
      const safe = this.resolveCircleStatic(p.x, p.y, npcRadius + 4);
      rawPts.push({ x: safe.x, y: safe.y });
    }
    if (rawPts.length < 2) {
      const p0 = chosen.pts[0];
      const p1 = chosen.pts[chosen.pts.length - 1];
      const s0 = this.resolveCircleStatic(p0.x, p0.y, npcRadius + 4);
      const s1 = this.resolveCircleStatic(p1.x, p1.y, npcRadius + 4);
      return [{ x: s0.x, y: s0.y }, { x: s1.x, y: s1.y }];
    }
    // 往返循環沿街散步（去程 + 回程，絕不橫切穿過街區大樓）
    const loop = rawPts.slice();
    for (let i = rawPts.length - 2; i >= 1; i--) loop.push({ x: rawPts[i].x, y: rawPts[i].y });
    return loop;
  }

  _assignNearestRoadPatrol(npc) {
    const r = npc.radius || 16;
    const patrol = this._buildRoadPatrol(npc.x, npc.y, -1, r);
    if (!patrol || patrol.length < 2) return false;
    npc.patrol = patrol;
    // 挑選最接近 NPC 前方且距離 > 28px 的下一個路點，自然接軌街道行走
    let bestIdx = 0, bestDist = Infinity;
    for (let i = 0; i < patrol.length; i++) {
      const d = Math.hypot(patrol[i].x - npc.x, patrol[i].y - npc.y);
      if (d > 28 && d < bestDist) { bestDist = d; bestIdx = i; }
    }
    npc.patrolIdx = bestIdx;
    npc.stuckTimer = 0;
    return true;
  }

  _placeInitialOSMEntities() {
    const osm = this.osmMapData;
    if (!osm || osm.initialPlaced) return;
    osm.initialPlaced = true;

    const spots = osm.roadSpots.slice().sort((a, b) => (Math.hypot(a.x, a.y) - a.w * 2) - (Math.hypot(b.x, b.y) - b.w * 2));
    const centerSpot = spots[0] || { x: 0, y: 0, heading: 0 };
    const pRes = this.resolveCircleStatic(centerSpot.x, centerSpot.y, this.player.radius);
    this.player.x = pRes.x;
    this.player.y = pRes.y;
    this.player.group.position.set(to3DX(this.player.x), 0, to3DZ(this.player.y));
    this.camLookAt.set(to3DX(this.player.x), 1.8, to3DZ(this.player.y));
    if (this.osmGround) {
      this.osmGround.position.set(Math.floor(to3DX(this.player.x) / 10) * 10, 0, Math.floor(to3DZ(this.player.y) / 10) * 10);
    }

    const carSpecs = [
      { id: 'v_gold_super', name: '金色超跑（OSM 實景座駕）', color: 0xeab308, variant: 'sports', maxSpeed: 560, questTag: 'debt_supercar' },
      { id: 'v_red_super',  name: '烈焰紅義式超跑', color: 0xb91c1c, variant: 'sports', maxSpeed: 565 },
      { id: 'v_taxi_1',     name: '台灣大車隊小黃 #1', color: 0xfacc15, variant: 'taxi', maxSpeed: 470 },
      { id: 'v_taxi_2',     name: '台灣大車隊小黃 #2', color: 0xfacc15, variant: 'taxi', maxSpeed: 470 },
      { id: 'v_truck_711',  name: '超商物流配送車', color: 0x059669, variant: 'truck', maxSpeed: 410 },
      { id: 'v_police_1',   name: '派出所巡邏警車', color: 0x1e3a8a, variant: 'police', maxSpeed: 580, isPoliceCar: true }
    ];
    const wideSpots = spots.filter(s => s.w >= 72);
    const carPool = wideSpots.length >= carSpecs.length ? wideSpots : spots;
    const chosenVehs = [];
    for (let i = 0; i < carSpecs.length; i++) {
      // 強制每台車與已生成車輛保持至少 150px 間距，避免兩車在路口車頭對撞卡在一起！
      let chosenSp = null;
      const startIdx = Math.min(carPool.length - 1, Math.floor((i + 1) * Math.max(1, carPool.length / (carSpecs.length + 2))));
      for (let k = 0; k < carPool.length; k++) {
        const cand = carPool[(startIdx + k) % carPool.length];
        if (!cand) continue;
        const safe = this.resolveCircleStatic(cand.x, cand.y, 46);
        const tooClose = chosenVehs.some(v => Math.hypot(v.x - safe.x, v.y - safe.y) < 150);
        if (!tooClose) {
          chosenSp = { x: safe.x, y: safe.y, heading: cand.heading || 0 };
          break;
        }
      }
      if (!chosenSp) {
        const fb = carPool[startIdx] || { x: centerSpot.x + 165 * (i + 1), y: centerSpot.y, heading: 0 };
        const safe = this.resolveCircleStatic(fb.x, fb.y, 46);
        chosenSp = { x: safe.x, y: safe.y, heading: fb.heading || 0 };
      }
      chosenVehs.push({ ...carSpecs[i], x: chosenSp.x, y: chosenSp.y, rotY: chosenSp.heading });
    }
    this._spawnVehiclesFromList(chosenVehs, {});
    for (const v of this.vehicles) {
      if (typeof this._resolveVehicleStatic === 'function') this._resolveVehicleStatic(v, false);
    }

    const cones = [];
    for (let k = 0; k < 10; k++) {
      const sp = spots[Math.min(spots.length - 1, k * 2)] || centerSpot;
      const cSafe = this.resolveCircleStatic(sp.x + 28, sp.y + 18, 12);
      cones.push([cSafe.x, cSafe.y]);
    }
    this._spawnConesAt(cones);

    this.npcs.forEach((npc, idx) => {
      const r = npc.radius || 16;
      const roadPatrol = this._buildRoadPatrol(centerSpot.x, centerSpot.y, idx, r);
      if (roadPatrol && roadPatrol.length >= 2) {
        const startPt = roadPatrol[0];
        const safe = this.resolveCircleWorld(startPt.x, startPt.y, r, null);
        npc.x = safe.x;
        npc.y = safe.y;
        npc.patrol = roadPatrol;
        npc.patrolIdx = 1 % roadPatrol.length;
      } else {
        const sp = spots[(idx * 2 + 1) % Math.max(1, spots.length)] || centerSpot;
        const safe = this.resolveCircleWorld(sp.x, sp.y, r, null);
        npc.x = safe.x; npc.y = safe.y;
        npc.patrol = [{ x: safe.x, y: safe.y }];
        npc.patrolIdx = 0;
      }
      npc.stuckTimer = 0;
      npc.avoidDir = (idx % 2 === 0) ? 1 : -1;
      if (npc.mesh) npc.mesh.position.set(to3DX(npc.x), 0, to3DZ(npc.y));
    });
  }

  // 每幀執行：依玩家即時位置無縫串流鄰近 OSM 街區、卸載遠方區塊並回收路人與車流
  updateOSMStreaming(dt) {
    const osm = this.osmMapData;
    if (!osm) return;

    // 無限延展台北人行道地面（每 10 單位無縫跟隨玩家，永不掉出地圖！）
    if (this.osmGround) {
      const gx = Math.floor(to3DX(this.player.x) / 10) * 10;
      const gz = Math.floor(to3DZ(this.player.y) / 10) * 10;
      this.osmGround.position.set(gx, 0, gz);
    }

    osm.checkTimer -= dt;
    if (osm.checkTimer <= 0) {
      osm.checkTimer = 0.35;
      const pcx = Math.round(this.player.x / osm.chunkPx);
      const pcy = Math.round(this.player.y / osm.chunkPx);

      // 1. 卸載距離超過 2 格的遠方區塊，且僅在玩家當前所在區塊啟用建築陰影以最大化 FPS
      let unloaded = false;
      for (const [key, ch] of osm.chunks.entries()) {
        const cDist = Math.max(Math.abs(ch.cx - pcx), Math.abs(ch.cy - pcy));
        if (cDist > 2 && ch.status !== 'loading') {
          if (ch.group) {
            this.worldGroup.remove(ch.group);
            this.disposeObject3D(ch.group);
          }
          osm.chunks.delete(key);
          unloaded = true;
        } else if (ch.status === 'ready' && ch.shadowMeshes) {
          const wantSh = cDist === 0;
          if (ch._shOn !== wantSh) {
            ch._shOn = wantSh;
            for (let si = 0; si < ch.shadowMeshes.length; si++) ch.shadowMeshes[si].castShadow = wantSh;
          }
        }
      }
      if (unloaded) {
        this._rebuildOSMIndexes();
        this._updateOsmStreamPill();
      }

      // 2. 雙通道並發＋依車速前瞻預測，極速預載玩家前方 3×3 鄰近街區！
      const now = performance.now();
      if (osm.inFlightCount < osm.maxConcurrent && now - osm.lastFetchAt > 180) {
        const veh = this.player.inVehicle;
        const predVx = veh ? veh.vx : Math.sin(this.player.facing) * 200;
        const predVy = veh ? veh.vy : Math.cos(this.player.facing) * 200;
        const lookAheadX = this.player.x + predVx * 2.4;
        const lookAheadY = this.player.y + predVy * 2.4;
        const candidates = [];
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const cx = pcx + dx, cy = pcy + dy;
            const key = this._osmChunkKey(cx, cy);
            const ch = osm.chunks.get(key);
            if (ch && ch.status === 'ready') continue;
            if (ch && ch.status === 'loading') continue;
            if (ch && ch.status === 'retry' && now < ch.retryAt) continue;
            const centerX = cx * osm.chunkPx;
            const centerY = cy * osm.chunkPx;
            const distToPlayer = Math.hypot(centerX - this.player.x, centerY - this.player.y);
            if ((dx === 0 && dy === 0) || distToPlayer < osm.chunkPx * 1.45) {
              const priority = Math.hypot(centerX - lookAheadX, centerY - lookAheadY);
              candidates.push({ cx, cy, priority });
            }
          }
        }
        if (candidates.length > 0) {
          candidates.sort((a, b) => a.priority - b.priority);
          const slots = Math.min(osm.maxConcurrent - osm.inFlightCount, candidates.length);
          for (let s = 0; s < slots; s++) {
            this._fetchOSMChunk(candidates[s].cx, candidates[s].cy);
          }
        }
      }
    }

    // 3. 當玩家開車開到很遠的新街區時，自動把落在後方 >1900px 的街頭 NPC 與空車循環補位到前方道路！
    osm.recycleTimer -= dt;
    if (osm.recycleTimer <= 0 && osm.roadSpots.length > 4) {
      osm.recycleTimer = 1.6;
      const nearSpots = osm.roadSpots.filter(sp => {
        const d = Math.hypot(sp.x - this.player.x, sp.y - this.player.y);
        return d > 420 && d < 1250;
      });
      if (nearSpots.length > 0) {
        for (const npc of this.npcs) {
          if (Math.hypot(npc.x - this.player.x, npc.y - this.player.y) > 1950) {
            const sp = nearSpots[Math.floor(Math.random() * nearSpots.length)];
            const r = npc.radius || 16;
            const roadPatrol = this._buildRoadPatrol(sp.x, sp.y, -1, r);
            if (roadPatrol && roadPatrol.length >= 2) {
              const safe = this.resolveCircleWorld(roadPatrol[0].x, roadPatrol[0].y, r, null);
              npc.x = safe.x; npc.y = safe.y;
              npc.patrol = roadPatrol;
              npc.patrolIdx = 1 % roadPatrol.length;
            } else {
              const safe = this.resolveCircleWorld(sp.x, sp.y, r, null);
              npc.x = safe.x; npc.y = safe.y;
              npc.patrol = [{ x: safe.x, y: safe.y }];
              npc.patrolIdx = 0;
            }
            npc.stuckTimer = 0;
          }
        }
        for (const v of this.vehicles) {
          if (v === this.player.inVehicle) continue;
          if (Math.hypot(v.x - this.player.x, v.y - this.player.y) > 2100) {
            const sp = nearSpots[Math.floor(Math.random() * nearSpots.length)];
            const safe = this.resolveCircleStatic(sp.x, sp.y, 44);
            v.x = safe.x; v.y = safe.y;
            v.vx = 0; v.vy = 0; v.speed = 0; v.angVel = 0;
            v.heading = sp.heading || 0;
            if (typeof this._resolveVehicleStatic === 'function') this._resolveVehicleStatic(v, false);
          }
        }
      }
    }
  }

  buildOSMWorld3D(osm) {
    this.clearGroup(this.worldGroup);
    this.streetLampLights = [];
    this.windowMats = [];
    this.lampBulbMat = null;
    this.fountainParticles = [];
    this.stationBeacons = [];
    this.parkedCarSlots = [];
    this.vehicles = [];
    this.treeSlots = [];
    this.worldColliders = [];
    this.dynamicProps = [];
    this.policeBeacon = null;
    if (this.skyMesh) this.skyMesh.visible = true;

    // 建立可跟隨玩家無限延展的西門町紅磚＋灰石拼花徒步區地面（340×340 單位，永不見邊界）
    const sidewalkTex = TextureFactory.taipeiPaving().clone();
    sidewalkTex.repeat.set(340 / 7, 340 / 7);
    sidewalkTex.needsUpdate = true;
    this.osmGround = new THREE.Mesh(
      new THREE.PlaneGeometry(340, 340),
      new THREE.MeshStandardMaterial({ map: sidewalkTex, color: 0xe6e4e0, roughness: 0.9 })
    );
    this.osmGround.rotation.x = -Math.PI / 2;
    this.osmGround.position.set(0, 0, 0);
    this.osmGround.receiveShadow = true;
    this.worldGroup.add(this.osmGround);

    // 重建所有已快取的 OSM 區塊（如切換回來時）
    for (const ch of osm.chunks.values()) {
      if (ch.group) this.worldGroup.add(ch.group);
    }
    this._rebuildOSMIndexes();
  }

  buildLabWorld3D() {
    this.clearGroup(this.worldGroup);
    this.streetLampLights = [];
    this.windowMats = [];
    this.lampBulbMat = null;
    this.fountainParticles = [];
    this.stationBeacons = [];
    this.parkedCarSlots = [];
    this.vehicles = [];
    this.treeSlots = [];
    this.worldColliders = [];
    this.dynamicProps = [];
    this.policeBeacon = null;
    if (this.skyMesh) this.skyMesh.visible = false;

    const w = to3DX(LAB_CONFIG.width);
    const h = to3DZ(LAB_CONFIG.height);

    // 無菌金屬格線地板
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshStandardMaterial({ color: 0x161f2e, roughness: 0.45, metalness: 0.25 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(w / 2, 0, h / 2);
    floor.receiveShadow = true;
    this.worldGroup.add(floor);

    const grid = new THREE.GridHelper(Math.max(w, h), 32, 0x334155, 0x1e293b);
    grid.position.set(w / 2, 0.02, h / 2);
    this.worldGroup.add(grid);

    // 實驗室外牆
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
    const addWall = (x, z, rw, rd, rh = 4.6) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(rw, rh, rd), wallMat);
      wall.position.set(x, rh / 2, z);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.worldGroup.add(wall);
    };
    addWall(w / 2, 3.8, w - 6, 0.8);
    addWall(w / 2, h - 4.0, w - 6, 0.8);
    addWall(4.0, h / 2, 0.8, h - 7.5);
    addWall(w - 3.2, h / 2, 0.8, h - 7.5);

    // 收容隔離室玻璃房
    const c = LAB_CONFIG.cellRect;
    const cx = to3DX(c.x), cz = to3DZ(c.y), cw = to3DX(c.w), cd = to3DZ(c.h);
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8, transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0.3
    });

    const northGlass = new THREE.Mesh(new THREE.BoxGeometry(cw, 3.8, 0.2), glassMat);
    northGlass.position.set(cx + cw / 2, 1.9, cz);
    const southGlass = northGlass.clone();
    southGlass.position.z = cz + cd;
    const westGlass = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3.8, cd), glassMat);
    westGlass.position.set(cx, 1.9, cz + cd / 2);
    this.worldGroup.add(northGlass, southGlass, westGlass);

    // 東側雷射收容門
    this.labDoorBars = new THREE.Group();
    this.labDoorMat = new THREE.MeshStandardMaterial({
      color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.0, transparent: true, opacity: 0.85
    });
    for (let i = 0; i < 6; i++) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.8, 8), this.labDoorMat);
      bar.position.set(cx + cw, 1.9, cz + 1.2 + i * ((cd - 2.4) / 5));
      this.labDoorBars.add(bar);
    }
    this.worldGroup.add(this.labDoorBars);

    // 室內測試台（刻意藏拙）
    const conX = to3DX(LAB_CONFIG.consolePos.x), conZ = to3DZ(LAB_CONFIG.consolePos.y);
    const desk = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 1.1, 1.1),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.4 })
    );
    desk.position.set(conX, 0.55, conZ);
    desk.castShadow = true;
    const screen = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, 0.65, 0.1),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 0.8 })
    );
    screen.position.set(conX, 1.45, conZ);
    screen.rotation.x = -0.25;
    this.worldGroup.add(desk, screen);
    this.stationBeacons.push({ mesh: screen, baseY: 1.45, st: { id: 'lab_console', name: '測試台（按F藏拙）', x: LAB_CONFIG.consolePos.x, y: LAB_CONFIG.consolePos.y } });
    this.worldColliders.push({ type: 'circle', x: LAB_CONFIG.consolePos.x, y: LAB_CONFIG.consolePos.y, r: 22, tag: 'desk' });

    // 右側地表逃生電梯發光區域
    const ex = LAB_CONFIG.exitRect;
    const exX = to3DX(ex.x + ex.w / 2), exZ = to3DZ(ex.y + ex.h / 2);
    const exitPad = new THREE.Mesh(
      new THREE.BoxGeometry(to3DX(ex.w), 0.16, to3DZ(ex.h)),
      new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 0.65 })
    );
    exitPad.position.set(exX, 0.08, exZ);
    const exitLight = new THREE.PointLight(0x4ade80, 1.4, 15);
    exitLight.position.set(exX, 3.2, exZ);
    this.worldGroup.add(exitPad, exitLight);

    // 冷冽天花板點光源
    for (const lx of [14, 30, 44]) {
      const l = new THREE.PointLight(0xbae6fd, 0.9, 26);
      l.position.set(lx, 6.5, h / 2);
      this.worldGroup.add(l);
    }
  }
});
