// ==================== 玩法系統：事件、通緝、任務、載具進出與互動彈窗 ====================
attachEngineMethods(class GameplayEngineMixin {
  // ---------- 統一事件匯流排 ----------
  dispatchEvent(type, payload = {}) {
    switch (type) {
      case 'METRIC_CHANGE': {
        if (typeof payload.cash === 'number' && payload.cash !== 0) {
          this.cash = Math.max(0, this.cash + payload.cash);
          if (payload.showFloat) {
            this.spawnFloatText(this.player.x, this.player.y,
              `${payload.cash > 0 ? '+' : ''}NT$ ${payload.cash.toLocaleString()}`,
              payload.cash > 0 ? '#34d399' : '#f87171', 3.3);
          }
        }
        if (typeof payload.alert === 'number' && payload.alert !== 0) {
          if (payload.alert > 0) this.addWantedHeat(payload.alert * 2.2);
          else this.wantedHeat = Math.max(0, this.wantedHeat + payload.alert * 2);
        }
        if (typeof payload.tech === 'number') {
          this.tech = Math.max(0, Math.min(100, this.tech + payload.tech));
        }
        this.updateHUD();
        break;
      }
      case 'HABIT_RECORD': {
        const key = payload.habit;
        if (key && this.habits[key] !== undefined) {
          this.habits[key] += (payload.amount || 1);
          this.evaluateUtilityAI();
          this.updateIntelDrawer();
        }
        break;
      }
      case 'SECRET_UNLOCK': {
        if (!this.secrets.has(payload.id)) {
          this.secrets.add(payload.id);
          this.addLog(`🔍 讀心破解秘密：【${payload.title}】`);
          this.showToast(`🔍 破解秘密：${payload.title}`, 'teal');
          this.updateIntelDrawer();
        }
        break;
      }
      case 'RUMOR_SPREAD': {
        const { from, to, text } = payload;
        if (!this.sharedRumorGeo) {
          this.sharedRumorGeo = new THREE.SphereGeometry(0.28, 10, 10);
        }
        const orb = new THREE.Mesh(
          this.sharedRumorGeo,
          new THREE.MeshBasicMaterial({ color: 0xfb7185 })
        );
        this.fxGroup.add(orb);
        this.rumorWaves.push({
          mesh: orb,
          x1: to3DX(from.x), z1: to3DZ(from.y),
          x2: to3DX(to.x), z2: to3DZ(to.y),
          progress: 0
        });
        audio.playRumor();
        this.addLog(`🗣️ 街坊耳語：${from.name} 告訴 ${to.name}「${text}」`);
        break;
      }
    }
  }

  // ---------- GTA 五星通緝系統 ----------
  addWantedStars(stars, reason = '') {
    if (this.mode !== 'town' || stars <= 0) return;
    const prev = this.wantedStars;
    this.wantedStars = Math.min(5, this.wantedStars + stars);
    this.wantedHeat = 100;
    this.wantedCooldownTimer = 0;
    this.alert = this.wantedStars * 20;
    if (this.wantedStars >= 3) this.spawnExternalAgent();
    if (this.wantedStars > prev || reason) {
      audio.playAlert();
      this.spawnFloatText(this.player.x, this.player.y, `🚨 通緝 ${'★'.repeat(this.wantedStars)}`, '#ef4444', 3.4);
      if (reason) this.showToast(reason, 'red');
      this.addLog(`🚨 通緝升至 ${this.wantedStars} 星：${reason || '遭警方鎖定'}`);
    }
    this.updateHUD();
  }

  addWantedHeat(amount, reason = '') {
    if (this.mode !== 'town' || amount <= 0) return;
    this.wantedCooldownTimer = 0;
    if (this.wantedStars === 0 && amount >= 55) {
      this.addWantedStars(1, reason);
      return;
    }
    this.wantedHeat += amount;
    if (this.wantedHeat >= 100) {
      this.wantedHeat -= 100;
      this.addWantedStars(1, reason);
    } else {
      this.updateHUD();
    }
  }

  reduceWantedStars(count, reason = '') {
    this.wantedStars = Math.max(0, this.wantedStars - count);
    if (this.wantedStars === 0) {
      this.wantedHeat = 0;
      this.wantedCooldownTimer = 0;
      this.npcs.forEach(n => { n.suspicion = Math.min(n.suspicion, 15); n.rumor = null; });
    }
    this.alert = this.wantedStars * 20;
    if (reason) {
      this.showToast(reason, 'teal');
      this.addLog(`📉 ${reason}`);
    }
    this.updateHUD();
  }

  // 安全將玩家本人 3D 模型從載具駕駛座卸回主場景（確保上下車始終是同一個寫實真人，且不會被誤銷毀）
  detachPlayerFromVehicle() {
    if (this.player.group.parent && this.player.group.parent !== this.scene) {
      this.player.group.parent.remove(this.player.group);
      this.scene.add(this.player.group);
    }
    this.player.group.scale.setScalar(1);
    this.player.group.rotation.set(0, this.player.facing || 0, 0);
    const pGy = this.getSurfaceY ? this.getSurfaceY(this.player.x, this.player.y) : 0;
    this.player.group.position.set(to3DX(this.player.x), pGy, to3DZ(this.player.y));
    this.player.group.visible = true;
    ModelFactory.setSeatedPose(this.player.humanMesh, false);
    this.player.inVehicle = null;
    this.syncPlayerFormVisibility();
  }

  // 玩家受創扣血（支援車內裝甲減傷、中彈紅光警示與生命歸零 GTA WASTED 重傷送醫！）
  damagePlayer(amount, sourceName = '警方火力') {
    if (!this.running || this.paused || amount <= 0) return;
    let dmg = amount;
    // 在車內時車體可擋掉一半以上子彈傷害，但車輛耐久度也會受損
    if (this.player.inVehicle) {
      dmg = Math.max(2, Math.round(amount * 0.45));
      this.player.inVehicle.health = Math.max(10, (this.player.inVehicle.health || 100) - Math.round(amount * 0.6));
    }
    this.player.hp = Math.max(0, (this.player.hp ?? 100) - dmg);
    this.player.lastDamageTime = performance.now();
    this.damageFlash = 1.0;
    this.camShake = Math.max(this.camShake, 0.32);
    audio.playHit();
    this.spawnFloatText(this.player.x, this.player.y, `🩸 -${dmg} HP`, '#ef4444', 3.0);
    this.updateHUD();

    if (this.player.hp <= 0) {
      this.handlePlayerWasted(sourceName);
    }
  }

  handlePlayerWasted(sourceName = '警方火力') {
    if (typeof this.clearAllKeys === 'function') this.clearAllKeys();
    this.detachPlayerFromVehicle();
    if (this.bullets) {
      for (const b of this.bullets) {
        if (b.mesh) this.fxGroup.remove(b.mesh);
      }
      this.bullets = [];
    }
    const bill = Math.min(Math.round(this.cash), 800);
    this.cash = Math.max(0, this.cash - bill);
    this.wantedStars = 0;
    this.wantedHeat = 0;
    this.wantedCooldownTimer = 0;
    this.bustProgress = 0;
    this.player.hp = this.player.maxHp || 100;
    this.damageFlash = 0;
    const dmgEl = document.getElementById('damageFlashOverlay');
    if (dmgEl) dmgEl.style.opacity = '0';

    if (this.osmMapData && this.osmMapData.roadSpots && this.osmMapData.roadSpots.length > 0) {
      const sp = this.osmMapData.roadSpots[0];
      const safe = this.resolveCircleStatic(sp.x, sp.y, this.player.radius);
      this.player.x = safe.x;
      this.player.y = safe.y;
    }
    this.player.form = 'human';
    this.syncPlayerFormVisibility();
    const wGy = this.getSurfaceY ? this.getSurfaceY(this.player.x, this.player.y) : 0;
    this.player.group.position.set(to3DX(this.player.x), wGy, to3DZ(this.player.y));
    this.npcs.forEach(n => { n.suspicion = Math.min(n.suspicion || 0, 20); });

    audio.playAlert();
    this.addLog(`🏥 遭 ${sourceName} 擊倒重傷送醫（急診費 NT$ ${bill}），通緝已清除。`);
    this.paused = true;
    this.updateHUD();
    this.showEndingModal({
      icon: '🏥',
      tag: 'WASTED · 生命值歸零',
      title: '重傷倒地：臺大醫院急診出院',
      desc: `你在街頭交火中遭【${sourceName}】擊倒重傷，經救護車緊急送醫撿回一命！急診醫藥費扣除 NT$ ${bill.toLocaleString()}，全區通緝已解除、生命值恢復至 100%。`,
      continueLabel: '出院重返台北街頭',
      onContinue: () => {
        document.getElementById('endingModal').classList.add('hidden');
        this.paused = false;
      }
    });
  }

  handlePoliceBusted(enforcer) {
    if (this.player.inVehicle) {
      const v = this.player.inVehicle;
      v.speed = 0; v.vx = 0; v.vy = 0; v.angVel = 0;
      this.detachPlayerFromVehicle();
    }
    // 4★~5★ 重度通緝或外星真身被捕 → 送進地下國安收容室越獄關卡！
    if (this.wantedStars >= 4 || this.player.form === 'true') {
      audio.playAlert();
      this.enterUndergroundLab(true);
      return;
    }
    // 1★~3★ 一般街頭違規被捕 → 移送西門町派出所罰款交保
    const fine = Math.min(this.cash, Math.max(300, this.wantedStars * 450));
    this.cash -= fine;
    this.reduceWantedStars(5);
    this.player.x = 2265;
    this.player.y = 1020;
    this.player.moveTarget = null;
    this.player.group.position.set(to3DX(this.player.x), 0, to3DZ(this.player.y));
    audio.playAlert();
    this.showToast(`🚓 遭 ${enforcer.name} 逮捕帶回西門町派出所！繳納保釋罰金 NT$ ${fine.toLocaleString()} 後獲釋。`, 'amber');
    this.addLog(`🚓 移送西門町派出所交保（罰金 -NT$ ${fine.toLocaleString()}）。`);
    this.updateIdentityUI();
    this.updateHUD();
  }

  // ---------- 離線權重 AI 評估與反制 ----------
  evaluateUtilityAI() {
    if (this.habits.nightSabotage >= 2 && !this.countermeasures.has('curfew')) {
      this.countermeasures.add('curfew');
      this.initSearchlights3D();
      this.showToast('🤖 警政署啟動夜間臨檢：重點路口架設 3D 探照燈！', 'amber');
      this.addLog('🤖 警網升級：夜間重點臨檢探照燈啟動');
      audio.playAlert();
    }
    if (this.habits.deepSocial >= 4 && !this.countermeasures.has('jammer')) {
      this.countermeasures.add('jammer');
      this.showToast('🤖 政商名流開始配戴「防讀心腦波干擾器」（需讀心兩次穿透）！', 'amber');
      this.addLog('🤖 AI反制啟動：政警高層配戴腦波干擾器');
      audio.playAlert();
    }
    if (this.habits.panic >= 2 && !this.countermeasures.has('agent')) {
      this.countermeasures.add('agent');
      this.spawnExternalAgent();
      this.showToast('🤖 刑事局特勤幹員進駐台北街頭追緝異常目標！', 'red');
      this.addLog('🤖 警網升級：刑事局特勤幹員進駐巡邏');
      audio.playAlert();
    }
    this.renderAIBadges();
  }

  initSearchlights3D() {
    const defs = [
      { x: 2120, y: 420, speed: 0.7, range: 240, sweep: 0.9, baseAngle: 2.0 },
      { x: 1440, y: 720, speed: -0.65, range: 240, sweep: 0.85, baseAngle: -2.1 },
      { x: 1450, y: 420, speed: 0.55, range: 220, sweep: 0.8, baseAngle: 0.9 }
    ];
    for (const d of defs) {
      const pivot = new THREE.Group();
      pivot.position.set(to3DX(d.x), 4.6, to3DZ(d.y));
      const r3d = d.range * SCALE;
      const coneGeo = new THREE.ConeGeometry(r3d * 0.34, r3d, 20, 1, true);
      coneGeo.translate(0, -r3d / 2, 0);
      coneGeo.rotateZ(Math.PI / 2);
      const coneMat = new THREE.MeshBasicMaterial({
        color: 0xfef08a, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false
      });
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.rotation.z = -0.35;
      pivot.add(cone);
      this.fxGroup.add(pivot);
      this.searchlights.push({ ...d, angle: d.baseAngle, pivot });
    }
  }

  spawnExternalAgent() {
    if (this.npcs.some(n => n.id === 'agent_x')) return;
    const agent = {
      id: 'agent_x', name: '刑事局特勤 07', role: '警政署刑事局特勤隊 · 重裝追緝', faction: 'authority', avatar: '🕶️',
      coatHex: 0x09090b, hatType: 'shades',
      x: 2040, y: 460, facing: 0, walkPhase: 0, speed: 138, radius: 20,
      patrol: [{ x: 2025, y: 580 }, { x: 1300, y: 580 }, { x: 1300, y: 1280 }, { x: 575, y: 1280 }, { x: 575, y: 580 }],
      patrolIdx: 0, waitTimer: 0,
      surface: '「刑事局特勤臨檢！發現可疑目標立即壓制！」',
      thought: '「通緝熱區就在附近，誰敢拒捕直接送國安地下室！」',
      suspicion: 40, headacheTimer: 0, hitCooldown: 0, rumor: '刑事局特勤正在搜捕通緝犯',
      isEnforcer: true, canScanResidue: true, isAgent: true
    };
    this.attachNpcMesh(agent);
    this.npcs.push(agent);
  }

  attachNpcMesh(npc) {
    const fac = FACTIONS[npc.faction] || FACTIONS.citizen;
    npc.mesh = ModelFactory.createHumanMesh(npc.coatHex || 0x334155, fac.hex, npc.hatType || 'none', !!npc.female);
    const nGy = this.getSurfaceY ? this.getSurfaceY(npc.x, npc.y) : 0;
    npc.mesh.position.set(to3DX(npc.x), nGy, to3DZ(npc.y));
    this.entityGroup.add(npc.mesh);
  }

  // ---------- 重置與初始化 ----------
  resetGame(startMode = 'town', autoStart = true) {
    this.mode = startMode;
    this.day = 1;
    this.time = 0.34;
    this.cash = 1500;
    this.wantedStars = startMode === 'lab' ? 5 : 0;
    this.wantedHeat = 0;
    this.wantedCooldownTimer = 0;
    this.energyDiscount = 1.0;
    this.speedBoostTimer = 0;
    this.alert = startMode === 'lab' ? 100 : 0;
    this.tech = 5;
    this.energy = 100;
    this.blackmailScore = 0;
    this.escapedLabCount = 0;
    this.activeQuest = null;
    this.completedQuests.clear();
    this.totalQuestsCompleted = 0;
    this.legendModalShown = false;
    if (this.questBeacon) this.questBeacon.visible = false;

    this.mindVision = false;
    this.secrets.clear();
    this.probedNpcs.clear();
    this.sharedTechs.clear();
    this.usedBlackmails.clear();
    this.habits = { nightSabotage: 0, deepSocial: 0, panic: 0, techFlood: 0 };
    this.countermeasures.clear();
    this.clearGroup(this.entityGroup);
    this.clearGroup(this.fxGroup);
    this.residues = [];
    this.rumorWaves = [];
    this.scanWaves = [];
    this.floatTexts = [];
    this.searchlights = [];
    this.impactParticles = [];
    this.bullets = [];
    this.weaponPickups = [];
    this.damageFlash = 0;
    this.player.hp = 100;
    this.player.maxHp = 100;
    this.player.lastDamageTime = 0;
    this.player.weapons = {};
    this.player.equippedWeapon = null;
    this.player.fireCd = 0;
    this.player.firingHeld = false;
    this.updatePlayerWeaponMesh();
    this.camShake = 0;
    this.smallTalkCooldown = 8;
    this.labelsLayer.innerHTML = '';
    if (this._labelNodes) this._labelNodes.clear();

    // 生成 16 位台灣街頭 3D 寫實真人 NPC
    this.npcs = NPC_TEMPLATES.map(t => ({
      ...t,
      x: t.home.x, y: t.home.y,
      facing: 0, walkPhase: Math.random() * 6,
      speed: t.isGossipHub ? 84 : (t.isEnforcer ? 98 : 72),
      radius: 18, patrolIdx: 0, waitTimer: Math.random() * 2,
      suspicion: 0, headacheTimer: 0, hitCooldown: 0, nudgeTimer: 0, nudgeTarget: null,
      knockVx: 0, knockVy: 0, fallTimer: 0,
      rumor: null, rumorCooldown: 0, jamBypassed: false
    }));

    // 重置玩家於 OSM 實景中心並準備自動串流載入台北西門町・紅樓
    this.detachPlayerFromVehicle();
    this.player.x = 0;
    this.player.y = 0;
    this.player.facing = 0;
    this.player.moveTarget = null;
    this.player.form = 'human';
    this.player.disguiseId = null;
    this.player.disguiseName = '台灣街頭背包客';
    this.player.disguiseAvatar = '🕵️';
    this.player.disguiseFaction = 'citizen';
    this.syncPlayer3DAppearance(0x0f766e, 0x5eead4, 'none', false);
    this.syncPlayerFormVisibility();

    document.getElementById('eventLog').innerHTML = '<div>• 抵達台北西門町・紅樓（OSM 即時真實輪廓），自由搶車、無限街景串流與街頭任務啟動！</div>';
    document.getElementById('mindOverlay').style.opacity = '0';
    document.getElementById('btnMindVision').classList.remove('active-glow');
    this.player.mindRing.visible = false;

    if (startMode === 'lab') {
      this.enterUndergroundLab(false);
    } else {
      this.npcs.forEach(n => this.attachNpcMesh(n));
      this.camLookAt.set(to3DX(this.player.x), 1.2, to3DZ(this.player.y));
      const defOsm = OSM_PRESETS.osm_ximen;
      this._initialOsmPromise = this.loadOSMArea(defOsm.lat, defOsm.lon, defOsm.name);
    }

    this.renderAIBadges();
    this.updateIntelDrawer();
    this.updateHUD();
    this.updateIdentityUI();

    if (autoStart) {
      this.running = true;
      this.paused = false;
    }
  }

  syncPlayer3DAppearance(coatHex, accentHex, hatType, isFemale = false) {
    const curFemale = !!(this.player.humanMesh && this.player.humanMesh.userData && this.player.humanMesh.userData.isFemale);
    if (curFemale !== !!isFemale && this.player.humanMesh) {
      this.player.group.remove(this.player.humanMesh);
      this.disposeObject3D(this.player.humanMesh);
      this.player.humanMesh = ModelFactory.createHumanMesh(coatHex, accentHex, hatType, !!isFemale);
      this.player.group.add(this.player.humanMesh);
      this.syncPlayerFormVisibility();
    } else {
      ModelFactory.applyHumanAppearance(this.player.humanMesh, coatHex, accentHex, hatType);
    }
  }

  syncPlayerFormVisibility() {
    this.player.humanMesh.visible = this.player.form === 'human';
    this.player.alienMesh.visible = this.player.form === 'true';
    this.player.propMesh.visible = this.player.form === 'prop';
    if (this.player.weaponMesh) {
      this.player.weaponMesh.visible = this.player.form === 'human' && !this.player.inVehicle && !!this.player.equippedWeapon;
    }
  }

  // ---------- GTA 武器撿取、切換與開火反擊系統 ----------
  pickupWeapon(weaponId, ammo = 18) {
    const def = WEAPON_CATALOG[weaponId];
    if (!def) return;
    if (!this.player.weapons) this.player.weapons = {};
    const isNew = !this.player.weapons[weaponId];
    this.player.weapons[weaponId] = (this.player.weapons[weaponId] || 0) + ammo;
    if (!this.player.equippedWeapon || isNew) {
      this.player.equippedWeapon = weaponId;
      this.updatePlayerWeaponMesh();
    }
    audio.playSuccess();
    this.spawnFloatText(this.player.x, this.player.y, `${def.icon} +${def.name} (${ammo}發)`, '#fde047', 3.0);
    this.showToast(`${def.icon} 拾取【${def.name}】+${ammo} 發子彈！（左鍵／[J] 開槍，[1/2/3] 切槍，[0] 收槍）`, 'amber');
    this.addLog(`🔫 街頭拾取武器：${def.name}（+${ammo} 發彈藥）`);
    this.updateWeaponHUD();
  }

  equipWeapon(weaponId) {
    if (!weaponId) {
      this.player.equippedWeapon = null;
      this.updatePlayerWeaponMesh();
      this.showToast('✋ 已收起武器（徒手）', 'teal');
      this.updateWeaponHUD();
      return;
    }
    const def = WEAPON_CATALOG[weaponId];
    if (!def || !this.player.weapons || !(this.player.weapons[weaponId] > 0)) {
      this.showToast(`尚未取得【${def ? def.name : weaponId}】或彈藥已用盡！`, 'amber');
      return;
    }
    this.player.equippedWeapon = weaponId;
    this.updatePlayerWeaponMesh();
    audio.playTone(420, 'triangle', 0.06, 0.07, 620);
    this.showToast(`${def.icon} 切換武器：【${def.name}】（剩餘 ${this.player.weapons[weaponId]} 發）`, 'teal');
    this.updateWeaponHUD();
  }

  firePlayerWeapon() {
    if (this.paused || !this.running || this.player.inVehicle) return;
    if ((this.player.fireCd || 0) > 0) return;
    const wId = this.player.equippedWeapon;
    if (!wId || !WEAPON_CATALOG[wId]) {
      if (!this._noGunWarnCd || performance.now() - this._noGunWarnCd > 1800) {
        this._noGunWarnCd = performance.now();
        this.showToast('尚未裝備武器！先在街頭撿取掉落槍枝，或撞倒警員奪槍！', 'amber');
      }
      return;
    }
    const def = WEAPON_CATALOG[wId];
    const ammo = (this.player.weapons && this.player.weapons[wId]) || 0;
    if (ammo <= 0) {
      this.showToast(`🔫 【${def.name}】彈藥耗盡！按 [1/2/3] 切換其他武器或撿取彈藥！`, 'amber');
      this.player.equippedWeapon = null;
      this.updatePlayerWeaponMesh();
      this.updateWeaponHUD();
      return;
    }

    // 若處於盆栽／外星真身狀態開火，自動切回人類戰鬥姿態
    if (this.player.form !== 'human') {
      this.player.form = 'human';
      this.syncPlayerFormVisibility();
      this.updateIdentityUI();
    }

    this.player.weapons[wId] = ammo - 1;
    this.player.fireCd = def.fireRate;

    // 精準 3D 準星射線收斂（FPS／GTA 越肩標準做法）：從攝影機正中央準星 (0,0) 發射真實 3D 射線，
    // 找出準星所指的精確 3D 世界點（NPC／車輛／建築牆面／地面），子彈直接從槍口 100% 射向該點，絕不亂飄、不亂吸附！
    const aimHit = this.raycastCrosshair3D();
    const target3D = aimHit.point3D;

    const muzzleYaw = Math.atan2(target3D.x - to3DX(this.player.x), target3D.z - to3DZ(this.player.y));
    this.player.facing = muzzleYaw;
    this.player.group.rotation.y = muzzleYaw;

    // 槍口 3D 座標（略微靠右肩前伸並貼合真實地形／橋面高度）
    const pGy = this.getSurfaceY ? this.getSurfaceY(this.player.x, this.player.y) : 0;
    const rightX = Math.cos(muzzleYaw), rightZ = -Math.sin(muzzleYaw);
    const fwdX = Math.sin(muzzleYaw), fwdZ = Math.cos(muzzleYaw);
    const mx3 = to3DX(this.player.x) - rightX * 0.22 + fwdX * 0.55;
    const my3 = pGy + 1.38;
    const mz3 = to3DZ(this.player.y) - rightZ * 0.22 + fwdZ * 0.55;

    const baseDir3 = new THREE.Vector3(target3D.x - mx3, target3D.y - my3, target3D.z - mz3);
    if (baseDir3.lengthSq() < 1e-4) {
      baseDir3.set(fwdX, 0, fwdZ);
    }
    baseDir3.normalize();

    if (!this.bullets) this.bullets = [];

    // 槍口火光粒子
    const muzzle = new THREE.Mesh(this.sharedMuzzleGeo, this.sharedMuzzleMat);
    muzzle.position.set(mx3, my3, mz3);
    this.fxGroup.add(muzzle);
    this.impactParticles.push({
      mesh: muzzle, kind: 'spark',
      vx: 0, vy: 0, vz: 0, life: 0.07, maxLife: 0.07
    });

    const spd3 = def.speed * SCALE; // 3D 世界每秒移動公尺數
    for (let p = 0; p < def.pellets; p++) {
      const dir = baseDir3.clone();
      if (def.spread > 0) {
        dir.x += (Math.random() - 0.5) * def.spread;
        dir.y += (Math.random() - 0.5) * def.spread * 0.65;
        dir.z += (Math.random() - 0.5) * def.spread;
        dir.normalize();
      }
      const mesh = new THREE.Mesh(this.sharedBulletGeo, this.sharedPlayerBulletMat);
      mesh.position.set(mx3, my3, mz3);
      mesh.lookAt(mx3 + dir.x, my3 + dir.y, mz3 + dir.z);
      this.fxGroup.add(mesh);
      this.bullets.push({
        fromPlayer: true,
        x: mx3 / SCALE,
        y: mz3 / SCALE,
        y3d: my3,
        vx: (dir.x * spd3) / SCALE,
        vy: (dir.z * spd3) / SCALE,
        vy3d: dir.y * spd3,
        life: def.life,
        dmg: def.dmg,
        weaponName: def.name,
        mesh
      });
    }

    audio.playGunshot();
    this.camShake = Math.max(this.camShake, wId === 'shotgun' ? 0.16 : 0.04);

    // 公開場合開槍若附近有目擊市民或警員會觸發報警通緝
    if (this.mode === 'town' && this.wantedStars === 0) {
      const witness = this.npcs.find(n => !n.ko && Math.hypot(n.x - this.player.x, n.y - this.player.y) < 340);
      if (witness) {
        this.addWantedStars(1, `🚨 ${witness.name} 聽見槍聲嚇壞報警！通緝 +1★！`);
      }
    }
    this.updateWeaponHUD();
  }

  // ---------- 切換至 3D 地下國安收容實驗室 ----------
  enterUndergroundLab(showTransitionModal = true) {
    this.mode = 'lab';
    this.detachPlayerFromVehicle();
    this._updateOsmStreamPill();
    if (this.questBeacon) this.questBeacon.visible = false;
    this.clearGroup(this.entityGroup);
    this.clearGroup(this.fxGroup);
    this.residues = [];
    this.rumorWaves = [];
    this.searchlights = [];
    this.impactParticles = [];
    this.buildLabWorld3D();
    this.applyLabLighting();

    // 重建實驗室版本的物件擬態模型（實驗推車）
    this.player.group.remove(this.player.propMesh);
    this.disposeObject3D(this.player.propMesh);
    this.player.propMesh = ModelFactory.createPropMesh(true);
    this.player.group.add(this.player.propMesh);

    // 進入地下收容室後清空地面通緝並隱藏 OSM 串流狀態列，避免 HUD 殘留地面狀態
    this.wantedStars = 0;
    this.wantedHeat = 0;
    this.wantedCooldownTimer = 0;
    this.bustProgress = 0;
    this.player.hp = this.player.maxHp || 100;
    this.damageFlash = 0;
    this.bullets = [];
    const osmPill = document.getElementById('osmStreamPill');
    if (osmPill) osmPill.classList.add('hidden');

    this.player.x = 220;
    this.player.y = 335;
    this.player.moveTarget = null;
    this.player.form = 'true';
    this.player.disguiseId = null;
    this.player.disguiseName = '收容實驗體 #09';
    this.player.disguiseAvatar = '👽';
    this.player.disguiseFaction = 'citizen';
    this.syncPlayerFormVisibility();
    this.energy = 85;
    this.camLookAt.set(to3DX(this.player.x), 1.2, to3DZ(this.player.y));

    this.labState = { doorOpen: false, playedDumb: false, internRecruited: false, guardReduced: false };

    this.labNpcs = [
      {
        id: 'lab_intern', name: '實習生小陳', role: '值班實習生 · 怨氣極重', faction: 'tech', avatar: '🧑‍🔬',
        coatHex: 0x0d9488, hatType: 'visor',
        x: 410, y: 270, facing: 0, walkPhase: 0, speed: 62, radius: 16,
        patrol: [{ x: 405, y: 265 }, { x: 415, y: 390 }, { x: 560, y: 240 }],
        patrolIdx: 0, waitTimer: 1.5,
        surface: '「別亂動，我只是來抄測試數據的...」',
        thought: '「主管每次都搶我論文功勞！收容門密碼明明是 8904，好想讓他出糗！」',
        secretId: 'lab_code', secretTitle: '實驗室門禁 8904', secretDesc: '實習生痛恨主管搶功勞，願意私下交易並洩漏門禁！',
        suspicion: 15, headacheTimer: 0
      },
      {
        id: 'lab_chief', name: '研究主管博士', role: '收容區負責人 · 貪功好名', faction: 'tech', avatar: '🥼',
        coatHex: 0xe2e8f0, hatType: 'none',
        x: 425, y: 420, facing: 0, walkPhase: 0, speed: 55, radius: 16,
        patrol: [{ x: 425, y: 420 }, { x: 640, y: 460 }, { x: 520, y: 340 }],
        patrolIdx: 0, waitTimer: 2,
        surface: '「這隻外星樣本將讓我名留青史！」',
        thought: '「其實反應爐一直不穩，如果能逼出它的外星能源技術，我就發達了...」',
        secretId: 'lab_reactor', secretTitle: '主管的反應爐危機', secretDesc: '可用「帶後門的外星科技」進行技術綁架，反客為主成為受保護顧問！',
        suspicion: 25, headacheTimer: 0
      },
      {
        id: 'lab_guard1', name: '武裝守衛 A', role: '收容區巡邏守衛', faction: 'authority', avatar: '💂',
        coatHex: 0x1e3a8a, hatType: 'helmet',
        x: 690, y: 240, facing: 0, walkPhase: 0, speed: 84, radius: 17,
        patrol: [{ x: 690, y: 200 }, { x: 690, y: 470 }, { x: 860, y: 470 }, { x: 860, y: 200 }],
        patrolIdx: 0, waitTimer: 0.5,
        surface: '「全區戒備中！」',
        thought: '「這怪物如果測試評級很低，我就不用加夜班看守了...」',
        suspicion: 20, headacheTimer: 0, isEnforcer: true
      },
      {
        id: 'lab_guard2', name: '武裝守衛 B', role: '電梯口看守（裝弱會調離）', faction: 'authority', avatar: '💂',
        coatHex: 0x1e3a8a, hatType: 'helmet',
        x: 880, y: 335, facing: 0, walkPhase: 0, speed: 70, radius: 17,
        patrol: [{ x: 880, y: 260 }, { x: 880, y: 410 }],
        patrolIdx: 0, waitTimer: 1,
        surface: '「沒有授權不准靠近出口電梯。」',
        thought: '「如果主管判定樣本無害，我就能去吃宵夜了。」',
        suspicion: 20, headacheTimer: 0, isEnforcer: true
      }
    ];
    this.labNpcs.forEach(n => this.attachNpcMesh(n));

    this.updateSceneUI();
    this.updateIdentityUI();
    this.updateHUD();
    this.addLog('🚨 潛伏失敗遭收容！進入【3D 地下實驗室反殺】階段。');

    if (showTransitionModal) {
      this.paused = true;
      this.showEndingModal({
        icon: '🧪',
        tag: '被統治線啟動 · 絕非 Game Over',
        title: '遭捕收容：地下實驗室反殺',
        desc: '你被送進地下玻璃收容室！先到測試台按 [F]「刻意藏拙」調離看守，再隔著玻璃深度讀心收買實習生開門、擬態變身溜向電梯；或直接對主管使出「技術綁架」反客為主重返小鎮！',
        continueLabel: '開始實驗室反殺',
        onContinue: () => {
          document.getElementById('endingModal').classList.add('hidden');
          this.paused = false;
        }
      });
    } else {
      this.showToast('🧪 3D 地下收容室：試著拖曳旋轉視角，在測試台裝弱並讀心實習生反殺！', 'amber');
    }
  }

  // ---------- 從實驗室成功反殺回到 3D 小鎮 ----------
  returnToTownFromLab(method) {
    this.mode = 'town';
    this.escapedLabCount++;
    this.totalQuestsCompleted++;
    this.bustProgress = 0;
    const osmPill = document.getElementById('osmStreamPill');
    if (osmPill && this.osmMapData) osmPill.classList.remove('hidden');
    this.clearGroup(this.entityGroup);
    this.clearGroup(this.fxGroup);
    if (this.osmMapData) {
      this.buildTownWorld3D();
      this.updateDayNightLighting3D(true);
      this.npcs.forEach(n => {
        n.suspicion = Math.min(n.suspicion, 25);
        this.attachNpcMesh(n);
      });
      this.osmMapData.initialPlaced = false;
      this._placeInitialOSMEntities();
    } else {
      this.npcs.forEach(n => {
        n.suspicion = Math.min(n.suspicion, 25);
        this.attachNpcMesh(n);
      });
      const defOsm = OSM_PRESETS.osm_ximen;
      this.loadOSMArea(defOsm.lat, defOsm.lon, defOsm.name);
    }
    if (this.countermeasures.has('curfew')) this.initSearchlights3D();

    // 還原小鎮盆栽擬態模型
    this.player.group.remove(this.player.propMesh);
    this.disposeObject3D(this.player.propMesh);
    this.player.propMesh = ModelFactory.createPropMesh(false);
    this.player.group.add(this.player.propMesh);

    this.player.inVehicle = null;
    this.player.group.visible = true;
    this.player.moveTarget = null;
    this.player.form = 'human';
    this.player.disguiseId = null;
    this.player.disguiseName = method === 'hostage' ? '特聘外星技術顧問' : '越獄潛行者';
    this.player.disguiseAvatar = method === 'hostage' ? '🛸' : '🕵️';
    this.player.disguiseFaction = method === 'hostage' ? 'tech' : 'citizen';
    this.syncPlayer3DAppearance(0x0f766e, 0x2dd4bf, method === 'hostage' ? 'visor' : 'none');
    this.syncPlayerFormVisibility();
    this.reduceWantedStars(5);

    if (method === 'hostage') {
      this.dispatchEvent('METRIC_CHANGE', { cash: 8000, showFloat: true });
      this.showToast('🔥 技術綁架成功！國安主管奉上封口顧問費 NT$ 8,000 並撤銷全數通緝！', 'teal');
      this.addLog('🔥 國安收容室技術反殺成功！獲得 NT$ 8,000 顧問費重返台北街頭。');
    } else {
      this.dispatchEvent('METRIC_CHANGE', { cash: 3500, showFloat: true });
      this.showToast('🎭 越獄成功！順手帶走實驗室零用金 NT$ 3,500 重返台灣街頭！', 'purple');
      this.addLog('🎭 成功從地下收容室越獄重返街頭（+NT$ 3,500）。');
    }

    audio.playSuccess();
    this.updateSceneUI();
    this.updateIdentityUI();
    this.updateHUD();
  }

  // 在 OSM 即時實景模式挑選「可到達且不在建築內」的真實街道路點供任務使用
  _pickOsmQuestSpot(minDist = 240, maxDist = 820) {
    const osm = this.osmMapData;
    if (!osm || !osm.roadSpots || osm.roadSpots.length === 0) return null;
    const candidates = osm.roadSpots.filter(sp => {
      const d = Math.hypot(sp.x - this.player.x, sp.y - this.player.y);
      return d >= minDist && d <= maxDist;
    });
    const pool = candidates.length > 0 ? candidates : osm.roadSpots;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (!pick) return null;
    const safe = this.resolveCircleStatic(pick.x, pick.y, 44);
    return { x: safe.x, y: safe.y, name: pick.name || '西門町實景街口' };
  }

  // ---------- 台灣開放世界任務系統（主支線 + 無限隨機街頭委託 + 3D GPS） ----------
  startQuest(questObj) {
    const clonedSteps = questObj.steps.map(s => ({ ...s }));
    // OSM 模式下自動把固定地圖座標重對應到鄰近真實可達街道，避免目標落入建築或過遠！
    if (this.osmMapData) {
      for (const st of clonedSteps) {
        if (st.npcId) {
          const tn = this.npcs.find(n => n.id === st.npcId);
          if (tn) { st.targetX = tn.x; st.targetY = tn.y; }
        } else if (st.type === 'enter_tagged_car' && st.questTag) {
          const tv = this.vehicles.find(v => v.questTag === st.questTag);
          if (tv) { st.targetX = tv.x; st.targetY = tv.y; }
        } else if (st.type === 'collect_secrets') {
          const tn = this.npcs.find(n => n.id === 'mayor' || n.id === 'assistant');
          if (tn) { st.targetX = tn.x; st.targetY = tn.y; }
        } else if (st.type === 'reach_zone' || st.type === 'pickup_zone' || st.type === 'deliver_tagged_car' || st.type === 'hack_police_quest') {
          const spot = this._pickOsmQuestSpot(260, 820);
          if (spot) {
            st.targetX = spot.x;
            st.targetY = spot.y;
          }
        }
      }
    }
    this.activeQuest = {
      ...questObj,
      stepIdx: 0,
      steps: clonedSteps,
      timer: questObj.timeLimit || 0,
      maxTimer: questObj.timeLimit || 0
    };
    audio.playSuccess();
    this.showToast(`📋 已接取任務：【${questObj.title}】（賞金 NT$ ${questObj.reward.toLocaleString()}）`, 'amber');
    this.addLog(`📋 接下任務：《${questObj.title}》`);

    // 若第一步是上指定車，而玩家剛好已經在該車上則直接推進
    const st0 = this.activeQuest.steps[0];
    if (st0 && st0.type === 'enter_tagged_car' && this.player.inVehicle && this.player.inVehicle.questTag === st0.questTag) {
      if (st0.stealStars) this.addWantedStars(st0.stealStars, '🚨 強行開走目標超跑！觸發 2★ 警網追捕！');
      this.advanceQuestStep();
    }
    this.updateObjectiveUI();
  }

  generateRandomQuest(giverNpc) {
    let dest;
    if (this.osmMapData) {
      const osmSpot = this._pickOsmQuestSpot(280, 780);
      dest = osmSpot
        ? { name: osmSpot.name || '西門町實景街口', x: osmSpot.x, y: osmSpot.y }
        : { name: '西門紅樓前廣場', x: this.player.x + 320, y: this.player.y + 180 };
    } else {
      const spots = [
        { name: '西門紅樓八角古蹟前', x: 1320, y: 1295 },
        { name: '台北天后宮（成都路）', x: 755, y: 1152 },
        { name: '萬年商業大樓正門', x: 1310, y: 735 },
        { name: '7-ELEVEN 漢中門市', x: 1835, y: 325 },
        { name: '錢櫃中華新館 KTV', x: 2285, y: 600 }
      ];
      dest = spots[Math.floor(Math.random() * spots.length)];
    }
    const roll = Math.random();
    const giverLabel = giverNpc ? giverNpc.name : '街頭佈告欄';

    if (roll < 0.55) {
      return {
        id: `rnd_rush_${Date.now()}`,
        isRandom: true,
        title: `街頭急件：限時送達${dest.name}`,
        reward: 2400,
        timeLimit: 50,
        summary: `${giverLabel} 急需把一批包裹限時送到「${dest.name}」，開車或奔跑過去即可現領賞金！`,
        steps: [
          { type: 'reach_zone', text: `限時內趕往「${dest.name}」黃色導航光柱完成交件！`, targetX: dest.x, targetY: dest.y, radius: 95 }
        ]
      };
    } else {
      const candidates = this.npcs.filter(n => !n.isEnforcer && !n.ko && (!giverNpc || n.id !== giverNpc.id));
      const targetNpc = candidates[Math.floor(Math.random() * candidates.length)] || this.npcs[0];
      return {
        id: `rnd_probe_${Date.now()}`,
        isRandom: true,
        title: `徵信委託：讀心查訪${targetNpc.name}`,
        reward: 2600,
        summary: `${giverLabel} 想打聽【${targetNpc.name}】心裡的真實盤算，去對他施展一次「深度讀心 [E]」即可結案領賞！`,
        steps: [
          { type: 'probe_target', npcId: targetNpc.id, text: `跟著 GPS 找到【${targetNpc.name}】並按 [E] 施展「深度讀心」竊取真心話！`, targetX: targetNpc.x, targetY: targetNpc.y }
        ]
      };
    }
  }

  advanceQuestStep() {
    if (!this.activeQuest) return;
    this.activeQuest.stepIdx++;
    if (this.activeQuest.stepIdx >= this.activeQuest.steps.length) {
      this.completeActiveQuest();
    } else {
      audio.playSuccess();
      const nextSt = this.activeQuest.steps[this.activeQuest.stepIdx];
      this.showToast(`📍 任務推進：${nextSt.text}`, 'teal');
      this.updateObjectiveUI();
    }
  }

  completeActiveQuest(bonusOverride = null, customMsg = '') {
    if (!this.activeQuest) return;
    const q = this.activeQuest;
    const payout = bonusOverride !== null ? bonusOverride : q.reward;
    if (!q.isRandom) this.completedQuests.add(q.id);
    this.totalQuestsCompleted++;
    this.activeQuest = null;
    if (this.questBeacon) this.questBeacon.visible = false;

    this.dispatchEvent('METRIC_CHANGE', { cash: payout, showFloat: true });
    audio.playSuccess();
    this.showToast(customMsg || `🎉 任務完成：《${q.title}》！入帳 NT$ ${payout.toLocaleString()}！`, 'amber');
    this.addLog(`🎉 完成任務《${q.title}》，獲得賞金 NT$ ${payout.toLocaleString()}！`);
    this.updateObjectiveUI();
    this.updateHUD();

    // 完成全部 5 大台灣主支線劇情時，跳出「台北地下傳奇」里程碑賀卡（可繼續無限暢玩開放世界！）
    if (this.completedQuests.size >= TAIWAN_QUESTS.length && !this.legendModalShown) {
      this.legendModalShown = true;
      this.paused = true;
      this.showEndingModal({
        icon: '🏆',
        tag: '台灣開放沙盒里程碑達成',
        title: '寶島地下傳奇：黑白兩道通吃',
        desc: '從艋舺保安宮、廟口觀光夜市、皇家金豹 KTV 到內湖半導體園區，所有大人物的委託與秘密都被你一手擺平！你可以繼續留在台北街頭自由開車飆速、接取無限隨機打工或挑戰五星警網！',
        continueLabel: '繼續自由探索台灣沙盒',
        onContinue: () => {
          document.getElementById('endingModal').classList.add('hidden');
          this.paused = false;
        }
      });
    }
  }

  abandonQuest() {
    if (!this.activeQuest) return;
    this.showToast(`已放棄任務：《${this.activeQuest.title}》`, 'amber');
    this.activeQuest = null;
    if (this.questBeacon) this.questBeacon.visible = false;
    this.updateObjectiveUI();
  }

  updateActiveQuest(dt, elapsed) {
    if (!this.activeQuest || this.mode !== 'town') {
      if (this.questBeacon) this.questBeacon.visible = false;
      return;
    }
    const q = this.activeQuest;
    if (q.maxTimer > 0) {
      q.timer -= dt;
      if (q.timer <= 0) {
        audio.playAlert();
        this.showToast(`⏱️ 任務逾時失敗：《${q.title}》（可重新找委託人接取）`, 'red');
        this.activeQuest = null;
        if (this.questBeacon) this.questBeacon.visible = false;
        this.updateObjectiveUI();
        return;
      }
    }

    const st = q.steps[q.stepIdx];
    if (!st) return;

    // 若目標綁定動態移動的 NPC，每幀即時同步 GPS 座標到該 NPC 身上
    if (st.npcId) {
      const targetNpc = this.npcs.find(n => n.id === st.npcId);
      if (targetNpc) {
        st.targetX = targetNpc.x;
        st.targetY = targetNpc.y;
      }
    } else if (st.type === 'enter_tagged_car' && st.questTag) {
      const targetVeh = this.vehicles.find(v => v.questTag === st.questTag);
      if (targetVeh) {
        st.targetX = targetVeh.x;
        st.targetY = targetVeh.y;
      }
    }

    // 更新 3D 黃金 GPS 導航光柱動畫
    if (this.questBeacon && st.targetX !== undefined) {
      this.questBeacon.visible = true;
      this.questBeacon.position.set(to3DX(st.targetX), 0, to3DZ(st.targetY));
      const pulse = 1 + Math.sin(elapsed * 5) * 0.14;
      this.questBeacon.userData.qRing.scale.setScalar(pulse);
      this.questBeacon.userData.beam.rotation.y = elapsed * 1.2;
    }

    const dist = Math.hypot((st.targetX || 0) - this.player.x, (st.targetY || 0) - this.player.y);

    if (st.type === 'reach_zone' && dist < (st.radius || 90)) {
      this.advanceQuestStep();
    } else if (st.type === 'pickup_zone' && dist < (st.radius || 80)) {
      if (st.stealthDisguise && this.player.disguiseId === st.stealthDisguise) {
        this.showToast('🎭 完美偽裝成角頭阿豹騙過倉儲看守，零通緝取回媽祖金牌！', 'purple');
      } else if (st.failStars) {
        this.addWantedStars(st.failStars, '🚨 闖入東區倉儲強奪媽祖金牌！看守報警觸發 2★ 通緝！');
      }
      this.advanceQuestStep();
    } else if (st.type === 'deliver_tagged_car' && dist < (st.radius || 110)) {
      if (this.player.inVehicle && this.player.inVehicle.questTag === st.questTag && Math.abs(this.player.inVehicle.speed) < 280) {
        this.player.inVehicle.speed = 0;
        this.reduceWantedStars(2, '🕶️ KTV 堂口小弟立刻拉下鐵門掩護，幫你消除 2★ 通緝！');
        this.advanceQuestStep();
      }
    } else if (st.type === 'hack_police_quest' && dist < (st.radius || 90)) {
      // 支援 OSM 模式直接在導航光圈完成派出所證物晶片調包（偽裝警員免通緝，硬闖 +3★）
      if (this.player.disguiseFaction === 'authority') {
        this.showToast('🎭 穿著警服大搖大擺調包證物晶片，全程零通緝！', 'teal');
      } else {
        this.addWantedStars(3, '🚨 強行駭入派出所證物終端！觸發 3★ 全城警網圍捕！');
      }
      this.advanceQuestStep();
    } else if (st.type === 'collect_secrets' && Array.isArray(st.secretsNeeded)) {
      if (st.secretsNeeded.every(sid => this.secrets.has(sid))) {
        this.advanceQuestStep();
      }
    }
  }

  checkRouteOutcomes() {
    // 開放世界沙盒不強制中斷遊戲，改由任務完成與五星通緝系統動態驅動
  }

  // ==================== 6. 玩家主動操作 ====================
  spawn3DScanWave(colorHex = 0x2dd4bf, maxR = 13) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.75, 36),
      new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(to3DX(this.player.x), 0.14, to3DZ(this.player.y));
    this.fxGroup.add(ring);
    this.scanWaves.push({ mesh: ring, scale: 1, maxScale: maxR, alpha: 0.9 });
  }

  toggleMindVision() {
    if (this.paused || !this.running) return;
    this.mindVision = !this.mindVision;
    audio.playMindToggle(this.mindVision);
    document.getElementById('mindOverlay').style.opacity = this.mindVision ? '1' : '0';
    document.getElementById('btnMindVision').classList.toggle('active-glow', this.mindVision);
    this.player.mindRing.visible = this.mindVision;
    if (this.mindVision) this.spawn3DScanWave(0x2dd4bf, 18);
  }

  // ---------- GTA 載具上下車切換（直接讓玩家本人坐進駕駛座，上下車始終是同一個寫實真人！） ----------
  toggleVehicle() {
    if (this.paused || !this.running || this.mode !== 'town') return;
    if (this.player.inVehicle) {
      const veh = this.player.inVehicle;
      const vRefY = veh.y3d !== undefined ? veh.y3d : null;
      // 計算車輛左右／前後下車點並透過實體碰撞與深水檢測，確保下車永遠站在安全路面絕不卡死！
      const cosH = Math.cos(veh.heading), sinH = Math.sin(veh.heading);
      const candidates = [
        [veh.x + cosH * 46, veh.y - sinH * 46],
        [veh.x - cosH * 46, veh.y + sinH * 46],
        [veh.x - sinH * 66, veh.y - cosH * 66],
        [veh.x + sinH * 66, veh.y + cosH * 66]
      ];
      let placed = false;
      for (const [cx, cy] of candidates) {
        const res = this.resolveCircleWorld(cx, cy, this.player.radius, veh, vRefY);
        const badWater = this.isInDeepWater && this.isInDeepWater(res.x, res.y, vRefY);
        if (!this._isInsideStaticBuilding(res.x, res.y) && !badWater) {
          this.player.x = res.x;
          this.player.y = res.y;
          placed = true;
          break;
        }
      }
      if (!placed) {
        this.player.x = veh.x;
        this.player.y = veh.y;
      }
      this.player.y3d = this.getSurfaceY ? this.getSurfaceY(this.player.x, this.player.y, vRefY) : 0;
      veh.vx *= 0.25;
      veh.vy *= 0.25;
      veh.speed *= 0.25;
      this.player.moveTarget = null;
      this.detachPlayerFromVehicle();
      audio.playShapeshift();
      this.showToast('🚶 已下車步行', 'teal');
      this.updateIdentityUI();
      return;
    }

    if (!this.nearestVehicle) return;
    const veh = this.nearestVehicle;
    if (this.player.form === 'prop') this.player.form = 'human';
    veh.aiCruise = false; // 搶走巡航車後轉為玩家操控
    this.player.inVehicle = veh;
    this.player.moveTarget = null;
    this.player.x = veh.x;
    this.player.y = veh.y;
    this.player.facing = veh.heading;

    // 直接將玩家本人的 3D 真人模型坐進台灣左駕駕駛座（雙腿彎曲、雙手握方向盤，與下車完全同一人！）
    if (veh.driverMount) {
      this.clearGroup(veh.driverMount);
      if (this.player.group.parent) this.player.group.parent.remove(this.player.group);
      veh.driverMount.add(this.player.group);
      this.player.group.visible = true;
      this.syncPlayerFormVisibility();
      ModelFactory.setSeatedPose(this.player.humanMesh, true);
      const isTruck = veh.variant === 'truck';
      this.player.group.scale.setScalar(isTruck ? 0.88 : 0.85);
      this.player.group.position.set(isTruck ? 0.36 : 0.35, isTruck ? 0.22 : -0.32, isTruck ? 0.88 : -0.18);
      this.player.group.rotation.set(0, 0, 0);
    } else {
      this.player.group.visible = false;
    }
    // 切換進車時若為 GTA 視角，立刻順暢對準車尾後方
    if (this.cameraMode === 'gta') {
      this.userOrbitTimer = 0;
    }

    audio.playShapeshift();

    const st = this.activeQuest ? this.activeQuest.steps[this.activeQuest.stepIdx] : null;
    if (st && st.type === 'enter_tagged_car' && veh.questTag === st.questTag) {
      if (st.stealStars) {
        this.addWantedStars(st.stealStars, '🚨 當街強行開走目標金色超跑！觸發 2★ 警網追緝！');
      }
      this.advanceQuestStep();
    } else if (veh.isPoliceCar && this.player.disguiseFaction !== 'authority') {
      this.addWantedStars(2, '🚨 偷開城中派出所巡邏警車！觸發 2★ 警網圍捕！');
    } else {
      this.showToast(`🚗 駕駛【${veh.name}】（W/S 油門倒車 · A/D 轉向 · Space 手煞甩尾 · V 切換視角 · G 下車）`, 'teal');
    }
    this.updateIdentityUI();
  }

  performDeepProbe() {
    if (this.paused || !this.running || !this.nearestNpc || this.player.inVehicle) return;
    const npc = this.nearestNpc;
    const cost = Math.round(15 * this.energyDiscount);
    if (this.energy < cost) {
      this.showToast(`異能不足（需 ${cost}）！可去 24H 超商買珍奶或切換外星真身充能。`, 'amber');
      return;
    }

    this.energy = Math.max(0, this.energy - cost);
    this.spawn3DScanWave(0xfbbf24, 9);
    audio.playDeepProbe();

    const isJammed = this.mode === 'town' &&
      this.countermeasures.has('jammer') &&
      npc.faction === 'authority' &&
      !npc.jamBypassed;

    if (isJammed) {
      npc.jamBypassed = true;
      npc.headacheTimer = 3.0;
      npc.suspicion = Math.min(100, npc.suspicion + 18);
      this.spawnFloatText(npc.x, npc.y, '⚡ 腦波干擾！再讀一次穿透', '#f59e0b');
      this.showToast(`${npc.name} 配戴了防讀心干擾器！再按一次深度讀心即可穿透。`, 'amber');
      this.updateHUD();
      return;
    }

    this.probedNpcs.add(npc.id);
    npc.headacheTimer = 3.5;
    npc.suspicion = Math.min(100, npc.suspicion + (this.mode === 'lab' ? 12 : 20));
    this.spawnFloatText(npc.x, npc.y, '🧠 記憶與底牌已看穿！', '#5eead4');

    if (npc.secretId) {
      this.dispatchEvent('SECRET_UNLOCK', { id: npc.secretId, title: npc.secretTitle });
    } else {
      this.showToast(`已看穿 ${npc.name} 的內心想法！`, 'teal');
    }

    if (this.mode === 'town') {
      this.dispatchEvent('HABIT_RECORD', { habit: 'deepSocial', amount: 1 });
      // 檢查任務是否為深度讀心目標
      const st = this.activeQuest ? this.activeQuest.steps[this.activeQuest.stepIdx] : null;
      if (st && (st.type === 'probe_or_talk' || st.type === 'probe_target') && st.npcId === npc.id) {
        this.advanceQuestStep();
        this.updateHUD();
        return;
      }
    }

    this.openNpcModal(npc, true);
    this.updateHUD();
  }

  mimicNearestNpc() {
    if (this.paused || !this.running || !this.nearestNpc || this.player.inVehicle) return;
    const npc = this.nearestNpc;
    const cost = Math.round(20 * this.energyDiscount);
    if (this.energy < cost) {
      this.showToast(`擬態能量不足（需要 ${cost}）！`, 'amber');
      return;
    }

    const witnesses = this.getWitnesses(190, npc.id);
    const copsNear = this.npcs.some(n => n.isEnforcer && Math.hypot(n.x - this.player.x, n.y - this.player.y) < 250);
    this.energy = Math.max(0, this.energy - cost);
    this.player.form = 'human';
    this.player.disguiseId = npc.id;
    this.player.disguiseName = npc.name;
    this.player.disguiseAvatar = npc.avatar;
    this.player.disguiseFaction = npc.faction;

    const fac = FACTIONS[npc.faction] || FACTIONS.citizen;
    this.syncPlayer3DAppearance(npc.coatHex || 0x334155, fac.hex, npc.hatType || 'none', !!npc.female);
    this.syncPlayerFormVisibility();
    this.spawn3DScanWave(0xc084fc, 6);

    audio.playShapeshift();
    this.spawnResidue(this.player.x, this.player.y);
    this.spawnFloatText(this.player.x, this.player.y, `🎭 變身為 ${npc.name}`, '#c084fc');

    if (witnesses.length > 0 && this.mode === 'town') {
      witnesses.forEach(w => {
        w.suspicion = Math.min(100, w.suspicion + 45);
        w.rumor = '剛剛街上有人當場變臉成別人！！';
      });
      this.dispatchEvent('HABIT_RECORD', { habit: 'panic', amount: 1 });
      this.addWantedStars(1, `⚠️ ${witnesses[0].name} 目擊你當街變身報警！通緝 +1★！`);
    } else if (this.mode === 'town' && this.wantedStars > 0 && !copsNear) {
      this.reduceWantedStars(2, `🎭 趁警網視線外變身為 ${npc.name}，成功甩掉 2★ 通緝！`);
    } else {
      this.showToast(`完美擬態成 ${npc.name}！`, 'purple');
    }

    this.updateIdentityUI();
    this.updateHUD();
  }

  togglePropForm() {
    if (this.paused || !this.running || this.player.inVehicle) return;
    if (this.player.form === 'prop') {
      this.player.form = 'human';
      this.spawnResidue(this.player.x, this.player.y);
      audio.playShapeshift();
      this.showToast('解除盆栽擬態，恢復人形偽裝。', 'teal');
    } else {
      if (this.energy < 10) {
        this.showToast('異能不足，無法擬態成物件！', 'amber');
        return;
      }
      this.player.propIcon = this.mode === 'lab' ? '🛒' : '🪴';
      this.player.form = 'prop';
      this.player.moveTarget = null;
      audio.playShapeshift();
      this.spawn3DScanWave(0x4ade80, 5);
      this.showToast(`已擬態成路邊${this.mode === 'lab' ? '實驗推車' : '景觀盆栽'}，消星速度提升 3 倍！`, 'purple');
    }
    this.syncPlayerFormVisibility();
    this.updateIdentityUI();
  }

  toggleTrueForm() {
    if (this.paused || !this.running || this.player.inVehicle) return;
    if (this.player.form === 'true') {
      this.player.form = 'human';
      this.spawnResidue(this.player.x, this.player.y);
      audio.playShapeshift();
      this.showToast('收斂外星真身，切換回台灣市民偽裝。', 'teal');
    } else {
      this.player.form = 'true';
      audio.playShapeshift();
      this.spawn3DScanWave(0xa855f7, 7);
      this.showToast('👽 展開外星真身：超高速奔跑＋快速回能（被路人或警察看見會立即通緝！）', 'red');
    }
    this.syncPlayerFormVisibility();
    this.updateIdentityUI();
  }

  performInteract() {
    if (this.paused || !this.running) return;
    if (this.mode === 'lab' && this.nearestStation && this.nearestStation.id === 'lab_console') {
      this.handleLabConsole();
      return;
    }
    if (this.player.inVehicle) {
      if (this.mode === 'town' && this.nearestStation) {
        this.openStationModal(this.nearestStation);
      } else {
        this.toggleVehicle();
      }
      return;
    }
    if (this.mode === 'town' && this.nearestStation) {
      this.openStationModal(this.nearestStation);
      return;
    }
    if (this.nearestNpc) {
      this.openNpcModal(this.nearestNpc, false);
      return;
    }
    if (this.mode === 'town' && this.nearestVehicle) {
      this.toggleVehicle();
    }
  }

  handleLabConsole() {
    if (this.labState.playedDumb) {
      this.showToast('你已經在測試中裝弱過了，守衛已經放鬆警戒！', 'teal');
      return;
    }
    this.labState.playedDumb = true;
    this.labState.guardReduced = true;
    const removed = this.labNpcs.find(n => n.id === 'lab_guard2');
    if (removed && removed.mesh) this.entityGroup.remove(removed.mesh);
    this.labNpcs = this.labNpcs.filter(n => n.id !== 'lab_guard2');
    audio.playSuccess();
    this.showToast('🎭 刻意藏拙成功！主管判定你智力低下，已撤走電梯口的武裝守衛 B！', 'teal');
    this.addLog('🧪 在測試中刻意裝弱，成功調離一名武裝看守。');
    this.updateObjectiveUI();
  }

  // ---------- 台灣街頭商店與互動設施 Modal ----------
  openStationModal(station) {
    if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
    this.paused = true;
    const modal = document.getElementById('interactionModal');
    document.getElementById('modalAvatar').textContent = station.icon;
    document.getElementById('modalNpcName').textContent = station.name;
    document.getElementById('modalFaction').textContent = `現金 NT$ ${this.cash.toLocaleString()}`;
    document.getElementById('modalFaction').className = 'px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-900/80 text-emerald-200 border border-emerald-500/40 font-mono-tech';
    document.getElementById('modalRole').textContent = '台灣街頭商店與設施服務';
    document.getElementById('modalSurface').textContent = station.desc;
    document.getElementById('modalMindBox').classList.add('hidden');

    const opts = document.getElementById('modalOptions');
    opts.innerHTML = '';

    if (station.type === 'shop_711') {
      this.addModalOption(opts, '🧋 購買「台灣黑糖珍珠奶茶」（NT$ 65 · 異能 +55）',
        this.cash >= 65, 'btn-teal', () => {
          this.energy = Math.min(100, this.energy + 55);
          this.dispatchEvent('METRIC_CHANGE', { cash: -65, showFloat: true });
          this.showToast('🧋 吸了一大口冰涼黑糖珍奶，異能大幅恢復！', 'teal');
          audio.playSuccess();
          this.closeModal();
        });
      this.addModalOption(opts, '🍱 購買「超商御便當＋提神能量飲」（NT$ 150 · 異能全滿＋30秒奔跑加速）',
        this.cash >= 150, 'btn-amber', () => {
          this.energy = 100;
          this.speedBoostTimer = 30;
          this.dispatchEvent('METRIC_CHANGE', { cash: -150, showFloat: true });
          this.showToast('🍱 微波御便當配能量飲下肚，異能全滿且移動速度提升！', 'amber');
          audio.playSuccess();
          this.closeModal();
        });
      this.addModalOption(opts, '😷 購買「輕便風衣＋黑口罩變裝組」（NT$ 600 · 換新市民身分並消除 1★ 通緝）',
        this.cash >= 600, 'btn-purple', () => {
          this.dispatchEvent('METRIC_CHANGE', { cash: -600, showFloat: true });
          this.player.disguiseId = null;
          this.player.disguiseName = '戴口罩的超商路人';
          this.player.disguiseAvatar = '😷';
          this.player.disguiseFaction = 'citizen';
          this.syncPlayer3DAppearance(0x334155, 0x38bdf8, 'cap');
          this.reduceWantedStars(1, '😷 換上超商口罩與風衣低調混入人群，消除 1★ 通緝！');
          this.updateIdentityUI();
          audio.playSuccess();
          this.closeModal();
        });
    } else if (station.type === 'shop_market') {
      this.addModalOption(opts, '🍗 購買「豪大大雞排＋木瓜牛奶」（NT$ 160 · 異能瞬間補滿 100）',
        this.cash >= 160, 'btn-teal', () => {
          this.energy = 100;
          this.dispatchEvent('METRIC_CHANGE', { cash: -160, showFloat: true });
          this.showToast('🍗 現炸酥脆大雞排配木瓜牛奶！異能瞬間補滿！', 'teal');
          audio.playSuccess();
          this.closeModal();
        });
      this.addModalOption(opts, '🎨【地下改車廠】非法換車牌＆重烤漆（NT$ 1,200 · 換新車色並消除 3★ 通緝！）',
        this.cash >= 1200 && (this.wantedStars > 0 || !!this.player.inVehicle), 'btn-amber', () => {
          this.dispatchEvent('METRIC_CHANGE', { cash: -1200, showFloat: true });
          const targetCar = this.player.inVehicle || this.nearestVehicle;
          if (targetCar && !targetCar.isPoliceCar) {
            const palette = [0xef4444, 0x2563eb, 0x10b981, 0xf59e0b, 0x8b5cf6, 0xf8fafc];
            targetCar.color = palette[Math.floor(Math.random() * palette.length)];
            targetCar.health = 100;
            const mount = targetCar.meshMount || targetCar.holder;
            this.clearGroup(mount);
            targetCar.carMesh = ModelFactory.createCar(targetCar.color, targetCar.variant === 'truck', targetCar.variant);
            mount.add(targetCar.carMesh);
          }
          this.reduceWantedStars(3, '🎨 夜市地下改車行火速重烤漆換車牌，瞬間消除 3★ 通緝！');
          audio.playSuccess();
          this.closeModal();
        });
      this.addModalOption(opts,
        this.energyDiscount < 1 ? '✅ 已安裝「黑市腦波增幅晶片」（讀心與變身耗能減半）'
          : '🛸 購買「黑市腦波增幅晶片」（NT$ 4,500 · 永久讓讀心與擬態耗能減半！）',
        this.energyDiscount >= 1 && this.cash >= 4500, 'btn-purple', () => {
          this.energyDiscount = 0.5;
          this.dispatchEvent('METRIC_CHANGE', { cash: -4500, showFloat: true });
          this.showToast('🛸 已植入腦波增幅晶片！往後深度讀心與擬態耗能永久減半！', 'purple');
          audio.playSuccess();
          this.closeModal();
        });
    } else if (station.type === 'temple') {
      this.addModalOption(opts, '🙏 添香油錢祈福喬事（NT$ 1,000 · 廟公幫忙疏通消除 2★ 通緝）',
        this.cash >= 1000 && this.wantedStars > 0, 'btn-amber', () => {
          this.dispatchEvent('METRIC_CHANGE', { cash: -1000, showFloat: true });
          this.reduceWantedStars(2, '🙏 添香油錢誠心祈福，廟公幫忙向派出所說情消除 2★ 通緝！');
          audio.playSuccess();
          this.closeModal();
        });
      this.addModalOption(opts, '🕯️ 雙手合十參拜媽祖靜心（免費恢復 35 異能）',
        this.energy < 100, 'btn-teal', () => {
          this.energy = Math.min(100, this.energy + 35);
          this.showToast('🕯️ 檀香繚繞心神安定，恢復 35 點異能。', 'teal');
          audio.playSuccess();
          this.closeModal();
        });
    } else if (station.type === 'police') {
      const st = this.activeQuest ? this.activeQuest.steps[this.activeQuest.stepIdx] : null;
      if (st && st.type === 'hack_police_quest') {
        const disguisedCop = this.player.disguiseFaction === 'authority';
        this.addModalOption(opts,
          disguisedCop
            ? '💾【任務目標】以員警身分調包取回「竹科外星晶片隨身碟」（零通緝完美取件！）'
            : '💾【任務目標】強行駭入證物系統取走「竹科外星晶片隨身碟」（⚠️ 未偽裝員警將觸發 3★ 通緝！）',
          true, 'btn-amber', () => {
            if (disguisedCop) {
              this.showToast('🎭 穿著警服順利騙過值班台，零通緝取回外星晶片隨身碟！', 'purple');
            } else {
              this.addWantedStars(3, '🚨 強行駭入城中派出所勤務主機！警鈴大作觸發 3★ 通緝！');
            }
            this.closeModal();
            this.advanceQuestStep();
          });
      }
      const canAccess = this.player.disguiseFaction === 'authority' || this.player.form === 'true' || this.secrets.has('sheriff_booze');
      this.addModalOption(opts, '📡 駭入警政連線註銷通緝令（清空全部 ★ 通緝，需員警偽裝/外星真身/所長把柄）',
        canAccess && this.wantedStars > 0, 'btn-teal', () => {
          this.reduceWantedStars(5, '📡 已從城中派出所主機徹底刪除通緝檔案！');
          audio.playSuccess();
          this.closeModal();
        });
    } else if (station.type === 'board') {
      this.addModalOption(opts,
        this.activeQuest ? `📋 目前執行中：《${this.activeQuest.title}》` : '📋 撕下懸賞單：接取最新「台北街頭打工／徵信委託」（賞金 NT$ 2,400+）',
        !this.activeQuest, 'btn-amber', () => {
          const rq = this.generateRandomQuest(null);
          this.closeModal();
          this.startQuest(rq);
        });
    }

    this.addModalOption(opts, '離開', true, 'btn-slate', () => this.closeModal());
    modal.classList.remove('hidden');
  }

  openNpcModal(npc, fromProbe = false) {
    if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
    this.paused = true;
    const modal = document.getElementById('interactionModal');
    const fac = FACTIONS[npc.faction] || FACTIONS.citizen;

    document.getElementById('modalAvatar').textContent = npc.avatar;
    document.getElementById('modalNpcName').textContent = npc.name;
    document.getElementById('modalFaction').textContent = fac.name;
    document.getElementById('modalFaction').className = `px-2 py-0.5 rounded-full text-[11px] font-bold border ${fac.badgeBg}`;
    document.getElementById('modalRole').textContent = npc.role;
    document.getElementById('modalSurface').textContent = npc.surface;

    const mindBox = document.getElementById('modalMindBox');
    const probed = this.probedNpcs.has(npc.id);
    // 僅在實際完成「深度讀心 [E]」後才顯示真實內心想法，修正尚未讀心前對話偷洩密的問題
    if (probed || fromProbe) {
      mindBox.classList.remove('hidden');
      document.getElementById('modalSusTag').textContent = `警覺度 ${Math.round(npc.suspicion)}%`;
      document.getElementById('modalThought').textContent = npc.thought;
    } else {
      mindBox.classList.add('hidden');
    }

    const opts = document.getElementById('modalOptions');
    opts.innerHTML = '';

    // 地下國安收容室選項
    if (this.mode === 'lab') {
      if (npc.id === 'lab_intern') {
        const unlocked = this.secrets.has('lab_code');
        this.addModalOption(opts,
          unlocked ? '🤝 用外星論文資料收買實習生：立刻打開收容室雷射門！'
            : '🔒 （先對實習生按「深度讀心」找出他的怨氣與門禁密碼）',
          unlocked && !this.labState.doorOpen, 'btn-teal', () => {
            this.labState.doorOpen = true;
            this.labState.internRecruited = true;
            if (this.labDoorBars) this.labDoorBars.visible = false;
            audio.playSuccess();
            this.showToast('🔓 實習生偷偷關閉了雷射門！快變身成他或擬態推車溜去右側電梯！', 'teal');
            this.updateObjectiveUI();
            this.closeModal();
          });
      }
      if (npc.id === 'lab_chief') {
        const unlocked = this.secrets.has('lab_reactor');
        this.addModalOption(opts,
          unlocked ? '⚡【技術反殺】交出「外星反應爐方案」換取 NT$ 8,000 顧問費並撤銷通緝重返台北！'
            : '🔒 （先對主管按「深度讀心」看穿他的野心）',
          unlocked, 'btn-amber', () => {
            this.closeModal();
            this.returnToTownFromLab('hostage');
          });
      }
      const pCost = Math.round(15 * this.energyDiscount);
      this.addModalOption(opts, `🧠 立刻深度讀心（消耗 ${pCost} 異能）`, !probed && this.energy >= pCost, 'btn-purple', () => {
        this.closeModal();
        this.nearestNpc = npc;
        this.performDeepProbe();
      });
      this.addModalOption(opts, '結束對話', true, 'btn-slate', () => this.closeModal());
      modal.classList.remove('hidden');
      return;
    }

    // 1. 進行中任務的目標 NPC 互動選項（最優先顯示於頂部！）
    if (this.activeQuest) {
      const st = this.activeQuest.steps[this.activeQuest.stepIdx];
      if (st) {
        if (st.type === 'probe_or_talk' && st.npcId === npc.id) {
          this.addModalOption(opts, `📋【任務推進】向 ${npc.name} 追問媽祖金牌的下落`, true, 'btn-amber', () => {
            this.showToast(`💬 ${npc.name} 冷笑：「金牌在東區貨運倉儲啦，有種自己去拿！」`, 'amber');
            this.closeModal();
            this.advanceQuestStep();
          });
        } else if (st.type === 'talk_npc' && st.npcId === npc.id) {
          this.addModalOption(opts, `🎉【完成任務】向 ${npc.name} 交付成果（領取賞金 NT$ ${this.activeQuest.reward.toLocaleString()}）`, true, 'btn-amber', () => {
            this.closeModal();
            this.completeActiveQuest();
          });
        } else if (st.type === 'paparazzi_choice') {
          if (npc.id === st.npcId) {
            this.addModalOption(opts, '📸【交付獨家】把林議員 10/14 摩鐵密會鐵證賣給記者小蘇（領 NT$ 4,200）', true, 'btn-teal', () => {
              this.closeModal();
              this.completeActiveQuest(4200, '📸 頭條引爆全台灣！記者小蘇奉上獨家獎金 NT$ 4,200！');
            });
          } else if (npc.id === st.altNpcId) {
            this.addModalOption(opts, '👑【私下勒索封口費】拿 10/14 摩鐵鐵證向林議員索取封口費（領 NT$ 7,500 ＋ 全消通緝！）', true, 'btn-amber', () => {
              this.reduceWantedStars(5);
              this.closeModal();
              this.completeActiveQuest(7500, '👑 林議員嚇得奉上 NT$ 7,500 現金封口費，並致電派出所撤銷你的通緝！');
            });
          }
        }
      }
    }

    // 2. NPC 專屬台灣劇情任務接取選項
    if (npc.questId) {
      const qDef = TAIWAN_QUESTS.find(q => q.id === npc.questId);
      if (qDef) {
        const alreadyDone = this.completedQuests.has(qDef.id);
        const isCurrent = this.activeQuest && this.activeQuest.id === qDef.id;
        if (!isCurrent) {
          document.getElementById('modalSurface').textContent = `${npc.surface}\n📋 委託：${qDef.summary}`;
          if (this.mindVision || probed || fromProbe) {
            document.getElementById('modalThought').textContent = `${npc.thought}（💡 讀心秘訣：${qDef.mindHint}）`;
          }
          this.addModalOption(
            opts,
            alreadyDone
              ? `🔄【再次接案】重玩《${qDef.title}》（賞金 NT$ ${qDef.reward.toLocaleString()}）`
              : `❗【接取台灣街頭任務】《${qDef.title}》（賞金 NT$ ${qDef.reward.toLocaleString()}）`,
            !this.activeQuest,
            'btn-amber',
            () => {
              this.closeModal();
              this.startQuest(qDef);
            }
          );
          if (this.activeQuest) {
            this.addModalOption(opts, `⚠️（請先完成或於左上角放棄目前任務《${this.activeQuest.title}》）`, false, 'btn-slate', () => {});
          }
        }
      }
    } else if (npc.canRandomQuest && !this.activeQuest) {
      // 一般台灣市民／店員／運將隨時提供動態街頭差事
      this.addModalOption(opts, `💼【街頭打工委託】詢問 ${npc.name} 有沒有賺外快的差事（賞金 NT$ 2,400+）`, true, 'btn-amber', () => {
        const rq = this.generateRandomQuest(npc);
        this.closeModal();
        this.startQuest(rq);
      });
    }

    // 3. 秘密把柄勒索／黑科技交易／熱炒店搓湯圓
    if (npc.id === 'mayor') {
      const hasPuzzle = this.secrets.has('mayor_safe') && this.secrets.has('secret_date');
      const done = this.usedBlackmails.has('mayor');
      this.addModalOption(opts,
        done ? '✅ 已拿過林議員政治獻金封口費'
          : (hasPuzzle ? '💰【把柄勒索】亮出「10/14 摩鐵密會密碼」索取封口費（+NT$ 6,000 ＆ 清空通緝）'
            : '🔒 秘密勒索：需深度讀心【林議員】與【助理小薇】湊齊 10/14 密碼'),
        hasPuzzle && !done, 'btn-amber', () => {
          this.usedBlackmails.add('mayor');
          this.blackmailScore++;
          this.reduceWantedStars(5);
          this.dispatchEvent('METRIC_CHANGE', { cash: 6000, showFloat: true });
          this.showToast('💰 林議員滿頭大汗匯出 NT$ 6,000 封口費，並幫你擺平警方通緝！', 'amber');
          audio.playSuccess();
          this.closeModal();
        });
    }

    if (npc.id === 'sheriff') {
      const hasSecret = this.secrets.has('sheriff_booze');
      this.addModalOption(opts,
        hasSecret ? '🚓【把柄施壓】拿私藏高粱酒把柄要求所長撤銷通緝（免費清空 ★ 通緝）'
          : '🔒 深度讀心【所長老陳】可抓到他值班台的把柄',
        hasSecret && this.wantedStars > 0, 'btn-teal', () => {
          this.usedBlackmails.add('sheriff');
          this.reduceWantedStars(5, '🚓 所長老陳連忙拿起無線電撤銷你的全區通緝令！');
          audio.playSuccess();
          this.closeModal();
        });
    }

    if (npc.wantsTech) {
      const unlocked = this.secrets.has(npc.secretId);
      const done = this.sharedTechs.has(npc.wantsTech);
      this.addModalOption(opts,
        done ? `✅ 已出售外星專利給 ${npc.name}`
          : (unlocked ? `🛸【黑科技交易】${npc.techOfferName}`
            : `🔒 先深度讀心 ${npc.name} 了解他想收購哪種黑科技`),
        unlocked && !done, 'btn-teal', () => {
          this.sharedTechs.add(npc.wantsTech);
          this.dispatchEvent('METRIC_CHANGE', { cash: 5000, tech: 25, showFloat: true });
          this.showToast(`🛸 ${npc.name} 如獲至寶！當場轉帳 NT$ 5,000 技術授權金！`, 'teal');
          audio.playSuccess();
          this.closeModal();
        });
    }

    if (npc.id === 'bartender') {
      this.addModalOption(opts, '🍺 請熱炒店阿福開桌搓湯圓散播假消息（NT$ 800 · 消除 2★ 通緝）',
        this.cash >= 800 && this.wantedStars > 0, 'btn-teal', () => {
          this.dispatchEvent('METRIC_CHANGE', { cash: -800, showFloat: true });
          this.reduceWantedStars(2, '🍺 熱炒店阿福三杯下肚幫你把街頭風向全帶偏，消除 2★ 通緝！');
          audio.playSuccess();
          this.closeModal();
        });
    }

    const pCost = Math.round(15 * this.energyDiscount);
    if (!probed) {
      this.addModalOption(opts, `🧠 施展深度讀心（耗能 ${pCost} · 偷看內心秘密與任務捷徑）`, this.energy >= pCost, 'btn-purple', () => {
        this.closeModal();
        this.nearestNpc = npc;
        this.performDeepProbe();
      });
    }

    this.addModalOption(opts, '結束對話', true, 'btn-slate', () => this.closeModal());
    modal.classList.remove('hidden');
  }

  addModalOption(container, label, enabled, styleClass, onClick) {
    const btn = document.createElement('button');
    btn.className = `w-full text-left px-4 py-3 rounded-xl font-bold text-xs sm:text-sm transition flex items-center justify-between gap-2 ${
      enabled
        ? `${styleClass === 'btn-teal' ? 'bg-teal-900/80 hover:bg-teal-800 border-teal-500/50 text-teal-100'
          : styleClass === 'btn-amber' ? 'bg-amber-900/80 hover:bg-amber-800 border-amber-500/50 text-amber-100'
          : styleClass === 'btn-purple' ? 'bg-purple-900/80 hover:bg-purple-800 border-purple-500/50 text-purple-100'
          : 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-slate-200'} border cursor-pointer`
        : 'bg-slate-900/60 border border-slate-800 text-slate-500 cursor-not-allowed'
    }`;
    btn.disabled = !enabled;
    btn.textContent = label;
    if (enabled) btn.addEventListener('click', onClick);
    container.appendChild(btn);
  }

  closeModal() {
    document.getElementById('interactionModal').classList.add('hidden');
    this.paused = false;
  }
});
