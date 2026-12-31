// ==================== 物理引擎、碰撞解析、NPC AI、日夜光照與攝影機 ====================
attachEngineMethods(class PhysicsEngineMixin {
  // ==================== 7. 主更新迴圈 (3D Physics, AI & Animation) ====================
  update(dt, elapsed) {
    if (!this.running || this.paused) {
      this.updateCamera3D(dt);
      return;
    }

    // 日夜時間與動態 3D 光照（午夜 00:00 靜默換日，清晨 06:00 真正天亮時才顯示「破曉」通知！）
    if (this.mode === 'town') {
      const prevNight = this.isNight();
      const prevTime = this.time;
      this.time += dt / this.dayLengthSec;
      if (this.time >= 1) {
        this.time -= 1;
        this.day++;
        this.addLog(`🌙 進入第 ${this.day} 天午夜。`);
      }
      if (prevTime < 0.25 && this.time >= 0.25) {
        this.showToast(`🌅 第 ${this.day} 天破曉！晨曦降臨台北街頭。`, 'teal');
        this.addLog(`🌅 第 ${this.day} 天破曉（06:00）。`);
        if (this.tech >= 40) this.dispatchEvent('METRIC_CHANGE', { alert: -4 });
      }
      if (!prevNight && this.isNight()) {
        this.showToast('🌙 夜幕降臨：路燈亮起，適合展開外星真身潛行！', 'purple');
      }
      this._lightTimer -= dt;
      if (this._lightTimer <= 0) {
        this._lightTimer = 0.1;
        this.updateDayNightLighting3D();
      }
    } else {
      // 實驗室固定冷冽環境光
      this.applyLabLighting();
    }

    if (this.smallTalkCooldown > 0) this.smallTalkCooldown -= dt;
    if (this.speedBoostTimer > 0) this.speedBoostTimer -= dt;

    // 能量消長
    if (this.player.form === 'true' && !this.player.inVehicle) {
      this.energy = Math.min(100, this.energy + dt * 18);
      if (Math.random() < dt * 2.5) this.spawnResidue(this.player.x, this.player.y);
    } else if (this.player.form === 'prop' && !this.player.inVehicle) {
      this.energy = Math.max(0, this.energy - dt * 5.0 * this.energyDiscount);
      if (this.energy <= 1) {
        this.player.form = 'human';
        this.syncPlayerFormVisibility();
        this.showToast('異能耗盡，盆栽擬態自動解除！', 'amber');
        this.updateIdentityUI();
      }
    } else {
      this.energy = Math.min(100, this.energy + dt * (this.mindVision ? 0.8 : 3.6));
    }

    if (this.player.inVehicle && this.mode === 'town') {
      this.updateVehicleDriving(dt, elapsed);
    } else {
      this.updatePlayerMovement(dt, elapsed);
    }

    // 血量自然恢復（未通緝且脫離交火超過 6 秒時緩慢回血）＋中彈紅光淡出
    if (this.player.hp === undefined) this.player.hp = 100;
    if (this.wantedStars === 0 && this.player.hp < (this.player.maxHp || 100) && (performance.now() - (this.player.lastDamageTime || 0)) > 6000) {
      this.player.hp = Math.min(this.player.maxHp || 100, this.player.hp + dt * 4.0);
    }
    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 3.2);
      const dmgEl = document.getElementById('damageFlashOverlay');
      if (dmgEl) dmgEl.style.opacity = this.damageFlash.toFixed(2);
    }

    // 武器射擊冷卻與按住連發（MP5 衝鋒槍支援按住左鍵／J 掃射！）
    if ((this.player.fireCd || 0) > 0) this.player.fireCd = Math.max(0, this.player.fireCd - dt);
    if (this.player.firingHeld && !this.player.inVehicle && this.player.equippedWeapon) {
      this.firePlayerWeapon();
    }

    // 全場載具剛體碰撞物理、AI 車流巡航、OSM 即時串流、武器掉落撿取、雙向彈道與可撞飛三角錐模擬
    if (this.mode === 'town') {
      if (this.osmMapData) this.updateOSMStreaming(dt);
      this.updateVehiclesPhysics(dt, elapsed);
      this.updateDynamicProps(dt);
      this.updateWeaponPickups(dt, elapsed);
      this.updateTownNPCs(dt);
      this.updateBullets(dt);
      this.updateSearchlights(dt, elapsed);
      this.updateActiveQuest(dt, elapsed);
    } else {
      this.updateLabScene(dt);
      this.updateBullets(dt);
    }

    this.update3DFX(dt, elapsed);
    this.findNearestInteractables();
    this.updateCamera3D(dt);

    // 節流高成本 2D DOM HUD 與小地圖繪製至 ~14 Hz（徹底消除每幀 60 次 DOM/Canvas 重繪卡頓！）
    this._hudTimer -= dt;
    if (this._hudTimer <= 0) {
      this._hudTimer = 0.075;
      this.updateHUD();
    }
    this._minimapTimer -= dt;
    if (this._minimapTimer <= 0) {
      this._minimapTimer = 0.068;
      this.renderMinimap(elapsed);
    }
  }

  updateDayNightLighting3D(forceEnv = false) {
    // 計算夜晚強度 0(白晝) ~ 1(深夜)
    let night = 0;
    if (this.time < 0.22) night = 1;
    else if (this.time < 0.30) night = 1 - (this.time - 0.22) / 0.08;
    else if (this.time > 0.68) night = Math.min(1, (this.time - 0.68) / 0.09);

    const smoothstep = (e0, e1, x) => {
      const k = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return k * k * (3 - 2 * k);
    };

    // 太陽軌道 (time 0.22 ~ 0.72)
    const t = (this.time - 0.22) / 0.5;
    const tc = Math.max(0, Math.min(1, t));
    const elev = Math.sin(Math.PI * tc);
    const azim = Math.PI * tc;
    const sunY = THREE.MathUtils.lerp(Math.max(elev, -0.2), -0.35, night);
    this.skyUniforms.sunDir.value.set(Math.cos(azim) * 0.8, sunY, Math.sin(azim) * 0.6 + 0.3).normalize();

    const sunset = (1 - smoothstep(0.0, 0.35, elev)) * (1 - night);

    // 天空球漸層與太陽顏色（全程於線性空間平滑混合，不配置新物件）
    this.skyUniforms.zenith.value.copy(this._cDayZenith).lerp(this._cNightZenith, night);
    this.skyUniforms.horizon.value
      .copy(this._cDayHorizon)
      .lerp(this._cSunsetHorizon, sunset)
      .lerp(this._cNightHorizon, night);
    this.skyUniforms.groundCol.value.copy(this._cDayGround).lerp(this._cNightGround, night);
    this.skyUniforms.sunColor.value
      .copy(this._cDaySun)
      .lerp(this._cSunsetSun, sunset)
      .multiplyScalar(1 - night);

    if (this.skyMesh) this.skyMesh.visible = true;

    // 霧氣同步地平線色調（略深增加大氣層次）
    this.scene.fog.color.copy(this.skyUniforms.horizon.value).multiplyScalar(0.8);
    this.scene.fog.density = 0.009 + night * 0.006;

    // 主方向光：白晝太陽 / 夜晚月光
    const elevFactor = smoothstep(0.0, 0.3, elev);
    const isMoon = night > 0.55;
    this._isNightLight = isMoon;
    if (!isMoon) {
      this._cTmp.copy(this._cDaySun).lerp(this._cSunsetSun, sunset);
      this.dirLight.color.copy(this._cTmp);
      const dayIntensity = 2.6 * Math.max(0.18, elevFactor);
      this.dirLight.intensity = THREE.MathUtils.lerp(dayIntensity, 0.35, smoothstep(0.35, 0.55, night));
    } else {
      this.dirLight.color.copy(this._cMoonColor);
      this.dirLight.intensity = 0.35;
    }

    // 半球光（主要環境漫反射由 PMREM 提供）
    this.hemiLight.intensity = 0.35 * (1 - night) + 0.08 * night;

    // 路燈與發光燈泡夜晚增亮
    const lampPower = 0.2 + night * 3.0;
    for (const l of this.streetLampLights) l.intensity = lampPower;
    if (this.lampBulbMat) this.lampBulbMat.emissiveIntensity = 0.4 + night * 3.2;

    // 建築窗戶夜晚亮燈
    const winGlow = night * 1.8;
    for (const m of this.windowMats) m.emissiveIntensity = winGlow;

    // 人眼曝光適應：白天 0.95 -> 夜晚 1.5（同步極速直繪與 HDR 後製管線）
    const exp = 0.95 + night * 0.55;
    if (this.postfx) this.postfx.exposure = exp;
    if (this.renderer) this.renderer.toneMappingExposure = exp;
    if (this.skyUniforms && this.skyUniforms.uExposure) this.skyUniforms.uExposure.value = exp;

    // 定時刷新 PMREM 環境貼圖（每 2 秒最多一次，且僅在太陽角度或晝夜顯著變化時重建）
    this.updateEnvMap(forceEnv, night);
  }

  // ---------- GTA 載具操作輸入（純方向鍵／WASD 駕駛，滑鼠專責視角，不再點擊尋路） ----------
  updateVehicleDriving(dt, elapsed) {
    const veh = this.player.inVehicle;
    if (!veh) return;

    let throttle = 0;
    let steer = 0;
    const c = this.codes || {};
    if (c['KeyW'] || c['ArrowUp']) throttle += 1;
    if (c['KeyS'] || c['ArrowDown']) throttle -= 1;
    if (c['KeyA'] || c['ArrowLeft']) steer += 1;
    if (c['KeyD'] || c['ArrowRight']) steer -= 1;
    const handbrake = !!c['Space'];
    this.player.moveTarget = null;
    if (this.moveMarker) this.moveMarker.visible = false;

    const fx = Math.sin(veh.heading), fy = Math.cos(veh.heading);
    const rx = Math.cos(veh.heading), ry = -Math.sin(veh.heading);
    let vFwd = veh.vx * fx + veh.vy * fy;
    let vLat = veh.vx * rx + veh.vy * ry;

    const maxSpd = veh.maxSpeed || 520;
    const prevFwd = vFwd;
    if (handbrake) {
      vFwd *= Math.max(0, 1 - dt * 5.2);
      if (Math.abs(vFwd) > 160 && Math.random() < dt * 16) {
        this.spawnSmokePuff(veh.x - fx * 28, veh.y - fy * 28, 0.22, false);
      }
    } else if (throttle > 0) {
      const accel = vFwd < 0 ? 840 : 510;
      vFwd = Math.min(maxSpd, vFwd + throttle * accel * dt);
    } else if (throttle < 0) {
      const decel = vFwd > 0 ? 820 : 370;
      vFwd = Math.max(-maxSpd * 0.42, vFwd + throttle * decel * dt);
    } else {
      vFwd *= Math.max(0, 1 - dt * 2.1);
      if (Math.abs(vFwd) < 3) vFwd = 0;
    }

    // 加減速造成車身懸吊抬頭／點頭慣性
    const accelDelta = (vFwd - prevFwd) / Math.max(0.008, dt);
    veh.pitchVel += Math.max(-2.2, Math.min(2.2, -accelDelta * 0.00075)) * dt * 14;

    // 轉向與輪胎側向抓地力（手煞車時降低側向抓地力形成真實甩尾側滑）
    if (Math.abs(vFwd) > 10 && steer !== 0) {
      const dirSign = vFwd >= 0 ? 1 : -1;
      const turnFactor = Math.min(1, Math.abs(vFwd) / 145);
      const driftBoost = handbrake ? 1.48 : 1.0;
      const dYaw = steer * 2.65 * turnFactor * driftBoost * dirSign * dt;
      veh.heading += dYaw;
      // 過彎離心力車身側傾
      veh.rollVel += steer * Math.min(1, Math.abs(vFwd) / 280) * dirSign * 4.8 * dt;
    }

    const latGrip = handbrake ? 2.4 : 8.8;
    vLat *= Math.exp(-dt * latGrip);
    if (Math.abs(vLat) > 95 && Math.random() < dt * 14) {
      this.spawnSmokePuff(veh.x - fx * 26, veh.y - fy * 26, 0.2, false);
    }

    const nfx = Math.sin(veh.heading), nfy = Math.cos(veh.heading);
    const nrx = Math.cos(veh.heading), nry = -Math.sin(veh.heading);
    veh.vx = nfx * vFwd + nrx * vLat;
    veh.vy = nfy * vFwd + nry * vLat;

    if (this.player.moveTarget) {
      this.moveMarker.visible = true;
      this.moveMarker.position.set(to3DX(this.player.moveTarget.x), 0.1, to3DZ(this.player.moveTarget.y));
      this.moveMarker.scale.setScalar(1 + Math.sin(elapsed * 7) * 0.12);
    } else {
      this.moveMarker.visible = false;
    }
  }

  // ---------- 3D 撞擊火花、輪胎煙塵與引擎冒煙粒子（零 GC 共用幾何與材質） ----------
  spawnCrashFX(x, y, intensity = 0.7) {
    const sparkCount = Math.min(16, Math.max(5, Math.round(6 + intensity * 12)));
    const sx3 = to3DX(x), sz3 = to3DZ(y);
    const gy = this.getSurfaceY ? this.getSurfaceY(x, y) : 0;
    for (let i = 0; i < sparkCount; i++) {
      if (this.impactParticles.length >= 85) break;
      const mat = this.sharedSparkMats[i % this.sharedSparkMats.length];
      const m = new THREE.Mesh(this.sharedSparkGeo, mat);
      m.position.set(sx3, gy + 0.55 + Math.random() * 0.35, sz3);
      const ang = Math.random() * Math.PI * 2;
      const spd = (3.5 + Math.random() * 7.5) * (0.6 + intensity * 0.8);
      this.fxGroup.add(m);
      this.impactParticles.push({
        mesh: m,
        kind: 'spark',
        vx: Math.cos(ang) * spd,
        vy: 2.5 + Math.random() * 4.5,
        vz: Math.sin(ang) * spd,
        life: 0.26 + Math.random() * 0.24,
        maxLife: 0.5
      });
    }
    const smokeCount = Math.max(2, Math.round(2 + intensity * 4));
    for (let i = 0; i < smokeCount; i++) {
      this.spawnSmokePuff(x + (Math.random() - 0.5) * 18, y + (Math.random() - 0.5) * 18, 0.55, intensity > 0.65);
    }
  }

  spawnSmokePuff(x, y, y3d = 0.4, dark = false) {
    if (this.impactParticles.length >= 85) return;
    const mat = this.sharedSmokeMats[dark ? 1 : 0];
    const m = new THREE.Mesh(this.sharedSmokeGeo, mat);
    const gy = this.getSurfaceY ? this.getSurfaceY(x, y) : 0;
    m.position.set(to3DX(x), gy + y3d, to3DZ(y));
    m.scale.setScalar(0.55 + Math.random() * 0.45);
    this.fxGroup.add(m);
    this.impactParticles.push({
      mesh: m,
      kind: 'smoke',
      vx: (Math.random() - 0.5) * 1.1,
      vy: 1.4 + Math.random() * 1.2,
      vz: (Math.random() - 0.5) * 1.1,
      life: 0.55 + Math.random() * 0.35,
      maxLife: 0.9
    });
  }

  onVehicleImpact(vehA, vehB, contactX, contactY, impactSpeed) {
    const intensity = Math.max(0.2, Math.min(1.0, (impactSpeed - 40) / 300));
    this.spawnCrashFX(contactX, contactY, intensity);

    // 車輛血量損耗（低於 48 時引擎蓋持續冒黑煙）
    const dmg = Math.round(intensity * 18);
    if (vehA && dmg > 0) vehA.health = Math.max(10, (vehA.health || 100) - dmg);
    if (vehB && dmg > 0) vehB.health = Math.max(10, (vehB.health || 100) - dmg);

    // 碰撞聲效與攝影機震動（玩家在車內或附近時觸發）
    const involvesPlayer = (vehA === this.player.inVehicle) || (vehB === this.player.inVehicle);
    const distToPlayer = Math.hypot(contactX - this.player.x, contactY - this.player.y);
    if (involvesPlayer || distToPlayer < 480) {
      const cdOwner = vehA || vehB;
      if (!cdOwner || cdOwner.crashSoundCd <= 0) {
        audio.playCrash(involvesPlayer ? intensity : intensity * 0.6);
        if (cdOwner) cdOwner.crashSoundCd = 0.16;
      }
      const shakeScale = involvesPlayer ? 0.65 : Math.max(0, (1 - distToPlayer / 480) * 0.35);
      this.camShake = Math.min(1.0, Math.max(this.camShake, intensity * shakeScale + 0.12));
    }

    if (involvesPlayer && intensity > 0.36) {
      this.spawnFloatText(contactX, contactY, intensity > 0.72 ? '💥 轟！！猛烈撞擊！' : '💥 砰！', '#fbbf24', 2.4);
    }

    // 若玩家開車猛撞警車或在鬧區高速連環追撞，增加警方通緝熱度
    if (involvesPlayer && vehB) {
      if (vehB.isPoliceCar && impactSpeed > 110) {
        this.addWantedStars(1, '🚨 衝撞城中派出所巡邏警車！通緝 +1★！');
      } else if (impactSpeed > 190) {
        this.addWantedHeat(38, '🚨 街頭危險追撞事故！路人報案中...');
      }
    }
  }

  // ---------- 全場載具 2D 剛體物理引擎（車撞車動量交換、車撞牆反彈、AI 車流與行人撞飛） ----------
  updateVehiclesPhysics(dt, elapsed) {
    // 1. AI 車流巡航控制與靜止車輛阻力
    for (const v of this.vehicles) {
      if (v.crashSoundCd > 0) v.crashSoundCd -= dt;
      if (v.smokeCooldown > 0) v.smokeCooldown -= dt;

      if (v !== this.player.inVehicle) {
        if (v.aiCruise && v.aiWaypoints && v.aiWaypoints.length > 0) {
          const wp = v.aiWaypoints[v.aiIdx];
          const dx = wp.x - v.x, dy = wp.y - v.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 42) {
            v.aiIdx = (v.aiIdx + 1) % v.aiWaypoints.length;
          } else {
            const fx = Math.sin(v.heading), fy = Math.cos(v.heading);
            const rx = Math.cos(v.heading), ry = -Math.sin(v.heading);
            // 偵測前方 125px 內是否有玩家、行人或其他車輛，有則主動禮讓煞車
            let blockedAhead = false;
            const lookX = v.x + fx * 90, lookY = v.y + fy * 90;
            if (!this.player.inVehicle && Math.hypot(this.player.x - lookX, this.player.y - lookY) < 62) {
              blockedAhead = true;
            }
            if (!blockedAhead) {
              for (const o of this.vehicles) {
                if (o === v) continue;
                if (Math.hypot(o.x - lookX, o.y - lookY) < 76) { blockedAhead = true; break; }
              }
            }
            if (!blockedAhead) {
              for (const npc of this.npcs) {
                if (Math.hypot(npc.x - lookX, npc.y - lookY) < 52) { blockedAhead = true; break; }
              }
            }

            const desired = Math.atan2(dx, dy);
            let diff = desired - v.heading;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            let vFwd = v.vx * fx + v.vy * fy;
            let vLat = v.vx * rx + v.vy * ry;

            if (blockedAhead || v.aiPauseTimer > 0) {
              if (v.aiPauseTimer > 0) v.aiPauseTimer -= dt;
              vFwd *= Math.max(0, 1 - dt * 6.5);
            } else {
              const targetSpd = Math.abs(diff) > 0.6 ? 95 : 155;
              vFwd += (targetSpd - vFwd) * Math.min(1, dt * 3.2);
              v.heading += Math.max(-2.1, Math.min(2.1, diff * 2.8)) * dt;
            }
            vLat *= Math.exp(-dt * 7.5);
            const nfx = Math.sin(v.heading), nfy = Math.cos(v.heading);
            const nrx = Math.cos(v.heading), nry = -Math.sin(v.heading);
            v.vx = nfx * vFwd + nrx * vLat;
            v.vy = nfy * vFwd + nry * vLat;
          }
        } else {
          // 停放或遭撞飛滑行中的車輛：輪胎摩擦煞停（被撞會明顯滑行一段距離＋甩尾旋轉！）
          const fx = Math.sin(v.heading), fy = Math.cos(v.heading);
          const rx = Math.cos(v.heading), ry = -Math.sin(v.heading);
          let vFwd = v.vx * fx + v.vy * fy;
          let vLat = v.vx * rx + v.vy * ry;
          vFwd *= Math.exp(-dt * 2.6);
          vLat *= Math.exp(-dt * 5.2);
          if (Math.hypot(vFwd, vLat) < 2) { vFwd = 0; vLat = 0; }
          v.vx = fx * vFwd + rx * vLat;
          v.vy = fy * vFwd + ry * vLat;
        }
      }

      if (v.y3d === undefined) v.y3d = this.getTerrainY ? this.getTerrainY(v.x, v.y) : 0;

      // 1.5 真實台灣山路坡度重力（依車輛目前高度 v.y3d 取樣，經過高架橋下絕不誤抓橋面坡度！）
      if (this.osmMapData && this.getGroundSlope) {
        const sl = this.getGroundSlope(v.x, v.y, v.heading, v.y3d);
        if (Math.abs(sl.fwd) > 0.025 && (v === this.player.inVehicle || Math.hypot(v.vx, v.vy) > 12)) {
          const sfx = Math.sin(v.heading), sfy = Math.cos(v.heading);
          v.vx -= sfx * sl.fwd * 240 * dt;
          v.vy -= sfy * sl.fwd * 240 * dt;
        }
      }

      // 2. 高速防穿牆分段積分＋三點車身實體碰撞＋深水阻擋（實體護欄由 bridgeRails 滑順反彈，絕不硬鎖卡死！）
      const prevVx = v.x, prevVy = v.y, prevVh = v.heading;
      const subSteps = Math.max(1, Math.min(6, Math.ceil(Math.hypot(v.vx, v.vy) * dt / 12)));
      const subDt = dt / subSteps;
      for (let s = 0; s < subSteps; s++) {
        const sx = v.x, sy = v.y, sh = v.heading;
        v.x += v.vx * subDt;
        v.y += v.vy * subDt;
        v.heading += v.angVel * subDt;
        v.angVel *= Math.exp(-subDt * 4.5);
        if (Math.abs(v.angVel) < 0.005) v.angVel = 0;
        this._resolveVehicleStatic(v, true);
        if (this._isVehicleInsideBuilding(v) && !this._isVehicleInsideBuilding({ x: sx, y: sy, heading: sh, variant: v.variant })) {
          v.x = sx; v.y = sy; v.heading = sh;
          v.vx *= -0.15; v.vy *= -0.15; v.angVel = 0;
          this._resolveVehicleStatic(v, false);
          break;
        }
        if (this.isInDeepWater && this.isInDeepWater(v.x, v.y, v.y3d) && !this.isInDeepWater(sx, sy, v.y3d)) {
          v.x = sx; v.y = sy; v.heading = sh;
          v.vx *= -0.22; v.vy *= -0.22; v.angVel = 0;
          if (v === this.player.inVehicle && (!this._waterWarnCd || performance.now() - this._waterWarnCd > 2200)) {
            this._waterWarnCd = performance.now();
            this.showToast('🌊 前方為河川／海岸深水區，請行駛跨河大橋或沿道路通行！', 'teal');
          }
          break;
        }
        // 平滑立體表面高度追蹤（若離開橋面邊緣自然受重力降回地面，絕不空中卡死！）
        if (this.getSurfaceY) {
          const targetY = this.getSurfaceY(v.x, v.y, v.y3d);
          if (targetY < v.y3d - 0.35) v.y3d = Math.max(targetY, v.y3d - 14 * subDt);
          else v.y3d = targetY;
        }
      }
      if (this._isVehicleInsideBuilding(v) && !this._isVehicleInsideBuilding({ x: prevVx, y: prevVy, heading: prevVh, variant: v.variant })) {
        v.x = prevVx; v.y = prevVy; v.heading = prevVh;
        v.vx = 0; v.vy = 0; v.angVel = 0;
      }
    }

    // 4. 車輛對車輛 2D 剛體動量交換碰撞（撞擊路邊車輛會真實彈飛、旋轉、震動與冒火花！）
    for (let i = 0; i < this.vehicles.length; i++) {
      const a = this.vehicles[i];
      const afx = Math.sin(a.heading), afy = Math.cos(a.heading);
      const aOff = a.variant === 'truck' ? 26 : 23;
      const aR = a.variant === 'truck' ? 21 : 19;

      for (let j = i + 1; j < this.vehicles.length; j++) {
        const b = this.vehicles[j];
        if (Math.hypot(b.x - a.x, b.y - a.y) > 125) continue;

        const bfx = Math.sin(b.heading), bfy = Math.cos(b.heading);
        const bOff = b.variant === 'truck' ? 26 : 23;
        const bR = b.variant === 'truck' ? 21 : 19;
        const minD = aR + bR;

        let bestPen = 0;
        let bestNx = 0, bestNy = 0, bestCx = 0, bestCy = 0;
        let bestAEnd = 0, bestBEnd = 0;

        for (const sa of [1, -1]) {
          const ax = a.x + afx * aOff * sa, ay = a.y + afy * aOff * sa;
          for (const sb of [1, -1]) {
            const bx = b.x + bfx * bOff * sb, by = b.y + bfy * bOff * sb;
            const dx = bx - ax, dy = by - ay;
            const d = Math.hypot(dx, dy);
            if (d < minD) {
              const pen = minD - d;
              if (pen > bestPen) {
                bestPen = pen;
                if (d > 1e-4) { bestNx = dx / d; bestNy = dy / d; }
                else { bestNx = 1; bestNy = 0; }
                bestCx = (ax + bx) * 0.5;
                bestCy = (ay + by) * 0.5;
                bestAEnd = sa;
                bestBEnd = sb;
              }
            }
          }
        }

        if (bestPen > 0) {
          const invMa = 1 / (a.mass || 1.3);
          const invMb = 1 / (b.mass || 1.3);
          const invSum = invMa + invMb;

          // 依質量比例分離位置（絕不重疊穿模）
          const sep = bestPen * 1.02;
          a.x -= bestNx * sep * (invMa / invSum);
          a.y -= bestNy * sep * (invMa / invSum);
          b.x += bestNx * sep * (invMb / invSum);
          b.y += bestNy * sep * (invMb / invSum);

          // 相對速度衝量交換
          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const rvn = rvx * bestNx + rvy * bestNy;
          if (rvn < 0) {
            const impactSpd = -rvn;
            const restitution = 0.36;
            const imp = -(1 + restitution) * rvn / invSum;

            a.vx -= imp * invMa * bestNx;
            a.vy -= imp * invMa * bestNy;
            b.vx += imp * invMb * bestNx;
            b.vy += imp * invMb * bestNy;

            // 兩車依撞擊點產生真實車頭／車尾旋轉甩出角動量
            const aArm = (afx * aOff * bestAEnd) * bestNy - (afy * aOff * bestAEnd) * bestNx;
            const bArm = (bfx * bOff * bestBEnd) * bestNy - (bfy * bOff * bestBEnd) * bestNx;
            a.angVel = Math.max(-5, Math.min(5, a.angVel - aArm * imp * invMa * 0.00024));
            b.angVel = Math.max(-5, Math.min(5, b.angVel + bArm * imp * invMb * 0.00024));

            // 雙方車體 3D 懸吊劇烈晃動
            const arx = Math.cos(a.heading), ary = -Math.sin(a.heading);
            const brx = Math.cos(b.heading), bry = -Math.sin(b.heading);
            const jolt = Math.min(1.0, impactSpd / 220);
            a.pitchVel -= (bestNx * afx + bestNy * afy) * jolt * 4.2;
            a.rollVel  -= (bestNx * arx + bestNy * ary) * jolt * 4.6;
            b.pitchVel += (bestNx * bfx + bestNy * bfy) * jolt * 4.2;
            b.rollVel  += (bestNx * brx + bestNy * bry) * jolt * 4.6;

            if (b.aiCruise) b.aiPauseTimer = 1.6;
            if (a.aiCruise) a.aiPauseTimer = 1.6;

            if (impactSpd > 58) {
              this.onVehicleImpact(a, b, bestCx, bestCy, impactSpd);
            }
          }
          // 車撞車分離後立刻重算靜態建築碰撞，杜絕一台車把另一台車擠進牆裡
          this._resolveVehicleStatic(a, false);
          this._resolveVehicleStatic(b, false);
        }
      }
    }

    // 5. 更新 3D 車身變換、彈簧阻尼懸吊、受損引擎煙與行人撞飛判定
    for (const v of this.vehicles) {
      const fx = Math.sin(v.heading), fy = Math.cos(v.heading);
      v.speed = v.vx * fx + v.vy * fy;

      // 彈簧阻尼懸吊回復
      v.pitchVel += (-v.bodyPitch * 64 - v.pitchVel * 9.2) * dt;
      v.rollVel  += (-v.bodyRoll * 58 - v.rollVel * 8.6) * dt;
      v.bodyPitch = Math.max(-0.24, Math.min(0.24, v.bodyPitch + v.pitchVel * dt));
      v.bodyRoll  = Math.max(-0.26, Math.min(0.26, v.bodyRoll + v.rollVel * dt));

      const targetSurfY = this.getSurfaceY ? this.getSurfaceY(v.x, v.y, v.y3d) : 0;
      if (targetSurfY < v.y3d - 0.35) v.y3d = Math.max(targetSurfY, v.y3d - 14 * dt);
      else v.y3d = targetSurfY;
      const surfY = v.y3d;
      v.holder.position.set(to3DX(v.x), surfY + 0.05, to3DZ(v.y));
      v.holder.rotation.y = v.heading;
      // 距離剔除＋近距陰影開關：遠距高面數載具不繪製也不投射陰影以維持高 FPS（駕駛中車輛與 75m 內車輛皆完整可見）
      const vCamDist = Math.hypot(to3DX(v.x) - this.camLookAt.x, to3DZ(v.y) - this.camLookAt.z);
      v.holder.visible = (v === this.player.inVehicle) || (vCamDist < 75);
      const wantShadow = vCamDist < 24;
      if (v._shadowOn !== wantShadow && v.carMesh) {
        v._shadowOn = wantShadow;
        v.carMesh.traverse((o) => {
          if (o.isMesh && o.geometry && o.geometry.boundingSphere && o.geometry.boundingSphere.radius > 0.55) {
            o.castShadow = wantShadow;
          }
        });
      }
      if (v.chassisPivot) {
        if (this.osmMapData && this.getGroundSlope) {
          const sl = this.getGroundSlope(v.x, v.y, v.heading, v.y3d);
          const tPitch = -Math.atan(sl.fwd);
          const tRoll = Math.atan(sl.right);
          v.slopePitch = (v.slopePitch || 0) + (tPitch - (v.slopePitch || 0)) * Math.min(1, dt * 10);
          v.slopeRoll = (v.slopeRoll || 0) + (tRoll - (v.slopeRoll || 0)) * Math.min(1, dt * 10);
        } else {
          v.slopePitch = 0;
          v.slopeRoll = 0;
        }
        v.chassisPivot.rotation.x = v.bodyPitch + v.slopePitch;
        v.chassisPivot.rotation.z = v.bodyRoll + v.slopeRoll;
      }

      // 車輛受損引擎蓋持續冒煙
      if (v.health < 48 && v.smokeCooldown <= 0) {
        v.smokeCooldown = 0.22;
        this.spawnSmokePuff(v.x + fx * 26, v.y + fy * 26, 0.95, v.health < 28);
      }

      // 車輛撞擊與輾壓行人物理（拒絕保齡球彈飛：低速即可撞倒、車壓住爬不起來、重複輾壓扣血至重傷昏迷！）
      const spdMag = Math.hypot(v.vx, v.vy);
      if (spdMag > 16) {
        for (const npc of this.npcs) {
          if (npc.hp === undefined) npc.hp = 100;
          const isDown = !!(npc.ko || (npc.fallTimer || 0) > 0);
          const hit = this.resolveCircleVehicleOBB(npc.x, npc.y, isDown ? 11 : (npc.radius || 18), v);
          if (!hit.hit) continue;

          if (!isDown && spdMag > 32) {
            // 初次撞擊：重擊倒地（短距離翻滾落於車頭前方／柏油路面，不往側邊保齡球式彈飛！）
            const massMul = v.variant === 'truck' ? 1.35 : 1.0;
            const dmg = Math.round((24 + spdMag * 0.14) * massMul);
            npc.hp = Math.max(0, npc.hp - dmg);
            npc.fallTimer = 4.6;
            npc.crushCooldown = 0.55;
            npc.headacheTimer = 5.0;
            npc.suspicion = 100;
            // 動量主要沿車頭方向短距前推並迅速摩擦煞停於地面，讓車輪可真實輾過
            const pushSpd = Math.min(185, 36 + spdMag * 0.42);
            const vDirX = v.vx / spdMag, vDirY = v.vy / spdMag;
            npc.knockVx = vDirX * pushSpd + hit.nx * 24;
            npc.knockVy = vDirY * pushSpd + hit.ny * 24;
            // 車體真實撞擊頓挫與輕微減速
            v.pitchVel -= Math.min(2.4, 0.9 + spdMag * 0.004);
            v.vx *= 0.94;
            v.vy *= 0.94;

            if (npc.hp <= 0) {
              npc.ko = true;
              npc.koTimer = 45;
              if (npc.isEnforcer) {
                this.spawnWeaponPickup(npc.isAgent ? 'smg' : 'pistol', npc.x + 12, npc.y + 12);
              }
              if (v === this.player.inVehicle) {
                audio.playCrash(0.65);
                this.camShake = Math.max(this.camShake, 0.45);
                this.spawnFloatText(npc.x, npc.y, '💀 遭高速撞擊身亡！', '#ef4444', 3.2);
                this.addWantedStars(2, `🚨 開車撞死 ${npc.name}！警方發布 2★ 通緝！`);
              }
            } else if (v === this.player.inVehicle) {
              audio.playCrash(0.42);
              this.camShake = Math.max(this.camShake, 0.30);
              this.spawnFloatText(npc.x, npc.y, `💥 撞倒！(-${dmg} HP)`, '#f97316', 3.0);
              this.addWantedHeat(65, `🚨 開車撞倒 ${npc.name}！路人報警追緝！`);
            }
          } else if (isDown) {
            // 已經倒地：車體壓在身上時永遠無法爬起，車輪輾過時給予車身顛簸回饋與重複輾壓傷害！
            if (!npc.ko) {
              npc.fallTimer = Math.max(npc.fallTimer || 0, 1.8);
            }
            if ((npc.crushCooldown || 0) <= 0) {
              npc.crushCooldown = 0.55;
              // 輪胎輾過身體的真實懸吊顛簸與阻力
              v.pitchVel += (Math.random() > 0.5 ? 2.5 : -2.2);
              v.rollVel += (Math.random() - 0.5) * 3.8;
              v.vx *= 0.91;
              v.vy *= 0.91;
              if (v === this.player.inVehicle) {
                audio.playCrash(0.32);
                this.camShake = Math.max(this.camShake, 0.22);
              }
              if (!npc.ko) {
                const crushDmg = v.variant === 'truck' ? 62 : 44;
                npc.hp = Math.max(0, npc.hp - crushDmg);
                if (npc.hp <= 0) {
                  npc.ko = true;
                  npc.koTimer = 45;
                  npc.knockVx = 0;
                  npc.knockVy = 0;
                  if (npc.isEnforcer) {
                    this.spawnWeaponPickup(npc.isAgent ? 'smg' : 'pistol', npc.x + 12, npc.y + 12);
                  }
                  if (v === this.player.inVehicle) {
                    this.spawnFloatText(npc.x, npc.y, '💀 遭反覆輾壓身亡！', '#ef4444', 3.2);
                    this.addWantedStars(1, `🚨 反覆輾壓致 ${npc.name} 死亡！警網升級通緝！`);
                  }
                } else if (v === this.player.inVehicle) {
                  this.spawnFloatText(npc.x, npc.y, `🩸 輾壓重創！(-${crushDmg} HP)`, '#ef4444', 2.8);
                }
              }
            }
          }
        }
        // 若 AI 車撞到步行玩家，推動玩家防穿模並扣除撞擊生命值
        if (spdMag > 85 && !this.player.inVehicle && v !== this.player.inVehicle) {
          const pHit = this.resolveCircleVehicleOBB(this.player.x, this.player.y, this.player.radius, v);
          if (pHit.hit) {
            const res = this.resolveCircleWorld(pHit.x + pHit.nx * 14, pHit.y + pHit.ny * 14, this.player.radius, null);
            this.player.x = res.x;
            this.player.y = res.y;
            if ((performance.now() - (this.player.lastDamageTime || 0)) > 800) {
              this.damagePlayer(12, v.name || '街頭車輛');
            }
          }
        }
      }
    }

    // 同步玩家邏輯座標與立體高度到所駕駛車輛
    if (this.player.inVehicle) {
      const pv = this.player.inVehicle;
      this.player.x = pv.x;
      this.player.y = pv.y;
      this.player.y3d = pv.y3d || 0;
      this.player.facing = pv.heading;
      if (this.player.group.parent === this.scene) {
        this.player.group.position.set(to3DX(pv.x), this.player.y3d, to3DZ(pv.y));
      }
    }
  }

  // 檢查車輛三點（車頭／車中／車尾）是否誤入任何建築內部
  _isVehicleInsideBuilding(v) {
    const halfOff = v.variant === 'truck' ? 27 : 24;
    const fx = Math.sin(v.heading), fy = Math.cos(v.heading);
    for (const endSign of [1, 0, -1]) {
      if (this._isInsideStaticBuilding(v.x + fx * halfOff * endSign, v.y + fy * halfOff * endSign)) {
        return true;
      }
    }
    return false;
  }

  // 三點車身（車頭／車中／車尾）靜態建築、燈桿與橋樑 3D 水泥護欄實體碰撞解析，杜絕車輛邊角或護欄破圖
  _resolveVehicleStatic(v, applyImpulse = true) {
    const halfOff = v.variant === 'truck' ? 27 : 24;
    const bumpR = v.variant === 'truck' ? 22 : 20;
    const vY = v.y3d !== undefined ? v.y3d : null;
    for (let iter = 0; iter < 4; iter++) {
      let anyHit = false;
      const fx = Math.sin(v.heading), fy = Math.cos(v.heading);
      const rx = Math.cos(v.heading), ry = -Math.sin(v.heading);
      for (const endSign of [1, 0, -1]) {
        const bx = v.x + fx * halfOff * endSign;
        const by = v.y + fy * halfOff * endSign;
        const res = this.resolveCircleStatic(bx, by, bumpR, vY);
        if (res.hit) {
          anyHit = true;
          v.x += (res.x - bx);
          v.y += (res.y - by);
          if (applyImpulse) {
            const nx = res.nx, ny = res.ny;
            const vn = v.vx * nx + v.vy * ny;
            if (vn < -8) {
              const impactSpd = -vn;
              const restitution = 0.28;
              const j = -(1 + restitution) * vn;
              v.vx += j * nx;
              v.vy += j * ny;
              const tx = -ny, ty = nx;
              const vt = v.vx * tx + v.vy * ty;
              v.vx -= vt * 0.16 * tx;
              v.vy -= vt * 0.16 * ty;

              const arm = (bx - v.x) * ny - (by - v.y) * nx;
              v.angVel = Math.max(-4.5, Math.min(4.5, v.angVel + arm * j * 0.00018));

              const fwdHit = nx * fx + ny * fy;
              const latHit = nx * rx + ny * ry;
              const jolt = Math.min(1.0, impactSpd / 240);
              v.pitchVel += fwdHit * jolt * 3.6;
              v.rollVel += latHit * jolt * 4.2;

              if (impactSpd > 70) {
                this.onVehicleImpact(v, null, bx - nx * bumpR * 0.6, by - ny * bumpR * 0.6, impactSpd);
              }
            }
          }
        }
      }
      if (!anyHit) break;
    }
  }

  // ---------- 街頭可撞飛翻滾 3D 三角錐物理模擬 ----------
  updateDynamicProps(dt) {
    for (const p of this.dynamicProps) {
      // 檢查是否被任何行駛中車輛或跑步中的玩家撞到
      for (const v of this.vehicles) {
        const vSpd = Math.hypot(v.vx, v.vy);
        if (vSpd < 15) continue;
        const hit = this.resolveCircleVehicleOBB(p.x, p.y, p.radius + 4, v);
        if (hit.hit) {
          p.x = hit.x;
          p.y = hit.y;
          const boost = Math.min(540, vSpd * 1.45 + 110);
          p.vx = hit.nx * boost + v.vx * 0.5 + (Math.random() - 0.5) * 60;
          p.vy = hit.ny * boost + v.vy * 0.5 + (Math.random() - 0.5) * 60;
          p.vz = Math.max(p.vz, 3.2 + Math.min(5.5, vSpd * 0.012));
          p.vRotX = (Math.random() - 0.5) * 14;
          p.vRotZ = (Math.random() - 0.5) * 14;
          if (p.sleeping && Math.hypot(p.x - this.player.x, p.y - this.player.y) < 420) {
            audio.playConePop();
          }
          p.sleeping = false;
        }
      }

      if (!this.player.inVehicle) {
        const dx = p.x - this.player.x, dy = p.y - this.player.y;
        const d = Math.hypot(dx, dy);
        if (d < this.player.radius + p.radius && d > 0.01) {
          const nx = dx / d, ny = dy / d;
          p.vx = nx * 135;
          p.vy = ny * 135;
          p.vz = Math.max(p.vz, 1.8);
          p.vRotX = (Math.random() - 0.5) * 8;
          p.vRotZ = (Math.random() - 0.5) * 8;
          if (p.sleeping) audio.playConePop();
          p.sleeping = false;
        }
      }

      if (p.sleeping) {
        if (this.osmMapData && this.getSurfaceY) {
          const gy = this.getSurfaceY(p.x, p.y) + 0.10;
          if (Math.abs(p.mesh.position.y - gy) > 0.05) {
            p.z3d = gy;
            p.mesh.position.y = gy;
          }
        }
        continue;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vz -= 16.5 * dt; // 重力加速度
      p.z3d += p.vz * dt;
      p.rotX += p.vRotX * dt;
      p.rotZ += p.vRotZ * dt;

      // 撞到建築牆壁與停放車輛皆真實反彈（三角錐絕不穿牆或穿車）
      const wallRes = this.resolveCircleWorld(p.x, p.y, p.radius, null);
      if (wallRes.hit) {
        p.x = wallRes.x;
        p.y = wallRes.y;
        const vn = p.vx * wallRes.nx + p.vy * wallRes.ny;
        if (vn < 0) {
          p.vx -= 1.5 * vn * wallRes.nx;
          p.vy -= 1.5 * vn * wallRes.ny;
        }
      }

      // 落地彈跳與翻倒摩擦停止（底座齊平 0.18m 柏油路面上緣，絕不半截陷進路面！）
      const propSurfY = this.getSurfaceY ? this.getSurfaceY(p.x, p.y) : 0;
      const floorY = propSurfY + (Math.abs(Math.sin(p.rotX)) > 0.5 || Math.abs(Math.sin(p.rotZ)) > 0.5 ? 0.22 : 0.10);
      if (p.z3d <= floorY) {
        p.z3d = floorY;
        if (p.vz < -1.2) {
          p.vz = -p.vz * 0.38;
          p.vx *= 0.72;
          p.vy *= 0.72;
          p.vRotX *= 0.65;
          p.vRotZ *= 0.65;
        } else {
          p.vz = 0;
          p.vx *= Math.exp(-dt * 5.5);
          p.vy *= Math.exp(-dt * 5.5);
          p.vRotX *= Math.exp(-dt * 6.5);
          p.vRotZ *= Math.exp(-dt * 6.5);
          if (Math.hypot(p.vx, p.vy) < 4 && Math.abs(p.vRotX) < 0.25 && Math.abs(p.vRotZ) < 0.25) {
            p.vx = 0; p.vy = 0; p.vRotX = 0; p.vRotZ = 0;
            p.sleeping = true;
          }
        }
      }

      p.mesh.position.set(to3DX(p.x), p.z3d, to3DZ(p.y));
      p.mesh.rotation.x = p.rotX;
      p.mesh.rotation.z = p.rotZ;
    }
  }

  updatePlayerMovement(dt, elapsed) {
    // 純實體按鍵 e.code 移動（杜絕中文輸入法或失焦導致卡鍵自己走！）：移動方向對齊滑鼠視角 camYaw
    const c = this.codes || {};
    let inForward = 0, inRight = 0;
    if (c['KeyW'] || c['ArrowUp']) inForward += 1;
    if (c['KeyS'] || c['ArrowDown']) inForward -= 1;
    if (c['KeyD'] || c['ArrowRight']) inRight += 1;
    if (c['KeyA'] || c['ArrowLeft']) inRight -= 1;

    let dx = 0, dy = 0;
    if (inForward !== 0 || inRight !== 0) {
      const sinY = Math.sin(this.camYaw);
      const cosY = Math.cos(this.camYaw);
      // 攝影機往前方向是 (-sinY, -cosY)，往右是 (cosY, -sinY)
      dx = -sinY * inForward + cosY * inRight;
      dy = -cosY * inForward - sinY * inRight;
      const len = Math.hypot(dx, dy);
      if (len > 0.001) { dx /= len; dy /= len; }
    }

    const isSprint = !!(c['ShiftLeft'] || c['ShiftRight']);
    const sprint = isSprint ? 1.38 : 1.0;
    const boost = this.speedBoostTimer > 0 ? 1.28 : 1.0;
    const speedMult = (this.player.form === 'true' ? 1.52 : (this.player.form === 'prop' ? 0.34 : 1.0)) * boost * sprint;
    const moveX = dx * this.player.speed * speedMult * dt;
    const moveY = dy * this.player.speed * speedMult * dt;
    const moving = Math.hypot(moveX, moveY) > 0.05;

    // 分段實體 MTV 碰撞解析＋防穿牆與深水阻擋（絕不在橋邊或牆角永久卡死！）
    if (this.player.y3d === undefined) this.player.y3d = this.getTerrainY ? this.getTerrainY(this.player.x, this.player.y) : 0;
    const startX = this.player.x;
    const startY = this.player.y;
    const moveDist = Math.hypot(moveX, moveY);
    const pSteps = Math.max(1, Math.min(6, Math.ceil(moveDist / 8)));
    for (let ps = 0; ps < pSteps; ps++) {
      const sx = this.player.x, sy = this.player.y;
      const wasInBldg = this._isInsideStaticBuilding(sx, sy);
      const nxTry = sx + moveX / pSteps;
      const nyTry = sy + moveY / pSteps;
      const resolved = this.resolveCircleWorld(nxTry, nyTry, this.player.radius, null, this.player.y3d);
      const blockedByWater = this.isInDeepWater && this.isInDeepWater(resolved.x, resolved.y, this.player.y3d) && !this.isInDeepWater(sx, sy, this.player.y3d);
      const blockedByBldg = !wasInBldg && this._isInsideStaticBuilding(resolved.x, resolved.y);
      if (blockedByBldg || blockedByWater) {
        if (blockedByWater && (!this._waterWarnCd || performance.now() - this._waterWarnCd > 2200)) {
          this._waterWarnCd = performance.now();
          this.showToast('🌊 前方為河川／海岸深水區，請走跨河大橋或沿岸通行！', 'teal');
        }
        const tryX = this.resolveCircleWorld(nxTry, sy, this.player.radius, null, this.player.y3d);
        const tryY = this.resolveCircleWorld(sx, nyTry, this.player.radius, null, this.player.y3d);
        const okX = !this._isInsideStaticBuilding(tryX.x, tryX.y) && !(this.isInDeepWater && this.isInDeepWater(tryX.x, tryX.y, this.player.y3d));
        const okY = !this._isInsideStaticBuilding(tryY.x, tryY.y) && !(this.isInDeepWater && this.isInDeepWater(tryY.x, tryY.y, this.player.y3d));
        if (okX) {
          this.player.x = tryX.x; this.player.y = tryX.y;
        } else if (okY) {
          this.player.x = tryY.x; this.player.y = tryY.y;
        } else {
          this.player.x = sx; this.player.y = sy;
          break;
        }
      } else {
        this.player.x = resolved.x;
        this.player.y = resolved.y;
      }
      if (this.getSurfaceY) {
        const tY = this.getSurfaceY(this.player.x, this.player.y, this.player.y3d);
        if (tY < this.player.y3d - 0.35) this.player.y3d = Math.max(tY, this.player.y3d - 14 * (dt / pSteps));
        else this.player.y3d = tY;
      }
    }

    // 玩家與站立中的街頭行人實體碰撞分離（倒地／重傷昏迷者不阻擋行走）
    const activeNpcs = this.mode === 'lab' ? this.labNpcs : this.npcs;
    for (const npc of activeNpcs) {
      if (npc.ko || (npc.fallTimer || 0) > 0) continue;
      const pdx = this.player.x - npc.x;
      const pdy = this.player.y - npc.y;
      const d = Math.hypot(pdx, pdy);
      const minD = this.player.radius + (npc.radius || 18) - 2;
      if (d < minD && d > 0.01) {
        const push = (minD - d) * 0.55;
        const nx = pdx / d, ny = pdy / d;
        const pr = this.resolveCircleWorld(this.player.x + nx * push, this.player.y + ny * push, this.player.radius, null);
        if (!this._isInsideStaticBuilding(pr.x, pr.y)) {
          this.player.x = pr.x;
          this.player.y = pr.y;
        }
      }
    }
    if (this._isInsideStaticBuilding(this.player.x, this.player.y) && !this._isInsideStaticBuilding(startX, startY)) {
      this.player.x = startX;
      this.player.y = startY;
    }

    // 同步 3D 位置（嚴格依玩家立體高度 y3d，平滑降落不卡死）
    const targetPy3 = this.getSurfaceY ? this.getSurfaceY(this.player.x, this.player.y, this.player.y3d) : 0;
    if (targetPy3 < this.player.y3d - 0.35) this.player.y3d = Math.max(targetPy3, this.player.y3d - 14 * dt);
    else this.player.y3d = targetPy3;
    this.player.group.position.set(to3DX(this.player.x), this.player.y3d, to3DZ(this.player.y));
    if (this.player.equippedWeapon && this.player.form === 'human' && !this.player.inVehicle) {
      const aimYaw = Math.atan2(-Math.sin(this.camYaw), -Math.cos(this.camYaw));
      this.player.facing = aimYaw;
      if (moving) this.player.walkPhase += dt * (isSprint ? 15 : 12);
    } else if (moving) {
      const targetRot = Math.atan2(dx, dy);
      let diff = targetRot - this.player.facing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.player.facing += diff * Math.min(1, dt * 12);
      this.player.walkPhase += dt * (isSprint ? 15 : 12);
    }
    this.player.group.rotation.y = this.player.facing;

    // 人形角色動畫（glTF 骨骼混合 或 擬真雙關節四肢擺動）
    ModelFactory.animateHuman(this.player.humanMesh, moving, this.player.walkPhase, dt, isSprint, false);

    // 外星真身動畫
    if (this.player.form === 'true') {
      ModelFactory.animateAlien(this.player.alienMesh, moving, elapsed, dt);
    }

    if (this.moveMarker) this.moveMarker.visible = false;
  }

  // ---------- 精確 2D 多邊形點內判定與圓形-多邊形碰撞解析（徹底消除斜向與 L 型建築空氣牆） ----------
  _pointInPolygon(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x, yi = pts[i].y;
      const xj = pts[j].x, yj = pts[j].y;
      const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-9) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  // 判斷座標 (x, y) 是否位於任何靜態建築多邊形或矩形牆體內部（供硬防穿牆回滾檢查使用）
  _isInsideStaticBuilding(x, y) {
    const colList = this.worldColliders;
    for (let i = 0; i < colList.length; i++) {
      const col = colList[i];
      if (col.type === 'poly') {
        if (x < col.minX || x > col.maxX || y < col.minY || y > col.maxY) continue;
        if (this._pointInPolygon(x, y, col.pts)) return true;
      } else if (col.type === 'rect') {
        if (x >= col.x && x <= col.x + col.w && y >= col.y && y <= col.y + col.h) return true;
      }
    }
    return false;
  }

  // ---------- 精確 MTV 實體碰撞解析（牆壁、全場多邊形 OSM 建築、高架橋 3D 實體護欄、攤販、樹木、燈桿、旋轉車輛 OBB） ----------
  resolveCircleStatic(x, y, r, refY = null) {
    let rx = x, ry = y, hit = false, nx = 0, ny = 0;

    if (this.mode === 'lab') {
      if (rx < 85 + r) { rx = 85 + r; hit = true; nx = 1; ny = 0; }
      if (rx > LAB_CONFIG.width - 70 - r) { rx = LAB_CONFIG.width - 70 - r; hit = true; nx = -1; ny = 0; }
      if (ry < 95 + r) { ry = 95 + r; hit = true; nx = 0; ny = 1; }
      if (ry > LAB_CONFIG.height - 85 - r) { ry = LAB_CONFIG.height - 85 - r; hit = true; nx = 0; ny = -1; }
      const c = LAB_CONFIG.cellRect;
      // 收容室北、南、西玻璃牆與未開啟時的東雷射門
      const walls = [
        { x: c.x - 4, y: c.y - 6, w: c.w + 8, h: 12 },
        { x: c.x - 4, y: c.y + c.h - 6, w: c.w + 8, h: 12 },
        { x: c.x - 6, y: c.y, w: 12, h: c.h }
      ];
      if (!this.labState.doorOpen) {
        walls.push({ x: c.x + c.w - 6, y: c.y, w: 12, h: c.h });
      }
      for (const w of walls) {
        const clx = Math.max(w.x, Math.min(rx, w.x + w.w));
        const cly = Math.max(w.y, Math.min(ry, w.y + w.h));
        const dx = rx - clx, dy = ry - cly;
        const d2 = dx * dx + dy * dy;
        if (d2 < r * r) {
          hit = true;
          if (d2 > 1e-6) {
            const d = Math.sqrt(d2);
            nx = dx / d; ny = dy / d;
            rx += nx * (r - d); ry += ny * (r - d);
          } else {
            const dl = rx - w.x, dr = w.x + w.w - rx, dt2 = ry - w.y, db = w.y + w.h - ry;
            const m = Math.min(dl, dr, dt2, db);
            if (m === dl) { rx = w.x - r; nx = -1; ny = 0; }
            else if (m === dr) { rx = w.x + w.w + r; nx = 1; ny = 0; }
            else if (m === dt2) { ry = w.y - r; nx = 0; ny = -1; }
            else { ry = w.y + w.h + r; nx = 0; ny = 1; }
          }
        }
      }
    } else if (!this.osmMapData) {
      // 僅在固定大小的主線地圖套用邊界牆；OSM 即時串流模式完全「無邊界空氣牆」！
      if (rx < 36 + r) { rx = 36 + r; hit = true; nx = 1; ny = 0; }
      if (rx > WORLD_W - 36 - r) { rx = WORLD_W - 36 - r; hit = true; nx = -1; ny = 0; }
      if (ry < 36 + r) { ry = 36 + r; hit = true; nx = 0; ny = 1; }
      if (ry > WORLD_H - 36 - r) { ry = WORLD_H - 36 - r; hit = true; nx = 0; ny = -1; }
    }

    // 全場已載入靜態碰撞箱搭配高速 AABB 粗剔除：
    // 徹底根除跨 OSM 區塊大型建築（原本 margin=220 會漏判鄰區大建築導致直接穿牆！）的碰撞遺漏問題！
    const colList = this.worldColliders;

    // 所有靜態世界碰撞箱（精確多邊形 OSM 建築、矩形建築、噴水池、捷運亭、攤販、樹木、燈桿、植栽箱）
    for (let ci = 0; ci < colList.length; ci++) {
      const col = colList[ci];
      if (col.type === 'poly') {
        if (rx < col.minX - r || rx > col.maxX + r || ry < col.minY - r || ry > col.maxY + r) continue;
        const pts = col.pts;
        let bestD2 = Infinity, bestCx = rx, bestCy = ry;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const ax = pts[j].x, ay = pts[j].y;
          const bx = pts[i].x, by = pts[i].y;
          const abx = bx - ax, aby = by - ay;
          const len2 = abx * abx + aby * aby;
          let t = 0;
          if (len2 > 1e-6) {
            t = Math.max(0, Math.min(1, ((rx - ax) * abx + (ry - ay) * aby) / len2));
          }
          const px = ax + abx * t, py = ay + aby * t;
          const d2 = (rx - px) * (rx - px) + (ry - py) * (ry - py);
          if (d2 < bestD2) { bestD2 = d2; bestCx = px; bestCy = py; }
        }
        const inside = this._pointInPolygon(rx, ry, pts);
        if (inside) {
          hit = true;
          const d = Math.sqrt(bestD2);
          if (d > 1e-4) {
            nx = (bestCx - rx) / d;
            ny = (bestCy - ry) / d;
          } else {
            nx = 1; ny = 0;
          }
          rx = bestCx + nx * (r + 1.5);
          ry = bestCy + ny * (r + 1.5);
        } else if (bestD2 < r * r) {
          hit = true;
          const d = Math.sqrt(bestD2);
          if (d > 1e-4) {
            nx = (rx - bestCx) / d;
            ny = (ry - bestCy) / d;
          } else {
            nx = 1; ny = 0;
          }
          rx = bestCx + nx * r;
          ry = bestCy + ny * r;
        }
      } else if (col.type === 'rect') {
        if (rx < col.x - r || rx > col.x + col.w + r || ry < col.y - r || ry > col.y + col.h + r) continue;
        const clx = Math.max(col.x, Math.min(rx, col.x + col.w));
        const cly = Math.max(col.y, Math.min(ry, col.y + col.h));
        const dx = rx - clx, dy = ry - cly;
        const d2 = dx * dx + dy * dy;
        if (d2 < r * r) {
          hit = true;
          if (d2 > 1e-6) {
            const d = Math.sqrt(d2);
            nx = dx / d; ny = dy / d;
            rx += nx * (r - d);
            ry += ny * (r - d);
          } else {
            const dl = rx - col.x, dr = col.x + col.w - rx, dt2 = ry - col.y, db = col.y + col.h - ry;
            const m = Math.min(dl, dr, dt2, db);
            if (m === dl) { rx = col.x - r; nx = -1; ny = 0; }
            else if (m === dr) { rx = col.x + col.w + r; nx = 1; ny = 0; }
            else if (m === dt2) { ry = col.y - r; nx = 0; ny = -1; }
            else { ry = col.y + col.h + r; nx = 0; ny = 1; }
          }
        }
      } else if (col.type === 'circle') {
        const dx = rx - col.x, dy = ry - col.y;
        const minD = r + col.r;
        const d2 = dx * dx + dy * dy;
        if (d2 < minD * minD) {
          hit = true;
          const d = Math.sqrt(d2);
          if (d > 1e-4) { nx = dx / d; ny = dy / d; }
          else { nx = 1; ny = 0; }
          rx = col.x + nx * minD;
          ry = col.y + ny * minD;
        }
      }
    }

    // 3D 立體高架橋水泥護欄實體碰撞：只要實體與該橋面位於同一高度層，護欄即為堅固實體牆（合理半厚 2.5，留足轉向空間不卡車！）
    if (this.mode === 'town' && refY !== null && this.osmMapData && this.osmMapData.bridgeRails && this.osmMapData.bridgeRails.length > 0) {
      const rails = this.osmMapData.bridgeRails;
      const railHalfThick = 2.5;
      const minD = r + railHalfThick;
      const minD2 = minD * minD;
      for (let i = 0; i < rails.length; i++) {
        const rl = rails[i];
        if (refY < rl.yMid - 0.8 || refY > rl.yMid + 1.35) continue;
        if (rx < rl.minX - r || rx > rl.maxX + r || ry < rl.minY - r || ry > rl.maxY + r) continue;
        const abx = rl.x2 - rl.x1, aby = rl.y2 - rl.y1;
        const l2 = abx * abx + aby * aby;
        if (l2 < 1) continue;
        const t = Math.max(0, Math.min(1, ((rx - rl.x1) * abx + (ry - rl.y1) * aby) / l2));
        const px = rl.x1 + abx * t, py = rl.y1 + aby * t;
        const dx = rx - px, dy = ry - py;
        const d2 = dx * dx + dy * dy;
        if (d2 < minD2) {
          hit = true;
          const d = Math.sqrt(d2);
          if (d > 1e-4) { nx = dx / d; ny = dy / d; }
          else {
            const len = Math.sqrt(l2);
            nx = -aby / len; ny = abx / len;
          }
          rx = px + nx * minD;
          ry = py + ny * minD;
        }
      }
    }
    return { x: rx, y: ry, hit, nx, ny };
  }

  resolveCircleVehicleOBB(x, y, r, veh) {
    const halfW = veh.variant === 'truck' ? 22 : 19;
    const halfL = veh.variant === 'truck' ? 47 : 43;
    const fx = Math.sin(veh.heading), fy = Math.cos(veh.heading);
    const rx = Math.cos(veh.heading), ry = -Math.sin(veh.heading);

    const ddx = x - veh.x, ddy = y - veh.y;
    const lx = ddx * rx + ddy * ry;
    const lz = ddx * fx + ddy * fy;

    const clx = Math.max(-halfW, Math.min(lx, halfW));
    const clz = Math.max(-halfL, Math.min(lz, halfL));
    const dx = lx - clx, dz = lz - clz;
    const d2 = dx * dx + dz * dz;

    if (d2 >= r * r) return { x, y, hit: false, nx: 0, ny: 0 };

    let nlx, nlz, pen;
    if (d2 > 1e-6) {
      const d = Math.sqrt(d2);
      nlx = dx / d; nlz = dz / d;
      pen = r - d;
    } else {
      const ox = halfW - Math.abs(lx);
      const oz = halfL - Math.abs(lz);
      if (ox < oz) { nlx = lx >= 0 ? 1 : -1; nlz = 0; pen = ox + r; }
      else { nlx = 0; nlz = lz >= 0 ? 1 : -1; pen = oz + r; }
    }

    const wnx = nlx * rx + nlz * fx;
    const wny = nlx * ry + nlz * fy;
    return { x: x + wnx * pen, y: y + wny * pen, hit: true, nx: wnx, ny: wny };
  }

  resolveCircleWorld(x, y, r, skipVehicle = null, refY = null) {
    let rx = x, ry = y, hit = false, nx = 0, ny = 0;
    for (let iter = 0; iter < 4; iter++) {
      let iterHit = false;
      const sr = this.resolveCircleStatic(rx, ry, r, refY);
      rx = sr.x; ry = sr.y;
      if (sr.hit) { hit = true; iterHit = true; nx = sr.nx; ny = sr.ny; }
      if (this.mode === 'town') {
        for (const v of this.vehicles) {
          if (v === skipVehicle) continue;
          const vr = this.resolveCircleVehicleOBB(rx, ry, r, v);
          if (vr.hit) {
            rx = vr.x; ry = vr.y; hit = true; iterHit = true; nx = vr.nx; ny = vr.ny;
          }
        }
      }
      if (!iterHit) break;
    }
    return { x: rx, y: ry, hit, nx, ny };
  }

  isBlocked(x, y, customRadius = null, skipVehicle = null) {
    const r = customRadius !== null ? customRadius : this.player.radius;
    return this.resolveCircleWorld(x, y, r, skipVehicle).hit;
  }

  animateNpcMesh(npc, dx, dy, moving, dt) {
    if (!npc.mesh) return;
    const nx3 = to3DX(npc.x), nz3 = to3DZ(npc.y);
    const isKO = !!npc.ko;
    const fallen = isKO || (npc.fallTimer || 0) > 0;
    if (npc.y3d === undefined) npc.y3d = this.getTerrainY ? this.getTerrainY(npc.x, npc.y) : 0;
    const ny3 = this.getSurfaceY ? this.getSurfaceY(npc.x, npc.y, npc.y3d) : 0;
    npc.y3d = ny3;
    npc.mesh.position.set(nx3, ny3 + (fallen ? 0.14 : 0), nz3);
    if (moving && !fallen) {
      npc.facing = Math.atan2(dx, dy);
      npc.walkPhase += dt * 9.5;
    }
    npc.mesh.rotation.y = npc.facing;
    // 被撞倒或重傷昏迷時平躺貼地（Math.PI * 0.49），復原起身時緩慢恢復直立
    const targetTilt = fallen ? (Math.PI * 0.49) : 0;
    npc.mesh.rotation.x += (targetTilt - npc.mesh.rotation.x) * Math.min(1, dt * (fallen ? 14 : 5.5));

    const distCam = Math.hypot(nx3 - this.camLookAt.x, nz3 - this.camLookAt.z);
    // 2 級寫實真人 LOD（18m 內顯示 58k 真人＋近距陰影；18~44m 切換極輕量 180 面替身省 85% 蒙皮；>44m 剔除）
    npc.mesh.visible = distCam < 44;
    if (!npc.mesh.visible) return;
    const u = npc.mesh.userData;
    const useLod = !!(u && u.lodMesh && distCam >= 18);
    if (u && u.lodMesh && u.pivot) {
      u.pivot.visible = !useLod;
      u.lodMesh.visible = useLod;
      if (useLod) {
        u.lodMesh.position.y = moving && !fallen ? Math.abs(Math.sin(npc.walkPhase)) * 0.05 : 0;
      }
    }
    if (u && u.shadowMeshes) {
      const wantShadow = !useLod && distCam < 18;
      if (u._shadowOn !== wantShadow) {
        u._shadowOn = wantShadow;
        for (let si = 0; si < u.shadowMeshes.length; si++) u.shadowMeshes[si].castShadow = wantShadow;
      }
    }
    if (!useLod) {
      const farFromCam = distCam > 14;
      // 當玩家靠近 NPC 時，NPC 會自然稍微轉頭看向玩家（真實街頭路人眼神互動！）
      let lookAtYaw = 0;
      if (!fallen && distCam < 8.5) {
        const angToPlayer = Math.atan2(this.player.x - npc.x, this.player.y - npc.y);
        let relYaw = angToPlayer - npc.facing;
        while (relYaw > Math.PI) relYaw -= Math.PI * 2;
        while (relYaw < -Math.PI) relYaw += Math.PI * 2;
        if (Math.abs(relYaw) < 1.15) lookAtYaw = relYaw;
      }
      ModelFactory.animateHuman(npc.mesh, moving && !fallen, npc.walkPhase, dt, !!npc.isEnforcer && npc.suspicion >= 55, farFromCam, lookAtYaw);
    }

    // 腳底光圈已移除，僅在有 ringMat 時更新
    if (u && u.ringMat) {
      const isDoppel = this.player.form === 'human' && this.player.disguiseId === npc.id;
      if (isKO) {
        u.ringMat.color.setHex(0x64748b);
        u.ringMat.opacity = 0.14;
      } else if (isDoppel || npc.suspicion >= 60) {
        u.ringMat.color.setHex(0xef4444);
        u.ringMat.opacity = 0.88;
      } else {
        const fac = FACTIONS[npc.faction] || FACTIONS.citizen;
        u.ringMat.color.setHex(fac.hex);
        u.ringMat.opacity = 0.28;
      }
    }
  }

  updateTownNPCs(dt) {
    let doppelFound = false;
    let copHasSight = false;
    let copBustingNow = false;
    let bustEnforcer = null;
    const activeQStep = (this.activeQuest && this.activeQuest.steps)
      ? this.activeQuest.steps[this.activeQuest.stepIdx]
      : null;

    for (const npc of this.npcs) {
      if (npc.hp === undefined) npc.hp = 100;
      if (npc.headacheTimer > 0) npc.headacheTimer -= dt;
      if (npc.rumorCooldown > 0) npc.rumorCooldown -= dt;
      if (npc.hitCooldown > 0) npc.hitCooldown -= dt;
      if (npc.crushCooldown > 0) npc.crushCooldown -= dt;

      const pDist = Math.hypot(npc.x - this.player.x, npc.y - this.player.y);

      // 重傷昏迷（多輾幾遍掛掉）：平躺一動也不動，玩家在附近絕不會神奇爬起；僅在玩家遠離街區且超過 45 秒後才由救護車接回防任務卡死
      if (npc.ko) {
        npc.koTimer = Math.max(0, (npc.koTimer || 0) - dt);
        if (Math.hypot(npc.knockVx || 0, npc.knockVy || 0) > 2) {
          const kRes = this.resolveCircleStatic(npc.x + (npc.knockVx || 0) * dt, npc.y + (npc.knockVy || 0) * dt, npc.radius || 16);
          if (!this._isInsideStaticBuilding(kRes.x, kRes.y)) { npc.x = kRes.x; npc.y = kRes.y; }
          npc.knockVx = (npc.knockVx || 0) * Math.exp(-dt * 9.5);
          npc.knockVy = (npc.knockVy || 0) * Math.exp(-dt * 9.5);
        }
        if (npc.koTimer <= 0 && pDist > 480) {
          npc.ko = false;
          npc.hp = 100;
          npc.fallTimer = 0;
          npc.suspicion = 0;
        }
        this.animateNpcMesh(npc, 0, 0, false, dt);
        continue;
      }

      // 被車撞倒後的倒地物理（高地面摩擦迅速停下；只要被車壓在下面，計時凍結絕對爬不起來！）
      if (npc.fallTimer > 0) {
        let pinnedByCar = false;
        for (const v of this.vehicles) {
          if (this.resolveCircleVehicleOBB(npc.x, npc.y, 12, v).hit) {
            pinnedByCar = true;
            break;
          }
        }
        if (!pinnedByCar) {
          npc.fallTimer -= dt;
        } else {
          npc.fallTimer = Math.max(npc.fallTimer, 1.4);
        }
        // 只檢查靜態建築牆面（不檢查車輛 OBB，否則車輪會把倒地的人像保齡球一樣擠彈出去！）
        const kRes = this.resolveCircleStatic(npc.x + (npc.knockVx || 0) * dt, npc.y + (npc.knockVy || 0) * dt, npc.radius || 16);
        if (!this._isInsideStaticBuilding(kRes.x, kRes.y)) {
          npc.x = kRes.x;
          npc.y = kRes.y;
        }
        npc.knockVx = (npc.knockVx || 0) * Math.exp(-dt * 9.5);
        npc.knockVy = (npc.knockVy || 0) * Math.exp(-dt * 9.5);
        this.animateNpcMesh(npc, 0, 0, false, dt);
        continue;
      }

      // 員警在玩家有通緝星數時主動追捕！
      const isChasingCop = npc.isEnforcer && this.wantedStars > 0 &&
        !(this.player.form === 'prop' && pDist > 95) &&
        (pDist < 460 || this.wantedStars >= 3);

      if (isChasingCop && pDist < 350) {
        copHasSight = true;
      }

      let target = isChasingCop
        ? { x: this.player.x, y: this.player.y }
        : ((npc.nudgeTimer > 0 && npc.nudgeTarget) ? npc.nudgeTarget : npc.patrol[npc.patrolIdx]);
      if (npc.nudgeTimer > 0) npc.nudgeTimer -= dt;

      // 若此 NPC 為目前任務的目標人物且已在玩家附近，主動暫停巡邏原地等候交接（避免玩家追著跑）
      const isQuestTargetNpc = !isChasingCop && activeQStep &&
        (activeQStep.npcId === npc.id || activeQStep.altNpcId === npc.id) &&
        pDist < 420;

      let moveDx = 0, moveDy = 0, moving = false;
      if (isQuestTargetNpc) {
        npc.facing = Math.atan2(this.player.x - npc.x, this.player.y - npc.y);
      } else if (!isChasingCop && npc.waitTimer > 0) {
        npc.waitTimer -= dt;
      } else if (target) {
        const dx = target.x - npc.x;
        const dy = target.y - npc.y;
        const dist = Math.hypot(dx, dy);
        if (!isChasingCop && dist < 22) {
          npc.waitTimer = 0.8 + Math.random() * 1.6;
          npc.stuckTimer = 0;
          if (npc.nudgeTimer <= 0 && npc.patrol.length > 1) {
            npc.patrolIdx = (npc.patrolIdx + 1) % npc.patrol.length;
          }
        } else if (dist > 6) {
          const chaseBoost = isChasingCop ? (1.38 + this.wantedStars * 0.08) : (this.isNight() && !npc.isEnforcer ? 0.78 : 1.0);
          const spd = npc.speed * chaseBoost;
          const stepLen = spd * dt;
          let dirX = dx / dist, dirY = dy / dist;
          const npcR = npc.radius || 15;
          const prevX = npc.x, prevY = npc.y;

          // 0. GTA 行人靠右避讓與障礙繞行（主動繞開迎面走來的其他 NPC、玩家與路邊車輛，徹底杜絕人撞人互卡！）
          if ((npc.detourTimer || 0) > 0) {
            npc.detourTimer -= dt;
            dirX = dirX * 0.25 + (npc.detourX || 0) * 0.75;
            dirY = dirY * 0.25 + (npc.detourY || 0) * 0.75;
          }
          let steerX = 0, steerY = 0;
          for (let oi = 0; oi < this.npcs.length; oi++) {
            const other = this.npcs[oi];
            if (other === npc || other.ko || (other.fallTimer || 0) > 0) continue;
            const odx = other.x - prevX, ody = other.y - prevY;
            const od = Math.hypot(odx, ody);
            if (od > 1 && od < 66) {
              const fwdDot = (odx * dirX + ody * dirY) / od;
              if (fwdDot > -0.15) {
                const w = (1 - od / 66) * 1.45;
                // 靠右側平滑錯身（(-dirY, dirX) 為右側方向）＋輕微外推力，兩人迎面走過自動互讓絕不頂牛！
                steerX += (-dirY * 0.95 - (odx / od) * 0.65) * w;
                steerY += (dirX * 0.95 - (ody / od) * 0.65) * w;
              }
            }
          }
          if (!isChasingCop && !this.player.inVehicle && pDist > 1 && pDist < 58) {
            const pdx = this.player.x - prevX, pdy = this.player.y - prevY;
            const fwdDot = (pdx * dirX + pdy * dirY) / pDist;
            if (fwdDot > 0.05) {
              const w = (1 - pDist / 58) * 1.3;
              steerX += (-dirY * 0.9 - (pdx / pDist) * 0.6) * w;
              steerY += (dirX * 0.9 - (pdy / pDist) * 0.6) * w;
            }
          }
          for (let vi = 0; vi < this.vehicles.length; vi++) {
            const v = this.vehicles[vi];
            const vdx = v.x - prevX, vdy = v.y - prevY;
            const vd = Math.hypot(vdx, vdy);
            if (vd > 1 && vd < 96) {
              const fwdDot = (vdx * dirX + vdy * dirY) / vd;
              if (fwdDot > 0.1) {
                const w = (1 - vd / 96) * 1.75;
                const sideSign = (npc.avoidDir || 1);
                steerX += (-dirY * sideSign * 1.15 - (vdx / vd) * 0.5) * w;
                steerY += (dirX * sideSign * 1.15 - (vdy / vd) * 0.5) * w;
              }
            }
          }
          dirX += steerX;
          dirY += steerY;
          const dLen = Math.hypot(dirX, dirY);
          if (dLen > 0.001) { dirX /= dLen; dirY /= dLen; }

          // 1. 嘗試前進一步並進行建築＋車輛＋護欄實體碰撞解析
          let nr = this.resolveCircleWorld(prevX + dirX * stepLen, prevY + dirY * stepLen, npcR, null, npc.y3d);
          let actualDx = nr.x - prevX, actualDy = nr.y - prevY;
          let actualDist = Math.hypot(actualDx, actualDy);

          // 2. 若撞到建築牆角、路燈或停放車輛 → 鎖定 0.85 秒平滑切線繞行（避免下一幀又回頭撞牆震盪卡死！）
          if (nr.hit && actualDist < stepLen * 0.65) {
            if (!npc.avoidDir) npc.avoidDir = (Math.random() < 0.5 ? 1 : -1);
            let tx = -nr.ny, ty = nr.nx;
            const dotGoal = tx * (dx / dist) + ty * (dy / dist);
            const side = Math.abs(dotGoal) > 0.18 ? (dotGoal >= 0 ? 1 : -1) : npc.avoidDir;
            tx *= side; ty *= side;

            const slide1 = this.resolveCircleWorld(prevX + tx * stepLen * 0.96, prevY + ty * stepLen * 0.96, npcR, null, npc.y3d);
            const d1 = Math.hypot(slide1.x - prevX, slide1.y - prevY);
            if (d1 > actualDist + stepLen * 0.15) {
              nr = slide1;
              actualDx = slide1.x - prevX; actualDy = slide1.y - prevY; actualDist = d1;
              npc.avoidDir = side;
              npc.detourX = tx; npc.detourY = ty; npc.detourTimer = 0.85;
            } else {
              const slide2 = this.resolveCircleWorld(prevX - tx * stepLen * 0.96, prevY - ty * stepLen * 0.96, npcR, null, npc.y3d);
              const d2 = Math.hypot(slide2.x - prevX, slide2.y - prevY);
              if (d2 > actualDist + stepLen * 0.10) {
                nr = slide2;
                actualDx = slide2.x - prevX; actualDy = slide2.y - prevY; actualDist = d2;
                npc.avoidDir = -side;
                npc.detourX = -tx; npc.detourY = -ty; npc.detourTimer = 0.85;
              }
            }
          }

          if (this._isInsideStaticBuilding(nr.x, nr.y) && !this._isInsideStaticBuilding(prevX, prevY)) {
            nr = { x: prevX, y: prevY, hit: true, nx: nr.nx, ny: nr.ny };
            actualDx = 0; actualDy = 0; actualDist = 0;
          }
          npc.x = nr.x;
          npc.y = nr.y;
          moveDx = actualDx;
          moveDy = actualDy;
          moving = actualDist > Math.max(0.06, stepLen * 0.18);

          // 3. 1.2 秒實際淨位移脫困偵測（無論卡牆角、卡車縫或卡人群，1.2 秒前進不足 18px 立即重規劃平滑街道繞出！）
          if (npc._progX === undefined) { npc._progX = npc.x; npc._progY = npc.y; npc._progTimer = 0; }
          npc._progTimer += dt;
          if (npc._progTimer >= 1.2) {
            const netMoved = Math.hypot(npc.x - npc._progX, npc.y - npc._progY);
            npc._progX = npc.x; npc._progY = npc.y; npc._progTimer = 0;
            if (netMoved < 18) {
              npc.avoidDir = -(npc.avoidDir || 1);
              npc.detourTimer = 0;
              if (!isChasingCop) {
                if (this.osmMapData && typeof this._assignNearestRoadPatrol === 'function') {
                  this._assignNearestRoadPatrol(npc);
                } else if (npc.patrol && npc.patrol.length > 1) {
                  npc.patrolIdx = (npc.patrolIdx + 1) % npc.patrol.length;
                }
              }
            }
          }
        }
      }
      if (isChasingCop) npc.suspicion = Math.max(npc.suspicion, 75);
      this.animateNpcMesh(npc, moveDx, moveDy, moving, dt);

      // 1. 目擊外星真身 → 立即觸發通緝
      if (this.player.form === 'true' && !this.player.inVehicle && pDist < 195) {
        npc.suspicion = 100;
        if (!npc.rumor) {
          npc.rumor = '街上有外星怪物出沒啊！！快報警！！';
          this.dispatchEvent('HABIT_RECORD', { habit: 'panic', amount: 1 });
          this.addWantedStars(1, `🚨 ${npc.name} 目擊你的外星真身嚇壞報警！`);
        }
      }

      // 2. 本尊撞見分身
      if (!this.player.inVehicle && this.player.form === 'human' && this.player.disguiseId === npc.id && pDist < 240) {
        doppelFound = true;
        if (pDist < 135 && npc.rumorCooldown <= 0) {
          npc.rumorCooldown = 8;
          npc.suspicion = 100;
          npc.rumor = '有人冒充我的長相在街上晃！！';
          this.addWantedHeat(85, `😱 本尊撞見分身！${npc.name} 當街報警！`);
        }
      }

      // 3. 2★ 以上通緝：員警進入射程且具備真實視線（無建築遮擋）時拔槍開火射擊！
      if (npc.shootCd > 0) npc.shootCd -= dt;
      if (isChasingCop && this.wantedStars >= 2 && pDist > 42 && pDist < 380 && (npc.shootCd || 0) <= 0) {
        if (this.hasLineOfSight(npc.x, npc.y, this.player.x, this.player.y)) {
          const fireInterval = this.wantedStars >= 4 ? 0.78 : (this.wantedStars >= 3 ? 1.05 : 1.35);
          npc.shootCd = fireInterval + Math.random() * 0.25;
          npc.facing = Math.atan2(this.player.x - npc.x, this.player.y - npc.y);
          this.firePoliceBullet(npc, this.player.x, this.player.y);
        }
      }

      // 4. 員警近身攔截逮捕緩衝判定（需持續 1.6 秒被壓制才逮捕，並給予逃脫警告，避免低速倒車被秒抓！）
      if (isChasingCop) {
        const canBustCar = this.player.inVehicle && Math.abs(this.player.inVehicle.speed) < 68 && pDist < 68;
        const canBustFoot = !this.player.inVehicle && pDist < 54;
        if (canBustCar || canBustFoot) {
          copBustingNow = true;
          bustEnforcer = npc;
        }
      }
    }

    if (copBustingNow && bustEnforcer) {
      const prevProg = this.bustProgress || 0;
      this.bustProgress = Math.min(1.0, prevProg + dt / 1.6);
      if (prevProg < 0.2 && this.bustProgress >= 0.2) {
        this.spawnFloatText(this.player.x, this.player.y, '🚨 警員正在攔截！快加速逃離！', '#ef4444', 3.2);
        this.showToast('🚨 警員正在攔截逮捕！快踩油門或衝刺拉開距離！', 'red');
      }
      if (this.bustProgress >= 1.0) {
        this.bustProgress = 0;
        this.handlePoliceBusted(bustEnforcer);
        return;
      }
    } else {
      this.bustProgress = Math.max(0, (this.bustProgress || 0) - dt * 1.4);
    }

    // NPC 互相碰撞分離（僅對站立中的市民分離，倒地／昏迷者不被推走，且分離後立刻重跑牆壁碰撞！）
    for (let i = 0; i < this.npcs.length; i++) {
      const a = this.npcs[i];
      if (a.ko || (a.fallTimer || 0) > 0) continue;
      for (let j = i + 1; j < this.npcs.length; j++) {
        const b = this.npcs[j];
        if (b.ko || (b.fallTimer || 0) > 0) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const minD = 28;
        if (d < minD && d > 0.01) {
          const push = (minD - d) * 0.5;
          const nx = dx / d, ny = dy / d;
          const ra = this.resolveCircleWorld(a.x - nx * push, a.y - ny * push, a.radius || 18, null);
          const rb = this.resolveCircleWorld(b.x + nx * push, b.y + ny * push, b.radius || 18, null);
          if (!this._isInsideStaticBuilding(ra.x, ra.y)) { a.x = ra.x; a.y = ra.y; }
          if (!this._isInsideStaticBuilding(rb.x, rb.y)) { b.x = rb.x; b.y = rb.y; }
          if (a.mesh) {
            const aGy = this.getSurfaceY ? this.getSurfaceY(a.x, a.y) : 0;
            a.mesh.position.set(to3DX(a.x), aGy + ((a.fallTimer || 0) > 0 ? 0.28 : 0), to3DZ(a.y));
          }
          if (b.mesh) {
            const bGy = this.getSurfaceY ? this.getSurfaceY(b.x, b.y) : 0;
            b.mesh.position.set(to3DX(b.x), bGy + ((b.fallTimer || 0) > 0 ? 0.28 : 0), to3DZ(b.y));
          }
        }
      }
    }

    // 4. 脫離警網視線自動消星倒數
    if (this.wantedStars > 0) {
      if (!copHasSight) {
        const hideMult = (!this.player.inVehicle && this.player.form === 'prop') ? 3.0 : 1.0;
        this.wantedCooldownTimer += dt * hideMult;
        this.wantedHeat = Math.max(0, 100 * (1 - this.wantedCooldownTimer / 14));
        if (this.wantedCooldownTimer >= 14) {
          this.wantedCooldownTimer = 0;
          this.reduceWantedStars(1, '📉 成功甩開派出所警網視線，通緝降低 1★！');
        }
      } else {
        this.wantedCooldownTimer = Math.max(0, this.wantedCooldownTimer - dt * 1.5);
        this.wantedHeat = 100;
      }
    }

    if (doppelFound !== this.doppelgangerActive) {
      this.doppelgangerActive = doppelFound;
      document.getElementById('doppelWarning').classList.toggle('hidden', !doppelFound);
    }
  }

  // 真實視線遮擋檢測（判斷兩點之間是否被實心建築牆面擋住，警察絕不會穿牆開槍！）
  hasLineOfSight(x1, y1, x2, y2) {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(2, Math.min(18, Math.ceil(dist / 24)));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this._isInsideStaticBuilding(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) {
        return false;
      }
    }
    return true;
  }

  // 警察開槍發射 3D 曳光子彈與槍口火光
  firePoliceBullet(shooter, tx, ty) {
    if (!this.bullets) this.bullets = [];
    const baseAng = Math.atan2(tx - shooter.x, ty - shooter.y);
    // 模擬真實射擊散布：移動越快／開車時越容易閃過子彈
    const spread = (Math.random() - 0.5) * (this.player.inVehicle ? 0.14 : 0.11);
    const ang = baseAng + spread;
    const vx = Math.sin(ang) * 560;
    const vy = Math.cos(ang) * 560;
    const sx = shooter.x + Math.sin(ang) * 16;
    const sy = shooter.y + Math.cos(ang) * 16;
    const sGy = this.getSurfaceY ? this.getSurfaceY(sx, sy) : 0;
    const tGy = this.getSurfaceY ? this.getSurfaceY(tx, ty) : 0;
    const dist2d = Math.max(40, Math.hypot(tx - sx, ty - sy));
    const vy3d = ((tGy - sGy) / (dist2d / 560));

    const mesh = new THREE.Mesh(this.sharedBulletGeo, this.sharedBulletMat);
    mesh.position.set(to3DX(sx), sGy + 1.42, to3DZ(sy));
    mesh.rotation.y = ang;
    this.fxGroup.add(mesh);

    // 槍口瞬間火光粒子
    const muzzle = new THREE.Mesh(this.sharedMuzzleGeo, this.sharedMuzzleMat);
    muzzle.position.set(to3DX(sx), sGy + 1.45, to3DZ(sy));
    this.fxGroup.add(muzzle);
    this.impactParticles.push({
      mesh: muzzle, kind: 'spark',
      vx: 0, vy: 0, vz: 0, life: 0.08, maxLife: 0.08
    });

    const dmg = shooter.isAgent ? 14 : (this.wantedStars >= 4 ? 12 : 10);
    this.bullets.push({
      x: sx, y: sy, y3d: sGy + 1.42, vx, vy, vy3d, life: 0.95, dmg,
      shooterName: shooter.name || '巡邏員警',
      mesh
    });
    audio.playGunshot();
    if (Math.random() < 0.35) {
      this.spawnFloatText(shooter.x, shooter.y, '🔫 站住！開槍警告！', '#fbbf24', 3.0);
    }
  }

  // 街頭 3D 武器掉落物旋轉動畫與玩家走過自動撿取
  updateWeaponPickups(dt, elapsed) {
    if (!this.weaponPickups || this.weaponPickups.length === 0) return;
    for (let i = this.weaponPickups.length - 1; i >= 0; i--) {
      const wp = this.weaponPickups[i];
      if (wp.mesh) {
        const wGy = this.getSurfaceY ? this.getSurfaceY(wp.x, wp.y) : 0;
        wp.mesh.rotation.y = elapsed * 2.2 + wp.phase;
        wp.mesh.position.y = wGy + 0.68 + Math.sin(elapsed * 3.5 + wp.phase) * 0.12;
      }
      if (!this.player.inVehicle && Math.hypot(wp.x - this.player.x, wp.y - this.player.y) < 36) {
        if (wp.mesh) {
          this.worldGroup.remove(wp.mesh);
          this.disposeObject3D(wp.mesh);
        }
        this.weaponPickups.splice(i, 1);
        this.pickupWeapon(wp.weaponId, wp.ammo);
      }
    }
  }

  // 真實 3D 準星中心射線檢測：精準計算畫面正中央準星指向的 3D 世界點（NPC／車輛／建築牆面／地面）
  raycastCrosshair3D() {
    this.camera.updateMatrixWorld();
    const origin = this.camera.position;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const maxDist = 75;
    let bestT = maxDist;
    let hitNpc = null;

    // 1. 步進檢查建築外牆與真實地形／橋面交點（確保不會隔牆或隔山丘鎖定目標）
    const pCamDist = Math.hypot(to3DX(this.player.x) - origin.x, to3DZ(this.player.y) - origin.z);
    const minT = Math.max(1.2, pCamDist - 0.5);
    if (!this.osmMapData && dir.y < -0.001) {
      const tGround = (0.04 - origin.y) / dir.y;
      if (tGround > minT && tGround < bestT) bestT = tGround;
    }
    const wallStep = 0.65;
    for (let t = minT; t < bestT; t += wallStep) {
      const px = origin.x + dir.x * t;
      const py = origin.y + dir.y * t;
      const pz = origin.z + dir.z * t;
      const gY = this.getSurfaceY ? this.getSurfaceY(px / SCALE, pz / SCALE) : 0;
      if (py <= gY + 0.04) { bestT = t; break; }
      if (this._isInsideStaticBuilding(px / SCALE, pz / SCALE)) {
        bestT = t;
        break;
      }
    }

    // 2. 精準計算 3D 射線與每位存活 NPC 圓柱體（半徑 0.58m、相對地面高度 0~2.12m）的交點
    const npcList = this.mode === 'lab' ? this.labNpcs : this.npcs;
    const hitR = 0.58;
    for (const n of npcList) {
      if (n.ko) continue;
      const nx = to3DX(n.x), nz = to3DZ(n.y);
      const ocx = origin.x - nx, ocz = origin.z - nz;
      const a = dir.x * dir.x + dir.z * dir.z;
      if (a < 1e-6) continue;
      const b = 2 * (ocx * dir.x + ocz * dir.z);
      const c = ocx * ocx + ocz * ocz - hitR * hitR;
      const disc = b * b - 4 * a * c;
      if (disc < 0) continue;
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t > minT && t < bestT) {
        const hitY = origin.y + dir.y * t;
        const nGy = this.getSurfaceY ? this.getSurfaceY(n.x, n.y) : 0;
        if (hitY >= nGy && hitY <= nGy + 2.12) {
          bestT = t;
          hitNpc = n;
        }
      }
    }

    const endX = origin.x + dir.x * bestT;
    const endZ = origin.z + dir.z * bestT;
    const endGy = this.getSurfaceY ? this.getSurfaceY(endX / SCALE, endZ / SCALE) : 0;
    const point3D = new THREE.Vector3(
      endX,
      Math.max(endGy + 0.05, origin.y + dir.y * bestT),
      endZ
    );
    return { point3D, hitNpc, dist: bestT };
  }

  // 3D 雙向子彈飛行、建築掩體擋彈火花、玩家反擊擊殺 NPC／警員（掉落槍枝）與命中判定
  updateBullets(dt) {
    if (!this.bullets || this.bullets.length === 0) return;
    const npcList = this.mode === 'lab' ? this.labNpcs : this.npcs;
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.life -= dt;
      const subSteps = 3;
      const subDt = dt / subSteps;
      let remove = b.life <= 0;

      for (let s = 0; s < subSteps && !remove; s++) {
        b.x += b.vx * subDt;
        b.y += b.vy * subDt;
        if (b.y3d === undefined) b.y3d = 1.42;
        if (b.vy3d) b.y3d += b.vy3d * subDt;

        // 擊中真實地形／橋面爆火花停止
        const bGy = this.getSurfaceY ? this.getSurfaceY(b.x, b.y) : 0;
        if (b.y3d <= bGy + 0.05) {
          this.spawnCrashFX(b.x, b.y, 0.25);
          remove = true;
          break;
        }

        // 命中實心建築牆面 → 掩體擋彈並爆出火花
        if (this._isInsideStaticBuilding(b.x, b.y)) {
          this.spawnCrashFX(b.x - b.vx * 0.012, b.y - b.vy * 0.012, 0.35);
          remove = true;
          break;
        }

        if (b.fromPlayer) {
          // 玩家 3D 子彈命中 NPC／警察／特勤（同時檢查 2D 水平半徑與相對地面身高 0~2.18m）
          for (const npc of npcList) {
            if (npc.ko) continue;
            if (Math.hypot(b.x - npc.x, b.y - npc.y) < (npc.radius || 18) + 5) {
              const nGy = this.getSurfaceY ? this.getSurfaceY(npc.x, npc.y) : 0;
              if (b.y3d < nGy || b.y3d > nGy + 2.18) continue;
              if (npc.hp === undefined) npc.hp = 100;
              npc.hp = Math.max(0, npc.hp - b.dmg);
              npc.suspicion = 100;
              npc.headacheTimer = 3.0;
              this.spawnCrashFX(b.x, b.y, 0.30);
              audio.playHit();
              if (npc.hp <= 0) {
                npc.ko = true;
                npc.koTimer = 45;
                npc.fallTimer = 0;
                npc.knockVx = b.vx * 0.06;
                npc.knockVy = b.vy * 0.06;
                this.spawnFloatText(npc.x, npc.y, `💀 擊斃 ${npc.name}！`, '#ef4444', 3.1);
                if (npc.isEnforcer) {
                  this.spawnWeaponPickup(npc.isAgent ? 'smg' : 'pistol', npc.x + 14, npc.y + 10);
                  this.addWantedStars(2, `🚨 擊斃執勤員警 ${npc.name}！（掉落武器可撿取，警網升級通緝！）`);
                } else {
                  this.addWantedStars(1, `🚨 當街開槍擊斃 ${npc.name}！警方發布通緝！`);
                }
              } else {
                this.spawnFloatText(npc.x, npc.y, `🩸 -${b.dmg} HP`, '#f97316', 2.9);
                if (npc.isEnforcer && this.wantedStars < 2) {
                  this.addWantedStars(2, `🚨 襲警交火！${npc.name} 呼叫支援並拔槍還擊！`);
                } else if (this.wantedStars < 1) {
                  this.addWantedStars(1, `🚨 當街開槍傷人！警方展開追緝！`);
                }
              }
              remove = true;
              break;
            }
          }
          if (remove) break;

          // 玩家子彈命中車輛（爆火花＋扣車血）
          if (this.mode === 'town' && b.y3d <= bGy + 1.85) {
            for (const v of this.vehicles) {
              if (this.resolveCircleVehicleOBB(b.x, b.y, 5, v).hit) {
                this.spawnCrashFX(b.x, b.y, 0.36);
                v.health = Math.max(10, (v.health || 100) - Math.round(b.dmg * 0.45));
                remove = true;
                break;
              }
            }
          }
        } else {
          // 警方子彈命中玩家（步行或車內）
          const hitR = this.player.inVehicle ? 28 : 19;
          if (Math.hypot(b.x - this.player.x, b.y - this.player.y) < hitR) {
            this.spawnCrashFX(b.x, b.y, 0.35);
            this.damagePlayer(b.dmg, b.shooterName);
            remove = true;
            break;
          }

          // 警方子彈命中路邊車輛（可把路邊車當掩體擋子彈！）
          if (this.mode === 'town') {
            for (const v of this.vehicles) {
              if (v === this.player.inVehicle) continue;
              if (this.resolveCircleVehicleOBB(b.x, b.y, 5, v).hit) {
                this.spawnCrashFX(b.x, b.y, 0.32);
                remove = true;
                break;
              }
            }
          }
        }
      }

      if (remove) {
        if (b.mesh) this.fxGroup.remove(b.mesh);
        this.bullets.splice(i, 1);
      } else if (b.mesh) {
        b.mesh.position.set(to3DX(b.x), b.y3d, to3DZ(b.y));
      }
    }
  }

  updateSearchlights(dt, elapsed) {
    const active = this.isNight();
    for (const s of this.searchlights) {
      s.pivot.visible = active;
      if (!active) continue;
      s.angle = s.baseAngle + Math.sin(elapsed * s.speed) * s.sweep;
      s.pivot.rotation.y = -s.angle;

      if (this.player.form === 'prop' || this.player.disguiseFaction === 'authority') continue;
      const dx = this.player.x - s.x;
      const dy = this.player.y - s.y;
      const dist = Math.hypot(dx, dy);
      if (dist < s.range) {
        const pAngle = Math.atan2(dy, dx);
        let diff = Math.abs(pAngle - s.angle);
        if (diff > Math.PI) diff = 2 * Math.PI - diff;
        if (diff < 0.28) {
          this.dispatchEvent('METRIC_CHANGE', { alert: dt * 16 });
          if (Math.random() < dt * 2) {
            this.spawnFloatText(this.player.x, this.player.y, '🔦 宵禁探照燈鎖定！', '#ef4444');
          }
        }
      }
    }
  }

  updateLabScene(dt) {
    for (const npc of this.labNpcs) {
      if (npc.headacheTimer > 0) npc.headacheTimer -= dt;
      const target = npc.patrol[npc.patrolIdx];
      let dx = 0, dy = 0, moving = false;
      if (npc.waitTimer > 0) {
        npc.waitTimer -= dt;
      } else if (target) {
        dx = target.x - npc.x;
        dy = target.y - npc.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 8) {
          npc.waitTimer = 1.2;
          npc.patrolIdx = (npc.patrolIdx + 1) % npc.patrol.length;
        } else {
          const stepX = (dx / dist) * npc.speed * dt;
          const stepY = (dy / dist) * npc.speed * dt;
          const lr = this.resolveCircleStatic(npc.x + stepX, npc.y + stepY, npc.radius || 15);
          npc.x = lr.x;
          npc.y = lr.y;
          moving = true;
        }
      }
      this.animateNpcMesh(npc, dx, dy, moving, dt);

      if (this.labState.doorOpen && npc.isEnforcer && this.player.x > LAB_CONFIG.cellRect.x + LAB_CONFIG.cellRect.w) {
        const pDist = Math.hypot(npc.x - this.player.x, npc.y - this.player.y);
        const disguisedSafely = this.player.form === 'prop' || this.player.disguiseId === 'lab_intern' || this.player.disguiseId === 'lab_chief';
        if (pDist < 120 && !disguisedSafely) {
          this.player.x = 220;
          this.player.y = 335;
          this.player.moveTarget = null;
          audio.playAlert();
          this.showToast('🚨 被守衛抓回收容室！請變身成「實習生」或「擬態推車」再溜過去！', 'red');
        }
      }
    }

    const ex = LAB_CONFIG.exitRect;
    if (this.player.x > ex.x && this.player.x < ex.x + ex.w && this.player.y > ex.y && this.player.y < ex.y + ex.h) {
      this.returnToTownFromLab('escape');
    }
  }

  update3DFX(dt, elapsed) {
    // 警局警燈與巡邏警車紅藍閃燈
    if (this.policeBeacon) this.policeBeacon.rotation.y = elapsed * 5.5;
    const flashPhase = Math.sin(elapsed * 14) > 0;
    for (const v of this.vehicles) {
      const pb = v.carMesh && v.carMesh.userData && v.carMesh.userData.policeBar;
      if (pb) {
        pb.rMat.emissiveIntensity = flashPhase ? 3.2 : 0.3;
        pb.bMat.emissiveIntensity = flashPhase ? 0.3 : 3.2;
      }
    }

    // 噴水池粒子動畫
    for (const p of this.fountainParticles) {
      const t = (elapsed * 1.6 + p.phase) % 1;
      const r = 0.25 + t * 1.45;
      const y = 1.85 + Math.sin(t * Math.PI) * 1.15 - t * 1.2;
      p.mesh.position.set(p.cx + Math.cos(p.angle) * r, Math.max(0.55, y), p.cz + Math.sin(p.angle) * r);
    }

    // 互動設施浮動晶體
    for (const sb of this.stationBeacons) {
      sb.mesh.rotation.y = elapsed * 1.8;
      sb.mesh.position.y = sb.baseY + Math.sin(elapsed * 3) * 0.16;
    }

    // 紫色能量殘留消退
    for (let i = this.residues.length - 1; i >= 0; i--) {
      const r = this.residues[i];
      r.life -= dt;
      r.mesh.material.opacity = Math.max(0, (r.life / r.maxLife) * 0.7);
      r.mesh.position.y = 0.28 + Math.sin(elapsed * 4 + i) * 0.1;
      if (r.life <= 0) {
        this.fxGroup.remove(r.mesh);
        if (r.mesh.material) r.mesh.material.dispose();
        this.residues.splice(i, 1);
      }
    }

    // 謠言拋物線光球
    for (let i = this.rumorWaves.length - 1; i >= 0; i--) {
      const w = this.rumorWaves[i];
      w.progress += dt * 1.35;
      const t = Math.min(1, w.progress);
      const cx = w.x1 + (w.x2 - w.x1) * t;
      const cz = w.z1 + (w.z2 - w.z1) * t;
      const cy = 2.0 + Math.sin(t * Math.PI) * 2.4;
      w.mesh.position.set(cx, cy, cz);
      if (w.progress >= 1) {
        this.fxGroup.remove(w.mesh);
        if (w.mesh.material) w.mesh.material.dispose();
        this.rumorWaves.splice(i, 1);
      }
    }

    // 讀心擴散波紋
    for (let i = this.scanWaves.length - 1; i >= 0; i--) {
      const s = this.scanWaves[i];
      s.scale += dt * 20;
      s.alpha = Math.max(0, 1 - s.scale / s.maxScale);
      s.mesh.scale.setScalar(s.scale);
      s.mesh.material.opacity = s.alpha;
      if (s.alpha <= 0.02) {
        this.fxGroup.remove(s.mesh);
        if (s.mesh.geometry) s.mesh.geometry.dispose();
        if (s.mesh.material) s.mesh.material.dispose();
        this.scanWaves.splice(i, 1);
      }
    }

    // 飄浮文字壽命
    for (let i = this.floatTexts.length - 1; i >= 0; i--) {
      const f = this.floatTexts[i];
      f.y3d += dt * 1.6;
      f.life -= dt;
      if (f.life <= 0) this.floatTexts.splice(i, 1);
    }

    // 3D 撞擊火花與輪胎／引擎煙塵粒子動畫
    for (let i = this.impactParticles.length - 1; i >= 0; i--) {
      const p = this.impactParticles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.fxGroup.remove(p.mesh);
        this.impactParticles.splice(i, 1);
        continue;
      }
      const t = Math.max(0, p.life / p.maxLife);
      if (p.kind === 'spark') {
        p.vy -= 14 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y = Math.max(0.08, p.mesh.position.y + p.vy * dt);
        p.mesh.position.z += p.vz * dt;
        p.mesh.rotation.x += dt * 12;
        p.mesh.rotation.y += dt * 15;
        p.mesh.scale.setScalar(t);
      } else {
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        const sc = t > 0.5 ? (0.45 + (1 - t) * 0.95) : (t * 1.4);
        p.mesh.scale.setScalar(Math.max(0.02, sc));
      }
    }
  }

  toggleCameraMode() {
    this.cameraMode = this.cameraMode === 'gta' ? 'orbit' : 'gta';
    const lbl = document.getElementById('camModeLabel');
    if (lbl) lbl.textContent = this.cameraMode === 'gta' ? 'GTA視角' : '俯視角';
    if (this.cameraMode === 'gta') {
      this.userOrbitTimer = 0;
      this.camPitch = this.player.inVehicle ? 0.25 : 0.38;
      this.camDist = this.player.inVehicle ? 11.2 : 12.6;
    } else {
      this.camPitch = 0.84;
      this.camDist = 24;
    }
    this.showToast(
      this.cameraMode === 'gta' ? '🎥 已切換為「GTA 低角度實景跟車視角」（按 V 隨時切換）' : '🎥 已切換為「高空俯視戰術視角」（按 V 隨時切換）',
      'teal'
    );
  }

  updateCamera3D(dt) {
    if (this.userOrbitTimer > 0 && !this.isDragging) {
      this.userOrbitTimer = Math.max(0, this.userOrbitTimer - dt);
    }

    const inCar = !!this.player.inVehicle;
    const isArmed = !inCar && !!this.player.equippedWeapon && this.player.form === 'human' && this.cameraMode === 'gta';
    // 持槍越肩 FPS/TPS 瞄準偏移：將鏡頭略往右肩偏 0.62m，玩家身體不擋住中心準星，並支援完整 360° 自由水平＋上下俯仰瞄準！
    const shSideX = Math.cos(this.camYaw);
    const shSideZ = -Math.sin(this.camYaw);
    const pSurfY = (this.player.y3d !== undefined)
      ? this.player.y3d
      : (this.getSurfaceY ? this.getSurfaceY(this.player.x, this.player.y, 0) : 0);
    const tx = to3DX(this.player.x) + (isArmed ? shSideX * 0.62 : 0);
    const tz = to3DZ(this.player.y) + (isArmed ? shSideZ * 0.62 : 0);
    const targetY = pSurfY + (this.cameraMode === 'gta' ? (inCar ? 1.55 : (isArmed ? 1.72 : 1.78)) : 1.2);
    // 指數衰減平滑跟隨（跨任意幀率皆 100% 絲滑一致，消除高／低幀波動造成的畫面抖動）
    const lerpF = 1 - Math.exp(-(inCar ? 14 : (isArmed ? 22 : 11)) * dt);
    this.camLookAt.x += (tx - this.camLookAt.x) * lerpF;
    this.camLookAt.y += (targetY - this.camLookAt.y) * lerpF;
    this.camLookAt.z += (tz - this.camLookAt.z) * lerpF;

    // GTA 低角度跟車模式：開車時自動滑順對準車尾後方；持槍時完全保留玩家自由俯仰角不強拉回地面！
    let effPitch = this.camPitch;
    let effDist = this.camDist;
    if (this.cameraMode === 'gta') {
      if (inCar && this.userOrbitTimer <= 0 && !this.isDragging) {
        const veh = this.player.inVehicle;
        if (Math.abs(veh.speed) > 15 || !this.running) {
          const desiredYaw = veh.heading + Math.PI;
          let diff = desiredYaw - this.camYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          this.camYaw += diff * (1 - Math.exp(-4.8 * dt));
        }
        const targetPitch = 0.24;
        this.camPitch += (targetPitch - this.camPitch) * (1 - Math.exp(-5.0 * dt));
      } else if (!inCar && !isArmed && this.userOrbitTimer <= 0 && !this.isDragging) {
        this.camPitch += (0.36 - this.camPitch) * (1 - Math.exp(-4.0 * dt));
      }
      effPitch = this.camPitch;
      const speedExtra = inCar ? Math.min(3.4, Math.abs(this.player.inVehicle.speed) / 140) : 0;
      effDist = (inCar
        ? Math.max(7.5, Math.min(22, this.camDist))
        : (isArmed ? Math.max(3.8, Math.min(9.5, this.camDist * 0.45)) : Math.max(6.5, Math.min(24, this.camDist)))) + speedExtra;
    } else {
      const driveExtra = inCar ? (4.5 + Math.min(4.0, Math.abs(this.player.inVehicle.speed) / 140)) : 0;
      effDist = this.camDist + driveExtra;
    }

    // 攝影機防穿建築牆面三射線檢測（中心＋左右肩寬 0.55m 偏置採樣，防止鏡頭兩側半截穿進牆角遮擋視線）
    const dirX = Math.sin(this.camYaw) * Math.cos(effPitch);
    const dirY = Math.sin(effPitch);
    const dirZ = Math.cos(this.camYaw) * Math.cos(effPitch);
    const sideX = Math.cos(this.camYaw);
    const sideZ = -Math.sin(this.camYaw);

    let safeDist = effDist;
    if (this.mode === 'town') {
      const steps = 18;
      const lateralOffsets = [0, -0.58, 0.58];
      for (const lat of lateralOffsets) {
        for (let s = 1; s <= steps; s++) {
          const dTest = (effDist * s) / steps;
          if (dTest >= safeDist) break;
          const px3 = this.camLookAt.x + dirX * dTest + sideX * lat;
          const py3 = this.camLookAt.y + dirY * dTest;
          const pz3 = this.camLookAt.z + dirZ * dTest + sideZ * lat;
          const lx = px3 / SCALE, ly = pz3 / SCALE;
          let hitB = false;
          if (this.osmMapData) {
            for (const b of this.osmMapData.buildings) {
              if (py3 < (b.baseY || 0) + b.height + 0.5 && lx > b.minX - 6 && lx < b.maxX + 6 && ly > b.minY - 6 && ly < b.maxY + 6) {
                if (this._pointInPolygon(lx, ly, b.pts)) {
                  hitB = true;
                  break;
                }
              }
            }
          } else {
            for (const b of TOWN_BUILDINGS) {
              if (b.isPlaza) continue;
              if (py3 < b.height + 0.5 && lx > b.x - 14 && lx < b.x + b.w + 14 && ly > b.y - 14 && ly < b.y + b.h + 14) {
                hitB = true;
                break;
              }
            }
          }
          if (hitB) {
            safeDist = Math.min(safeDist, Math.max(4.0, dTest - 1.35));
            break;
          }
        }
      }
    }

    // 彈簧臂平滑拉近／拉遠攝影機，消除建築邊緣射線跳變造成的鏡頭瞬間閃跳！
    if (this._smoothCamDist === undefined) this._smoothCamDist = safeDist;
    const armSpeed = safeDist < this._smoothCamDist ? 20 : 6.5;
    this._smoothCamDist += (safeDist - this._smoothCamDist) * (1 - Math.exp(-armSpeed * dt));

    let camX = this.camLookAt.x + dirX * this._smoothCamDist;
    let camZ = this.camLookAt.z + dirZ * this._smoothCamDist;
    const camGroundY = this.getSurfaceY ? this.getSurfaceY(camX / SCALE, camZ / SCALE, pSurfY) : 0;
    let camY = Math.max(camGroundY + 0.65, this.camLookAt.y + dirY * this._smoothCamDist);

    // 撞擊震動感（隨時間迅速衰減）
    if (this.camShake > 0.005) {
      const s = this.camShake * 0.55;
      camX += (Math.random() - 0.5) * s;
      camY += (Math.random() - 0.5) * s * 0.7;
      camZ += (Math.random() - 0.5) * s;
      this.camShake = Math.max(0, this.camShake - dt * 2.8);
    }

    this.camera.position.set(camX, camY, camZ);
    // 持槍時讓攝影機正對視角射線方向（確保抬頭仰射 -0.45 ~ 低頭 +1.15 皆 100% 對應準星中心！）
    if (isArmed) {
      this.camera.lookAt(
        camX - dirX * 40,
        camY - dirY * 40,
        camZ - dirZ * 40
      );
    } else {
      this.camera.lookAt(this.camLookAt);
    }

    // 準星即時瞄準變色回饋（純視覺提示，絕不干擾彈道）
    if (isArmed && typeof this.raycastCrosshair3D === 'function') {
      const aimDot = document.getElementById('crosshairDot');
      if (aimDot) {
        const hitInfo = this.raycastCrosshair3D();
        aimDot.className = hitInfo.hitNpc
          ? 'w-1.5 h-1.5 rounded-full bg-rose-500 scale-125 transition-transform'
          : 'w-1 h-1 rounded-full bg-amber-300 transition-transform';
      }
    }

    // 讓天空球始終跟隨攝影機中心
    if (this.skyMesh) this.skyMesh.position.copy(this.camera.position);

    // 讓方向光角度隨太陽/月光同步，並跟著玩家移動確保陰影銳利
    if (this.mode === 'town' && this.skyUniforms) {
      if (this._isNightLight) {
        this._lightDir.set(-0.4, 0.8, 0.3).normalize();
      } else {
        this._lightDir.copy(this.skyUniforms.sunDir.value);
        if (this._lightDir.y < 0.35) this._lightDir.y = 0.35;
        this._lightDir.normalize();
      }
    } else {
      this._lightDir.set(0.4, 0.8, 0.35).normalize();
    }
    // 陰影像素網格對齊（Texel Snapping）：將平行光目標鎖齊陰影貼圖像素步距，徹底根除移動時的建築與地面陰影閃爍！
    const texelStep = 56 / 1024;
    const snapX = Math.round(this.camLookAt.x / texelStep) * texelStep;
    const snapZ = Math.round(this.camLookAt.z / texelStep) * texelStep;
    const snapY = Math.round(pSurfY);
    this.dirLight.target.position.set(snapX, snapY, snapZ);
    this.dirLight.position.set(snapX, snapY, snapZ).addScaledVector(this._lightDir, 60);
  }
});
