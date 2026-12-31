// ==================== GTA 風格全螢幕可展開互動式台灣實景大地圖（點擊左下小地圖 或 按 [M] 展開！） ====================

attachEngineMethods(class GtaFullMapMixin {
  initFullMap() {
    this._fullMapOpen = false;
    this._fullMapCanvas = document.getElementById('fullMapCanvas');
    this._fullMapCtx = this._fullMapCanvas ? this._fullMapCanvas.getContext('2d') : null;
    this._fullMapTiles = new Map(); // "z/x/y" -> { img, loaded }
    this._fullMapState = {
      centerLat: 25.0423,
      centerLon: 121.5068,
      zoom: 14.5, // 7 (全台灣) ~ 18 (單一街廓)
      dragging: false,
      movedPx: 0,
      lastX: 0,
      lastY: 0,
      hoverLat: null,
      hoverLon: null,
      hoverLabel: '',
      pinLat: null,
      pinLon: null,
      pinLabel: ''
    };
    this._fullMapRaf = null;
    this._bindFullMapEvents();
  }

  _latLonToMercatorPx(lat, lon, zoom) {
    const scale = 256 * Math.pow(2, zoom);
    const x = ((lon + 180) / 360) * scale;
    const sinLat = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
    const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
    return { x, y };
  }

  _mercatorPxToLatLon(px, py, zoom) {
    const scale = 256 * Math.pow(2, zoom);
    const lon = (px / scale) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * py) / scale;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat, lon };
  }

  _getFullMapTile(z, tx, ty) {
    const maxT = Math.pow(2, z);
    if (ty < 0 || ty >= maxT) return null;
    const wrapX = ((tx % maxT) + maxT) % maxT;
    const key = `${z}/${wrapX}/${ty}`;
    const cached = this._fullMapTiles.get(key);
    if (cached) return cached;
    // 限制圖磚快取上限避免記憶體膨脹
    if (this._fullMapTiles.size > 260) {
      const firstKey = this._fullMapTiles.keys().next().value;
      this._fullMapTiles.delete(firstKey);
    }
    const rec = { img: new Image(), loaded: false, err: false, triedFallback: false };
    rec.img.referrerPolicy = 'no-referrer';
    rec.img.onload = () => {
      rec.loaded = true;
      if (this._fullMapOpen) this._drawFullMapFrame();
    };
    rec.img.onerror = () => {
      if (!rec.triedFallback) {
        rec.triedFallback = true;
        // 備援：Esri 全球街道圖磚（免 API Key、無浮水印）
        rec.img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${ty}/${wrapX}`;
      } else {
        rec.err = true;
      }
    };
    // 主圖資：中華民國政府開放資料「內政部國土測繪中心・臺灣通用電子地圖 (NLSC WMTS)」免 Key、無浮水印、正體中文全台灣精細圖磚！
    rec.img.src = `https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/${z}/${ty}/${wrapX}`;
    this._fullMapTiles.set(key, rec);
    return rec;
  }

  openFullMap() {
    const modal = document.getElementById('fullMapModal');
    if (!modal || !this._fullMapCanvas) return;
    if (typeof this.clearAllKeys === 'function') this.clearAllKeys();
    if (document.pointerLockElement) {
      try { document.exitPointerLock(); } catch (e) {}
    }
    this._fullMapWasPaused = this.paused;
    this.paused = true;
    this._fullMapOpen = true;

    const cur = this._localToLatLon ? this._localToLatLon(this.player.x, this.player.y) : { lat: 25.0423, lon: 121.5068 };
    this._fullMapState.centerLat = cur.lat;
    this._fullMapState.centerLon = cur.lon;
    this._fullMapState.zoom = 15.2;
    if (this.taiwanNav) {
      this._fullMapState.pinLat = this.taiwanNav.lat;
      this._fullMapState.pinLon = this.taiwanNav.lon;
      this._fullMapState.pinLabel = this.taiwanNav.label;
    }

    modal.classList.remove('hidden');
    this._resizeFullMapCanvas();
    this._updateFullMapButtons();
    this._startFullMapLoop();
  }

  closeFullMap() {
    if (typeof this.clearAllKeys === 'function') this.clearAllKeys();
    const modal = document.getElementById('fullMapModal');
    if (modal) modal.classList.add('hidden');
    this._fullMapOpen = false;
    if (this._fullMapRaf) {
      cancelAnimationFrame(this._fullMapRaf);
      this._fullMapRaf = null;
    }
    if (!this._fullMapWasPaused && this.running) {
      this.paused = false;
    }
  }

  toggleFullMap() {
    if (this._fullMapOpen) this.closeFullMap();
    else this.openFullMap();
  }

  _resizeFullMapCanvas() {
    const c = this._fullMapCanvas;
    if (!c || !c.parentElement) return;
    const rect = c.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.max(320, Math.floor(rect.width * dpr));
    c.height = Math.max(240, Math.floor(rect.height * dpr));
    this._fullMapDpr = dpr;
    this._drawFullMapFrame();
  }

  _startFullMapLoop() {
    if (this._fullMapRaf) cancelAnimationFrame(this._fullMapRaf);
    const tick = () => {
      if (!this._fullMapOpen) return;
      this._drawFullMapFrame();
      this._fullMapRaf = requestAnimationFrame(tick);
    };
    this._fullMapRaf = requestAnimationFrame(tick);
  }

  _updateFullMapButtons() {
    const tpBtn = document.getElementById('fullMapTeleportBtn');
    const clrBtn = document.getElementById('fullMapClearNavBtn');
    const hasPin = this._fullMapState.pinLat !== null;
    if (tpBtn) tpBtn.disabled = !hasPin;
    if (clrBtn) clrBtn.disabled = !this.taiwanNav && !hasPin;
  }

  _bindFullMapEvents() {
    const c = this._fullMapCanvas;
    if (!c) return;

    window.addEventListener('resize', () => {
      if (this._fullMapOpen) this._resizeFullMapCanvas();
    });

    const screenToLatLon = (clientX, clientY) => {
      const rect = c.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const st = this._fullMapState;
      const centerMerc = this._latLonToMercatorPx(st.centerLat, st.centerLon, st.zoom);
      const px = centerMerc.x + (sx - rect.width * 0.5);
      const py = centerMerc.y + (sy - rect.height * 0.5);
      return this._mercatorPxToLatLon(px, py, st.zoom);
    };

    c.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const st = this._fullMapState;
      st.dragging = true;
      st.movedPx = 0;
      st.lastX = e.clientX;
      st.lastY = e.clientY;
    });

    window.addEventListener('mousemove', (e) => {
      if (!this._fullMapOpen) return;
      const st = this._fullMapState;
      if (st.dragging) {
        const dx = e.clientX - st.lastX;
        const dy = e.clientY - st.lastY;
        st.movedPx += Math.hypot(dx, dy);
        st.lastX = e.clientX;
        st.lastY = e.clientY;
        const centerMerc = this._latLonToMercatorPx(st.centerLat, st.centerLon, st.zoom);
        const next = this._mercatorPxToLatLon(centerMerc.x - dx, centerMerc.y - dy, st.zoom);
        st.centerLat = Math.max(21.4, Math.min(25.6, next.lat));
        st.centerLon = Math.max(119.0, Math.min(122.4, next.lon));
      } else {
        const rect = c.getBoundingClientRect();
        if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
          const ll = screenToLatLon(e.clientX, e.clientY);
          st.hoverLat = ll.lat;
          st.hoverLon = ll.lon;
          st.hoverLabel = this._findNearestTaiwanPresetLabel(ll.lat, ll.lon, st.zoom);
          this._updateFullMapCoordsBar();
        }
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (!this._fullMapOpen) return;
      const st = this._fullMapState;
      if (!st.dragging) return;
      st.dragging = false;
      // 視為點擊：在該位置落下 GTA GPS 導航標記並自動計算真實台灣公路路線！
      if (st.movedPx < 6) {
        const ll = screenToLatLon(e.clientX, e.clientY);
        const presetMatch = this._findNearestTaiwanPreset(ll.lat, ll.lon, st.zoom);
        const targetLat = presetMatch ? presetMatch.lat : ll.lat;
        const targetLon = presetMatch ? presetMatch.lon : ll.lon;
        const label = presetMatch
          ? presetMatch.name.split('（')[0]
          : `自訂標記 (${targetLat.toFixed(4)}, ${targetLon.toFixed(4)})`;
        st.pinLat = targetLat;
        st.pinLon = targetLon;
        st.pinLabel = label;
        if (typeof this.setTaiwanDestination === 'function') {
          this.setTaiwanDestination(targetLat, targetLon, label);
        }
        this._updateFullMapButtons();
      }
    });

    // 滑鼠滾輪以游標位置為中心無段縮放（街廓 ↔ 全台灣全景）
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const st = this._fullMapState;
      const before = screenToLatLon(e.clientX, e.clientY);
      const delta = -Math.sign(e.deltaY) * 0.7;
      st.zoom = Math.max(7.2, Math.min(18.0, st.zoom + delta));
      const rect = c.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const afterMerc = this._latLonToMercatorPx(before.lat, before.lon, st.zoom);
      const newCenter = this._mercatorPxToLatLon(afterMerc.x - (sx - rect.width * 0.5), afterMerc.y - (sy - rect.height * 0.5), st.zoom);
      st.centerLat = Math.max(21.4, Math.min(25.6, newCenter.lat));
      st.centerLon = Math.max(119.0, Math.min(122.4, newCenter.lon));
    }, { passive: false });

    // 控制列按鈕綁定
    const bindBtn = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', fn);
    };
    bindBtn('closeFullMapBtn', () => this.closeFullMap());
    bindBtn('fullMapZoomInBtn', () => {
      this._fullMapState.zoom = Math.min(18.0, this._fullMapState.zoom + 1.1);
    });
    bindBtn('fullMapZoomOutBtn', () => {
      this._fullMapState.zoom = Math.max(7.2, this._fullMapState.zoom - 1.1);
    });
    bindBtn('fullMapCenterPlayerBtn', () => {
      const cur = this._localToLatLon ? this._localToLatLon(this.player.x, this.player.y) : { lat: 25.0423, lon: 121.5068 };
      this._fullMapState.centerLat = cur.lat;
      this._fullMapState.centerLon = cur.lon;
      this._fullMapState.zoom = 15.5;
    });
    bindBtn('fullMapOverviewBtn', () => {
      this._fullMapState.centerLat = 23.75;
      this._fullMapState.centerLon = 120.95;
      this._fullMapState.zoom = 7.8;
    });
    bindBtn('fullMapClearNavBtn', () => {
      this._fullMapState.pinLat = null;
      this._fullMapState.pinLon = null;
      this._fullMapState.pinLabel = '';
      if (typeof this.clearTaiwanDestination === 'function') this.clearTaiwanDestination();
      this._updateFullMapButtons();
    });
    bindBtn('fullMapTeleportBtn', () => {
      const st = this._fullMapState;
      if (st.pinLat === null) return;
      const lat = st.pinLat, lon = st.pinLon, lbl = st.pinLabel || '台灣實景';
      this.closeFullMap();
      this.loadOSMArea(lat, lon, `${lbl}（全台灣實景）`);
    });
  }

  _findNearestTaiwanPreset(lat, lon, zoom) {
    if (typeof OSM_PRESETS === 'undefined') return null;
    const clickMerc = this._latLonToMercatorPx(lat, lon, zoom);
    let best = null, bestD = 22;
    for (const key of Object.keys(OSM_PRESETS)) {
      const p = OSM_PRESETS[key];
      const pm = this._latLonToMercatorPx(p.lat, p.lon, zoom);
      const d = Math.hypot(pm.x - clickMerc.x, pm.y - clickMerc.y);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  _findNearestTaiwanPresetLabel(lat, lon, zoom) {
    const p = this._findNearestTaiwanPreset(lat, lon, zoom);
    return p ? p.name.split('（')[0] : '';
  }

  _updateFullMapCoordsBar() {
    const el = document.getElementById('fullMapCoords');
    if (!el) return;
    const st = this._fullMapState;
    if (st.hoverLat === null) return;
    const cur = this._localToLatLon ? this._localToLatLon(this.player.x, this.player.y) : { lat: 25.0423, lon: 121.5068 };
    const dLat = (st.hoverLat - cur.lat) * 111.32;
    const dLon = (st.hoverLon - cur.lon) * 111.32 * Math.cos((cur.lat * Math.PI) / 180);
    const distKm = Math.hypot(dLat, dLon);
    const distStr = distKm >= 1 ? `${distKm.toFixed(1)} km` : `${Math.round(distKm * 1000)} m`;
    const tag = st.hoverLabel ? ` · 🎯 ${st.hoverLabel}` : '';
    el.textContent = `GPS ${st.hoverLat.toFixed(4)}, ${st.hoverLon.toFixed(4)} · 距目前位置 ${distStr}${tag}`;
  }

  _drawFullMapFrame() {
    const ctx = this._fullMapCtx;
    const c = this._fullMapCanvas;
    if (!ctx || !c) return;
    const dpr = this._fullMapDpr || 1;
    const w = c.width / dpr;
    const h = c.height / dpr;
    const st = this._fullMapState;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#09111c';
    ctx.fillRect(0, 0, w, h);

    const centerMerc = this._latLonToMercatorPx(st.centerLat, st.centerLon, st.zoom);
    const toScreen = (lat, lon) => {
      const m = this._latLonToMercatorPx(lat, lon, st.zoom);
      return { x: w * 0.5 + (m.x - centerMerc.x), y: h * 0.5 + (m.y - centerMerc.y) };
    };
    const localToScreen = (lx, ly) => {
      const ll = this._localToLatLon(lx, ly);
      return toScreen(ll.lat, ll.lon);
    };

    // 1. 繪製全台灣真實 OpenStreetMap 圖磚（套用 GTA V 暗黑戰術地圖濾鏡：免費免 Key、完整中文路名與海岸地形！）
    const tileZ = Math.max(7, Math.min(18, Math.round(st.zoom)));
    const tileScale = Math.pow(2, st.zoom - tileZ);
    const tileDrawSize = 256 * tileScale;
    const centerAtTileZ = this._latLonToMercatorPx(st.centerLat, st.centerLon, tileZ);
    const halfTilesX = Math.ceil((w * 0.5) / tileDrawSize) + 1;
    const halfTilesY = Math.ceil((h * 0.5) / tileDrawSize) + 1;
    const cTx = Math.floor(centerAtTileZ.x / 256);
    const cTy = Math.floor(centerAtTileZ.y / 256);

    ctx.save();
    ctx.filter = 'invert(92%) hue-rotate(180deg) brightness(0.84) contrast(1.14) saturate(0.75)';
    for (let dx = -halfTilesX; dx <= halfTilesX; dx++) {
      for (let dy = -halfTilesY; dy <= halfTilesY; dy++) {
        const tx = cTx + dx;
        const ty = cTy + dy;
        const rec = this._getFullMapTile(tileZ, tx, ty);
        const sx = w * 0.5 + (tx * 256 - centerAtTileZ.x) * tileScale;
        const sy = h * 0.5 + (ty * 256 - centerAtTileZ.y) * tileScale;
        if (rec && rec.loaded) {
          ctx.drawImage(rec.img, sx, sy, tileDrawSize + 0.6, tileDrawSize + 0.6);
        }
      }
    }
    ctx.restore();

    // 2. 疊加目前即時載入的 3D OSM 水域、道路、橋樑與建築輪廓（高縮放時顯示超清晰精準細節）
    if (this.osmMapData && st.zoom >= 13.5) {
      if (this.osmMapData.waters) {
        ctx.fillStyle = 'rgba(14, 116, 144, 0.45)';
        ctx.strokeStyle = 'rgba(14, 165, 233, 0.55)';
        for (const wt of this.osmMapData.waters) {
          ctx.beginPath();
          wt.pts.forEach((p, idx) => {
            const sp = localToScreen(p.x, p.y);
            if (idx === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          if (wt.kind === 'poly') { ctx.closePath(); ctx.fill(); }
          else { ctx.lineWidth = Math.max(2, (st.zoom - 12) * 2.5); ctx.stroke(); }
        }
      }
      ctx.lineCap = 'round';
      for (const r of this.osmMapData.roads) {
        ctx.strokeStyle = r.isBridge ? 'rgba(203, 213, 225, 0.72)' : 'rgba(100, 116, 139, 0.45)';
        ctx.lineWidth = Math.max(1.2, (r.width / 80) * (st.zoom - 12));
        ctx.beginPath();
        r.pts.forEach((p, idx) => {
          const sp = localToScreen(p.x, p.y);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        ctx.stroke();
      }
      if (st.zoom >= 15.0) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
        for (const b of this.osmMapData.buildings) {
          ctx.beginPath();
          b.pts.forEach((p, idx) => {
            const sp = localToScreen(p.x, p.y);
            if (idx === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // 3. 繪製全台灣 OSRM 青色連續公路導航路線！
    const nav = this.taiwanNav;
    if (nav) {
      ctx.save();
      ctx.strokeStyle = '#22d3ee';
      ctx.shadowColor = '#06b6d4';
      ctx.shadowBlur = 10;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      if (nav.routePts && nav.routePts.length >= 2) {
        nav.routePts.forEach((rp, idx) => {
          const sp = localToScreen(rp.x, rp.y);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
      } else {
        const curLL = this._localToLatLon(this.player.x, this.player.y);
        const s0 = toScreen(curLL.lat, curLL.lon);
        const s1 = toScreen(nav.lat, nav.lon);
        ctx.setLineDash([8, 6]);
        ctx.moveTo(s0.x, s0.y);
        ctx.lineTo(s1.x, s1.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 4. 繪製全台灣 13 大地標圖釘（全景縮放時優先顯示各縣市代表地標防擠成一團，放大後顯示全部細節地標！）
    if (typeof OSM_PRESETS !== 'undefined') {
      ctx.font = 'bold 11px "Noto Sans TC", sans-serif';
      const placedBoxes = [];
      const overviewHubs = new Set(['osm_ximen', 'osm_hsinchu', 'osm_fengjia', 'osm_sunmoon', 'osm_cingjing', 'osm_tainan', 'osm_kaohsiung', 'osm_kenting', 'osm_hualien']);
      const isOverview = st.zoom < 10.5;
      for (const key of Object.keys(OSM_PRESETS)) {
        if (isOverview && !overviewHubs.has(key)) continue;
        const p = OSM_PRESETS[key];
        const sp = toScreen(p.lat, p.lon);
        if (sp.x < -80 || sp.x > w + 80 || sp.y < -40 || sp.y > h + 40) continue;
        ctx.fillStyle = '#0284c7';
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        const shortName = p.name.split('（')[0];
        const tw = ctx.measureText(shortName).width;
        const bx = sp.x + 9, by = sp.y - 9, bw = tw + 12, bh = 19;
        const overlaps = placedBoxes.some(r => bx < r.x + r.w + 10 && bx + bw + 10 > r.x && by < r.y + r.h + 8 && by + bh + 8 > r.y);
        if (!overlaps) {
          placedBoxes.push({ x: bx, y: by, w: bw, h: bh });
          ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
          ctx.fillRect(bx, by, bw, bh);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
          ctx.lineWidth = 1;
          ctx.strokeRect(bx, by, bw, bh);
          ctx.fillStyle = '#e0f2fe';
          ctx.fillText(shortName, bx + 6, sp.y + 4);
        }
      }
    }

    // 5. 繪製附近載具、武器掉落點、活著的 NPC / 員警 與任務目標
    if (this.osmMapData && st.zoom >= 13.0) {
      for (const v of this.vehicles) {
        if (v === this.player.inVehicle) continue;
        const sp = localToScreen(v.x, v.y);
        ctx.fillStyle = v.isPoliceCar ? '#60a5fa' : (v.variant === 'taxi' ? '#facc15' : '#22d3ee');
        ctx.fillRect(sp.x - 3.5, sp.y - 3.5, 7, 7);
      }
      if (this.weaponPickups) {
        ctx.fillStyle = '#fb923c';
        for (const wp of this.weaponPickups) {
          const sp = localToScreen(wp.x, wp.y);
          ctx.beginPath();
          ctx.moveTo(sp.x, sp.y - 4.5); ctx.lineTo(sp.x + 4.5, sp.y); ctx.lineTo(sp.x, sp.y + 4.5); ctx.lineTo(sp.x - 4.5, sp.y);
          ctx.closePath(); ctx.fill();
        }
      }
      const copFlash = Math.sin(performance.now() * 0.012) > 0;
      for (const n of this.npcs) {
        if (n.ko) continue;
        const sp = localToScreen(n.x, n.y);
        ctx.fillStyle = n.isEnforcer ? (this.wantedStars > 0 ? (copFlash ? '#ef4444' : '#3b82f6') : '#3b82f6') : '#fbbf24';
        ctx.beginPath(); ctx.arc(sp.x, sp.y, 3.6, 0, Math.PI * 2); ctx.fill();
      }
      if (this.activeQuest) {
        const qSt = this.activeQuest.steps[this.activeQuest.stepIdx];
        if (qSt && qSt.targetX !== undefined) {
          const sp = localToScreen(qSt.targetX, qSt.targetY);
          const pulse = 7 + Math.sin(performance.now() * 0.007) * 2.5;
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(sp.x, sp.y, pulse, 0, Math.PI * 2); ctx.stroke();
        }
      }
    }

    // 6. 使用者點擊落下的 GTA GPS 目的地準星圖釘
    if (st.pinLat !== null) {
      const sp = toScreen(st.pinLat, st.pinLon);
      const pulse = 9 + Math.sin(performance.now() * 0.008) * 3;
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(sp.x, sp.y, pulse, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#a855f7';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (st.pinLabel) {
        ctx.font = 'bold 12px "Noto Sans TC", sans-serif';
        const txt = `📍 ${st.pinLabel}`;
        const tw = ctx.measureText(txt).width;
        ctx.fillStyle = 'rgba(8, 51, 68, 0.94)';
        ctx.fillRect(sp.x - tw * 0.5 - 8, sp.y - 30, tw + 16, 22);
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sp.x - tw * 0.5 - 8, sp.y - 30, tw + 16, 22);
        ctx.fillStyle = '#ecfeff';
        ctx.fillText(txt, sp.x - tw * 0.5, sp.y - 15);
      }
    }

    // 7. 繪製玩家即時方向箭頭（永遠清楚顯眼）
    const curLL = this._localToLatLon ? this._localToLatLon(this.player.x, this.player.y) : { lat: 25.0423, lon: 121.5068 };
    const pSp = toScreen(curLL.lat, curLL.lon);
    ctx.save();
    ctx.translate(pSp.x, pSp.y);
    ctx.rotate(-this.player.facing + Math.PI);
    ctx.fillStyle = this.player.inVehicle ? '#fbbf24' : '#34d399';
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(8, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }
});
