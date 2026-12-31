// ==================== 渲染、小地圖、HUD、輸入控制與效能監控 ====================
attachEngineMethods(class UiEngineMixin {
  findNearestInteractables() {
    const inCar = !!this.player.inVehicle;
    const list = this.mode === 'lab' ? this.labNpcs : this.npcs;
    let bestNpc = null;
    let bestDist = this.mode === 'lab' ? 165 : 125;
    if (!inCar) {
      for (const n of list) {
        if (n.ko || (n.fallTimer || 0) > 0) continue;
        const d = Math.hypot(n.x - this.player.x, n.y - this.player.y);
        if (d < bestDist) { bestDist = d; bestNpc = n; }
      }
    }
    this.nearestNpc = bestNpc;

    let bestStation = null;
    if (this.mode === 'lab') {
      if (Math.hypot(LAB_CONFIG.consolePos.x - this.player.x, LAB_CONFIG.consolePos.y - this.player.y) < 82) {
        bestStation = { id: 'lab_console', name: '測試台（刻意藏拙）', ...LAB_CONFIG.consolePos };
      }
    } else if (!this.osmMapData) {
      for (const st of TOWN_STATIONS) {
        if (Math.hypot(st.x - this.player.x, st.y - this.player.y) < 98) { bestStation = st; break; }
      }
    }
    this.nearestStation = bestStation;

    let bestVeh = null;
    let bestVehDist = 105;
    if (this.mode === 'town' && !inCar) {
      for (const v of this.vehicles) {
        const d = Math.hypot(v.x - this.player.x, v.y - this.player.y);
        if (d < bestVehDist) { bestVehDist = d; bestVeh = v; }
      }
    }
    this.nearestVehicle = bestVeh;

    // 已移除人物與車輛下方地面光圈（改由頭頂／車頂標籤與底部亮燈按鈕提示互動）
    if (this.selectRing) this.selectRing.visible = false;

    // 更新底部載具按鈕與異能按鈕狀態
    const vehBtn = document.getElementById('btnVehicle');
    const vehLbl = document.getElementById('vehicleBtnLabel');
    if (vehBtn && vehLbl) {
      if (inCar) {
        vehBtn.disabled = false;
        vehLbl.textContent = '停車下車';
      } else if (bestVeh) {
        vehBtn.disabled = false;
        vehLbl.textContent = '上車駕駛';
      } else {
        vehBtn.disabled = true;
        vehLbl.textContent = '上車駕駛';
      }
    }

    document.getElementById('btnDeepProbe').disabled = !bestNpc || inCar;
    document.getElementById('btnMimicNpc').disabled = !bestNpc || inCar;
    document.getElementById('btnPropForm').disabled = inCar;
    document.getElementById('btnTrueForm').disabled = inCar;

    const interactBtn = document.getElementById('btnInteract');
    const interactLbl = document.getElementById('interactLabel');
    if (bestStation) {
      interactBtn.disabled = false;
      interactLbl.textContent = this.mode === 'lab' ? '測試藏拙' : '進入商店';
      interactBtn.classList.add('pulse-ring');
    } else if (bestNpc) {
      interactBtn.disabled = false;
      const hasQ = (bestNpc.questId && !this.completedQuests.has(bestNpc.questId)) || (!this.activeQuest && bestNpc.canRandomQuest);
      interactLbl.textContent = hasQ ? '對話接案' : '對話互動';
      interactBtn.classList.toggle('pulse-ring', !!hasQ);
    } else {
      interactBtn.disabled = true;
      interactLbl.textContent = '對話接案';
      interactBtn.classList.remove('pulse-ring');
    }
  }

  getWitnesses(radius, excludeId) {
    const list = this.mode === 'lab' ? this.labNpcs : this.npcs;
    return list.filter(n => n.id !== excludeId && Math.hypot(n.x - this.player.x, n.y - this.player.y) < radius);
  }

  spawnResidue(x, y) {
    const orb = new THREE.Mesh(
      this.sharedResidueGeo,
      new THREE.MeshBasicMaterial({ color: 0xa855f7, transparent: true, opacity: 0.7 })
    );
    orb.position.set(to3DX(x), 0.28, to3DZ(y));
    this.fxGroup.add(orb);
    this.residues.push({ x, y, life: 12, maxLife: 12, scanned: false, mesh: orb });
  }

  spawnFloatText(x, y, text, color = '#5eead4', y3d = 2.9) {
    this.floatTexts.push({ x3d: to3DX(x), y3d, z3d: to3DZ(y), text, color, life: 1.9 });
  }

  isNight() {
    // 與天空實際明暗同步：18:00(0.75) ~ 05:45(0.24) 為夜晚
    return this.time < 0.24 || this.time >= 0.75;
  }

  getTimePhaseLabel() {
    if (this.time < 0.24 || this.time >= 0.75) return { text: '夜晚', icon: 'fa-solid fa-moon text-indigo-300 text-sm' };
    if (this.time < 0.30) return { text: '黎明', icon: 'fa-solid fa-cloud-sun text-amber-200 text-sm' };
    if (this.time >= 0.68) return { text: '黃昏', icon: 'fa-solid fa-sun text-orange-400 text-sm' };
    return { text: '白天', icon: 'fa-solid fa-sun text-amber-300 text-sm' };
  }

  // ==================== 8. 3D 渲染與 2D 世界標籤投影 ====================
  projectToScreen(x3d, y3d, z3d) {
    const v = this._projVec;
    v.set(x3d, y3d, z3d);
    v.project(this.camera);
    if (v.z > 1) return null; // 在攝影機後方
    return {
      x: Math.round((v.x * 0.5 + 0.5) * this.viewW),
      y: Math.round((-v.y * 0.5 + 0.5) * this.viewH)
    };
  }

  togglePerfMode() {
    this.fastRender = !this.fastRender;
    const lbl = document.getElementById('perfModeLabel');
    const icon = document.getElementById('perfModeIcon');
    if (this.fastRender) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = this.postfx ? this.postfx.exposure : 1.0;
      this.renderer.outputEncoding = THREE.sRGBEncoding;
      if (this.skyUniforms && this.skyUniforms.uDirectEncode) this.skyUniforms.uDirectEncode.value = 1.0;
      if (lbl) lbl.textContent = '極速無上限';
      if (icon) icon.className = 'fa-solid fa-bolt text-emerald-400';
      this.showToast('⚡ 已切換「極速無上限模式」（不鎖幀數、單通道 ACES 直繪＋零卡頓 DOM 池）', 'teal');
    } else {
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.outputEncoding = THREE.LinearEncoding;
      if (this.skyUniforms && this.skyUniforms.uDirectEncode) this.skyUniforms.uDirectEncode.value = 0.0;
      if (lbl) lbl.textContent = 'HDR泛光';
      if (icon) icon.className = 'fa-solid fa-wand-magic-sparkles text-amber-400';
      this.showToast('✨ 已切換「HDR 泛光模式」（雙層 Bloom 電影調色，適合獨顯）', 'amber');
    }
  }

  render(elapsed = this._lastElapsed) {
    this._lastElapsed = elapsed;
    if (this.fastRender) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    } else {
      this.postfx.render(this.scene, this.camera, elapsed);
    }
    // 使用 GPU 合成 transform 重用 DOM 節點池（0 次 innerHTML 重建、0 次版面重排！）
    this.renderProjectedLabels();
  }

  renderProjectedLabels() {
    if (!this._labelNodes) this._labelNodes = new Map();
    const activeKeys = new Set();
    const npcList = this.mode === 'lab' ? this.labNpcs : this.npcs;

    const upsertTag = (key, cls, html, x, y, centerY = false, extraColor = '', opacity = 1) => {
      activeKeys.add(key);
      let el = this._labelNodes.get(key);
      if (!el) {
        el = document.createElement('div');
        this._labelNodes.set(key, el);
        this.labelsLayer.appendChild(el);
      }
      if (el._cls !== cls) { el.className = cls; el._cls = cls; }
      if (el._html !== html) { el.innerHTML = html; el._html = html; }
      if (extraColor && el._col !== extraColor) { el.style.color = extraColor; el._col = extraColor; }
      const opStr = opacity < 0.99 ? opacity.toFixed(2) : '';
      if (el._op !== opStr) { el.style.opacity = opStr; el._op = opStr; }
      const tf = centerY
        ? `translate3d(${x}px,${y}px,0) translate(-50%,-50%)`
        : `translate3d(${x}px,${y}px,0) translate(-50%,-100%)`;
      if (el._tf !== tf) { el.style.transform = tf; el._tf = tf; }
      if (el._hidden) { el.style.display = ''; el._hidden = false; }
    };

    // 1. 建築或重要設施名稱標籤
    if (this.mode === 'town') {
      if (this.osmMapData) {
        let shown = 0;
        for (const b of this.osmMapData.buildings) {
          if (!b.name || shown >= 12) continue;
          if (Math.hypot(b.cx - this.player.x, b.cy - this.player.y) > 650) continue;
          const pos = this.projectToScreen(to3DX(b.cx), b.height + 1.2, to3DZ(b.cy));
          if (!pos || pos.x < -80 || pos.x > this.viewW + 80 || pos.y < -40 || pos.y > this.viewH + 40) continue;
          upsertTag(
            `osm_b_${b.id}`,
            'world-tag px-2 py-0.5 rounded-md bg-slate-900/80 border border-sky-500/50 text-[11px] font-bold text-sky-100',
            `🏢 ${b.name}`,
            pos.x, pos.y
          );
          shown++;
        }
      } else {
        for (const b of TOWN_BUILDINGS) {
          const pos = this.projectToScreen(to3DX(b.x + b.w / 2), b.isPlaza ? 3.2 : b.height + 1.4, to3DZ(b.y + b.h / 2));
          if (!pos || pos.x < -80 || pos.x > this.viewW + 80 || pos.y < -40 || pos.y > this.viewH + 40) continue;
          upsertTag(
            `tb_${b.name}`,
            'world-tag px-2 py-0.5 rounded-md bg-slate-900/75 border border-slate-600/50 text-[11px] font-bold text-slate-200',
            `${b.icon} ${b.name}`,
            pos.x, pos.y
          );
        }
        for (const st of TOWN_STATIONS) {
          const dist = Math.hypot(st.x - this.player.x, st.y - this.player.y);
          if (dist > 420) continue;
          const pos = this.projectToScreen(to3DX(st.x), 2.75, to3DZ(st.y));
          if (!pos) continue;
          const hi = this.nearestStation && this.nearestStation.id === st.id;
          upsertTag(
            `st_${st.id}`,
            `world-tag px-2 py-0.5 rounded-md ${hi ? 'bg-teal-900/95 border-teal-400 text-teal-200' : 'bg-slate-900/80 border-slate-600 text-slate-200'} border text-[10px] font-bold`,
            `${st.icon} ${st.name}${hi ? ' [F]' : ''}`,
            pos.x, pos.y
          );
        }
      }
      if (!this.player.inVehicle && this.nearestVehicle) {
        const v = this.nearestVehicle;
        const vPos = this.projectToScreen(to3DX(v.x), 2.15, to3DZ(v.y));
        if (vPos) {
          upsertTag(
            'near_veh',
            'world-tag px-2 py-0.5 rounded-md bg-amber-950/95 border border-amber-400 text-amber-200 text-[11px] font-bold',
            `🚗 ${v.name} [G 上車]`,
            vPos.x, vPos.y
          );
        }
      }
      if (this.activeQuest) {
        const qSt = this.activeQuest.steps[this.activeQuest.stepIdx];
        if (qSt && qSt.targetX !== undefined) {
          const qDist = Math.round(Math.hypot(qSt.targetX - this.player.x, qSt.targetY - this.player.y) * SCALE);
          // 無論任務目標在鏡頭前方、側邊或背後，皆固定顯示 3D 浮標或螢幕邊緣方向箭頭（絕不遺失導航目標！）
          const v = this._projVec;
          v.set(to3DX(qSt.targetX), 4.2, to3DZ(qSt.targetY));
          v.project(this.camera);
          const behind = v.z > 1;
          let sx = (v.x * 0.5 + 0.5) * this.viewW;
          let sy = (-v.y * 0.5 + 0.5) * this.viewH;
          if (behind) {
            sx = this.viewW - sx;
            sy = this.viewH - 72;
          }
          const padX = 78, padTop = 70, padBot = 72;
          const offscreen = behind || sx < padX || sx > this.viewW - padX || sy < padTop || sy > this.viewH - padBot;
          const cx = Math.round(Math.max(padX, Math.min(this.viewW - padX, sx)));
          const cy = Math.round(Math.max(padTop, Math.min(this.viewH - padBot, sy)));
          let arrow = '📍';
          if (offscreen) {
            const ang = Math.atan2(sy - this.viewH * 0.5, sx - this.viewW * 0.5);
            if (ang > -Math.PI * 0.25 && ang <= Math.PI * 0.25) arrow = '➡️';
            else if (ang > Math.PI * 0.25 && ang <= Math.PI * 0.75) arrow = '⬇️';
            else if (ang < -Math.PI * 0.25 && ang >= -Math.PI * 0.75) arrow = '⬆️';
            else arrow = '⬅️';
          }
          upsertTag(
            'quest_pin',
            'world-tag px-2.5 py-0.5 rounded-full bg-amber-500 text-slate-950 border border-yellow-200 text-[11px] font-black shadow-lg',
            `${arrow} 任務目標 · ${qDist}m`,
            cx, cy
          );
        }
      }
    } else {
      const conPos = this.projectToScreen(to3DX(LAB_CONFIG.consolePos.x), 2.3, to3DZ(LAB_CONFIG.consolePos.y));
      if (conPos) {
        upsertTag(
          'lab_console',
          'world-tag px-2 py-0.5 rounded-md bg-amber-950/90 border border-amber-400 text-amber-200 text-[11px] font-bold',
          `🖥️ ${this.labState.playedDumb ? '已藏拙完成' : '測試台 [F 裝弱]'}`,
          conPos.x, conPos.y
        );
      }
      const ex = LAB_CONFIG.exitRect;
      const exPos = this.projectToScreen(to3DX(ex.x + ex.w / 2), 2.6, to3DZ(ex.y + ex.h / 2));
      if (exPos) {
        upsertTag(
          'lab_exit',
          'world-tag px-2.5 py-1 rounded-lg bg-emerald-950/90 border border-emerald-400 text-emerald-200 text-xs font-black',
          '🚪 地表電梯（越獄出口）',
          exPos.x, exPos.y
        );
      }
    }

    // 2. NPC 名牌與讀心內心 OS 氣泡
    for (const npc of npcList) {
      const dist = Math.hypot(npc.x - this.player.x, npc.y - this.player.y);
      if (dist > 560) continue;

      const headPos = this.projectToScreen(to3DX(npc.x), (npc.ko || (npc.fallTimer || 0) > 0) ? 1.15 : 2.85, to3DZ(npc.y));
      if (!headPos || headPos.x < -100 || headPos.x > this.viewW + 100 || headPos.y < -60 || headPos.y > this.viewH + 60) continue;

      if (npc.ko) {
        upsertTag(
          `npc_${npc.id}`,
          'world-tag px-2 py-0.5 rounded-md bg-rose-950/90 border border-rose-500/70 text-[11px] font-bold text-rose-200',
          `💀 ${npc.name}（已死亡）`,
          headPos.x, headPos.y
        );
        continue;
      }

      const fac = FACTIONS[npc.faction] || FACTIONS.citizen;
      const isNear = this.nearestNpc && this.nearestNpc.id === npc.id;
      const hasStoryQuest = this.mode === 'town' && npc.questId && !this.completedQuests.has(npc.questId) && (!this.activeQuest || this.activeQuest.id !== npc.questId);
      const isQuestNpc = this.mode === 'town' && this.activeQuest && this.activeQuest.steps[this.activeQuest.stepIdx] &&
        (this.activeQuest.steps[this.activeQuest.stepIdx].npcId === npc.id || this.activeQuest.steps[this.activeQuest.stepIdx].altNpcId === npc.id);
      const questBadge = isQuestNpc
        ? '<span class="px-1 rounded bg-amber-400 text-slate-950 font-black mr-1">🎯目標</span>'
        : (hasStoryQuest
          ? '<span class="px-1 rounded bg-amber-500 text-slate-950 font-black mr-1">❗任務</span>'
          : (this.mode === 'town' && !this.activeQuest && npc.canRandomQuest ? '<span class="text-amber-300 mr-0.5">💬</span>' : ''));
      const hpTag = (npc.fallTimer || 0) > 0
        ? ` <span class="text-rose-400">🩸倒地 ${Math.max(1, Math.round(npc.hp ?? 100))}%</span>`
        : (npc.hp !== undefined && npc.hp < 100 ? ` <span class="text-amber-300">HP ${Math.round(npc.hp)}%</span>` : '');
      const statusTag = npc.headacheTimer > 0 ? ' 💢' : (npc.rumor ? ' 🗣️' : (this.probedNpcs.has(npc.id) ? ' ✓' : ''));

      upsertTag(
        `npc_${npc.id}`,
        `world-tag px-2 py-0.5 rounded-md ${isNear ? 'bg-slate-900/95 border-amber-400' : 'bg-slate-950/80 border-slate-700/80'} border text-[11px] font-bold text-slate-100`,
        `${questBadge}<span style="color:${fac.color}">●</span> ${npc.avatar} ${npc.name}${hpTag}${statusTag}`,
        headPos.x, headPos.y
      );

      const showMind = this.mindVision && dist < 275;
      let bubbleText = '';
      let bubbleCls = '';
      if (showMind) {
        const jammed = this.mode === 'town' && this.countermeasures.has('jammer') && npc.faction === 'authority' && !npc.jamBypassed;
        bubbleText = jammed ? `⚡ [干擾] ${npc.fakeThought || '一切正常'}` : `💭 ${npc.thought}`;
        bubbleCls = jammed
          ? 'bg-amber-950/95 border-amber-400 text-amber-100'
          : 'bg-teal-950/95 border-teal-400 text-teal-100';
      } else if (npc.headacheTimer > 0) {
        bubbleText = '💢 頭突然好痛…剛剛那個人怪怪的';
        bubbleCls = 'bg-rose-950/95 border-rose-400 text-rose-100';
      } else if (npc.rumor && dist < 240) {
        bubbleText = `🗣️ ${npc.rumor}`;
        bubbleCls = 'bg-purple-950/90 border-rose-400 text-rose-100';
      }

      if (bubbleText) {
        upsertTag(
          `bub_${npc.id}`,
          `world-bubble px-2.5 py-1 rounded-xl border text-[11px] font-bold ${bubbleCls}`,
          bubbleText,
          headPos.x, headPos.y - 26
        );
      }
    }

    // 3. 飄浮數值文字
    for (let fi = 0; fi < this.floatTexts.length; fi++) {
      const f = this.floatTexts[fi];
      const p = this.projectToScreen(f.x3d, f.y3d, f.z3d);
      if (!p) continue;
      upsertTag(
        `flt_${fi}`,
        'world-float text-xs sm:text-sm',
        f.text,
        p.x, p.y, true, f.color, Math.min(1, f.life)
      );
    }

    // 隱藏本幀未使用的節點（不頻繁 remove/create，節點過多時才回收）
    for (const [k, el] of this._labelNodes.entries()) {
      if (!activeKeys.has(k)) {
        if (this._labelNodes.size > 48) {
          el.remove();
          this._labelNodes.delete(k);
        } else if (!el._hidden) {
          el.style.display = 'none';
          el._hidden = true;
        }
      }
    }
  }

  // ==================== 9. GTA 雷達小地圖與 UI 同步更新 ====================
  renderMinimap(elapsed = 0) {
    const ctx = this.minimapCtx;
    if (!ctx) return;
    const cw = this.minimapCanvas.width;
    const ch = this.minimapCanvas.height;
    ctx.clearRect(0, 0, cw, ch);

    if (this.mode === 'lab') {
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(0, 0, cw, ch);
      ctx.strokeStyle = '#38bdf8';
      ctx.strokeRect(18, 36, 36, 56);
      const px = (this.player.x / LAB_CONFIG.width) * cw;
      const py = (this.player.y / LAB_CONFIG.height) * ch;
      ctx.fillStyle = '#c084fc';
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    const sx = cw / WORLD_W;
    const sy = ch / WORLD_H;

    // 底色與真實道路／建築輪廓（OSM 串流模式採用 GTA 玩家置中無限捲動雷達！）
    ctx.fillStyle = '#101a26';
    ctx.fillRect(0, 0, cw, ch);

    if (this.osmMapData) {
      // 玩家永遠在雷達正中央，隨開車／步行即時捲動真實台灣街區（顯示半徑約 120m）
      const spanPx = 3300;
      const mapScale = cw / spanPx;
      const toMx = (wx) => cw * 0.5 + (wx - this.player.x) * mapScale;
      const toMy = (wy) => ch * 0.5 + (wy - this.player.y) * mapScale;

      ctx.strokeStyle = '#334155';
      ctx.lineCap = 'round';
      const halfSpan = spanPx * 0.72;
      for (const road of this.osmMapData.roads) {
        const p0 = road.pts[0];
        if (p0 && (Math.abs(p0.x - this.player.x) > halfSpan && Math.abs(road.pts[road.pts.length - 1].x - this.player.x) > halfSpan)) continue;
        if (p0 && (Math.abs(p0.y - this.player.y) > halfSpan && Math.abs(road.pts[road.pts.length - 1].y - this.player.y) > halfSpan)) continue;
        ctx.lineWidth = Math.max(1.5, road.width * mapScale * 0.9);
        ctx.beginPath();
        road.pts.forEach((p, idx) => {
          const mx = toMx(p.x), my = toMy(p.y);
          if (idx === 0) ctx.moveTo(mx, my);
          else ctx.lineTo(mx, my);
        });
        ctx.stroke();
      }

      ctx.fillStyle = '#475569';
      for (const b of this.osmMapData.buildings) {
        if (Math.abs(b.cx - this.player.x) > spanPx * 0.7 || Math.abs(b.cy - this.player.y) > spanPx * 0.7) continue;
        ctx.beginPath();
        b.pts.forEach((p, idx) => {
          const mx = toMx(p.x), my = toMy(p.y);
          if (idx === 0) ctx.moveTo(mx, my);
          else ctx.lineTo(mx, my);
        });
        ctx.closePath();
        ctx.fill();
      }

      for (const v of this.vehicles) {
        if (v === this.player.inVehicle) continue;
        const vx = toMx(v.x), vy = toMy(v.y);
        if (vx < -4 || vx > cw + 4 || vy < -4 || vy > ch + 4) continue;
        ctx.fillStyle = v.isPoliceCar ? '#60a5fa' : (v.variant === 'taxi' ? '#facc15' : '#22d3ee');
        ctx.fillRect(vx - 2, vy - 2, 4, 4);
      }

      const copFlash = Math.sin(elapsed * 12) > 0;
      for (const n of this.npcs) {
        if (n.ko) continue; // 已死亡 NPC 不再顯示於小地圖雷達光點
        const nx = toMx(n.x), ny = toMy(n.y);
        if (nx < -4 || nx > cw + 4 || ny < -4 || ny > ch + 4) continue;
        ctx.fillStyle = n.isEnforcer
          ? (this.wantedStars > 0 ? (copFlash ? '#ef4444' : '#3b82f6') : '#3b82f6')
          : '#fbbf24';
        ctx.beginPath(); ctx.arc(nx, ny, 2.4, 0, Math.PI * 2); ctx.fill();
      }

      ctx.save();
      ctx.translate(cw * 0.5, ch * 0.5);
      ctx.rotate(-this.player.facing + Math.PI);
      ctx.fillStyle = this.player.inVehicle ? '#fbbf24' : (this.player.form === 'true' ? '#c084fc' : '#34d399');
      ctx.beginPath();
      ctx.moveTo(0, -5.8);
      ctx.lineTo(4.4, 4.6);
      ctx.lineTo(0, 2.3);
      ctx.lineTo(-4.4, 4.6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return;
    } else {
      // 1:1 西門町真實道路網
      for (const r of XIMEN_EW_ROADS) {
        ctx.fillStyle = r.isPedestrian ? '#3c3a3a' : '#2b3646';
        ctx.fillRect(0, r.y * sy, cw, r.w * sy);
      }
      for (const r of XIMEN_NS_ROADS) {
        ctx.fillStyle = r.isPedestrian ? '#3c3a3a' : '#2b3646';
        ctx.fillRect(r.x * sx, 0, r.w * sx, ch);
      }
      // 中華路一段綠色中央分隔島
      ctx.fillStyle = '#2e6b3e';
      ctx.fillRect(2150 * sx, 0, 20 * sx, ch);
      // 地標建築區塊
      for (const b of TOWN_BUILDINGS) {
        ctx.fillStyle = b.isRedHouse ? '#9a3412' : (b.isNightMarket ? '#5c2d16' : (b.isPlaza ? '#1e3a5f' : '#3d4b5c'));
        ctx.fillRect(b.x * sx, b.y * sy, b.w * sx, b.h * sy);
      }
    }

    // 車輛點位
    for (const v of this.vehicles) {
      if (v === this.player.inVehicle) continue;
      ctx.fillStyle = v.isPoliceCar ? '#60a5fa' : (v.variant === 'taxi' ? '#facc15' : '#22d3ee');
      ctx.fillRect(v.x * sx - 2, v.y * sy - 2, 4, 4);
    }

    // NPC 與任務委託人 / 巡邏員警（已死亡 NPC 不顯示於小地圖）
    const copFlash = Math.sin(elapsed * 12) > 0;
    for (const n of this.npcs) {
      if (n.ko) continue;
      const nx = n.x * sx, ny = n.y * sy;
      if (n.isEnforcer) {
        ctx.fillStyle = this.wantedStars > 0 ? (copFlash ? '#ef4444' : '#3b82f6') : '#3b82f6';
        ctx.beginPath(); ctx.arc(nx, ny, 2.6, 0, Math.PI * 2); ctx.fill();
      } else if (n.questId && !this.completedQuests.has(n.questId)) {
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath(); ctx.arc(nx, ny, 3.2, 0, Math.PI * 2); ctx.fill();
      }
    }

    const px = this.player.x * sx;
    const py = this.player.y * sy;

    // 進行中任務 GPS 導航虛線與目標光圈
    if (this.activeQuest) {
      const st = this.activeQuest.steps[this.activeQuest.stepIdx];
      if (st && st.targetX !== undefined) {
        const tx = st.targetX * sx;
        const ty = st.targetY * sy;
        ctx.save();
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(tx, ty, 4.5 + Math.sin(elapsed * 6) * 1.4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(tx, ty, 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 玩家方向箭頭
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-this.player.facing + Math.PI);
    ctx.fillStyle = this.player.inVehicle ? '#fbbf24' : (this.player.form === 'true' ? '#c084fc' : '#34d399');
    ctx.beginPath();
    ctx.moveTo(0, -5.5);
    ctx.lineTo(4.2, 4.5);
    ctx.lineTo(0, 2.2);
    ctx.lineTo(-4.2, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  getCurrentDistrictName() {
    if (this.mode === 'lab') return '國安地下收容室';
    if (this.osmMapData) {
      let best = this.osmMapData.label;
      let bestD = 260;
      for (const b of this.osmMapData.buildings) {
        if (!b.name) continue;
        const d = Math.hypot(b.cx - this.player.x, b.cy - this.player.y);
        if (d < bestD) { bestD = d; best = b.name; }
      }
      return best;
    }
    let best = '台北西門町・成都路';
    let bestD = 360;
    for (const b of TOWN_BUILDINGS) {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      const d = Math.hypot(cx - this.player.x, cy - this.player.y);
      if (d < bestD) { bestD = d; best = b.name; }
    }
    return best;
  }

  updateHUD() {
    const energyRound = Math.round(this.energy);
    const cashEl = document.getElementById('cashVal');
    if (cashEl) cashEl.textContent = Math.round(this.cash).toLocaleString();
    const qDoneEl = document.getElementById('questDoneVal');
    if (qDoneEl) qDoneEl.textContent = this.totalQuestsCompleted;

    // GTA 五星通緝顯示
    const starsBox = document.getElementById('wantedStars');
    const wantedTxt = document.getElementById('wantedStatusText');
    if (starsBox) {
      const spans = starsBox.children;
      for (let i = 0; i < spans.length; i++) {
        spans[i].className = i < this.wantedStars ? 'text-amber-400 drop-shadow' : 'text-slate-700';
      }
      starsBox.classList.toggle('wanted-flashing', this.wantedStars > 0 && this.wantedCooldownTimer < 1.0);
    }
    if (wantedTxt) {
      wantedTxt.textContent = this.wantedStars === 0
        ? '未通緝'
        : (this.wantedCooldownTimer > 1.0 ? `躲藏消星 ${Math.max(1, Math.ceil(14 - this.wantedCooldownTimer))}s` : `${this.wantedStars}星追緝中`);
      wantedTxt.className = this.wantedStars > 0 ? 'font-mono-tech text-rose-400 font-bold' : 'font-mono-tech text-slate-400';
    }

    const heatPct = this.wantedStars > 0 ? Math.round(this.wantedHeat) : Math.round(this.wantedHeat * 0.6);
    document.getElementById('alertBar').style.width = `${Math.min(100, heatPct)}%`;
    const hpRound = Math.max(0, Math.round(this.player.hp ?? 100));
    const hpValEl = document.getElementById('hpVal');
    const hpBarEl = document.getElementById('hpBar');
    if (hpValEl) {
      hpValEl.textContent = `${hpRound}`;
      hpValEl.className = hpRound <= 30
        ? 'font-mono-tech text-rose-400 animate-pulse'
        : (hpRound <= 60 ? 'font-mono-tech text-amber-300' : 'font-mono-tech text-emerald-300');
    }
    if (hpBarEl) {
      hpBarEl.style.width = `${hpRound}%`;
      hpBarEl.className = hpRound <= 30
        ? 'h-full bg-gradient-to-r from-rose-700 to-rose-400 transition-all duration-150'
        : (hpRound <= 60
          ? 'h-full bg-gradient-to-r from-amber-600 to-amber-400 transition-all duration-150'
          : 'h-full bg-gradient-to-r from-emerald-600 to-emerald-400 transition-all duration-150');
    }
    document.getElementById('energyVal').textContent = `${energyRound}`;
    document.getElementById('energyBar').style.width = `${energyRound}%`;

    const speedo = document.getElementById('speedoText');
    if (speedo) {
      if (this.player.inVehicle) {
        const kmh = Math.round(Math.abs(this.player.inVehicle.speed) * 0.22);
        speedo.textContent = `${kmh} km/h`;
      } else {
        speedo.textContent = this.player.form === 'true' ? '外星疾行' : '步行中';
      }
    }

    if (this.mode === 'lab') {
      document.getElementById('timeDisplay').textContent = 'SECTOR-B · 國安收容室';
    } else {
      const totalMin = Math.floor(this.time * 24 * 60);
      const hh = String(Math.floor(totalMin / 60)).padStart(2, '0');
      const mm = String(totalMin % 60).padStart(2, '0');
      const phase = this.getTimePhaseLabel();
      document.getElementById('timeDisplay').textContent = `DAY ${this.day} · ${phase.text} ${hh}:${mm}`;
      document.getElementById('sceneIcon').className = phase.icon;
    }

    const routeEl = document.getElementById('routeText');
    if (routeEl) routeEl.textContent = this.getCurrentDistrictName();
    this.updateObjectiveUI();
  }

  updateSceneUI() {
    const badge = document.getElementById('sceneBadge');
    const title = document.getElementById('sceneTitle');
    const osmPill = document.getElementById('osmStreamPill');
    if (this.mode === 'lab') {
      badge.className = 'flex items-center gap-2 px-3 py-1.5 rounded-xl bg-rose-950/90 border border-rose-500/50';
      title.textContent = '3D 國安地下收容室';
      title.className = 'text-xs sm:text-sm font-black tracking-wide text-rose-200';
      document.getElementById('sceneIcon').className = 'fa-solid fa-flask text-rose-400 text-sm';
      if (osmPill) osmPill.classList.add('hidden');
    } else {
      badge.className = 'flex items-center gap-2 px-3 py-1.5 rounded-xl bg-teal-950/80 border border-teal-500/40';
      title.textContent = this.osmMapData ? this.osmMapData.label : OSM_PRESETS.osm_ximen.name;
      title.className = 'text-xs sm:text-sm font-black tracking-wide text-teal-200';
      if (osmPill && this.osmMapData) osmPill.classList.remove('hidden');
    }
    this.updateObjectiveUI();
  }

  updateObjectiveUI() {
    const el = document.getElementById('objectiveText');
    const titleEl = document.getElementById('questTitleBadge');
    const timerEl = document.getElementById('questTimerBadge');
    const distEl = document.getElementById('questDistBadge');
    const abandonBtn = document.getElementById('abandonQuestBtn');

    if (this.mode === 'lab') {
      if (titleEl) titleEl.innerHTML = '<i class="fa-solid fa-skull mr-1"></i>遭捕收容：國安收容室越獄';
      if (timerEl) timerEl.classList.add('hidden');
      if (distEl) distEl.classList.add('hidden');
      if (abandonBtn) abandonBtn.classList.add('hidden');
      el.textContent = !this.labState.doorOpen
        ? '先到「測試台」按 [F] 裝弱調離看守，再隔著玻璃對「實習生」深度讀心收買開門，或讀心「主管」技術反殺領 NT$ 8,000！'
        : '雷射門已開！快對「實習生」按 [Q] 擬態變身（或按 [R] 擬態推車），穿過守衛抵達右側「地表電梯」重返台北！';
      return;
    }

    if (this.activeQuest) {
      const st = this.activeQuest.steps[this.activeQuest.stepIdx];
      if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-bullseye mr-1"></i>${this.activeQuest.title}`;
      el.textContent = st ? st.text : '';
      if (abandonBtn) abandonBtn.classList.remove('hidden');
      if (distEl && st && st.targetX !== undefined) {
        const mDist = Math.round(Math.hypot(st.targetX - this.player.x, st.targetY - this.player.y) * SCALE);
        distEl.textContent = `📍 ${mDist}m`;
        distEl.classList.remove('hidden');
      } else if (distEl) {
        distEl.classList.add('hidden');
      }
      if (timerEl && this.activeQuest.maxTimer > 0) {
        const sec = Math.max(0, Math.ceil(this.activeQuest.timer));
        timerEl.textContent = `⏱️ ${sec}s`;
        timerEl.classList.remove('hidden');
      } else if (timerEl) {
        timerEl.classList.add('hidden');
      }
    } else {
      if (titleEl) titleEl.innerHTML = '<i class="fa-solid fa-map-location-dot mr-1"></i>自由沙盒：台北街頭探索';
      if (timerEl) timerEl.classList.add('hidden');
      if (distEl) distEl.classList.add('hidden');
      if (abandonBtn) abandonBtn.classList.add('hidden');
      el.textContent = '找頭上有「❗任務」或「💬」的台灣人物按 [F] 接任務賺 NT$，或靠近路邊跑車／小黃／貨車按 [G] 開車馳騁！';
    }
  }

  updateIdentityUI() {
    const p = this.player;
    const tag = document.getElementById('formTag');
    if (p.inVehicle) {
      document.getElementById('identityAvatar').textContent = p.inVehicle.isPoliceCar ? '🚓' : (p.inVehicle.variant === 'taxi' ? '🚕' : '🏎️');
      document.getElementById('identityName').textContent = p.inVehicle.name;
      tag.textContent = '載具駕駛中';
      tag.className = 'px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-900/90 text-amber-200 border border-amber-400/50';
      return;
    }
    document.getElementById('identityAvatar').textContent = p.form === 'true' ? '👽' : (p.form === 'prop' ? p.propIcon : p.disguiseAvatar);
    document.getElementById('identityName').textContent = p.form === 'true' ? '外星原生型態' : (p.form === 'prop' ? (this.mode === 'lab' ? '3D 實驗推車擬態' : '路邊景觀盆栽擬態') : p.disguiseName);
    if (p.form === 'true') {
      tag.textContent = '外星真身';
      tag.className = 'px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-purple-900/90 text-purple-200 border border-purple-400/50';
    } else if (p.form === 'prop') {
      tag.textContent = '隱匿躲星';
      tag.className = 'px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-900/90 text-emerald-200 border border-emerald-400/50';
    } else {
      tag.textContent = '市民偽裝';
      tag.className = 'px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-teal-900/90 text-teal-300 border border-teal-500/40';
    }
    document.getElementById('propLabel').textContent = p.form === 'prop' ? '解除盆栽' : (this.mode === 'lab' ? '擬態推車' : '擬態盆栽');
    document.getElementById('trueFormLabel').textContent = p.form === 'true' ? '收斂真身' : '外星真身';
  }

  renderAIBadges() {
    const box = document.getElementById('aiBadges');
    box.innerHTML = '';
    const labels = {
      curfew:      { text: 'AI反制：3D宵禁探照燈', cls: 'bg-amber-950/90 border-amber-500/50 text-amber-300' },
      jammer:      { text: 'AI反制：腦波干擾器', cls: 'bg-purple-950/90 border-purple-500/50 text-purple-300' },
      agent:       { text: 'AI反制：外部特工進駐', cls: 'bg-rose-950/90 border-rose-500/50 text-rose-300' },
      blackmarket: { text: 'AI反制：科技黑市內鬥', cls: 'bg-cyan-950/90 border-cyan-500/50 text-cyan-300' }
    };
    for (const c of this.countermeasures) {
      const info = labels[c];
      if (!info) continue;
      const span = document.createElement('span');
      span.className = `px-2 py-1 rounded-lg border text-[10px] font-bold ${info.cls}`;
      span.textContent = info.text;
      box.appendChild(span);
    }
  }

  updateIntelDrawer() {
    document.getElementById('secretCountBadge').textContent = this.secrets.size;
    document.getElementById('secretDrawerCount').textContent = `${this.secrets.size} / 8`;

    const listEl = document.getElementById('secretsList');
    if (this.secrets.size === 0) {
      listEl.innerHTML = '<div class="text-slate-500 italic py-1">尚未透過「深度讀心」取得任何秘密...</div>';
    } else {
      listEl.innerHTML = '';
      const allT = [...NPC_TEMPLATES, ...this.labNpcs];
      for (const sid of this.secrets) {
        const match = allT.find(n => n.secretId === sid);
        if (!match) continue;
        const div = document.createElement('div');
        div.className = 'bg-slate-800/80 border border-teal-500/30 rounded-xl p-2';
        div.innerHTML = `<div class="font-bold text-teal-300">🔑 ${match.secretTitle}</div><div class="text-slate-300 text-[11px] mt-0.5">${match.secretDesc}</div>`;
        listEl.appendChild(div);
      }
    }

    const aiBox = document.getElementById('aiHabitBars');
    const rows = [
      { name: '夜間偷電破壞（門檻 2 → 宵禁）', val: this.habits.nightSabotage, max: 2, color: 'bg-amber-400' },
      { name: '讀心勒索權貴（門檻 4 → 干擾）', val: this.habits.deepSocial, max: 4, color: 'bg-purple-400' },
      { name: '暴露引發恐慌（門檻 2 → 特工）', val: this.habits.panic, max: 2, color: 'bg-rose-400' },
      { name: '外星科技釋出（門檻 2 → 黑市）', val: this.habits.techFlood, max: 2, color: 'bg-teal-400' }
    ];
    aiBox.innerHTML = rows.map(r => {
      const pct = Math.min(100, Math.round((r.val / r.max) * 100));
      return `<div><div class="flex justify-between text-slate-300 mb-0.5"><span>${r.name}</span><span class="font-mono-tech">${r.val}/${r.max}</span></div><div class="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden"><div class="h-full ${r.color}" style="width:${pct}%"></div></div></div>`;
    }).join('');

    this.updateObjectiveUI();
  }

  addLog(text) {
    const log = document.getElementById('eventLog');
    const div = document.createElement('div');
    div.textContent = `• ${text}`;
    log.prepend(div);
    while (log.children.length > 18) log.removeChild(log.lastChild);
  }

  showToast(message, tone = 'teal') {
    const container = document.getElementById('toastContainer');
    const div = document.createElement('div');
    const styles = {
      teal: 'bg-teal-950/95 border-teal-400 text-teal-100',
      amber: 'bg-amber-950/95 border-amber-400 text-amber-100',
      red: 'bg-rose-950/95 border-rose-400 text-rose-100',
      purple: 'bg-purple-950/95 border-purple-400 text-purple-100'
    };
    div.className = `toast-anim px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold shadow-xl text-center ${styles[tone] || styles.teal}`;
    div.textContent = message;
    container.appendChild(div);
    setTimeout(() => div.remove(), 3500);
  }

  showEndingModal({ icon, tag, title, desc, continueLabel, onContinue }) {
    if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
    document.getElementById('endingIcon').textContent = icon;
    document.getElementById('endingTag').textContent = tag;
    document.getElementById('endingTitle').textContent = title;
    document.getElementById('endingDesc').textContent = desc;
    document.getElementById('endingStats').innerHTML = `
      <div><div class="text-slate-400">持有現金</div><div class="text-base font-black text-emerald-400 font-mono-tech">NT$ ${Math.round(this.cash).toLocaleString()}</div></div>
      <div><div class="text-slate-400">完成任務</div><div class="text-base font-black text-amber-300 font-mono-tech">${this.totalQuestsCompleted}</div></div>
      <div><div class="text-slate-400">破解秘密</div><div class="text-base font-black text-teal-400 font-mono-tech">${this.secrets.size}</div></div>
    `;
    const contBtn = document.getElementById('endingContinueBtn');
    if (continueLabel && onContinue) {
      contBtn.classList.remove('hidden');
      document.getElementById('endingContinueText').textContent = continueLabel;
      contBtn.onclick = onContinue;
    } else {
      contBtn.classList.add('hidden');
    }
    document.getElementById('endingModal').classList.remove('hidden');
  }

  // ==================== 10. 輸入事件、3D 視角旋轉與視窗自適應 ====================
  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.viewW = Math.max(320, rect.width);
    this.viewH = Math.max(240, rect.height);
    this.camera.aspect = this.viewW / this.viewH;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.viewW, this.viewH, false);
    if (this.postfx) {
      this.postfx.setSize(this.viewW, this.viewH, this.renderer.getPixelRatio());
    }
  }

  initBindings() {
    window.addEventListener('resize', () => this.resize());

    // 點擊任何介面按鈕後自動失焦，避免按空白鍵 (Space) 誤觸最後點過的按鈕！
    document.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button') : null;
      if (btn && !btn.closest('#interactionModal') && typeof btn.blur === 'function') {
        btn.blur();
      }
    });

    // 鍵盤操作（方向鍵 ↑↓←→ 與 WASD 專責移動／開車，並防止瀏覽器捲動）
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      const k = e.key.toLowerCase();
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
      }
      this.keys[k] = true;
      if (k === 'escape' && !document.getElementById('interactionModal').classList.contains('hidden')) {
        this.closeModal();
        return;
      }
      if (this.paused || !this.running) return;
      if (e.code === 'Space') {
        e.preventDefault();
        // 開車時空白鍵專責手煞車甩尾，不切換讀心視野
        if (!this.player.inVehicle) this.toggleMindVision();
      }
      else if (k === 'g') this.toggleVehicle();
      else if (k === 'v') this.toggleCameraMode();
      else if (k === 'e') this.performDeepProbe();
      else if (k === 'q') this.mimicNearestNpc();
      else if (k === 'r') this.togglePropForm();
      else if (k === 't') this.toggleTrueForm();
      else if (k === 'f') this.performInteract();
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.key.toLowerCase()] = false;
    });

    // 滑鼠專責控制 3D 攝影機視角（點畫面進入 GTA 自由滑鼠視角，ESC 解鎖；未鎖定時拖曳同樣只轉視角、絕不觸發移動！）
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      const badge = document.getElementById('mouseLockBadge');
      if (badge) badge.classList.toggle('hidden', !locked);
    });

    this.canvas.addEventListener('mousedown', (e) => {
      audio.init();
      this.isDragging = true;
      this.dragMoved = false;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      if (this.running && !this.paused && document.pointerLockElement !== this.canvas && this.canvas.requestPointerLock) {
        try {
          const p = this.canvas.requestPointerLock();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (err) {}
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === this.canvas) {
        const dx = e.movementX || 0;
        const dy = e.movementY || 0;
        if (dx !== 0 || dy !== 0) {
          this.camYaw -= dx * 0.0042;
          this.camPitch = Math.max(0.16, Math.min(1.28, this.camPitch + dy * 0.0036));
          this.userOrbitTimer = 2.4;
        }
        return;
      }
      if (!this.isDragging) return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      if (Math.hypot(dx, dy) > 2) this.dragMoved = true;
      if (this.dragMoved) {
        this.camYaw -= dx * 0.0065;
        this.camPitch = Math.max(0.16, Math.min(1.28, this.camPitch + dy * 0.0055));
        this.userOrbitTimer = 2.4;
      }
      this.lastPointer = { x: e.clientX, y: e.clientY };
    });

    window.addEventListener('mouseup', () => {
      this.isDragging = false;
    });

    // 滑鼠滾輪縮放視距（向上滾拉近鏡頭、向下滾拉遠鏡頭，符合 3D 遊戲直覺）
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const step = Math.sign(e.deltaY) * Math.min(2.2, Math.max(0.6, Math.abs(e.deltaY) * 0.012));
      this.camDist = Math.max(6.5, Math.min(36, this.camDist + step));
    }, { passive: false });

    // 觸控支援（僅滑動旋轉視角，不點擊移動人物）
    this.canvas.addEventListener('touchstart', (e) => {
      audio.init();
      if (e.touches.length === 1) {
        this.isDragging = true;
        this.dragMoved = false;
        this.lastPointer = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }
    }, { passive: true });

    this.canvas.addEventListener('touchmove', (e) => {
      if (!this.isDragging || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - this.lastPointer.x;
      const dy = e.touches[0].clientY - this.lastPointer.y;
      if (Math.hypot(dx, dy) > 4) this.dragMoved = true;
      if (this.dragMoved) {
        this.camYaw -= dx * 0.007;
        this.camPitch = Math.max(0.16, Math.min(1.28, this.camPitch + dy * 0.006));
        this.userOrbitTimer = 2.4;
      }
      this.lastPointer = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }, { passive: true });

    this.canvas.addEventListener('touchend', () => {
      this.isDragging = false;
    });

    // 底部按鈕與頂部功能鍵
    const perfBtn = document.getElementById('togglePerfModeBtn');
    if (perfBtn) perfBtn.addEventListener('click', () => this.togglePerfMode());
    const camBtn = document.getElementById('toggleCamModeBtn');
    if (camBtn) camBtn.addEventListener('click', () => this.toggleCameraMode());
    const vehBtn = document.getElementById('btnVehicle');
    if (vehBtn) vehBtn.addEventListener('click', () => this.toggleVehicle());
    const abandonBtn = document.getElementById('abandonQuestBtn');
    if (abandonBtn) abandonBtn.addEventListener('click', () => this.abandonQuest());
    document.getElementById('btnMindVision').addEventListener('click', () => this.toggleMindVision());
    document.getElementById('btnDeepProbe').addEventListener('click', () => this.performDeepProbe());
    document.getElementById('btnInteract').addEventListener('click', () => this.performInteract());
    document.getElementById('btnMimicNpc').addEventListener('click', () => this.mimicNearestNpc());
    document.getElementById('btnPropForm').addEventListener('click', () => this.togglePropForm());
    document.getElementById('btnTrueForm').addEventListener('click', () => this.toggleTrueForm());

    document.getElementById('toggleInfoBtn').addEventListener('click', () => {
      document.getElementById('gltfDrawer').classList.add('hidden');
      document.getElementById('osmDrawer').classList.add('hidden');
      document.getElementById('intelDrawer').classList.toggle('hidden');
    });
    document.getElementById('closeIntelBtn').addEventListener('click', () => {
      document.getElementById('intelDrawer').classList.add('hidden');
    });

    // OpenStreetMap 即時真實台灣地圖抽屜綁定
    const osmDrawer = document.getElementById('osmDrawer');
    document.getElementById('toggleOsmBtn').addEventListener('click', () => {
      document.getElementById('intelDrawer').classList.add('hidden');
      document.getElementById('gltfDrawer').classList.add('hidden');
      osmDrawer.classList.toggle('hidden');
    });
    document.getElementById('closeOsmBtn').addEventListener('click', () => {
      osmDrawer.classList.add('hidden');
    });
    document.getElementById('osmPresetList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-osm-preset]');
      if (!btn) return;
      const key = btn.getAttribute('data-osm-preset');
      const preset = OSM_PRESETS[key];
      if (preset) {
        osmDrawer.classList.add('hidden');
        this.loadOSMArea(preset.lat, preset.lon, preset.name);
      }
    });
    document.getElementById('osmLoadCustomBtn').addEventListener('click', () => {
      const raw = (document.getElementById('osmCoordInput').value || '').trim();
      const m = raw.match(/(-?\d+(?:\.\d+)?)\s*[,，\s]+\s*(-?\d+(?:\.\d+)?)/);
      if (!m) {
        this.showToast('請輸入正確經緯度格式，例如：25.0423, 121.5068', 'amber');
        return;
      }
      const lat = parseFloat(m[1]), lon = parseFloat(m[2]);
      if (lat < -85 || lat > 85 || lon < -180 || lon > 180) {
        this.showToast('經緯度數值超出範圍！', 'amber');
        return;
      }
      osmDrawer.classList.add('hidden');
      this.loadOSMArea(lat, lon, `自訂實景 (${lat.toFixed(4)}, ${lon.toFixed(4)})`);
    });

    // glTF / GLB 3D 模型管理面板互動綁定
    const gltfDrawer = document.getElementById('gltfDrawer');
    const gltfFileInput = document.getElementById('gltfFileInput');
    document.getElementById('toggleGltfBtn').addEventListener('click', () => {
      document.getElementById('intelDrawer').classList.add('hidden');
      document.getElementById('osmDrawer').classList.add('hidden');
      gltfDrawer.classList.toggle('hidden');
      GLTFAssetManager._notifyUI();
    });
    document.getElementById('closeGltfBtn').addEventListener('click', () => {
      gltfDrawer.classList.add('hidden');
    });
    document.getElementById('toggleGltfModeBtn').addEventListener('click', () => {
      GLTFAssetManager.enabled = !GLTFAssetManager.enabled;
      this.refreshSlotModels('all');
      GLTFAssetManager._notifyUI();
      this.showToast(
        GLTFAssetManager.enabled ? '🧊 已切換為 glTF / GLB 寫實模型渲染！' : '📐 已切換為程序化低多邊形幾何體模式。',
        'teal'
      );
    });
    document.getElementById('gltfSlotList').addEventListener('click', (e) => {
      const pickBtn = e.target.closest('[data-gltf-pick]');
      if (pickBtn) {
        GLTFAssetManager._activeFileSlot = pickBtn.getAttribute('data-gltf-pick');
        gltfFileInput.value = '';
        gltfFileInput.click();
        return;
      }
      const rotBtn = e.target.closest('[data-gltf-rot]');
      if (rotBtn) {
        GLTFAssetManager.rotateSlot(rotBtn.getAttribute('data-gltf-rot'));
      }
    });
    document.getElementById('gltfSlotList').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('[data-gltf-url]')) {
        const slotKey = e.target.getAttribute('data-gltf-url');
        const url = e.target.value.trim();
        if (url) {
          GLTFAssetManager.slots[slotKey].rotY = 0;
          GLTFAssetManager.loadSlotWithFallback(slotKey, [url]);
          this.showToast(`正在載入自訂 glTF 模型 (${slotKey})...`, 'teal');
        }
      }
    });
    gltfFileInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file && GLTFAssetManager._activeFileSlot) {
        const slotKey = GLTFAssetManager._activeFileSlot;
        GLTFAssetManager.loadFromFile(slotKey, file);
        this.showToast(`已載入本機 3D 模型：${file.name}`, 'teal');
      }
    });
    document.getElementById('soundBtn').addEventListener('click', () => {
      audio.enabled = !audio.enabled;
      document.getElementById('soundIcon').className = audio.enabled
        ? 'fa-solid fa-volume-high text-sm'
        : 'fa-solid fa-volume-xmark text-sm text-rose-400';
    });
    document.getElementById('helpBtn').addEventListener('click', () => {
      this.paused = true;
      document.getElementById('startModal').classList.remove('hidden');
    });
    document.getElementById('closeModalBtn').addEventListener('click', () => this.closeModal());

    document.getElementById('startGameBtn').addEventListener('click', () => {
      audio.init();
      document.getElementById('startModal').classList.add('hidden');
      if (!this.running) {
        if (this.mode === 'town' && this.osmMapData) {
          this.running = true;
          this.paused = false;
        } else {
          this.resetGame('town', true);
        }
      } else {
        this.paused = false;
      }
    });
    document.getElementById('demoLabBtn').addEventListener('click', () => {
      audio.init();
      document.getElementById('startModal').classList.add('hidden');
      this.resetGame('lab', true);
    });
    document.getElementById('restartGameBtn').addEventListener('click', () => {
      document.getElementById('endingModal').classList.add('hidden');
      this.resetGame('town', true);
    });
  }

  // 動態解析度與效能監控（自動偵測 60Hz / 120Hz+ 高更新率螢幕，最高支援 120 FPS）
  trackPerf(now) {
    if (this._preloading) {
      this._perfFrames = 0;
      this._perfLastSec = now;
      return;
    }
    this._perfFrames++;
    const span = now - this._perfLastSec;
    if (span < 1000) return;
    if (span > 1500) {
      this._perfFrames = 0;
      this._perfLastSec = now;
      return;
    }

    const fps = Math.round((this._perfFrames * 1000) / span);
    this._perfFrames = 0;
    this._perfLastSec = now;

    // 防止反覆調整畫布解析度造成 WebGL 畫面閃黑：僅在連續 3 秒嚴重掉幀 (<35 FPS) 才降解析度，連續 6 秒順暢 (>=55 FPS) 才升回！
    let changed = false;
    if (fps <= 5) {
      this._perfLowStreak = 0;
      this._perfHighStreak = 0;
    } else if (fps < 35) {
      this._perfHighStreak = 0;
      this._perfLowStreak = (this._perfLowStreak || 0) + 1;
      if (this._perfLowStreak >= 3) {
        this._perfLowStreak = 0;
        if (this.qualityScale > 0.65) {
          this.qualityScale = Math.max(0.65, +(this.qualityScale - 0.15).toFixed(2));
          changed = true;
        } else if (!this._perfLowDowngraded) {
          this._perfLowDowngraded = true;
          if (this.postfx) this.postfx.bloomEnabled = false;
        }
      }
    } else if (fps >= 55 && (this.qualityScale < 1.0 || this._perfLowDowngraded)) {
      this._perfLowStreak = 0;
      this._perfHighStreak++;
      if (this._perfHighStreak >= 6) {
        this._perfHighStreak = 0;
        if (this.qualityScale < 1.0) {
          this.qualityScale = Math.min(1.0, +(this.qualityScale + 0.1).toFixed(2));
          changed = true;
        } else if (this._perfLowDowngraded) {
          this._perfLowDowngraded = false;
          if (this.postfx) this.postfx.bloomEnabled = true;
        }
      }
    } else {
      this._perfLowStreak = 0;
      this._perfHighStreak = 0;
    }

    if (changed) {
      this.renderer.setPixelRatio(this.maxPR * this.qualityScale);
      this.resize();
    }

    if (this._fpsMeterEl) {
      const pct = Math.round(this.qualityScale * 100);
      let text = `FPS ${fps} · 解析度 ${pct}%`;
      if (this.debugPerf && this.renderer && this.renderer.info) {
        const mem = this.renderer.info.memory;
        const progs = this.renderer.info.programs ? this.renderer.info.programs.length : 0;
        const calls = this.renderer.info.render ? this.renderer.info.render.calls : 0;
        text += ` · tex ${mem.textures} geo ${mem.geometries} prog ${progs} calls ${calls} · ${(this._lastFrameMs || 0).toFixed(1)}ms`;
      }
      this._fpsMeterEl.textContent = text;
    }
  }

  // 主動畫迴圈（完全不鎖幀數上限！直接對齊瀏覽器原生 VSync 時間戳，消除時間抖動與微卡頓）
  startLoop() {
    let lastNow = 0;
    let elapsed = 0;
    const animate = (now) => {
      requestAnimationFrame(animate);
      if (!lastNow) lastNow = now;
      const rawDt = (now - lastNow) * 0.001;
      lastNow = now;
      const dt = Math.min(0.05, Math.max(0.0005, rawDt));
      elapsed += dt;
      try {
        const t0 = performance.now();
        this.update(dt, elapsed);
        this.render(elapsed);
        this._lastFrameMs = performance.now() - t0;
        this.trackPerf(now);
      } catch (err) {
        console.error('3D Game loop error:', err);
      }
    };
    requestAnimationFrame(animate);
  }
});
