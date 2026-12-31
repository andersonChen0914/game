// ==================== OSM 即時街景串流與世界建構模組 ====================
attachEngineMethods(class OsmEngineMixin {
  // ---------- 高速無限串流 OpenStreetMap Overpass API 引擎（out geom + 雙通道並發 + 快取 + 共用材質） ----------
  async loadOSMArea(lat, lon, label = '台灣實景街區') {
    const statusBox = document.getElementById('osmStatusBox');
    if (statusBox) {
      statusBox.innerHTML = `<span class="text-sky-300 font-bold"><i class="fa-solid fa-spinner fa-spin mr-1"></i>正在高速下載【${label}】真實路網與建築（無空氣牆）...</span>`;
    }
    this.showToast(`🗺️ 正在高速串流 OpenStreetMap 實景：${label}...`, 'teal');

    // 先確保玩家安全卸離舊車並清理前一個城市的戰鬥殘留、屍體、追緝、舊任務與舊 AI 反制徽章！
    this.detachPlayerFromVehicle();
    const isCitySwitch = !!(this.osmMapData && this.osmMapData.label !== label);
    if (isCitySwitch) {
      this.wantedStars = 0;
      this.wantedHeat = 0;
      this.wantedCooldownTimer = 0;
      this.bustProgress = 0;
      this.alert = 0;
      this.countermeasures.clear();
      if (typeof this.renderAIBadges === 'function') this.renderAIBadges();
      if (this.bullets) {
        for (const b of this.bullets) { if (b.mesh) this.fxGroup.remove(b.mesh); }
        this.bullets = [];
      }
      if (this.activeQuest) {
        this.activeQuest = null;
        if (this.questBeacon) this.questBeacon.visible = false;
      }
      if (this.taiwanNav) this.taiwanNav = null;
      if (this.player) this.player.hp = this.player.maxHp || 100;
    }

    // 切換到不同台灣城市／地區時，徹底清空舊 NPC 3D 模型並「重新生成當地專屬不重複的在地 NPC 陣容」！
    if (typeof generateRegionalNPCs === 'function' && (isCitySwitch || !this.npcs || this.npcs.length === 0)) {
      this.clearGroup(this.entityGroup);
      this.npcs = generateRegionalNPCs(lat, lon, label);
      for (const n of this.npcs) this.attachNpcMesh(n);
      if (this._labelNodes) {
        for (const [k, el] of this._labelNodes.entries()) {
          if (k.startsWith('npc_') || k.startsWith('bub_')) {
            el.remove();
            this._labelNodes.delete(k);
          }
        }
      }
    }

    const pxPerM = 14.0;          // 1 公尺 = 14 邏輯 px = 0.70 3D 單位
    const chunkM = 360;           // 360m × 360m 建築與地貌細節區塊（減少 60% 請求量避免限流）
    const chunkPx = chunkM * pxPerM;
    const macroM = 1080;          // 1.08km × 1.08km 連續公路・橋樑・河川骨幹（剛好 = 3 × 360m，預載周圍 3.24km 連續路網不斷線！）
    const macroPx = macroM * pxPerM;
    const mPerLat = 111320;
    const mPerLon = 111320 * Math.cos((lat * Math.PI) / 180);

    if (!this._osmRawCache) this._osmRawCache = new Map();
    const sessionId = (this._osmSessionSeq = (this._osmSessionSeq || 0) + 1);
    this.osmMapData = {
      sessionId,
      label,
      lat0: lat,
      lon0: lon,
      baseElevM: undefined,
      pxPerM,
      chunkM,
      chunkPx,
      macroM,
      macroPx,
      mPerLat,
      mPerLon,
      chunks: new Map(),
      macroChunks: new Map(),
      activeBuildingIds: new Set(),
      buildings: [],
      roads: [],
      roadSpots: [],
      bridges: [],
      bridgeRails: [],
      waters: [],
      inFlightCount: 0,
      maxConcurrent: 2,
      mirrorCursor: 0,
      lastFetchAt: 0,
      checkTimer: 0,
      recycleTimer: 0,
      initialPlaced: false
    };

    // 同步預載周圍 3×3 免費開源 AWS Terrarium DEM 圖磚（54km × 54km 真實海拔一次備妥，跨縣市無縫不中斷！）
    TaiwanElevation.onTileReady = () => {
      if (this.osmMapData && this.osmMapData.baseElevM === undefined) {
        const bm = TaiwanElevation.sampleMeters(this.osmMapData.lat0, this.osmMapData.lon0);
        if (bm !== null) this.osmMapData.baseElevM = bm;
      }
      this._terrainDirty = true;
    };
    const demPromise = TaiwanElevation.ensureSurroundingTiles(lat, lon).then(() => {
      if (this.osmMapData && this.osmMapData.sessionId === sessionId) {
        const bm = TaiwanElevation.sampleMeters(lat, lon);
        if (bm !== null && this.osmMapData.baseElevM === undefined) {
          this.osmMapData.baseElevM = bm;
        }
        this._terrainDirty = true;
      }
    });

    this.mode = 'town';
    this.buildTownWorld3D();
    this.updateDayNightLighting3D(true);
    this.updateSceneUI();
    this.updateIdentityUI();
    this.updateHUD();

    // 先等中心 DEM 最多 1.2s（快取時 <5ms），並先載入「1.08km 連續公路骨幹」建立完整車道淨空，再載入「360m 建築群」確保任何建築絕不蓋在路中間！
    await Promise.race([demPromise, new Promise(r => setTimeout(r, 1200))]);
    if (this.osmMapData && this.osmMapData.sessionId === sessionId && this.osmMapData.baseElevM === undefined) {
      this.osmMapData.baseElevM = 10;
    }
    const macroOk = await this._fetchMacroRoadChunk(0, 0);
    if (!this.osmMapData || this.osmMapData.sessionId !== sessionId) return;
    const detailOk = await this._fetchOSMChunk(0, 0);
    if (!this.osmMapData || this.osmMapData.sessionId !== sessionId) return;

    if (!macroOk && !detailOk) {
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
    this.showToast(`🛣️ 已進入【${label}】全台灣連續公路實景（1.08km 連續路網＋跨橋無接縫）！`, 'teal');
    this.addLog(`🗺️ 啟動全台灣連續公路串流：${label}`);
  }

  _osmChunkKey(cx, cy) { return `${cx},${cy}`; }

  _osmProject(osm, la, lo) {
    return {
      x: (lo - osm.lon0) * osm.mPerLon * osm.pxPerM,
      y: (osm.lat0 - la) * osm.mPerLat * osm.pxPerM
    };
  }

  _osmChunkBBox(osm, cx, cy, spanScale = 1.0, customSizeM = null, customPadM = 30) {
    const sizeM = customSizeM || osm.chunkM;
    const halfM = sizeM * 0.5 * spanScale;
    const centerEastM = cx * sizeM;
    const centerSouthM = cy * sizeM;
    const padM = customPadM;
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
    let macroReady = 0;
    if (osm.macroChunks) {
      for (const mc of osm.macroChunks.values()) if (mc.status === 'ready') macroReady++;
    }
    const bCount = osm.buildings.length;
    const rCount = osm.roads.length;
    if (pill) {
      pill.classList.remove('hidden');
      pill.innerHTML = osm.inFlightCount > 0
        ? `<i class="fa-solid fa-satellite-dish fa-spin mr-1 text-amber-300"></i>連續串流中 (${osm.inFlightCount}) · ${macroReady} 公路網 / ${bCount} 棟`
        : `<i class="fa-solid fa-road mr-1 text-emerald-300"></i>連續路網 ${macroReady} 區 · ${rCount} 道路 / ${bCount} 棟`;
    }
    if (statusBox) {
      statusBox.innerHTML = `目前實景：<strong class="text-emerald-300">${osm.label}</strong>（<span class="text-sky-300">1.08km 連續公路骨幹 · 無縫相連</span>）<br><span class="font-mono-tech text-slate-400">已連接 ${macroReady} 大公路網 · ${rCount} 條道路 · ${readyCount} 建築區 (${bCount} 棟)</span>`;
    }
  }

  // 共用 Overpass 4 鏡像輪詢請求器（含自動錯峰、快取壓縮與重試容錯）
  async _queryOverpassWays(cacheKey, query) {
    const osm = this.osmMapData;
    if (!osm) return null;
    const sessionId = osm.sessionId;

    let elements = this._osmRawCache ? this._osmRawCache.get(cacheKey) : null;
    if (!elements && typeof TaiwanCacheDB !== 'undefined') {
      const idbVal = await TaiwanCacheDB.get('osm', cacheKey);
      if (idbVal && Array.isArray(idbVal)) {
        elements = idbVal;
        if (this._osmRawCache) this._osmRawCache.set(cacheKey, elements);
      }
    }
    if (!elements) {
      try {
        const cachedStr = sessionStorage.getItem('osm_c_' + cacheKey);
        if (cachedStr) {
          elements = JSON.parse(cachedStr);
          if (this._osmRawCache) this._osmRawCache.set(cacheKey, elements);
        }
      } catch (e) {}
    }
    if (elements) {
      if (typeof HardwareAccel !== 'undefined') HardwareAccel.cacheHits++;
      return elements;
    }

    osm.inFlightCount++;
    osm.lastFetchAt = performance.now();
    this._updateOsmStreamPill();

    const allEndpoints = [
      'https://overpass-api.de/api/interpreter',
      'https://lz4.overpass-api.de/api/interpreter',
      'https://overpass.kumi.systems/api/interpreter',
      'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
    ];
    const startIdx = (osm.mirrorCursor++) % allEndpoints.length;
    const endpoints = [];
    for (let i = 0; i < allEndpoints.length; i++) {
      endpoints.push(allEndpoints[(startIdx + i) % allEndpoints.length]);
    }

    let compact = null;
    // 優先交由多核心 CPU Web Worker 背景執行緒下載＋解析＋壓縮 OSM JSON（主執行緒零卡頓！）
    if (typeof HardwareAccel !== 'undefined' && HardwareAccel.workerEnabled) {
      try {
        compact = await HardwareAccel.runTask('fetchAndCompactOSM', { endpoints, query });
      } catch (e) {
        compact = null;
      }
    }
    if (!compact) {
      let rawEls = null;
      for (const ep of endpoints) {
        try {
          const resp = await fetch(`${ep}?data=${encodeURIComponent(query)}`);
          if (!resp.ok) continue;
          const json = await resp.json();
          if (json && Array.isArray(json.elements)) {
            rawEls = json.elements;
            break;
          }
        } catch (err) {}
      }
      if (rawEls && rawEls.length > 0) {
        compact = [];
        for (const el of rawEls) {
          if (!el || !el.tags) continue;
          const t = el.tags;
          if (el.type === 'relation' && Array.isArray(el.members)) {
            const isWaterRel = t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir';
            if (!isWaterRel) continue;
            el.members.forEach((mem, mi) => {
              if (!mem || mem.role === 'inner' || !Array.isArray(mem.geometry) || mem.geometry.length < 3) return;
              compact.push({
                id: el.id * 100 + mi,
                b: 0, hw: '', br: 0, ly: 0, wt: 'riverbank', lu: '', lv: 0, hm: 0,
                nm: t['name:zh'] || t.name || '',
                g: mem.geometry.map(p => [+(p.lat.toFixed(6)), +(p.lon.toFixed(6))])
              });
            });
            continue;
          }
          if (el.type !== 'way' || !Array.isArray(el.geometry)) continue;
          const layerVal = parseInt(t.layer, 10) || 0;
          const minH = parseFloat(t['min_height']) || 0;
          const minLv = parseFloat(t['building:min_level']) || 0;
          const isSolidGroundBldg = !!t.building &&
            layerVal >= 0 &&
            t.location !== 'underground' &&
            minH < 2.8 &&
            minLv < 1 &&
            !/^(roof|canopy|bridge|carport|tunnel|viaduct)$/i.test(t.building);
          const isWater = (t.natural === 'water' || t.landuse === 'reservoir' || t.waterway) ? (t.waterway || 'water') : '';
          const biome = (t.landuse === 'farmland') ? 'farm'
            : ((t.natural === 'wood' || t.landuse === 'forest') ? 'forest'
              : ((t.natural === 'sand' || t.natural === 'beach') ? 'sand'
                : ((t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'grass' || t.landuse === 'meadow') ? 'park' : '')));
          compact.push({
            id: el.id,
            b: isSolidGroundBldg ? 1 : 0,
            hw: t.highway || '',
            br: (t.bridge && t.bridge !== 'no') ? 1 : 0,
            ly: layerVal,
            wt: isWater,
            lu: biome,
            lv: parseFloat(t['building:levels']) || 0,
            hm: parseFloat(t.height) || 0,
            nm: t['name:zh'] || t.name || '',
            g: el.geometry.map(p => [+(p.lat.toFixed(6)), +(p.lon.toFixed(6))])
          });
        }
      }
    }

    if (!this.osmMapData || this.osmMapData.sessionId !== sessionId) return null;
    osm.inFlightCount = Math.max(0, osm.inFlightCount - 1);

    if (compact && compact.length > 0) {
      if (this._osmRawCache) this._osmRawCache.set(cacheKey, compact);
      if (typeof TaiwanCacheDB !== 'undefined') TaiwanCacheDB.put('osm', cacheKey, compact);
      try { sessionStorage.setItem('osm_c_' + cacheKey, JSON.stringify(compact)); } catch (e) {}
      return compact;
    }
    return null;
  }

  // Layer A：1.08km × 1.08km 全台灣連續公路、跨河大橋與河川骨幹（一次覆蓋數公里，開車永遠不中斷！）
  async _fetchMacroRoadChunk(mcx, mcy) {
    const osm = this.osmMapData;
    if (!osm || !osm.macroChunks) return false;
    const key = this._osmChunkKey(mcx, mcy);
    const existing = osm.macroChunks.get(key);
    if (existing && (existing.status === 'ready' || existing.status === 'loading')) return true;

    const sessionId = osm.sessionId;
    const chunkRec = {
      cx: mcx, cy: mcy, key, isMacro: true, status: 'loading',
      group: null, roads: [], buildings: [], colliders: [], roadSpots: [], lights: [], bridges: [], bridgeRails: [], waters: [], wayIds: new Set(), retryAt: 0
    };
    osm.macroChunks.set(key, chunkRec);

    const { sLat, wLon, nLat, eLon } = this._osmChunkBBox(osm, mcx, mcy, 1.0, osm.macroM, 60);
    // 升級 tw4_road_ 加入大型河川 Relation 多邊形（淡水河／基隆河真實寬度！）
    const cacheKey = `tw4_road_${sLat.toFixed(4)},${wLon.toFixed(4)},${nLat.toFixed(4)},${eLon.toFixed(4)}`;
    const bb = `${sLat.toFixed(6)},${wLon.toFixed(6)},${nLat.toFixed(6)},${eLon.toFixed(6)}`;
    const query = `[out:json][timeout:14];(way["highway"~"motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street"](${bb});way["waterway"~"river|riverbank|canal|stream"](${bb});way["natural"="water"](${bb});way["landuse"="reservoir"](${bb});relation["natural"="water"](${bb});relation["waterway"="riverbank"](${bb}););out geom qt;`;

    const elements = await this._queryOverpassWays(cacheKey, query);
    if (!this.osmMapData || this.osmMapData.sessionId !== sessionId) return false;
    if (!elements || elements.length === 0) {
      chunkRec.status = 'retry';
      chunkRec.retryAt = performance.now() + 4500;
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

  // Layer B：360m × 360m 建築群、騎樓商店與台灣地貌（公園／農田／森林／沙灘）
  async _fetchOSMChunk(cx, cy) {
    const osm = this.osmMapData;
    if (!osm) return false;
    const key = this._osmChunkKey(cx, cy);
    const existing = osm.chunks.get(key);
    if (existing && (existing.status === 'ready' || existing.status === 'loading')) return true;

    const sessionId = osm.sessionId;
    const chunkRec = {
      cx, cy, key, isMacro: false, status: 'loading',
      group: null, roads: [], buildings: [], colliders: [], roadSpots: [], lights: [], bridges: [], bridgeRails: [], waters: [], wayIds: new Set(), retryAt: 0
    };
    osm.chunks.set(key, chunkRec);

    const { sLat, wLon, nLat, eLon } = this._osmChunkBBox(osm, cx, cy, 1.0, osm.chunkM, 18);
    // 升級快取版本鍵值 tw4_bldg_ 讓舊快取中的地下街／高架天橋建築自動重抓並套用車道淨空過濾！
    const cacheKey = `tw4_bldg_${sLat.toFixed(4)},${wLon.toFixed(4)},${nLat.toFixed(4)},${eLon.toFixed(4)}`;
    const bb = `${sLat.toFixed(6)},${wLon.toFixed(6)},${nLat.toFixed(6)},${eLon.toFixed(6)}`;
    const query = `[out:json][timeout:12];(way["building"](${bb});way["natural"~"wood|sand|beach"](${bb});way["landuse"~"farmland|forest|meadow|grass"](${bb});way["leisure"~"park|garden"](${bb}););out geom qt;`;

    const elements = await this._queryOverpassWays(cacheKey, query);
    if (!this.osmMapData || this.osmMapData.sessionId !== sessionId) return false;
    if (!elements || elements.length === 0) {
      chunkRec.status = 'retry';
      chunkRec.retryAt = performance.now() + 5500;
      this._updateOsmStreamPill();
      return false;
    }

    this._buildOSMChunkGeometry(chunkRec, elements);
    chunkRec.status = 'ready';
    this._rebuildOSMIndexes();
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
    const waterMat = this._osmSharedWaterMat || (this._osmSharedWaterMat = new THREE.MeshStandardMaterial({
      color: 0x0e6b8a, roughness: 0.14, metalness: 0.35, transparent: true, opacity: 0.86,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
    }));
    const bridgeConcreteMat = this._osmSharedBridgeMat || (this._osmSharedBridgeMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8, roughness: 0.78
    }));
    const parkMat = this._osmSharedParkMat || (this._osmSharedParkMat = new THREE.MeshStandardMaterial({
      map: TextureFactory.grass(), color: 0x86b874, roughness: 0.94,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
    }));
    const farmMat = this._osmSharedFarmMat || (this._osmSharedFarmMat = new THREE.MeshStandardMaterial({
      map: TextureFactory.grass(), color: 0xaab85e, roughness: 0.95,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
    }));
    const forestMat = this._osmSharedForestMat || (this._osmSharedForestMat = new THREE.MeshStandardMaterial({
      map: TextureFactory.grass(), color: 0x457344, roughness: 0.96,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
    }));
    const sandMat = this._osmSharedSandMat || (this._osmSharedSandMat = new THREE.MeshStandardMaterial({
      color: 0xd6c39c, roughness: 0.94,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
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
    [asphaltMat, yellowMat, sharedRoofMat, awningMat, shopTrimMat, steelMat, foliageMat, waterMat, bridgeConcreteMat, parkMat, farmMat, forestMat, sandMat, poleMat].forEach(m => { m.userData = { sharedGLTF: true }; });

    // 全部 OSM 區塊共用台北在地建築 PBR＋橋樑護欄橋墩＋河川水面＋全台農田／森林／公園／沙灘地貌批次合併！
    const sharedWallMats = this._getSharedOSMWallMats();
    const roofShadowBucket = this._createGeoBucket();
    const roofNoShadowBucket = this._createGeoBucket();
    const wallShadowBuckets = sharedWallMats.map(() => this._createGeoBucket());
    const wallNoShadowBuckets = sharedWallMats.map(() => this._createGeoBucket());
    const awningBucket = this._createGeoBucket();
    const shopTrimBucket = this._createGeoBucket();
    const steelBucket = this._createGeoBucket();
    const foliageBucket = this._createGeoBucket();
    const bridgeBucket = this._createGeoBucket();
    const waterBucket = this._createGeoBucket();
    const parkBucket = this._createGeoBucket();
    const farmBucket = this._createGeoBucket();
    const forestBucket = this._createGeoBucket();
    const sandBucket = this._createGeoBucket();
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
    const ownerGridPx = chunkRec.isMacro ? osm.macroPx : osm.chunkPx;
    const activeIds = osm.activeBuildingIds || new Set();

    // 將長折線自動細分為 <= 22m（308px）平滑小段，確保山路完全貼合真實山勢曲線、跨區塊無任何斷裂！
    const subdividePolyline = (rawPts, maxStepPx = 308) => {
      const out = [rawPts[0]];
      for (let i = 0; i < rawPts.length - 1; i++) {
        const a = rawPts[i], b = rawPts[i + 1];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (segLen > maxStepPx) {
          const steps = Math.ceil(segLen / maxStepPx);
          for (let s = 1; s <= steps; s++) {
            const t = s / steps;
            out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
          }
        } else {
          out.push(b);
        }
      }
      return out;
    };

    // 嚴格車道淨空檢測：確保任何建築多邊形（包含地下站體、高架天橋、騎樓過街涵洞、或偏移建築）絕不可蓋在任何行車道路車道上！
    const isBuildingBlockingAnyRoad = (ring, bMinX, bMaxX, bMinY, bMaxY) => {
      const roads = osm.roads;
      if (!roads || roads.length === 0) return false;
      for (let ri = 0; ri < roads.length; ri++) {
        const r = roads[ri];
        const margin = Math.max(24, (r.width || 72) * 0.34);
        if (r.maxX !== undefined) {
          if (bMaxX < r.minX - margin || bMinX > r.maxX + margin || bMaxY < r.minY - margin || bMinY > r.maxY + margin) continue;
        }
        const rPts = r.pts;
        const marginSq = margin * margin;
        for (let i = 0; i < rPts.length - 1; i++) {
          const a = rPts[i], b = rPts[i + 1];
          const sMinX = Math.min(a.x, b.x) - margin, sMaxX = Math.max(a.x, b.x) + margin;
          const sMinY = Math.min(a.y, b.y) - margin, sMaxY = Math.max(a.y, b.y) + margin;
          if (bMaxX < sMinX || bMinX > sMaxX || bMaxY < sMinY || bMinY > sMaxY) continue;

          const segLen = Math.hypot(b.x - a.x, b.y - a.y);
          const samples = Math.max(2, Math.min(8, Math.ceil(segLen / 55)));
          for (let s = 0; s <= samples; s++) {
            const t = s / samples;
            const px = a.x + (b.x - a.x) * t;
            const py = a.y + (b.y - a.y) * t;
            if (px < bMinX - margin || px > bMaxX + margin || py < bMinY - margin || py > bMaxY + margin) continue;
            if (this._pointInPolygon(px, py, ring)) return true;
            // 檢查路中心點到建築多邊形任一邊的最短距離是否侵占柏油車道
            for (let ei = 0, ej = ring.length - 1; ei < ring.length; ej = ei++) {
              const ex1 = ring[ej].x, ey1 = ring[ej].y;
              const ex2 = ring[ei].x, ey2 = ring[ei].y;
              const edx = ex2 - ex1, edy = ey2 - ey1;
              const el2 = edx * edx + edy * edy;
              const et = el2 > 1e-6 ? Math.max(0, Math.min(1, ((px - ex1) * edx + (py - ey1) * edy) / el2)) : 0;
              const cxp = ex1 + edx * et, cyp = ey1 + edy * et;
              const d2 = (px - cxp) * (px - cxp) + (py - cyp) * (py - cyp);
              if (d2 < marginSq) return true;
            }
          }
        }
      }
      return false;
    };

    // 連續節點高程圖（Shared-Node Bridge Height Graph）：
    // 1) 統計每個精確 OSM 經緯度節點是否接回地面道路、或連接其他橋樑與最高橋面高度
    // 2) 統一高架橋標準淨高（layer=1 為 3.2m，layer>=2 僅微升至 3.6m），且相連兩段橋樑在共用節點 100% 對齊同一高度，
    //    徹底根除「橋開一開突然斷成高低兩截懸在半空」的斷層 Bug！
    const bridgeNodeCount = new Map();
    const bridgeNodeMaxLift = new Map();
    const groundRoadNodes = new Set();
    const allBridgeSegs = [];
    const allRoadSegs = [];
    const rawCoordKey = (pair) => `${pair[0].toFixed(5)},${pair[1].toFixed(5)}`;
    const calcWayBridgeLift = (el) => {
      const isBr = !!(el.br || (el.ly && el.ly > 0));
      if (!isBr) return 0;
      return (el.ly && el.ly >= 2) ? 3.6 : 3.2;
    };
    if (chunkRec.isMacro) {
      for (const el of compactWays) {
        if (!el || !el.hw || !Array.isArray(el.g) || el.g.length < 2) continue;
        const wLift = calcWayBridgeLift(el);
        const rw = /_link$/.test(el.hw) ? 68 : (/motorway|trunk|primary|secondary/.test(el.hw) ? 94 : (/tertiary|residential|unclassified/.test(el.hw) ? 74 : 54));
        const rawPts = el.g.map(([la, lo]) => this._osmProject(osm, la, lo));
        // 紀錄全區塊所有道路與匝道線段，確保橋墩與路燈絕對不會插在任何地面道路或引道正中央！
        for (let i = 0; i < rawPts.length - 1; i++) {
          const seg = { id: el.id, ax: rawPts[i].x, ay: rawPts[i].y, bx: rawPts[i + 1].x, by: rawPts[i + 1].y, halfW: rw * 0.58 };
          allRoadSegs.push(seg);
          if (wLift > 0) allBridgeSegs.push(seg);
        }
        if (wLift <= 0) {
          for (let gi = 0; gi < el.g.length; gi++) groundRoadNodes.add(rawCoordKey(el.g[gi]));
          continue;
        }
        const k0 = rawCoordKey(el.g[0]), k1 = rawCoordKey(el.g[el.g.length - 1]);
        bridgeNodeCount.set(k0, (bridgeNodeCount.get(k0) || 0) + 1);
        bridgeNodeCount.set(k1, (bridgeNodeCount.get(k1) || 0) + 1);
        bridgeNodeMaxLift.set(k0, Math.max(bridgeNodeMaxLift.get(k0) || 0, wLift));
        bridgeNodeMaxLift.set(k1, Math.max(bridgeNodeMaxLift.get(k1) || 0, wLift));
      }
    }
    const isPointInsideOtherBridge = (px, py, selfWayId) => {
      for (let i = 0; i < allBridgeSegs.length; i++) {
        const s = allBridgeSegs[i];
        if (s.id === selfWayId) continue;
        const abx = s.bx - s.ax, aby = s.by - s.ay;
        const l2 = abx * abx + aby * aby;
        if (l2 < 1) continue;
        const t = Math.max(0, Math.min(1, ((px - s.ax) * abx + (py - s.ay) * aby) / l2));
        const d = Math.hypot(px - (s.ax + abx * t), py - (s.ay + aby * t));
        if (d < s.halfW + 24) return true;
      }
      return false;
    };
    const isPointOnAnyOtherRoad = (px, py, selfWayId, extraPad = 24) => {
      for (let i = 0; i < allRoadSegs.length; i++) {
        const s = allRoadSegs[i];
        if (s.id === selfWayId) continue;
        const abx = s.bx - s.ax, aby = s.by - s.ay;
        const l2 = abx * abx + aby * aby;
        if (l2 < 1) continue;
        const t = Math.max(0, Math.min(1, ((px - s.ax) * abx + (py - s.ay) * aby) / l2));
        const d = Math.hypot(px - (s.ax + abx * t), py - (s.ay + aby * t));
        if (d < s.halfW + extraPad) return true;
      }
      return false;
    };

    for (const el of compactWays) {
      if (!el || !Array.isArray(el.g) || el.g.length < 2) continue;

      const pts = el.g.map(([la, lo]) => this._osmProject(osm, la, lo));
      if (pts.length < 2) continue;

      if (el.b && !chunkRec.isMacro && pts.length >= 3 && bCount < 160) {
        if (activeIds.has(el.id) || chunkRec.wayIds.has(el.id)) continue;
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
        // 建築若覆蓋或侵占任何行車車道中心線，直接跳過不建牆，徹底杜絕「開一開路被房子擋住」！
        if (isBuildingBlockingAnyRoad(ring, minX, maxX, minY, maxY)) continue;

        chunkRec.wayIds.add(el.id);
        activeIds.add(el.id);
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
          const baseY = this.getTerrainY ? this.getTerrainY(cx, cy) : 0;
          const skirt = 2.4; // 山坡建築地基深埋 2.4m，確保陽明山／清境／九份斜坡建築絕不懸空！
          const shape = new THREE.Shape();
          shape.moveTo(to3DX(ring[0].x), -to3DZ(ring[0].y));
          for (let i = 1; i < ring.length; i++) shape.lineTo(to3DX(ring[i].x), -to3DZ(ring[i].y));
          shape.closePath();

          const geo = new THREE.ExtrudeGeometry(shape, { depth: height3d + skirt, bevelEnabled: false });
          geo.rotateX(-Math.PI / 2);
          geo.translate(0, baseY - skirt, 0);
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

              // 1F 帆布遮雨棚（貼合建築所在真實地形海拔）
              if ((hHash & 3) !== 0) {
                const awnGeo = new THREE.BoxGeometry(shopW, 0.12, 1.05);
                awnGeo.rotateX(0.32);
                awnGeo.rotateY(eAng);
                awnGeo.translate(ox + enx * 0.12, baseY + 2.25, oz + eny * 0.12);
                this._pushGeoToBucket(awningBucket, awnGeo, 0, -1, true);
              }
              // 1F 橫式店面招牌底板與鐵框
              const fasciaGeo = new THREE.BoxGeometry(shopW * 0.96, 0.62, 0.22);
              fasciaGeo.rotateY(eAng);
              fasciaGeo.translate(to3DX(emx) + enx * 0.14, baseY + 2.86, to3DZ(emy) + eny * 0.14);
              this._pushGeoToBucket(shopTrimBucket, fasciaGeo, 0, -1, true);

              // 店門口綠意植栽箱（點綴街景層次＋實體圓形碰撞，禁止穿過植栽）
              if ((hHash & 7) === 1 && shopW >= 4.2) {
                const px = ox + enx * 0.35, pz = oz + eny * 0.35;
                const potGeo = new THREE.BoxGeometry(0.9, 0.48, 0.52);
                potGeo.rotateY(eAng);
                potGeo.translate(px, baseY + 0.24, pz);
                this._pushGeoToBucket(shopTrimBucket, potGeo, 0, -1, true);
                const bushGeo = new THREE.DodecahedronGeometry(0.46, 0);
                bushGeo.scale(1.2, 0.9, 0.9);
                bushGeo.translate(px, baseY + 0.72, pz);
                this._pushGeoToBucket(foliageBucket, bushGeo, 0, -1, true);
                chunkRec.colliders.push({ type: 'circle', x: px / SCALE, y: pz / SCALE, r: 9, tag: 'planter' });
              }
            }
          }

          // 台灣屋頂立體剪影：頂樓樓梯機電間＋經典不鏽鋼圓柱水塔（貼合建築真實高度）
          const bw3 = (maxX - minX) * SCALE, bd3 = (maxY - minY) * SCALE;
          if (bw3 >= 3.2 && bd3 >= 3.2 && bCount < 70) {
            const rcx = to3DX(cx), rcz = to3DZ(cy);
            if ((hHash & 1) === 0) {
              const pentW = Math.min(bw3 * 0.38, 3.6), pentD = Math.min(bd3 * 0.38, 3.4);
              const pentH = 1.15 + ((hHash >>> 5) % 3) * 0.38;
              const pentGeo = new THREE.BoxGeometry(pentW, pentH, pentD);
              pentGeo.translate(rcx, baseY + height3d + pentH * 0.5, rcz);
              this._pushGeoToBucket(roofNoShadowBucket, pentGeo, 0, -1, true);
            }
            if ((hHash % 3) === 0 && wallIdx !== 0) {
              const tankGeo = new THREE.CylinderGeometry(0.48, 0.48, 1.25, 10);
              tankGeo.translate(rcx + Math.min(1.1, bw3 * 0.2), baseY + height3d + 0.62, rcz - Math.min(1.0, bd3 * 0.2));
              this._pushGeoToBucket(steelBucket, tankGeo, 0, -1, true);
            }
          }

          const bObj = { id: el.id, pts: ring, minX, maxX, minY, maxY, cx, cy, height: height3d, baseY, name };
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
            sMesh.position.set(to3DX(ring[0].x), baseY + Math.min(height3d - 0.5, 3.8), to3DZ(ring[0].y));
            chunkGroup.add(sMesh);
          }
          bCount++;
        } catch (e) {}
      } else if (el.hw && chunkRec.isMacro) {
        const hw = el.hw;
        const isLink = /_link$/.test(hw);
        const roadW = isLink ? 68 : (/motorway|trunk|primary|secondary/.test(hw) ? 94 : (/tertiary|residential|unclassified/.test(hw) ? 74 : 54));
        const name = el.nm || '';
        const bridgeLift = calcWayBridgeLift(el);
        const isBridge = bridgeLift > 0;

        // 細分長路段（<= 22m），並依「共用節點高程圖」計算起終點精準目標高度：
        // - 端點接回地面道路：平滑緩降至 0m 貼合地面路口
        // - 端點連接另一段橋樑：兩段橋在共用節點嚴格對齊同一高度（如 3.2m 平滑銜接 3.6m），絕不出現空中斷層！
        // - 端點落在區塊邊緣外部：維持 bridgeLift 與相鄰區塊無縫對接
        const subPts = subdividePolyline(pts, 308);
        const cumDist = [0];
        for (let i = 0; i < subPts.length - 1; i++) {
          cumDist.push(cumDist[i] + Math.hypot(subPts[i + 1].x - subPts[i].x, subPts[i + 1].y - subPts[i].y));
        }
        const totalBridgeLen = cumDist[cumDist.length - 1];
        const resolveEndLift = (rawEndPair, projPt) => {
          if (!isBridge) return 0;
          const k = rawCoordKey(rawEndPair);
          if (groundRoadNodes.has(k)) return 0; // 接回地面道路 → 平滑緩降落地！
          if ((bridgeNodeCount.get(k) || 0) >= 2) return bridgeNodeMaxLift.get(k) || bridgeLift; // 接續另一段橋樑 → 嚴格對齊共用高度！
          // 若端點延伸至本區塊邊界外（跨區塊連續高架橋），保持橋面高度與鄰區完美對接
          const nearBorder = Math.abs(projPt.x - chunkRec.cx * ownerGridPx) > ownerGridPx * 0.44 ||
                             Math.abs(projPt.y - chunkRec.cy * ownerGridPx) > ownerGridPx * 0.44;
          return nearBorder ? bridgeLift : 0;
        };
        const startLift = resolveEndLift(el.g[0], subPts[0]);
        const endLift = resolveEndLift(el.g[el.g.length - 1], subPts[subPts.length - 1]);
        const rampDist = Math.min(totalBridgeLen * 0.42, 460);
        const liftAt = (idx) => {
          if (!isBridge) return 0;
          const dS = cumDist[idx];
          const dE = totalBridgeLen - dS;
          let h = bridgeLift;
          if (Math.abs(startLift - bridgeLift) > 0.01 && rampDist > 1 && dS < rampDist) {
            const t = Math.max(0, Math.min(1, dS / rampDist));
            const sm = t * t * (3 - 2 * t);
            h = startLift + (bridgeLift - startLift) * sm;
          }
          if (Math.abs(endLift - bridgeLift) > 0.01 && rampDist > 1 && dE < rampDist) {
            const t = Math.max(0, Math.min(1, dE / rampDist));
            const sm = t * t * (3 - 2 * t);
            const hEnd = endLift + (bridgeLift - endLift) * sm;
            // 若前後兩端都在過渡區，取線性加權平滑混合
            h = (dS < rampDist) ? ((h * dE + hEnd * dS) / Math.max(1, dS + dE)) : hEnd;
          }
          return h;
        };

        const rw3 = to3DX(roadW);
        const ownedRoadPts = [];
        for (let i = 0; i < subPts.length - 1; i++) {
          const a = subPts[i], b = subPts[i + 1];
          const dx = b.x - a.x, dy = b.y - a.y;
          const len = Math.hypot(dx, dy);
          if (len < 8) continue;
          const mx = (a.x + b.x) * 0.5, my = (a.y + b.y) * 0.5;
          // 嚴格依中點歸屬至對應的 1.08km 公路區塊：相鄰區塊邊界 100% 精準對接，絕不重疊、絕不斷裂、卸載後方區塊絕不刪掉前方公路！
          const segCx = Math.round(mx / ownerGridPx);
          const segCy = Math.round(my / ownerGridPx);
          if (segCx !== chunkRec.cx || segCy !== chunkRec.cy) continue;

          if (ownedRoadPts.length === 0) ownedRoadPts.push(a);
          ownedRoadPts.push(b);

          const segLen3 = len * SCALE + rw3 * 0.38;
          const ang = Math.atan2(dx, dy);

          const liftA = liftAt(i), liftB = liftAt(i + 1);
          const yA = (this.getTerrainY ? this.getTerrainY(a.x, a.y) : 0) + liftA;
          const yB = (this.getTerrainY ? this.getTerrainY(b.x, b.y) : 0) + liftB;
          const midY = (yA + yB) * 0.5;
          const slopePitch = Math.atan2(yA - yB, Math.max(0.5, len * SCALE));

          const yLayer = (roadW >= 100 ? 0.016 : (roadW >= 72 ? 0.008 : 0.0)) + ((Math.abs(el.id) + i) % 7) * 0.0012;
          // 加厚 0.18m 柏油路基（上表面齊平 midY + 0.05），確保陡坡路面側邊絕不浮空、地形絕不穿出路面！
          const slabH = isBridge ? 0.28 : 0.18;
          const segGeo = new THREE.BoxGeometry(rw3, slabH, segLen3);
          segGeo.rotateX(slopePitch);
          segGeo.rotateY(ang);
          segGeo.translate(to3DX(mx), midY + 0.05 - slabH * 0.5 + yLayer, to3DZ(my));
          this._pushGeoToBucket(asphaltBucket, segGeo, 0, -1, true);

          if (roadW >= 72 && len > 28) {
            const ylGeo = new THREE.BoxGeometry(0.16, 0.018, Math.max(1, len * SCALE * 0.78));
            ylGeo.rotateX(slopePitch);
            ylGeo.rotateY(ang);
            ylGeo.translate(to3DX(mx), midY + 0.062 + yLayer * 0.5, to3DZ(my));
            this._pushGeoToBucket(yellowBucket, ylGeo, 0, -1, true);
          }

          // 跨河大橋／高架橋：僅在橋面確實離地（midLift >= 0.85）且該側外側未與相鄰橋面重疊時，
          // 才繪製水泥護欄並「同步註冊實體 3D 護欄碰撞體 (bridgeRails)」，100% 杜絕車輛卡進或穿過護欄破圖！
          if (isBridge) {
            const midLift = (liftA + liftB) * 0.5;
            const railOff = rw3 * 0.48;
            const nx3 = Math.cos(ang), nz3 = -Math.sin(ang);
            const railOffPx = roadW * 0.48;
            const nxPx = Math.cos(ang), nyPx = -Math.sin(ang);
            if (midLift >= 0.85) {
              for (const side of [-1, 1]) {
                const rmx = mx + nxPx * railOffPx * side;
                const rmy = my + nyPx * railOffPx * side;
                // 若該側緊鄰平行橋面或匝道，省略內側夾牆避免護欄插在雙線道正中央！
                if (isPointInsideOtherBridge(rmx, rmy, el.id)) continue;

                const railGeo = new THREE.BoxGeometry(0.24, 0.72, segLen3);
                railGeo.rotateX(slopePitch);
                railGeo.rotateY(ang);
                railGeo.translate(to3DX(mx) + nx3 * railOff * side, midY + 0.38, to3DZ(my) + nz3 * railOff * side);
                this._pushGeoToBucket(bridgeBucket, railGeo, 0, -1, true);

                // 同步建立 1:1 實體護欄碰撞線段（含高度範圍，只攔截橋上車輛、完全不影響橋下道路！）
                const rx1 = a.x + nxPx * railOffPx * side;
                const ry1 = a.y + nyPx * railOffPx * side;
                const rx2 = b.x + nxPx * railOffPx * side;
                const ry2 = b.y + nyPx * railOffPx * side;
                chunkRec.bridgeRails.push({
                  x1: rx1, y1: ry1, x2: rx2, y2: ry2,
                  yMid: midY,
                  minX: Math.min(rx1, rx2) - 42, maxX: Math.max(rx1, rx2) + 42,
                  minY: Math.min(ry1, ry2) - 42, maxY: Math.max(ry1, ry2) + 42
                });
              }
            }
            if (i % 2 === 0 && midLift >= 1.1) {
              // 橋墩嚴格避開任何地面道路、路口與上下橋匝道（像真實土木工程一樣跨過車道，絕不插在柏油路中間擋車！）
              const pierH = midLift + 3.6;
              let placedPier = false;
              for (const side of [-1, 1]) {
                const pmx = mx + nxPx * (railOffPx + 6) * side;
                const pmy = my + nyPx * (railOffPx + 6) * side;
                if (isPointOnAnyOtherRoad(pmx, pmy, el.id, 26)) continue;
                const pierGeo = new THREE.CylinderGeometry(0.36, 0.46, pierH, 8);
                pierGeo.translate(to3DX(mx) + nx3 * (railOff + 0.25) * side, midY - pierH * 0.5, to3DZ(my) + nz3 * (railOff + 0.25) * side);
                this._pushGeoToBucket(bridgeBucket, pierGeo, 0, -1, true);
                placedPier = true;
              }
              if (!placedPier && !isPointOnAnyOtherRoad(mx, my, el.id, 26)) {
                const centerPier = new THREE.CylinderGeometry(0.44, 0.54, pierH, 8);
                centerPier.translate(to3DX(mx), midY - pierH * 0.5, to3DZ(my));
                this._pushGeoToBucket(bridgeBucket, centerPier, 0, -1, true);
              }
            }
            const pad = roadW * 0.62;
            chunkRec.bridges.push({
              x1: a.x, y1: a.y, x2: b.x, y2: b.y,
              y1_3d: yA + 0.05, y2_3d: yB + 0.05,
              halfW: roadW * 0.56,
              minX: Math.min(a.x, b.x) - pad, maxX: Math.max(a.x, b.x) + pad,
              minY: Math.min(a.y, b.y) - pad, maxY: Math.max(a.y, b.y) + pad
            });
          }

          if (roadW >= 72 && lampCount < 10 && len > 45 && (i % 4 === 0)) {
            const nx = -dy / len, ny = dx / len;
            const lx = mx + nx * (roadW * 0.56), ly = my + ny * (roadW * 0.56);
            // 路燈同樣嚴格避開任何交會道路與匝道車道，絕不插在路中央擋車！
            if (!isPointOnAnyOtherRoad(lx, ly, el.id, 16)) {
              const ly3 = (this.getTerrainY ? this.getTerrainY(lx, ly) : 0) + (liftA + liftB) * 0.5;
              const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 4.6, 8);
              poleGeo.translate(to3DX(lx), ly3 + 2.3, to3DZ(ly));
              this._pushGeoToBucket(poleBucket, poleGeo, 0, -1, true);
              const bulbGeo = new THREE.SphereGeometry(0.28, 8, 8);
              bulbGeo.translate(to3DX(lx), ly3 + 4.65, to3DZ(ly));
              this._pushGeoToBucket(bulbBucket, bulbGeo, 0, -1, true);
              chunkRec.colliders.push({ type: 'circle', x: lx, y: ly, r: 5, tag: 'pole' });
              lampCount++;
            }
          }

          chunkRec.roadSpots.push({ x: mx, y: my, heading: ang, w: roadW, name });
        }
        if (ownedRoadPts.length >= 2) {
          let rMinX = Infinity, rMaxX = -Infinity, rMinY = Infinity, rMaxY = -Infinity;
          for (const rp of ownedRoadPts) {
            if (rp.x < rMinX) rMinX = rp.x; if (rp.x > rMaxX) rMaxX = rp.x;
            if (rp.y < rMinY) rMinY = rp.y; if (rp.y > rMaxY) rMaxY = rp.y;
          }
          chunkRec.roads.push({ pts: ownedRoadPts, width: roadW, highway: hw, name, isBridge, minX: rMinX, maxX: rMaxX, minY: rMinY, maxY: rMaxY });
        }
      } else if (el.wt && chunkRec.isMacro) {
        // 台灣真實河川／湖泊／水庫渲染＋水域防駛入碰撞區（依中點歸屬至 1.08km 骨幹區塊，跨區完全連貫！）
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const p of pts) {
          if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
        }
        const isClosed = pts.length >= 4 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 30;
        const wcx = (minX + maxX) * 0.5, wcy = (minY + maxY) * 0.5;
        const wy = (this.getTerrainY ? this.getTerrainY(wcx, wcy) : 0) + 0.02;
        if (isClosed && pts.length >= 4) {
          if (activeIds.has(el.id) || chunkRec.wayIds.has(el.id)) continue;
          chunkRec.wayIds.add(el.id);
          activeIds.add(el.id);
          try {
            const shape = new THREE.Shape();
            shape.moveTo(to3DX(pts[0].x), -to3DZ(pts[0].y));
            for (let i = 1; i < pts.length; i++) shape.lineTo(to3DX(pts[i].x), -to3DZ(pts[i].y));
            shape.closePath();
            const wGeo = new THREE.ShapeGeometry(shape);
            wGeo.rotateX(-Math.PI / 2);
            wGeo.translate(0, wy, 0);
            this._pushGeoToBucket(waterBucket, wGeo, 0, -1, true);
            chunkRec.waters.push({ kind: 'poly', pts, minX, maxX, minY, maxY });
          } catch (e) {}
        } else {
          // 台灣大型河流（淡水河／基隆河／濁水溪）若無河岸多邊形時給予真實寬度（約 30m 寬河面），不再是一條 6m 小水溝！
          const riverW = (el.wt === 'river' || el.wt === 'riverbank') ? 420 : (el.wt === 'canal' ? 110 : 52);
          const rw3 = to3DX(riverW);
          const subRiver = subdividePolyline(pts, 420);
          const ownedRiverPts = [];
          for (let i = 0; i < subRiver.length - 1; i++) {
            const a = subRiver[i], b = subRiver[i + 1];
            const dx = b.x - a.x, dy = b.y - a.y;
            const len = Math.hypot(dx, dy);
            if (len < 12) continue;
            const mx = (a.x + b.x) * 0.5, my = (a.y + b.y) * 0.5;
            if (Math.round(mx / ownerGridPx) !== chunkRec.cx || Math.round(my / ownerGridPx) !== chunkRec.cy) continue;
            if (ownedRiverPts.length === 0) ownedRiverPts.push(a);
            ownedRiverPts.push(b);
            const ang = Math.atan2(dx, dy);
            const wySeg = (this.getTerrainY ? this.getTerrainY(mx, my) : 0) + 0.02;
            const segGeo = new THREE.BoxGeometry(rw3, 0.06, len * SCALE + rw3 * 0.35);
            segGeo.rotateY(ang);
            segGeo.translate(to3DX(mx), wySeg, to3DZ(my));
            this._pushGeoToBucket(waterBucket, segGeo, 0, -1, true);
          }
          if (ownedRiverPts.length >= 2) {
            const halfW = riverW * 0.45;
            let rMinX = Infinity, rMaxX = -Infinity, rMinY = Infinity, rMaxY = -Infinity;
            for (const rp of ownedRiverPts) {
              if (rp.x < rMinX) rMinX = rp.x; if (rp.x > rMaxX) rMaxX = rp.x;
              if (rp.y < rMinY) rMinY = rp.y; if (rp.y > rMaxY) rMaxY = rp.y;
            }
            chunkRec.waters.push({ kind: 'line', pts: ownedRiverPts, halfW, minX: rMinX - halfW, maxX: rMaxX + halfW, minY: rMinY - halfW, maxY: rMaxY + halfW });
          }
        }
      } else if (el.lu && !chunkRec.isMacro && pts.length >= 4) {
        if (activeIds.has(el.id) || chunkRec.wayIds.has(el.id)) continue;
        chunkRec.wayIds.add(el.id);
        activeIds.add(el.id);
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const p of pts) {
          if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
        }
        const lcx = (minX + maxX) * 0.5, lcy = (minY + maxY) * 0.5;
        const ly = (this.getTerrainY ? this.getTerrainY(lcx, lcy) : 0) + 0.014;
        try {
          const shape = new THREE.Shape();
          shape.moveTo(to3DX(pts[0].x), -to3DZ(pts[0].y));
          for (let i = 1; i < pts.length; i++) shape.lineTo(to3DX(pts[i].x), -to3DZ(pts[i].y));
          shape.closePath();
          const lGeo = new THREE.ShapeGeometry(shape);
          lGeo.rotateX(-Math.PI / 2);
          lGeo.translate(0, ly, 0);
          const targetBucket = el.lu === 'farm' ? farmBucket : (el.lu === 'forest' ? forestBucket : (el.lu === 'sand' ? sandBucket : parkBucket));
          this._pushGeoToBucket(targetBucket, lGeo, 0, -1, true);
          // 森林與公園自動點綴輕量批次樹木（零額外 Draw Call）
          if ((el.lu === 'forest' || el.lu === 'park') && (maxX - minX) > 45 && (maxY - minY) > 45) {
            for (let t = 0; t < 4; t++) {
              const tx = minX + ((el.id * (t + 3) * 37) % Math.max(10, Math.floor(maxX - minX)));
              const ty = minY + ((el.id * (t + 7) * 53) % Math.max(10, Math.floor(maxY - minY)));
              if (!this._pointInPolygon(tx, ty, pts)) continue;
              const ty3 = this.getTerrainY ? this.getTerrainY(tx, ty) : 0;
              const trunk = new THREE.CylinderGeometry(0.16, 0.22, 1.8, 6);
              trunk.translate(to3DX(tx), ty3 + 0.9, to3DZ(ty));
              this._pushGeoToBucket(shopTrimBucket, trunk, 0, -1, true);
              const crown = new THREE.ConeGeometry(1.15, 2.8, 7);
              crown.translate(to3DX(tx), ty3 + 2.8, to3DZ(ty));
              this._pushGeoToBucket(foliageBucket, crown, 0, -1, true);
            }
          }
        } catch (e) {}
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
    addMerged(bridgeBucket, bridgeConcreteMat, false, true);
    addMerged(waterBucket, waterMat, false, true);
    addMerged(parkBucket, parkMat, false, true);
    addMerged(farmBucket, farmMat, false, true);
    addMerged(forestBucket, forestMat, false, true);
    addMerged(sandBucket, sandMat, false, true);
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
    osm.bridges = [];
    osm.bridgeRails = [];
    osm.waters = [];
    osm.activeBuildingIds = new Set();
    this.worldColliders = [];
    this.windowMats = this._getSharedOSMWallMats().slice();
    this.streetLampLights = [];

    const ingestChunk = (ch) => {
      if (ch.status !== 'ready') return;
      if (ch.wayIds) { for (const wid of ch.wayIds) osm.activeBuildingIds.add(wid); }
      for (const b of ch.buildings) osm.buildings.push(b);
      for (const r of ch.roads) osm.roads.push(r);
      for (const sp of ch.roadSpots) osm.roadSpots.push(sp);
      for (const c of ch.colliders) this.worldColliders.push(c);
      for (const l of ch.lights) this.streetLampLights.push(l);
      if (ch.bridges) for (const br of ch.bridges) osm.bridges.push(br);
      if (ch.bridgeRails) for (const rl of ch.bridgeRails) osm.bridgeRails.push(rl);
      if (ch.waters) for (const wt of ch.waters) osm.waters.push(wt);
    };

    if (osm.macroChunks) {
      for (const mc of osm.macroChunks.values()) ingestChunk(mc);
    }
    for (const ch of osm.chunks.values()) ingestChunk(ch);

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

    // 嚴格過濾出「非深水、非橋下」的安全乾燥道路點，杜絕車輛或玩家生成在淡水河水裡頂到台北橋底！
    const isSafeGroundSpot = (sp) => {
      if (!sp) return false;
      const tY = this.getTerrainY ? this.getTerrainY(sp.x, sp.y) : 0;
      if (this.isInDeepWater && this.isInDeepWater(sp.x, sp.y, tY)) return false;
      const bY = this.getBridgeY ? this.getBridgeY(sp.x, sp.y, null) : null;
      if (bY !== null && bY > tY + 0.9) return false;
      return true;
    };
    const safeSpots = osm.roadSpots.filter(isSafeGroundSpot);
    const poolBase = safeSpots.length > 0 ? safeSpots : osm.roadSpots;
    const spots = poolBase.slice().sort((a, b) => (Math.hypot(a.x, a.y) - a.w * 2) - (Math.hypot(b.x, b.y) - b.w * 2));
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

    // 在街頭與玩家附近配置 5 組可撿取武器（經靜態碰撞避開路燈桿、植栽箱與牆面，絕不卡進路燈裡！）
    const weaponSpawns = ['pistol', 'smg', 'shotgun', 'pistol', 'smg'];
    for (let wi = 0; wi < weaponSpawns.length; wi++) {
      const rawSp = wi === 0
        ? { x: this.player.x + 68, y: this.player.y + 42 }
        : (spots[Math.min(spots.length - 1, Math.floor((wi + 1) * Math.max(2, spots.length / 7)))] || { x: centerSpot.x + 120 * wi, y: centerSpot.y - 60 });
      const wSafe = this.resolveCircleStatic(rawSp.x, rawSp.y, 18);
      this.spawnWeaponPickup(weaponSpawns[wi], wSafe.x, wSafe.y);
    }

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
      const nGy = this.getTerrainY ? this.getTerrainY(npc.x, npc.y) : 0;
      npc.y3d = nGy;
      if (npc.mesh) npc.mesh.position.set(to3DX(npc.x), nGy, to3DZ(npc.y));
    });
    if (typeof this.updateTerrainMesh === 'function') this.updateTerrainMesh(true);
    const pGy = this.getTerrainY ? this.getTerrainY(this.player.x, this.player.y) : 0;
    this.player.y3d = pGy;
    this.player.group.position.set(to3DX(this.player.x), pGy, to3DZ(this.player.y));
    this.camLookAt.set(to3DX(this.player.x), pGy + 1.5, to3DZ(this.player.y));
    for (const v of this.vehicles) {
      v.y3d = this.getTerrainY ? this.getTerrainY(v.x, v.y) : 0;
    }
  }

  // 每幀執行：依玩家即時位置無縫串流鄰近 OSM 街區、卸載遠方區塊並回收路人與車流
  updateOSMStreaming(dt) {
    const osm = this.osmMapData;
    if (!osm) return;

    // 動態原點重定位（Floating Origin）＋即時細分 DEM 海拔地形網格更新（全台灣 400km 無縫連通零抖動！）
    if (typeof this.rebaseFloatingOriginIfNeeded === 'function') this.rebaseFloatingOriginIfNeeded();
    if (typeof this.updateTerrainMesh === 'function') {
      this.updateTerrainMesh(false);
    } else if (this.osmGround) {
      const gx = Math.floor(to3DX(this.player.x) / 10) * 10;
      const gz = Math.floor(to3DZ(this.player.y) / 10) * 10;
      this.osmGround.position.set(gx, 0, gz);
    }

    osm.checkTimer -= dt;
    if (osm.checkTimer <= 0) {
      osm.checkTimer = 0.35;
      const pcx = Math.round(this.player.x / osm.chunkPx);
      const pcy = Math.round(this.player.y / osm.chunkPx);
      const pmx = Math.round(this.player.x / osm.macroPx);
      const pmy = Math.round(this.player.y / osm.macroPx);

      // 1. 卸載距離過遠的建築區 (>2格 = 1.8km 外) 與公路骨幹區 (>2格 = 5.4km 外)，絕不誤刪車底公路！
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
      if (osm.macroChunks) {
        for (const [key, mc] of osm.macroChunks.entries()) {
          const mDist = Math.max(Math.abs(mc.cx - pmx), Math.abs(mc.cy - pmy));
          if (mDist > 2 && mc.status !== 'loading') {
            if (mc.group) {
              this.worldGroup.remove(mc.group);
              this.disposeObject3D(mc.group);
            }
            osm.macroChunks.delete(key);
            unloaded = true;
          }
        }
      }
      if (unloaded) {
        this._rebuildOSMIndexes();
        this._updateOsmStreamPill();
      }

      // 2. 優先預載「行車前方 1.08km 連續公路・橋樑・河川骨幹」，再補齊周邊 360m 建築群（錯峰節流不觸發 429 限流！）
      const now = performance.now();
      if (osm.inFlightCount < 1 && now - osm.lastFetchAt > 420) {
        const veh = this.player.inVehicle;
        const predVx = veh ? veh.vx : Math.sin(this.player.facing) * 240;
        const predVy = veh ? veh.vy : Math.cos(this.player.facing) * 240;
        const lookAheadX = this.player.x + predVx * 4.0;
        const lookAheadY = this.player.y + predVy * 4.0;

        // 2a. 優先檢查 3×3 連續公路骨幹（覆蓋 3.24km × 3.24km，確保車頭前方數公里公路永遠連貫！）
        const macroCands = [];
        if (osm.macroChunks) {
          for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
              const mx = pmx + dx, my = pmy + dy;
              const key = this._osmChunkKey(mx, my);
              const mc = osm.macroChunks.get(key);
              if (mc && (mc.status === 'ready' || mc.status === 'loading')) continue;
              if (mc && mc.status === 'retry' && now < mc.retryAt) continue;
              const centerX = mx * osm.macroPx, centerY = my * osm.macroPx;
              const dist = Math.hypot(centerX - this.player.x, centerY - this.player.y);
              if ((dx === 0 && dy === 0) || dist < osm.macroPx * 1.45) {
                macroCands.push({ mx, my, priority: Math.hypot(centerX - lookAheadX, centerY - lookAheadY) });
              }
            }
          }
        }
        if (macroCands.length > 0) {
          macroCands.sort((a, b) => a.priority - b.priority);
          this._fetchMacroRoadChunk(macroCands[0].mx, macroCands[0].my);
        } else {
          // 2b. 公路骨幹都就緒後，依序無縫補齊 3×3 建築與地貌細節區塊（僅在其所屬 1.08km 公路骨幹已就緒時才建立，確保 100% 車道淨空！）
          const bldgCands = [];
          for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
              const cx = pcx + dx, cy = pcy + dy;
              const parentMx = Math.round(cx / 3), parentMy = Math.round(cy / 3);
              const parentMacro = osm.macroChunks ? osm.macroChunks.get(this._osmChunkKey(parentMx, parentMy)) : null;
              if (!parentMacro || parentMacro.status !== 'ready') continue;
              const key = this._osmChunkKey(cx, cy);
              const ch = osm.chunks.get(key);
              if (ch && (ch.status === 'ready' || ch.status === 'loading')) continue;
              if (ch && ch.status === 'retry' && now < ch.retryAt) continue;
              const centerX = cx * osm.chunkPx, centerY = cy * osm.chunkPx;
              const dist = Math.hypot(centerX - this.player.x, centerY - this.player.y);
              if ((dx === 0 && dy === 0) || dist < osm.chunkPx * 1.45) {
                bldgCands.push({ cx, cy, priority: Math.hypot(centerX - lookAheadX, centerY - lookAheadY) });
              }
            }
          }
          if (bldgCands.length > 0) {
            bldgCands.sort((a, b) => a.priority - b.priority);
            this._fetchOSMChunk(bldgCands[0].cx, bldgCands[0].cy);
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
        if (d <= 420 || d >= 1250) return false;
        const tY = this.getTerrainY ? this.getTerrainY(sp.x, sp.y) : 0;
        if (this.isInDeepWater && this.isInDeepWater(sp.x, sp.y, tY)) return false;
        const bY = this.getBridgeY ? this.getBridgeY(sp.x, sp.y, null) : null;
        if (bY !== null && bY > tY + 0.9) return false;
        return true;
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
    this.weaponPickups = [];
    this.policeBeacon = null;
    if (this.skyMesh) this.skyMesh.visible = true;

    // 建立可跟隨玩家無限延展的 3D 高精度細分海拔地形網格（都市採台北鋪面、山區陽明山／清境自動切換翠綠草坡自然貼圖！）
    this._osmUrbanGroundTex = TextureFactory.taipeiPaving().clone();
    this._osmUrbanGroundTex.repeat.set(320 / 7, 320 / 7);
    this._osmUrbanGroundTex.needsUpdate = true;
    this._osmMountainGroundTex = TextureFactory.grass().clone();
    this._osmMountainGroundTex.repeat.set(320 / 12, 320 / 12);
    this._osmMountainGroundTex.needsUpdate = true;
    const startMountain = (osm.baseElevM !== undefined && osm.baseElevM >= 40);
    const terrainGeo = new THREE.PlaneGeometry(320, 320, 60, 60);
    terrainGeo.rotateX(-Math.PI / 2);
    this.osmGround = new THREE.Mesh(
      terrainGeo,
      new THREE.MeshStandardMaterial({
        map: startMountain ? this._osmMountainGroundTex : this._osmUrbanGroundTex,
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.94
      })
    );
    this._osmGroundIsMountain = startMountain;
    this.osmGround.position.set(0, 0, 0);
    this.osmGround.receiveShadow = true;
    this.worldGroup.add(this.osmGround);
    this._terrainDirty = true;
    if (typeof this.updateTerrainMesh === 'function') this.updateTerrainMesh(true);

    // 重建所有已快取的 OSM 公路骨幹與建築區塊
    if (osm.macroChunks) {
      for (const mc of osm.macroChunks.values()) {
        if (mc.group) this.worldGroup.add(mc.group);
      }
    }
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
    this.weaponPickups = [];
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
