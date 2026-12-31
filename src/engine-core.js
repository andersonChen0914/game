// ==================== 4. 3D 主遊戲引擎 ====================
class GameEngine3D {
  constructor() {
    this.canvas = document.getElementById('gameCanvas');
    this.labelsLayer = document.getElementById('worldLabels');

    // Three.js 核心物件
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1220);
    this.scene.fog = new THREE.FogExp2(0x0b1220, 0.014);

    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(46, this.viewW / this.viewH, 0.6, 220);

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    // 原生 1:1 像素比避免 Windows 125%/150% 縮放造成內顯額外 56%~125% 像素填充負擔
    this.maxPR = 1.0;
    this.qualityScale = 1.0;
    this.fastRender = true; // 預設啟用「極速無上限」單通道 ACES 直繪，無鎖幀、零離屏後製開銷
    this.renderer.setPixelRatio(this.maxPR);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // 每幀同步陰影並配合 texel-snapping，徹底消除隔幀陰影閃爍與邊緣抖動！
    this.renderer.shadowMap.autoUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this._projVec = new THREE.Vector3();
    this._labelNodes = new Map();
    this._labelTimer = 0;
    this._hudTimer = 0;
    this._minimapTimer = 0;
    this._lightTimer = 0;

    TextureFactory.init(this.renderer);
    this.postfx = new PostFX(this.renderer);
    this.sharedResidueGeo = new THREE.SphereGeometry(0.32, 10, 10);
    this.sharedRumorGeo = null;
    this.sharedSparkGeo = new THREE.BoxGeometry(0.10, 0.10, 0.24);
    this.sharedSmokeGeo = new THREE.SphereGeometry(0.17, 7, 7);
    this.sharedBulletGeo = new THREE.BoxGeometry(0.08, 0.08, 0.68);
    this.sharedBulletMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    this.sharedPlayerBulletMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    this.sharedMuzzleGeo = new THREE.SphereGeometry(0.24, 6, 6);
    this.sharedMuzzleMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.92 });
    this.sharedBulletGeo.userData = { sharedGLTF: true };
    this.sharedBulletMat.userData = { sharedGLTF: true };
    this.sharedPlayerBulletMat.userData = { sharedGLTF: true };
    this.sharedMuzzleGeo.userData = { sharedGLTF: true };
    this.sharedMuzzleMat.userData = { sharedGLTF: true };
    this.sharedSparkMats = [
      new THREE.MeshBasicMaterial({ color: 0xfff3b0 }),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 }),
      new THREE.MeshBasicMaterial({ color: 0xf97316 })
    ];
    this.sharedSmokeMats = [
      new THREE.MeshBasicMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0.28, depthWrite: false }),
      new THREE.MeshBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.34, depthWrite: false })
    ];
    this.sharedSparkMats.forEach(m => { m.userData = { sharedGLTF: true }; });
    this.sharedSmokeMats.forEach(m => { m.userData = { sharedGLTF: true }; });
    this.sharedSparkGeo.userData = { sharedGLTF: true };
    this.sharedSmokeGeo.userData = { sharedGLTF: true };

    // 效能監測與動態解析度狀態
    const qp = new URLSearchParams(location.search);
    this.debugPerf = qp.has('debug');
    this._daylenOverride = Number(qp.get('daylen'));
    this._perfFrames = 0;
    this._perfLastSec = performance.now();
    this._perfHighStreak = 0;
    this._perfLowDowngraded = false;
    this._lastFrameMs = 0;
    this._fpsMeterEl = document.getElementById('fpsMeter');
    this._lastElapsed = 0;
    document.addEventListener('visibilitychange', () => {
      this._perfFrames = 0;
      this._perfLastSec = performance.now();
      this._perfHighStreak = 0;
    });

    // 射線點擊尋路
    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    // 3D 攝影機控制參數（預設 GTA 寫實低角度跟車視角，[V] 可切換俯視角）
    this.cameraMode = 'gta';  // 'gta' | 'orbit'
    this.camYaw = Math.PI;    // 水平旋轉角
    this.camPitch = 0.38;     // 俯仰角
    this.camDist = 12.6;      // 攝影機距離
    this.camLookAt = new THREE.Vector3(47, 1.8, 53);
    this.camShake = 0;
    this.userOrbitTimer = 0;
    this.isDragging = false;
    this.dragMoved = false;
    this.lastPointer = { x: 0, y: 0 };

    // 實體物理碰撞與動態物件狀態
    this.worldColliders = [];
    this.dynamicProps = [];
    this.impactParticles = [];
    this.bullets = [];
    this.weaponPickups = [];
    this.damageFlash = 0;
    this.osmMapData = null; // 若非 null，表示目前處於即時 OpenStreetMap 實景街區模式

    // 場景容器群組
    this.worldGroup = new THREE.Group();
    this.entityGroup = new THREE.Group();
    this.fxGroup = new THREE.Group();
    this.scene.add(this.worldGroup, this.entityGroup, this.fxGroup);

    // 動態光源參照
    this.hemiLight = null;
    this.dirLight = null;
    this.streetLampLights = [];
    this.lampBulbMat = null;
    this.windowMats = [];
    this.skyMesh = null;
    this.skyUniforms = null;
    this.envScene = null;
    this.pmrem = null;
    this.envRT = null;
    this.lastEnvUpdate = 0;
    this._envSunDir = new THREE.Vector3();
    this._envNight = -1;
    this._isNightLight = false;
    this._lightDir = new THREE.Vector3(0.4, 0.7, 0.5).normalize();
    this._cDayZenith = new THREE.Color(0x3d74c4);
    this._cDayHorizon = new THREE.Color(0xc9dcea);
    this._cDayGround = new THREE.Color(0x5a6068);
    this._cSunsetHorizon = new THREE.Color(0xff9e63);
    this._cSunsetSun = new THREE.Color(0xffb070);
    this._cDaySun = new THREE.Color(0xfff3e0);
    this._cNightZenith = new THREE.Color(0x03060f);
    this._cNightHorizon = new THREE.Color(0x0c1626);
    this._cNightGround = new THREE.Color(0x060a12);
    this._cMoonColor = new THREE.Color(0x8fb3ff);
    this._cTmp = new THREE.Color();
    this.policeBeacon = null;
    this.fountainParticles = [];
    this.stationBeacons = [];
    this.parkedCarSlots = [];
    this.vehicles = [];
    this.treeSlots = [];
    this.labDoorBars = null;
    this.labDoorMat = null;

    // 台灣開放世界 GTA 核心狀態
    this.running = false;
    this.paused = false;
    this.mode = 'town'; // 'town' | 'lab'
    this.day = 1;
    this.time = 0.34;
    // 真實舒適的日夜循環節奏：預設 600 秒（10 分鐘 = 完整 24 小時，不再幾十秒就忽明忽暗！）
    this.dayLengthSec = (this.debugPerf && Number.isFinite(this._daylenOverride) && this._daylenOverride >= 5)
      ? this._daylenOverride
      : 600;

    this.cash = 1500;
    this.wantedStars = 0;
    this.wantedHeat = 0;
    this.wantedCooldownTimer = 0;
    this.energyDiscount = 1.0;
    this.speedBoostTimer = 0;

    this.alert = 0;
    this.tech = 5;
    this.energy = 100;
    this.blackmailScore = 0;
    this.escapedLabCount = 0;

    this.activeQuest = null;
    this.completedQuests = new Set();
    this.totalQuestsCompleted = 0;
    this.legendModalShown = false;
    this.questBeacon = null;

    this.minimapCanvas = document.getElementById('minimapCanvas');
    this.minimapCtx = this.minimapCanvas ? this.minimapCanvas.getContext('2d') : null;

    this.mindVision = false;
    this.secrets = new Set();
    this.probedNpcs = new Set();
    this.sharedTechs = new Set();
    this.usedBlackmails = new Set();

    this.habits = { nightSabotage: 0, deepSocial: 0, panic: 0, techFlood: 0 };
    this.countermeasures = new Set();

    // 玩家狀態與 3D 容器
    this.player = {
      x: 940, y: 920,
      facing: 0,
      walkPhase: 0,
      speed: 210,
      radius: 20,
      hp: 100,
      maxHp: 100,
      lastDamageTime: 0,
      weapons: {},
      equippedWeapon: null,
      fireCd: 0,
      firingHeld: false,
      weaponMesh: null,
      form: 'human', // 'human' | 'prop' | 'true'
      inVehicle: null,
      disguiseId: null,
      disguiseName: '台灣街頭背包客',
      disguiseAvatar: '🕵️',
      disguiseFaction: 'citizen',
      propIcon: '🪴',
      moveTarget: null,
      group: new THREE.Group(),
      humanMesh: null,
      alienMesh: null,
      propMesh: null,
      mindRing: null
    };

    this.npcs = [];
    this.labNpcs = [];
    this.labState = { doorOpen: false, playedDumb: false, internRecruited: false, guardReduced: false };

    // 視覺特效陣列
    this.residues = [];
    this.rumorWaves = [];
    this.scanWaves = [];
    this.floatTexts = [];
    this.searchlights = [];
    this.moveMarker = null;
    this.selectRing = null;

    // 輸入狀態
    this.keys = {};
    this.nearestNpc = null;
    this.nearestStation = null;
    this.nearestVehicle = null;
    this.lastTime = 0;
    this.smallTalkCooldown = 0;
    this.doppelgangerActive = false;

    this._preloading = true;
    this._initialOsmPromise = null;

    this.setupLights();
    this.setupSky();
    this.setupPlayer3D();
    this.setupSharedMarkers();
    this.initBindings();
    if (typeof this.initHardwareAccel === 'function') this.initHardwareAccel();
    if (typeof this.initFullMap === 'function') this.initFullMap();
    this.resize();

    // 預先產生核心與 6 種台北街景 PBR 貼圖，避免進入街區串流瞬間主執行緒卡頓
    TextureFactory.asphalt();
    TextureFactory.taipeiPaving();
    TextureFactory.taipeiRoof();
    TextureFactory.taipeiAwning();
    for (let s = 0; s < 6; s++) TextureFactory.taipeiFacade(s);

    this.resetGame('town', false);

    // 初始化 GLTFLoader 並在背景非同步預載寫實 3D 角色與車輛，並執行進場前置等待與 Shader 暖機
    let gltfPromise = Promise.resolve();
    if (GLTFAssetManager.init((slotKey) => this.refreshSlotModels(slotKey))) {
      gltfPromise = GLTFAssetManager.preloadDefaults();
    }
    this._runInitialPreload(gltfPromise);
  }

  async _runInitialPreload(gltfPromise) {
    const withTimeout = (p, ms) => Promise.race([
      Promise.resolve(p).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, ms))
    ]);
    try {
      await Promise.all([
        withTimeout(this._initialOsmPromise, 12000),
        withTimeout(gltfPromise, 12000)
      ]);
    } catch (e) {}

    // Shader 預編譯與 2 幀離屏暖機渲染（讓所有材質、陰影與 PostFX 著色器先編譯上傳 GPU）
    try {
      this.updateCamera3D(0.016);
      this.updateDayNightLighting3D(true);
      this.renderer.compile(this.scene, this.camera);
      if (this.fastRender) {
        this.renderer.render(this.scene, this.camera);
        this.renderer.render(this.scene, this.camera);
      } else if (this.postfx) {
        this.postfx.render(this.scene, this.camera, 0);
        this.postfx.render(this.scene, this.camera, 0.016);
      }
    } catch (e) {
      console.warn('[Preload warm-up]', e);
    }

    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    this._preloading = false;
    this._perfFrames = 0;
    this._perfLastSec = performance.now();

    const btn = document.getElementById('startGameBtn');
    const icon = document.getElementById('startGameIcon');
    const label = document.getElementById('startGameLabel');
    if (icon) icon.className = 'fa-solid fa-play';
    if (label) label.textContent = '進入台灣街頭沙盒';
    if (btn) btn.disabled = false;
  }

  // ---------- 基礎光源建立 ----------
  setupLights() {
    this.hemiLight = new THREE.HemisphereLight(0xbcd4ff, 0x3b3326, 0.35);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xfff3e0, 2.2);
    this.dirLight.position.set(55, 48, 35);
    this.dirLight.castShadow = true;
    // 1024×1024 搭配緊湊陰影視錐 d=28：每公尺陰影精度幾乎不變，陰影繪製效能提升約 4 倍！
    this.dirLight.shadow.mapSize.width = 1024;
    this.dirLight.shadow.mapSize.height = 1024;
    this.dirLight.shadow.camera.near = 5;
    this.dirLight.shadow.camera.far = 120;
    const d = 28;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.dirLight.shadow.bias = -0.0004;
    this.dirLight.shadow.normalBias = 0.025;
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);
  }

  // ---------- 程序化大氣天空球與 PMREM 環境反射光照 ----------
  setupSky() {
    this.skyUniforms = {
      sunDir: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
      zenith: { value: this._cDayZenith.clone() },
      horizon: { value: this._cDayHorizon.clone() },
      groundCol: { value: this._cDayGround.clone() },
      sunColor: { value: this._cDaySun.clone() },
      discBoost: { value: 40.0 },
      uDirectEncode: { value: this.fastRender ? 1.0 : 0.0 },
      uExposure: { value: 1.0 }
    };

    const skyVert = `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `;
    const skyFrag = `
      uniform vec3 sunDir;
      uniform vec3 zenith;
      uniform vec3 horizon;
      uniform vec3 groundCol;
      uniform vec3 sunColor;
      uniform float discBoost;
      uniform float uDirectEncode;
      uniform float uExposure;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(horizon, zenith, pow(max(h, 0.0), 0.5));
        col = mix(col, groundCol, 1.0 - smoothstep(-0.15, 0.0, h));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        col += sunColor * (pow(s, 900.0) * discBoost + pow(s, 8.0) * 0.5);
        if (uDirectEncode > 0.5) {
          col *= uExposure;
          col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), 0.0, 1.0);
          col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `;

    const mainSkyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 16), mainSkyMat);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -1;
    this.scene.add(this.skyMesh);

    // 環境反射專用天空場景（使用內建 MeshBasicMaterial 以相容 r128 PMREMGenerator 的 RGBE 編碼）
    this.envScene = new THREE.Scene();
    this.envSkyGeo = new THREE.SphereGeometry(50, 32, 20);
    const vCount = this.envSkyGeo.attributes.position.count;
    this.envSkyGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(vCount * 3), 3));
    const envSkyMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    });
    const envSkyMesh = new THREE.Mesh(this.envSkyGeo, envSkyMat);
    this.envScene.add(envSkyMesh);

    this.envSunMat = new THREE.MeshBasicMaterial({ color: 0xfff3e0, fog: false });
    this.envSunMesh = new THREE.Mesh(new THREE.SphereGeometry(3.2, 12, 8), this.envSunMat);
    this.envScene.add(this.envSunMesh);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    // 啟動時一次性預烘焙白天／黃昏／夜晚 3 組環境反射貼圖，遊玩過程 0 次動態重算 PMREM（徹底消除每 2 秒一次的 GPU 頓挫！）
    this._envCache = {};
    this._bakeEnvPreset('day', new THREE.Vector3(0.4, 0.72, 0.5).normalize(), this._cDayZenith, this._cDayHorizon, this._cDayGround, this._cDaySun);
    this._bakeEnvPreset('sunset', new THREE.Vector3(0.82, 0.16, 0.54).normalize(), this._cDayZenith, this._cSunsetHorizon, this._cDayGround, this._cSunsetSun);
    this._bakeEnvPreset('night', new THREE.Vector3(0.2, -0.35, 0.5).normalize(), this._cNightZenith, this._cNightHorizon, this._cNightGround, new THREE.Color(0x000000));
    this._activeEnvKey = '';
    this.updateEnvMap(true, 0);
  }

  _bakeEnvPreset(key, sunDir, zenith, horizon, groundCol, sunColor) {
    if (!this.pmrem || !this.envScene || !this.skyUniforms) return;
    this.skyUniforms.sunDir.value.copy(sunDir);
    this.skyUniforms.zenith.value.copy(zenith);
    this.skyUniforms.horizon.value.copy(horizon);
    this.skyUniforms.groundCol.value.copy(groundCol);
    this.skyUniforms.sunColor.value.copy(sunColor);
    this._updateEnvSkyGeometry();
    this._envCache[key] = this.pmrem.fromScene(this.envScene, 0.02);
  }

  _updateEnvSkyGeometry() {
    if (!this.envSkyGeo || !this.skyUniforms) return;
    const pos = this.envSkyGeo.attributes.position;
    const colAttr = this.envSkyGeo.attributes.color;
    const sunDir = this.skyUniforms.sunDir.value;
    const zenith = this.skyUniforms.zenith.value;
    const horizon = this.skyUniforms.horizon.value;
    const ground = this.skyUniforms.groundCol.value;
    const sunCol = this.skyUniforms.sunColor.value;
    const smoothstep = (e0, e1, x) => {
      const k = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return k * k * (3 - 2 * k);
    };

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      const invLen = 1 / Math.hypot(vx, vy, vz);
      const dx = vx * invLen, dy = vy * invLen, dz = vz * invLen;

      const tSky = Math.pow(Math.max(dy, 0), 0.5);
      let r = horizon.r + (zenith.r - horizon.r) * tSky;
      let g = horizon.g + (zenith.g - horizon.g) * tSky;
      let b = horizon.b + (zenith.b - horizon.b) * tSky;

      const tGnd = 1 - smoothstep(-0.15, 0.0, dy);
      r += (ground.r - r) * tGnd;
      g += (ground.g - g) * tGnd;
      b += (ground.b - b) * tGnd;

      const s = Math.max(0, dx * sunDir.x + dy * sunDir.y + dz * sunDir.z);
      const glow = Math.pow(s, 8.0) * 0.5;
      r += sunCol.r * glow;
      g += sunCol.g * glow;
      b += sunCol.b * glow;

      colAttr.setXYZ(i, r, g, b);
    }
    colAttr.needsUpdate = true;

    if (this.envSunMesh && this.envSunMat) {
      const sunEnergy = sunCol.r + sunCol.g + sunCol.b;
      this.envSunMesh.visible = sunEnergy > 0.01 && sunDir.y > -0.1;
      this.envSunMesh.position.copy(sunDir).multiplyScalar(44);
      this.envSunMat.color.copy(sunCol).multiplyScalar(3.0);
    }
  }

  updateEnvMap(force = false, night = 0) {
    if (!this._envCache) return;
    if (this.mode === 'lab' && !force) return;
    const sunY = this.skyUniforms ? this.skyUniforms.sunDir.value.y : 0.5;
    const key = night > 0.55 ? 'night' : (sunY < 0.28 ? 'sunset' : 'day');
    if (!force && this._activeEnvKey === key) return;
    const rt = this._envCache[key] || this._envCache.day;
    if (rt) {
      this._activeEnvKey = key;
      this.envRT = rt;
      this.scene.environment = rt.texture;
    }
  }

  applyLabLighting() {
    if (this.skyMesh) this.skyMesh.visible = false;
    this.scene.background.setHex(0x0b1018);
    this.scene.fog.color.setHex(0x0b1018);
    this.scene.fog.density = 0.011;
    this.hemiLight.intensity = 0.7;
    this.dirLight.intensity = 0.55;
    this.dirLight.color.setHex(0xdbeafe);
    if (this.postfx) this.postfx.exposure = 1.1;
    if (this.renderer) this.renderer.toneMappingExposure = 1.1;
  }

  // ---------- 建立玩家 3D 三型態模型 ----------
  setupPlayer3D() {
    this.player.humanMesh = ModelFactory.createHumanMesh(0x0f766e, 0x5eead4, 'none');
    this.player.alienMesh = ModelFactory.createAlienMesh();
    this.player.propMesh = ModelFactory.createPropMesh(false);

    this.player.alienMesh.visible = false;
    this.player.propMesh.visible = false;

    // 讀心感應地面光圈（開啟讀心視野時顯示）
    const mindRingGeo = new THREE.RingGeometry(12.6, 13.0, 48);
    const mindRingMat = new THREE.MeshBasicMaterial({ color: 0x2dd4bf, side: THREE.DoubleSide, transparent: true, opacity: 0.45 });
    this.player.mindRing = new THREE.Mesh(mindRingGeo, mindRingMat);
    this.player.mindRing.rotation.x = -Math.PI / 2;
    this.player.mindRing.position.y = 0.08;
    this.player.mindRing.visible = false;

    this.player.group.add(this.player.humanMesh, this.player.alienMesh, this.player.propMesh, this.player.mindRing);
    this.scene.add(this.player.group);
  }

  setupSharedMarkers() {
    // 點擊尋路目標光環
    const mGeo = new THREE.RingGeometry(0.45, 0.65, 24);
    const mMat = new THREE.MeshBasicMaterial({ color: 0x5eead4, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
    this.moveMarker = new THREE.Mesh(mGeo, mMat);
    this.moveMarker.rotation.x = -Math.PI / 2;
    this.moveMarker.position.y = 0.09;
    this.moveMarker.visible = false;
    this.scene.add(this.moveMarker);

    // 最近可互動目標光環
    const sGeo = new THREE.RingGeometry(0.95, 1.15, 28);
    const sMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
    this.selectRing = new THREE.Mesh(sGeo, sMat);
    this.selectRing.rotation.x = -Math.PI / 2;
    this.selectRing.position.y = 0.1;
    this.selectRing.visible = false;
    this.scene.add(this.selectRing);

    // GTA 3D 任務 GPS 導航光柱
    this.questBeacon = new THREE.Group();
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 11, 20, 1, true), beamMat);
    beam.position.y = 5.5;
    const qRingMat = new THREE.MeshBasicMaterial({
      color: 0xfde047, transparent: true, opacity: 0.9, side: THREE.DoubleSide
    });
    const qRing = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.65, 28), qRingMat);
    qRing.rotation.x = -Math.PI / 2;
    qRing.position.y = 0.12;
    this.questBeacon.add(beam, qRing);
    this.questBeacon.userData = { beam, qRing };
    this.questBeacon.visible = false;
    this.scene.add(this.questBeacon);
  }

  disposeObject3D(root) {
    if (!root) return;
    const cachedTextures = new Set();
    for (const v of Object.values(TextureFactory.cache)) {
      if (!v) continue;
      if (v.isTexture) cachedTextures.add(v);
      else {
        if (v.map) cachedTextures.add(v.map);
        if (v.emissiveMap) cachedTextures.add(v.emissiveMap);
        if (v.rmMap) cachedTextures.add(v.rmMap);
      }
    }
    for (const v of Object.values(TextureFactory.facadeClones)) {
      if (!v) continue;
      if (v.map) cachedTextures.add(v.map);
      if (v.emissiveMap) cachedTextures.add(v.emissiveMap);
      if (v.rmMap) cachedTextures.add(v.rmMap);
    }
    root.traverse((obj) => {
      if (
        obj.geometry &&
        obj.geometry !== this.sharedResidueGeo &&
        obj.geometry !== this.sharedRumorGeo &&
        !(obj.geometry.userData && obj.geometry.userData.sharedGLTF)
      ) {
        obj.geometry.dispose();
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          for (const k of ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'aoMap', 'alphaMap']) {
            if (m[k] && !cachedTextures.has(m[k]) && !(m[k].userData && m[k].userData.sharedGLTF)) {
              m[k].dispose();
            }
          }
          if (!(m.userData && m.userData.sharedGLTF)) {
            m.dispose();
          }
        }
      }
    });
  }

  clearGroup(group) {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      this.disposeObject3D(child);
    }
  }

  // glTF 模型載入完成或使用者於面板切換/上傳 .glb 時，即時熱替換場景內所有對應模型
  refreshSlotModels(slotKey) {
    if (!slotKey || slotKey === 'all' || slotKey === 'human' || slotKey === 'human_female') {
      if (this.player.humanMesh) {
        const prevU = this.player.humanMesh.userData || {};
        const coat = prevU.coatHex !== undefined ? prevU.coatHex : 0x0f766e;
        const accent = prevU.accentHex !== undefined ? prevU.accentHex : 0x5eead4;
        const hat = prevU.hatType || 'none';
        const isFem = !!prevU.isFemale;
        this.player.group.remove(this.player.humanMesh);
        this.disposeObject3D(this.player.humanMesh);
        this.player.humanMesh = ModelFactory.createHumanMesh(coat, accent, hat, isFem);
        this.player.group.add(this.player.humanMesh);
        if (this.player.inVehicle) ModelFactory.setSeatedPose(this.player.humanMesh, true);
        this.syncPlayerFormVisibility();
      }
      const activeNpcs = this.mode === 'lab' ? this.labNpcs : this.npcs;
      for (const n of activeNpcs) {
        if (n.mesh) {
          this.entityGroup.remove(n.mesh);
          this.disposeObject3D(n.mesh);
        }
        this.attachNpcMesh(n);
        if (n.mesh) n.mesh.rotation.y = n.facing || 0;
      }
    }

    if (!slotKey || slotKey === 'all' || slotKey === 'alien') {
      if (this.player.alienMesh) {
        this.player.group.remove(this.player.alienMesh);
        this.disposeObject3D(this.player.alienMesh);
        this.player.alienMesh = ModelFactory.createAlienMesh();
        this.player.group.add(this.player.alienMesh);
        this.syncPlayerFormVisibility();
      }
    }

    if (!slotKey || slotKey === 'all' || slotKey === 'prop') {
      if (this.player.propMesh) {
        this.player.group.remove(this.player.propMesh);
        this.disposeObject3D(this.player.propMesh);
        this.player.propMesh = ModelFactory.createPropMesh(this.mode === 'lab');
        this.player.group.add(this.player.propMesh);
        this.syncPlayerFormVisibility();
      }
    }

    if (this.mode === 'town' && (!slotKey || slotKey === 'all' || slotKey === 'car' || slotKey === 'truck')) {
      for (const veh of this.vehicles) {
        const targetGroup = veh.meshMount || veh.holder;
        this.clearGroup(targetGroup);
        veh.carMesh = ModelFactory.createCar(veh.color, veh.variant === 'truck', veh.variant);
        targetGroup.add(veh.carMesh);
        veh._shadowOn = null;
      }
    }

    if (this.mode === 'town' && (!slotKey || slotKey === 'all' || slotKey === 'tree')) {
      for (const ts of this.treeSlots) {
        this.clearGroup(ts.holder);
        ts.holder.add(ModelFactory.createTree(ts.x, ts.z, ts.scale));
      }
    }
  }

  // ==================== 5. 建構即時 OpenStreetMap 實景與地下收容室 ====================
  buildTownWorld3D() {
    if (this.osmMapData) {
      this.buildOSMWorld3D(this.osmMapData);
    }
  }

  _spawnVehiclesFromList(list, aiTrafficRoutes = {}) {
    for (const vDef of list) {
      const holder = new THREE.Group();
      holder.position.set(to3DX(vDef.x), 0.05, to3DZ(vDef.y));
      holder.rotation.y = vDef.rotY;

      const chassisPivot = new THREE.Group();
      const meshMount = new THREE.Group();
      const driverMount = new THREE.Group();
      const carMesh = ModelFactory.createCar(vDef.color, vDef.variant === 'truck', vDef.variant);
      meshMount.add(carMesh);
      chassisPivot.add(meshMount, driverMount);
      holder.add(chassisPivot);
      this.worldGroup.add(holder);

      const isAI = !!aiTrafficRoutes[vDef.id];
      if (isAI) {
        const aiDriver = ModelFactory.createSeatedDriver(vDef.variant === 'taxi' ? 0xca8a04 : 0x065f46, 'cap');
        aiDriver.position.set(0.34, vDef.variant === 'truck' ? 1.1 : 0.56, vDef.variant === 'truck' ? 0.92 : -0.14);
        driverMount.add(aiDriver);
      }

      this.vehicles.push({
        ...vDef,
        x: vDef.x,
        y: vDef.y,
        heading: vDef.rotY,
        speed: 0,
        vx: 0,
        vy: 0,
        angVel: 0,
        mass: vDef.variant === 'truck' ? 2.6 : (vDef.variant === 'police' ? 1.55 : 1.25),
        health: 100,
        bodyPitch: 0,
        bodyRoll: 0,
        pitchVel: 0,
        rollVel: 0,
        crashSoundCd: 0,
        smokeCooldown: 0,
        aiCruise: isAI,
        aiWaypoints: aiTrafficRoutes[vDef.id] || null,
        aiIdx: 0,
        aiPauseTimer: 0,
        holder,
        chassisPivot,
        meshMount,
        driverMount,
        carMesh
      });
    }
  }

  _spawnConesAt(coneCoords) {
    for (const [cx, cy] of coneCoords) {
      const cMesh = ModelFactory.createTrafficCone();
      cMesh.position.set(to3DX(cx), 0.04, to3DZ(cy));
      this.worldGroup.add(cMesh);
      this.dynamicProps.push({
        mesh: cMesh,
        x: cx, y: cy, z3d: 0.04,
        vx: 0, vy: 0, vz: 0,
        rotX: 0, rotZ: 0, vRotX: 0, vRotZ: 0,
        radius: 10,
        sleeping: true
      });
    }
  }

  // 在台北街頭或倒地員警身旁生成可撿取的 3D 武器掉落物
  spawnWeaponPickup(weaponId, x, y, ammoOverride = null) {
    const def = WEAPON_CATALOG[weaponId];
    if (!def) return;
    if (!this.weaponPickups) this.weaponPickups = [];
    const safe = this.resolveCircleStatic(x, y, 16);
    const mesh = ModelFactory.createWeaponMesh(weaponId, true);
    mesh.position.set(to3DX(safe.x), 0.72, to3DZ(safe.y));
    this.worldGroup.add(mesh);
    this.weaponPickups.push({
      id: `wp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      weaponId,
      ammo: ammoOverride !== null ? ammoOverride : def.pickupAmmo,
      x: safe.x,
      y: safe.y,
      phase: Math.random() * Math.PI * 2,
      mesh
    });
  }

  // 更新玩家右手裝備的 3D 槍枝模型顯示
  updatePlayerWeaponMesh() {
    if (this.player.weaponMesh) {
      this.player.group.remove(this.player.weaponMesh);
      this.disposeObject3D(this.player.weaponMesh);
      this.player.weaponMesh = null;
    }
    const wId = this.player.equippedWeapon;
    if (wId && WEAPON_CATALOG[wId]) {
      const wm = ModelFactory.createWeaponMesh(wId, false);
      wm.position.set(-0.24, 1.32, 0.34);
      wm.visible = this.player.form === 'human' && !this.player.inVehicle;
      this.player.group.add(wm);
      this.player.weaponMesh = wm;
    }
  }
}

// 模組化掛載工具：將拆分後的方法無損掛載至 GameEngine3D.prototype
function attachEngineMethods(MixinClass) {
  for (const key of Object.getOwnPropertyNames(MixinClass.prototype)) {
    if (key === 'constructor') continue;
    Object.defineProperty(
      GameEngine3D.prototype,
      key,
      Object.getOwnPropertyDescriptor(MixinClass.prototype, key)
    );
  }
}
