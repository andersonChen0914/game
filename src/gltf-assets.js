// ==================== 2.8 GLTFLoader 外部 3D 模型資產管理器（支援骨骼複製、Draco 與熱替換） ====================
// 若您將自訂 .glb 放在同資料夾（如 ./models/human.glb），可直接填寫於此處優先載入：
const GLTF_CUSTOM_URLS = {
  human: '',
  human_female: '',
  alien: '',
  car: '',
  truck: '',
  prop: '',
  tree: ''
};

const GLTFAssetManager = {
  enabled: true,
  loader: null,
  dracoLoader: null,
  onSlotUpdated: null,
  _activeFileSlot: null,

  slots: {
    human: {
      label: '男性寫實真人角色',
      icon: '🧑',
      fitMode: 'height',
      targetSize: 2.12,
      rotY: 0,
      autoAxisRotY: 0,
      status: 'loading',
      sourceName: 'VALID 寫實真人 (.glb)',
      tris: 0,
      clips: [],
      template: null,
      animations: [],
      baseBox: null,
      urls: []
    },
    human_female: {
      label: '女性寫實真人角色',
      icon: '👩',
      fitMode: 'height',
      targetSize: 2.02,
      rotY: 0,
      autoAxisRotY: 0,
      status: 'loading',
      sourceName: 'VALID 女性寫實真人 (.glb)',
      tris: 0,
      clips: [],
      template: null,
      animations: [],
      baseBox: null,
      urls: []
    },
    car: {
      label: '街頭轎跑車',
      icon: '🚗',
      fitMode: 'length',
      targetSize: 4.3,
      rotY: Math.PI,
      autoAxisRotY: 0,
      status: 'idle',
      sourceName: 'ferrari.glb',
      tris: 0,
      clips: [],
      template: null,
      animations: [],
      baseBox: null,
      urls: [
        'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r128/examples/models/gltf/ferrari.glb',
        'https://raw.githubusercontent.com/mrdoob/three.js/r128/examples/models/gltf/ferrari.glb',
        'https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Models@master/2.0/ToyCar/glTF-Binary/ToyCar.glb'
      ]
    },
    truck: {
      label: '街頭廂型貨車',
      icon: '🚚',
      fitMode: 'length',
      targetSize: 4.75,
      rotY: 0,
      autoAxisRotY: 0,
      status: 'idle',
      sourceName: 'CesiumMilkTruck.glb',
      tris: 0,
      clips: [],
      template: null,
      animations: [],
      baseBox: null,
      urls: [
        'https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Models@master/2.0/CesiumMilkTruck/glTF-Binary/CesiumMilkTruck.glb',
        'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Models/master/2.0/CesiumMilkTruck/glTF-Binary/CesiumMilkTruck.glb'
      ]
    },
    alien: {
      label: '外星真身型態',
      icon: '👽',
      fitMode: 'height',
      targetSize: 2.22,
      rotY: 0,
      autoAxisRotY: 0,
      status: 'procedural',
      sourceName: '有機外星真身（可替換 .glb）',
      tris: 0,
      clips: [],
      template: null,
      animations: [],
      baseBox: null,
      urls: []
    },
    prop: {
      label: '擬態盆栽物件',
      icon: '🪴',
      fitMode: 'height',
      targetSize: 1.45,
      rotY: 0,
      autoAxisRotY: 0,
      status: 'procedural',
      sourceName: '內建程序化盆栽（可替換 .glb）',
      tris: 0,
      clips: [],
      template: null,
      animations: [],
      baseBox: null,
      urls: []
    },
    tree: {
      label: '景觀樹木',
      icon: '🌲',
      fitMode: 'height',
      targetSize: 4.2,
      rotY: 0,
      autoAxisRotY: 0,
      status: 'procedural',
      sourceName: '內建程序化松樹（可替換 .glb）',
      tris: 0,
      clips: [],
      template: null,
      animations: [],
      baseBox: null,
      urls: []
    }
  },

  init(onSlotUpdated) {
    this.onSlotUpdated = onSlotUpdated;
    if (typeof THREE.GLTFLoader !== 'function') {
      console.warn('THREE.GLTFLoader 未載入，將維持程序化幾何體模式。');
      for (const k of Object.keys(this.slots)) {
        if (this.slots[k].urls.length > 0) this.slots[k].status = 'error';
      }
      this._notifyUI();
      return false;
    }
    this.loader = new THREE.GLTFLoader();
    if (this.loader.setCrossOrigin) this.loader.setCrossOrigin('anonymous');

    if (typeof THREE.DRACOLoader === 'function') {
      this.dracoLoader = new THREE.DRACOLoader();
      this.dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.4.1/');
      this.loader.setDRACOLoader(this.dracoLoader);
    }
    if (typeof window.MeshoptDecoder !== 'undefined' && typeof this.loader.setMeshoptDecoder === 'function') {
      this.loader.setMeshoptDecoder(window.MeshoptDecoder);
    }
    return true;
  },

  isReady(slotKey) {
    const s = this.slots[slotKey];
    return !!(this.enabled && s && s.template && s.baseBox);
  },

  // 內建 r128 SkinnedMesh 骨骼深拷貝（等同 THREE.SkeletonUtils.clone，免額外腳本依賴）
  cloneSkinned(source) {
    const sourceLookup = new Map();
    const cloneLookup = new Map();
    const clone = source.clone();
    const parallelTraverse = (a, b, cb) => {
      cb(a, b);
      for (let i = 0; i < a.children.length; i++) {
        parallelTraverse(a.children[i], b.children[i], cb);
      }
    };
    parallelTraverse(source, clone, (srcNode, clnNode) => {
      sourceLookup.set(clnNode, srcNode);
      cloneLookup.set(srcNode, clnNode);
    });
    clone.traverse((node) => {
      if (!node.isSkinnedMesh) return;
      const clonedMesh = node;
      const sourceMesh = sourceLookup.get(node);
      const sourceBones = sourceMesh.skeleton.bones;
      clonedMesh.skeleton = sourceMesh.skeleton.clone();
      clonedMesh.bindMatrix.copy(sourceMesh.bindMatrix);
      clonedMesh.skeleton.bones = sourceBones.map((bone) => cloneLookup.get(bone));
      clonedMesh.bind(clonedMesh.skeleton, clonedMesh.bindMatrix);
    });
    return clone;
  },

  // 精確計算含骨骼蒙皮變換後的真實世界座標包圍盒（避免 Mixamo 0.01 公分比例縮放失準）
  computeTrueBounds(root, animations) {
    let tempMixer = null;
    if (animations && animations.length > 0) {
      const idle = animations.find(a => /idle|stand|walk/i.test(a.name)) || animations[0];
      tempMixer = new THREE.AnimationMixer(root);
      const act = tempMixer.clipAction(idle);
      act.play();
      tempMixer.update(0);
    }
    root.updateMatrixWorld(true);

    const box = new THREE.Box3();
    let tris = 0;
    const vPos = new THREE.Vector3();
    const vAcc = new THREE.Vector3();
    const vTmp = new THREE.Vector3();
    const vIdx4 = new THREE.Vector4();
    const vWgt4 = new THREE.Vector4();
    const postMat = new THREE.Matrix4();

    root.traverse((mesh) => {
      if (!mesh.isMesh || !mesh.geometry || !mesh.geometry.attributes.position) return;
      const pos = mesh.geometry.attributes.position;
      const idx = mesh.geometry.index;
      tris += idx ? Math.round(idx.count / 3) : Math.round(pos.count / 3);

      const step = Math.max(1, Math.floor(pos.count / 350));
      const getNormDiv = (attr) => {
        if (!attr || !attr.normalized || !attr.array) return 1;
        const a = attr.array;
        if (a instanceof Uint8Array) return 255;
        if (a instanceof Int8Array) return 127;
        if (a instanceof Uint16Array) return 65535;
        if (a instanceof Int16Array) return 32767;
        return 1;
      };
      const posDiv = getNormDiv(pos);

      if (mesh.isSkinnedMesh && mesh.skeleton && mesh.geometry.attributes.skinIndex && mesh.geometry.attributes.skinWeight) {
        const bones = mesh.skeleton.bones;
        const inverses = mesh.skeleton.boneInverses;
        const boneMats = bones.map((b, bi) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, inverses[bi]));
        postMat.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
        const sIdx = mesh.geometry.attributes.skinIndex;
        const sWgt = mesh.geometry.attributes.skinWeight;

        for (let i = 0; i < pos.count; i += step) {
          vPos.fromBufferAttribute(pos, i);
          if (posDiv !== 1) vPos.divideScalar(posDiv);
          vPos.applyMatrix4(mesh.bindMatrix);
          vIdx4.fromBufferAttribute(sIdx, i);
          vWgt4.fromBufferAttribute(sWgt, i);
          const idxs = [vIdx4.x, vIdx4.y, vIdx4.z, vIdx4.w];
          const wgts = [vWgt4.x, vWgt4.y, vWgt4.z, vWgt4.w];
          vAcc.set(0, 0, 0);
          let wSum = 0;
          for (let c = 0; c < 4; c++) {
            const w = wgts[c];
            if (w > 1e-5) {
              const bi = idxs[c];
              if (boneMats[bi]) {
                vTmp.copy(vPos).applyMatrix4(boneMats[bi]);
                vAcc.addScaledVector(vTmp, w);
                wSum += w;
              }
            }
          }
          if (wSum > 1e-5) {
            // 歸一化權重總和，相容 EXT_meshopt_compression / Uint8 量化權重（0..255）
            vAcc.divideScalar(wSum);
            vAcc.applyMatrix4(postMat);
            box.expandByPoint(vAcc);
          } else {
            vPos.fromBufferAttribute(pos, i);
            if (posDiv !== 1) vPos.divideScalar(posDiv);
            vPos.applyMatrix4(mesh.matrixWorld);
            box.expandByPoint(vPos);
          }
        }
      } else {
        for (let i = 0; i < pos.count; i += step) {
          vPos.fromBufferAttribute(pos, i);
          if (posDiv !== 1) vPos.divideScalar(posDiv);
          vPos.applyMatrix4(mesh.matrixWorld);
          box.expandByPoint(vPos);
        }
      }
    });

    if (tempMixer) {
      tempMixer.stopAllAction();
      tempMixer.uncacheRoot(root);
    }
    if (box.isEmpty()) {
      box.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1.8, 0.5));
    }
    return { box, tris };
  },

  _prepareTemplate(slotKey, gltf, sourceName) {
    const slot = this.slots[slotKey];
    if (!slot) return;

    gltf.scene.traverse((obj) => {
      if (obj.isSkinnedMesh) {
        obj.frustumCulled = false;
      }
      if (obj.isMesh) {
        if (obj.geometry) {
          obj.geometry.userData = obj.geometry.userData || {};
          obj.geometry.userData.sharedGLTF = true;
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          m.userData = m.userData || {};
          m.userData.sharedGLTF = true;
          for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']) {
            if (m[k]) {
              m[k].userData = m[k].userData || {};
              m[k].userData.sharedGLTF = true;
              m[k].anisotropy = TextureFactory.maxAniso;
            }
          }
        }
      }
    });

    const { box, tris } = this.computeTrueBounds(gltf.scene, gltf.animations);
    const size = new THREE.Vector3();
    box.getSize(size);

    // 車輛若長軸沿 X 軸（如 CesiumMilkTruck），自動轉向對齊 Z 軸車頭方向
    if (slot.fitMode === 'length' && size.x > size.z * 1.15) {
      slot.autoAxisRotY = -Math.PI / 2;
    } else {
      slot.autoAxisRotY = 0;
    }

    slot.template = gltf.scene;
    slot.animations = gltf.animations || [];
    slot.clips = slot.animations.map(a => a.name);
    slot.baseBox = box;
    slot.tris = tris;
    slot.sourceName = sourceName;
    slot.status = 'loaded';

    if (this.onSlotUpdated) this.onSlotUpdated(slotKey);
    this._notifyUI();
  },

  loadSlotWithFallback(slotKey, urlList, sourceLabel = '') {
    if (!this.loader) return Promise.resolve(false);
    const slot = this.slots[slotKey];
    if (!slot || !urlList || urlList.length === 0) return Promise.resolve(false);

    slot.status = 'loading';
    this._notifyUI();

    return new Promise((resolve) => {
      const tryIdx = (idx) => {
        if (idx >= urlList.length) {
          slot.status = slot.template ? 'loaded' : 'error';
          this._notifyUI();
          resolve(false);
          return;
        }
        const url = urlList[idx];
        const label = sourceLabel || url.split('/').pop().split('?')[0] || slotKey;
        this.loader.load(
          url,
          (gltf) => {
            this._prepareTemplate(slotKey, gltf, label);
            resolve(true);
          },
          undefined,
          (err) => {
            console.warn(`[GLTFLoader] ${slotKey} 載入失敗 (${url})，嘗試備援來源...`, err);
            tryIdx(idx + 1);
          }
        );
      };
      tryIdx(0);
    });
  },

  preloadDefaults() {
    if (!this.loader) return Promise.resolve();
    const tasks = [];
    for (const [key, slot] of Object.entries(this.slots)) {
      const custom = (GLTF_CUSTOM_URLS[key] || '').trim();
      const list = custom ? [custom, ...slot.urls] : [...slot.urls];
      if (list.length > 0) {
        tasks.push(this.loadSlotWithFallback(key, list));
      }
    }
    // 自動從 Google/UCF VALID 寫實真人庫同時載入「亞裔男性」與「亞裔女性」真實比例 3D 人類 .glb（徹底告別大頭卡通假人！）
    const needMale = !(GLTF_CUSTOM_URLS.human || '').trim();
    const needFemale = !(GLTF_CUSTOM_URLS.human_female || '').trim();
    if (needMale || needFemale) {
      const base = 'https://cdn.jsdelivr.net/gh/c-frame/valid-avatars-glb@c539a28/';
      const resolveValidUrls = (pick) => {
        const clean = pick.replace(/^\.?\//, '');
        return /^https?:\/\//i.test(clean)
          ? [clean]
          : (clean.includes('/') ? [base + clean] : [base + 'avatars/' + clean, base + clean]);
      };
      const validTask = fetch(base + 'avatars.json')
        .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(data => {
          const found = [];
          const collect = (v) => {
            if (typeof v === 'string' && /\.glb$/i.test(v)) found.push(v);
            else if (Array.isArray(v)) v.forEach(collect);
            else if (v && typeof v === 'object') Object.values(v).forEach(collect);
          };
          collect(data);
          const subTasks = [];
          if (needMale) {
            const pickM =
              found.find(u => /asian/i.test(u) && /_m_|male|man/i.test(u) && !/female|woman/i.test(u)) ||
              found.find(u => /male|man|_m_/i.test(u) && !/female|woman/i.test(u)) ||
              found.find(u => !/female|woman|girl/i.test(u)) ||
              found[0];
            if (pickM) subTasks.push(this.loadSlotWithFallback('human', resolveValidUrls(pickM)));
            else { this.slots.human.status = 'procedural'; this._notifyUI(); }
          }
          if (needFemale) {
            const pickF =
              found.find(u => /asian/i.test(u) && /female|woman|_f_/i.test(u)) ||
              found.find(u => /female|woman|_f_/i.test(u)) ||
              found.find(u => /girl/i.test(u));
            const fallbackGirl = [
              'https://assets.babylonjs.com/meshes/HVGirl.glb',
              'https://cdn.jsdelivr.net/gh/BabylonJS/Assets@master/meshes/HVGirl.glb'
            ];
            const fUrls = pickF ? [...resolveValidUrls(pickF), ...fallbackGirl] : fallbackGirl;
            subTasks.push(this.loadSlotWithFallback('human_female', fUrls));
          }
          return Promise.all(subTasks);
        })
        .catch(() => {
          if (needMale) this.slots.human.status = 'procedural';
          if (needFemale) {
            return this.loadSlotWithFallback('human_female', [
              'https://assets.babylonjs.com/meshes/HVGirl.glb',
              'https://cdn.jsdelivr.net/gh/BabylonJS/Assets@master/meshes/HVGirl.glb'
            ]);
          }
          this._notifyUI();
          return false;
        });
      tasks.push(validTask);
    }
    return Promise.all(tasks);
  },

  loadFromFile(slotKey, file) {
    if (!this.loader || !file) return;
    const blobUrl = URL.createObjectURL(file);
    const slot = this.slots[slotKey];
    if (!slot) return;
    slot.status = 'loading';
    this._notifyUI();

    this.loader.load(
      blobUrl,
      (gltf) => {
        URL.revokeObjectURL(blobUrl);
        // 自訂模型預設先歸零額外翻轉角，使用者可透過面板一鍵 90° 調整朝向
        slot.rotY = 0;
        this._prepareTemplate(slotKey, gltf, file.name);
      },
      undefined,
      (err) => {
        URL.revokeObjectURL(blobUrl);
        console.error(`[GLTFLoader] 本機檔案載入失敗 (${file.name}):`, err);
        slot.status = slot.template ? 'loaded' : 'error';
        this._notifyUI();
      }
    );
  },

  rotateSlot(slotKey) {
    const slot = this.slots[slotKey];
    if (!slot) return;
    slot.rotY = ((slot.rotY || 0) + Math.PI / 2) % (Math.PI * 2);
    if (this.onSlotUpdated) this.onSlotUpdated(slotKey);
    this._notifyUI();
  },

  instantiateSlot(slotKey) {
    if (!this.isReady(slotKey)) return null;
    const slot = this.slots[slotKey];
    const modelClone = this.cloneSkinned(slot.template);
    const box = slot.baseBox;
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const span = slot.fitMode === 'length'
      ? Math.max(size.x, size.z, 0.01)
      : Math.max(size.y, 0.01);
    const scale = slot.targetSize / span;

    modelClone.scale.setScalar(scale);
    modelClone.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);

    const pivot = new THREE.Group();
    pivot.rotation.y = (slot.autoAxisRotY || 0) + (slot.rotY || 0);
    pivot.add(modelClone);

    return {
      pivot,
      modelClone,
      animations: slot.animations,
      fittedHeight: size.y * scale
    };
  },

  _notifyUI() {
    const badge = document.getElementById('gltfStatusBadge');
    const modeBtn = document.getElementById('toggleGltfModeBtn');
    const listEl = document.getElementById('gltfSlotList');

    const vals = Object.values(this.slots);
    const loadingCount = vals.filter(s => s.status === 'loading').length;
    const loadedCount = vals.filter(s => s.template).length;

    if (badge) {
      if (!this.enabled) {
        badge.textContent = '已關閉';
        badge.className = 'px-1.5 py-0.5 text-[10px] rounded-full bg-slate-600 text-slate-200 font-mono-tech';
      } else if (loadingCount > 0) {
        badge.textContent = `${loadedCount}/${loadedCount + loadingCount}`;
        badge.className = 'px-1.5 py-0.5 text-[10px] rounded-full bg-amber-600 text-white font-mono-tech';
      } else if (loadedCount > 0) {
        badge.textContent = `${loadedCount} 已載入`;
        badge.className = 'px-1.5 py-0.5 text-[10px] rounded-full bg-emerald-600 text-white font-mono-tech';
      } else {
        badge.textContent = '程序化';
        badge.className = 'px-1.5 py-0.5 text-[10px] rounded-full bg-slate-600 text-white font-mono-tech';
      }
    }

    if (modeBtn) {
      modeBtn.textContent = this.enabled ? 'glTF 已啟用' : '程序化幾何體';
      modeBtn.className = this.enabled
        ? 'px-2 py-0.5 rounded-lg text-[11px] font-bold bg-emerald-900/80 text-emerald-200 border border-emerald-500/40 hover:bg-emerald-800'
        : 'px-2 py-0.5 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-300 border border-slate-600 hover:bg-slate-700';
    }

    if (!listEl) return;
    listEl.innerHTML = Object.entries(this.slots).map(([key, s]) => {
      const stBadge = s.status === 'loading'
        ? '<span class="text-amber-300 font-mono-tech">載入中...</span>'
        : (s.template
          ? `<span class="text-emerald-300 font-mono-tech">glTF ✓ · ${(s.tris / 1000).toFixed(1)}k 面${s.clips.length ? ` · ${s.clips.length} 動畫` : ''}</span>`
          : (s.status === 'error'
            ? '<span class="text-rose-400 font-mono-tech">離線備援</span>'
            : '<span class="text-slate-400 font-mono-tech">程序化預設</span>'));
      return `
        <div class="rounded-xl bg-slate-900/80 border border-slate-700/80 p-2.5 flex flex-col gap-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="font-bold text-slate-100">${s.icon} ${s.label}</span>
            ${stBadge}
          </div>
          <div class="text-[11px] text-slate-400 truncate" title="${s.sourceName}">來源：${s.sourceName}</div>
          <div class="flex items-center gap-1.5 pt-0.5">
            <button data-gltf-pick="${key}" class="px-2 py-1 rounded-lg bg-emerald-800/80 hover:bg-emerald-700 text-emerald-100 text-[11px] font-bold border border-emerald-500/40">
              <i class="fa-solid fa-file-import mr-1"></i>本機 .glb
            </button>
            <button data-gltf-rot="${key}" class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold border border-slate-600" title="將此類別模型旋轉 90 度修正車頭/角色朝向">
              ↻ 朝向 90°
            </button>
            <input data-gltf-url="${key}" type="text" placeholder="貼上 .glb 網址按 Enter"
                   class="flex-1 min-w-0 px-2 py-1 rounded-lg bg-slate-950/80 border border-slate-700 text-[11px] text-slate-200 placeholder-slate-500 focus:outline-none focus:border-emerald-400" />
          </div>
        </div>
      `;
    }).join('');
  }
};
