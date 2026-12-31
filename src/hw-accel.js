// ==================== 多核心 CPU Web Worker 加速池 + GPU 獨顯硬體效能控制 ====================

const HardwareAccel = {
  cpuCores: (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) ? navigator.hardwareConcurrency : 4,
  workers: [],
  workerBusy: [],
  taskQueue: [],
  pendingMap: new Map(),
  nextTaskId: 1,
  completedTasks: 0,
  cacheHits: 0,
  workerEnabled: false,
  gpuVendor: '偵測中...',
  gpuRenderer: '偵測中...',
  webglVersion: 'WebGL',
  isSoftwareGPU: false,
  profile: 'ultra_fps', // 'ultra_fps' | 'high_quality' | 'cinema_hdr'

  // 啟動多核心 CPU 背景 Web Worker 執行緒池（透過 Blob 建立，支援本機與線上零跨網域問題）
  initWorkers() {
    if (this.workers.length > 0 || typeof Worker === 'undefined' || typeof Blob === 'undefined') return;
    const workerCount = Math.min(4, Math.max(2, Math.floor(this.cpuCores / 2)));
    const workerSource = `
      self.onmessage = async (ev) => {
        const { id, type, payload } = ev.data || {};
        try {
          if (type === 'fetchAndCompactOSM') {
            const { endpoints, query } = payload;
            let rawEls = null;
            for (let i = 0; i < endpoints.length; i++) {
              try {
                const resp = await fetch(endpoints[i] + '?data=' + encodeURIComponent(query));
                if (!resp.ok) continue;
                const json = await resp.json();
                if (json && Array.isArray(json.elements)) {
                  rawEls = json.elements;
                  break;
                }
              } catch (e) {}
            }
            if (!rawEls || rawEls.length === 0) {
              self.postMessage({ id, ok: true, result: null });
              return;
            }
            const compact = [];
            for (let i = 0; i < rawEls.length; i++) {
              const el = rawEls[i];
              if (!el || !el.tags) continue;
              const t = el.tags;
              // 支援大型河川多邊形 Relation（如淡水河、基隆河、愛河水域邊界），讓大河呈現真實百公尺河寬！
              if (el.type === 'relation' && Array.isArray(el.members)) {
                const isWaterRel = t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir';
                if (!isWaterRel) continue;
                for (let mi = 0; mi < el.members.length; mi++) {
                  const mem = el.members[mi];
                  if (!mem || mem.role === 'inner' || !Array.isArray(mem.geometry) || mem.geometry.length < 3) continue;
                  const g = new Array(mem.geometry.length);
                  for (let k = 0; k < mem.geometry.length; k++) {
                    const p = mem.geometry[k];
                    g[k] = [Math.round(p.lat * 1e6) / 1e6, Math.round(p.lon * 1e6) / 1e6];
                  }
                  compact.push({
                    id: el.id * 100 + mi,
                    b: 0, hw: '', br: 0, ly: 0,
                    wt: 'riverbank', lu: '', lv: 0, hm: 0,
                    nm: t['name:zh'] || t.name || '',
                    g
                  });
                }
                continue;
              }
              if (el.type !== 'way' || !Array.isArray(el.geometry)) continue;
              const layerVal = parseInt(t.layer, 10) || 0;
              const minH = parseFloat(t['min_height']) || 0;
              const minLv = parseFloat(t['building:min_level']) || 0;
              // 排除地下建築 (layer<0 / underground) 與高架天橋／雨棚 (roof / canopy / bridge / min_height>=2.8)，避免把地下街與天橋蓋成路面實心高牆！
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
              const g = new Array(el.geometry.length);
              for (let k = 0; k < el.geometry.length; k++) {
                const p = el.geometry[k];
                g[k] = [Math.round(p.lat * 1e6) / 1e6, Math.round(p.lon * 1e6) / 1e6];
              }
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
                g
              });
            }
            self.postMessage({ id, ok: true, result: compact });
          } else if (type === 'decodeTerrariumDEM') {
            const rgba = new Uint8ClampedArray(payload.rgbaBuffer);
            const out = new Float32Array(65536);
            for (let i = 0, p = 0; i < 65536; i++, p += 4) {
              out[i] = (rgba[p] * 256 + rgba[p + 1] + rgba[p + 2] / 256) - 32768;
            }
            self.postMessage({ id, ok: true, result: out.buffer }, [out.buffer]);
          } else {
            self.postMessage({ id, ok: false, error: 'Unknown worker task' });
          }
        } catch (err) {
          self.postMessage({ id, ok: false, error: String(err) });
        }
      };
    `;
    try {
      const blob = new Blob([workerSource], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      for (let i = 0; i < workerCount; i++) {
        const w = new Worker(url);
        const idx = i;
        w.onmessage = (ev) => {
          const { id, ok, result, error } = ev.data || {};
          this.workerBusy[idx] = false;
          const p = this.pendingMap.get(id);
          if (p) {
            this.pendingMap.delete(id);
            this.completedTasks++;
            if (ok) p.resolve(result);
            else p.reject(new Error(error || 'Worker error'));
          }
          this._drainQueue();
        };
        w.onerror = () => {
          this.workerBusy[idx] = false;
          this._drainQueue();
        };
        this.workers.push(w);
        this.workerBusy.push(false);
      }
      URL.revokeObjectURL(url);
      this.workerEnabled = this.workers.length > 0;
    } catch (e) {
      this.workerEnabled = false;
    }
  },

  _drainQueue() {
    if (!this.workerEnabled || this.taskQueue.length === 0) return;
    for (let i = 0; i < this.workers.length; i++) {
      if (!this.workerBusy[i] && this.taskQueue.length > 0) {
        const job = this.taskQueue.shift();
        this.workerBusy[i] = true;
        this.pendingMap.set(job.id, { resolve: job.resolve, reject: job.reject });
        try {
          if (job.transfers && job.transfers.length > 0) {
            this.workers[i].postMessage({ id: job.id, type: job.type, payload: job.payload }, job.transfers);
          } else {
            this.workers[i].postMessage({ id: job.id, type: job.type, payload: job.payload });
          }
        } catch (err) {
          this.workerBusy[i] = false;
          this.pendingMap.delete(job.id);
          job.reject(err);
        }
      }
    }
  },

  runTask(type, payload, transfers = []) {
    if (!this.workerEnabled) this.initWorkers();
    if (!this.workerEnabled) return Promise.reject(new Error('Workers unavailable'));
    return new Promise((resolve, reject) => {
      const id = this.nextTaskId++;
      this.taskQueue.push({ id, type, payload, transfers, resolve, reject });
      this._drainQueue();
    });
  },

  // 偵測實際運作中的 GPU 型號與 WebGL 版本
  detectGPU(renderer) {
    if (!renderer || typeof renderer.getContext !== 'function') return;
    try {
      const gl = renderer.getContext();
      this.webglVersion = (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) ? 'WebGL 2.0' : 'WebGL 1.0';
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        this.gpuVendor = gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || 'Unknown';
        this.gpuRenderer = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || 'Unknown';
      } else {
        this.gpuVendor = gl.getParameter(gl.VENDOR) || 'GPU';
        this.gpuRenderer = gl.getParameter(gl.RENDERER) || 'WebGL Hardware Renderer';
      }
      this.isSoftwareGPU = /SwiftShader|llvmpipe|Microsoft Basic Render/i.test(this.gpuRenderer);
    } catch (e) {}
  }
};

// 掛載 CPU/GPU 硬體加速與畫質設定方法至 GameEngine3D
attachEngineMethods(class HardwareAccelMixin {
  initHardwareAccel() {
    HardwareAccel.initWorkers();
    HardwareAccel.detectGPU(this.renderer);
    this.updateHardwarePanel();
  }

  applyHardwareProfile(profileId) {
    HardwareAccel.profile = profileId;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const lbl = document.getElementById('perfModeLabel');
    const icon = document.getElementById('perfModeIcon');

    if (profileId === 'ultra_fps') {
      this.fastRender = true;
      this.maxPR = 1.0;
      this.qualityScale = 1.0;
      this.camera.far = 240;
      this._setShadowQuality(1024, THREE.PCFShadowMap);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = this.postfx ? this.postfx.exposure : 1.0;
      this.renderer.outputEncoding = THREE.sRGBEncoding;
      if (this.skyUniforms && this.skyUniforms.uDirectEncode) this.skyUniforms.uDirectEncode.value = 1.0;
      if (lbl) lbl.textContent = '極速獨顯';
      if (icon) icon.className = 'fa-solid fa-bolt text-emerald-400';
      this.showToast('⚡ 已切換「極速獨顯直繪」：1:1 原生解析度＋多核心 Worker，衝刺最高 FPS！', 'teal');
    } else if (profileId === 'high_quality') {
      this.fastRender = true;
      this.maxPR = Math.max(1.25, dpr);
      this.qualityScale = 1.0;
      this.camera.far = 300;
      this._setShadowQuality(2048, THREE.PCFSoftShadowMap);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = this.postfx ? this.postfx.exposure : 1.0;
      this.renderer.outputEncoding = THREE.sRGBEncoding;
      if (this.skyUniforms && this.skyUniforms.uDirectEncode) this.skyUniforms.uDirectEncode.value = 1.0;
      if (lbl) lbl.textContent = '高畫質GPU';
      if (icon) icon.className = 'fa-solid fa-microchip text-sky-400';
      this.showToast('🎨 已切換「高畫質 GPU 寫實」：超取樣抗鋸齒＋2048px 柔和陰影＋300m 遠景！', 'teal');
    } else {
      // cinema_hdr
      this.fastRender = false;
      this.maxPR = Math.max(1.25, dpr);
      this.qualityScale = 1.0;
      this.camera.far = 340;
      this._setShadowQuality(2048, THREE.PCFSoftShadowMap);
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.outputEncoding = THREE.LinearEncoding;
      if (this.skyUniforms && this.skyUniforms.uDirectEncode) this.skyUniforms.uDirectEncode.value = 0.0;
      if (this.postfx) this.postfx.bloomEnabled = true;
      if (lbl) lbl.textContent = '電影HDR';
      if (icon) icon.className = 'fa-solid fa-wand-magic-sparkles text-amber-400';
      this.showToast('✨ 已切換「電影級 HDR 泛光」：滿載獨顯著色器＋2048px 陰影＋雙層 Bloom！', 'amber');
    }

    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.maxPR * this.qualityScale);
    this.resize();
    this.updateHardwarePanel();
  }

  _setShadowQuality(mapSize, shadowType) {
    if (!this.dirLight || !this.renderer) return;
    if (this.renderer.shadowMap.type !== shadowType) {
      this.renderer.shadowMap.type = shadowType;
    }
    if (this.dirLight.shadow.mapSize.width !== mapSize) {
      this.dirLight.shadow.mapSize.width = mapSize;
      this.dirLight.shadow.mapSize.height = mapSize;
      if (this.dirLight.shadow.map) {
        this.dirLight.shadow.map.dispose();
        this.dirLight.shadow.map = null;
      }
      this.dirLight.shadow.needsUpdate = true;
    }
  }

  updateHardwarePanel() {
    const gpuEl = document.getElementById('hwGpuName');
    const cpuEl = document.getElementById('hwCpuInfo');
    const statsEl = document.getElementById('hwRenderStats');
    const warnEl = document.getElementById('hwSoftwareWarn');
    if (gpuEl) {
      gpuEl.textContent = `${HardwareAccel.gpuRenderer} (${HardwareAccel.webglVersion})`;
    }
    if (cpuEl) {
      const activeW = HardwareAccel.workerBusy.filter(Boolean).length;
      cpuEl.textContent = `${HardwareAccel.cpuCores} 執行緒 · ${HardwareAccel.workers.length} 個背景 Worker (${activeW} 忙碌 · 離線處理 ${HardwareAccel.completedTasks} 筆 · 快取秒載 ${HardwareAccel.cacheHits} 筆)`;
    }
    if (warnEl) {
      warnEl.classList.toggle('hidden', !HardwareAccel.isSoftwareGPU);
    }
    if (statsEl && this.renderer && this.renderer.info) {
      const info = this.renderer.info;
      const calls = info.render ? info.render.calls : 0;
      const tris = info.render ? info.render.triangles : 0;
      const ms = (this._lastFrameMs || 0).toFixed(1);
      const pr = (this.renderer.getPixelRatio() || 1).toFixed(2);
      statsEl.textContent = `Draw Calls: ${calls} · 三角面: ${(tris / 1000).toFixed(1)}K · 幀耗時: ${ms}ms · 像素比: ${pr}x`;
    }
    // 高亮目前選中的 GPU 畫質檔位
    document.querySelectorAll('[data-hw-profile]').forEach((btn) => {
      const active = btn.getAttribute('data-hw-profile') === HardwareAccel.profile;
      btn.className = active
        ? 'w-full text-left px-3 py-2 rounded-xl bg-emerald-900/85 border border-emerald-400 text-emerald-100 font-bold text-xs flex items-center justify-between'
        : 'w-full text-left px-3 py-2 rounded-xl bg-slate-900/75 hover:bg-slate-800 border border-slate-700 text-slate-300 font-bold text-xs flex items-center justify-between';
    });
  }
});
