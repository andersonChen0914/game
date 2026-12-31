// ==================== 3. 3D 模型工廠（自動優先使用 glTF 寫實模型，無縫備援程序化幾何體） ====================
const ModelFactory = {
  _whiteCol: new THREE.Color(0xffffff),

  /**
   * 建立 GTA 寫實真人角色模型（支援女性 HVGirl.glb、男性 ReadyPlayerMe 骨骼真人，以及高精細關節擬真市民模型）
   */
  createHumanMesh(coatHex = 0x334155, accentHex = 0x5eead4, hatType = 'none', isFemale = false) {
    const group = new THREE.Group();

    // 移除人物腳底發光環，保留 GTA 寫實街景視覺（不再於人物腳下顯示光圈）
    const badgeMat = new THREE.MeshStandardMaterial({
      color: accentHex, emissive: accentHex, emissiveIntensity: 0.35, roughness: 0.4
    });
    const ring = null;
    const ringMat = null;

    const hatGroup = new THREE.Group();
    const slotKey = isFemale ? 'human_female' : 'human';
    const gltfInst = GLTFAssetManager.instantiateSlot(slotKey);

    if (gltfInst) {
      group.add(gltfInst.pivot);

      const tintMats = [];
      const shadowMeshes = [];
      const procBones = {};
      gltfInst.modelClone.traverse((obj) => {
        if (obj.isBone) {
          const bn = (obj.name || '').toLowerCase();
          if (!procBones.leftUpLeg && /leftupleg|thigh_l|upperleg.*l|l_thigh|left_hip|hip_l/.test(bn)) procBones.leftUpLeg = obj;
          else if (!procBones.rightUpLeg && /rightupleg|thigh_r|upperleg.*r|r_thigh|right_hip|hip_r/.test(bn)) procBones.rightUpLeg = obj;
          else if (!procBones.leftLeg && /leftleg$|calf_l|shin_l|lowerleg.*l|left_knee|l_calf/.test(bn)) procBones.leftLeg = obj;
          else if (!procBones.rightLeg && /rightleg$|calf_r|shin_r|lowerleg.*r|right_knee|r_calf/.test(bn)) procBones.rightLeg = obj;
          else if (!procBones.leftArm && /leftarm$|upperarm_l|upper_arm.*l|left_shoulder|l_upperarm/.test(bn)) procBones.leftArm = obj;
          else if (!procBones.rightArm && /rightarm$|upperarm_r|upper_arm.*r|right_shoulder|r_upperarm/.test(bn)) procBones.rightArm = obj;
          else if (!procBones.leftForeArm && /leftforearm|lowerarm_l|forearm.*l|left_elbow|l_forearm/.test(bn)) procBones.leftForeArm = obj;
          else if (!procBones.rightForeArm && /rightforearm|lowerarm_r|forearm.*r|right_elbow|r_forearm/.test(bn)) procBones.rightForeArm = obj;
          else if (!procBones.spine && /spine$|spine1$|spine_01/.test(bn)) procBones.spine = obj;
        }
        if (!obj.isMesh) return;
        const meshName = (obj.name || '').toLowerCase();
        // 眼睛、牙齒、睫毛等細部不投射陰影以維持 60 FPS
        obj.castShadow = !/eye|teeth|tongue|lash|brow|mouth|cornea/.test(meshName);
        if (obj.castShadow) shadowMeshes.push(obj);
        obj.receiveShadow = true;
        const cloneMat = (m) => {
          if (!m) return m;
          const cm = m.clone();
          const mn = `${meshName} ${(m.name || '').toLowerCase()}`;
          cm.userData = {
            ...cm.userData,
            sharedGLTF: false,
            baseColor: m.color ? m.color.clone() : new THREE.Color(0xffffff)
          };
          // 僅染色衣服/外套材質，絕對保持人臉膚色、頭髮與雙眼自然寫實
          const isCloth = /top|shirt|jacket|coat|outfit|cloth|hoodie|sweater|dress|vest|torso/.test(mn);
          const isFaceOrHair = /skin|head|face|eye|hair|teeth|mouth|lip|brow|lash|body|glasses/.test(mn);
          if (isCloth && !isFaceOrHair) {
            tintMats.push(cm);
          }
          return cm;
        };
        obj.material = Array.isArray(obj.material) ? obj.material.map(cloneMat) : cloneMat(obj.material);
      });

      // 針對無內建動畫的寫實真人骨骼（如 VALID T-Pose 角色）：
      // 用精確世界座標四元數將雙臂自然垂放至身體兩側，並建立正確前後擺動軸
      const hasProcBones = !!(procBones.leftUpLeg && procBones.rightUpLeg);
      if (hasProcBones && (!gltfInst.animations || gltfInst.animations.length === 0)) {
        gltfInst.pivot.updateMatrixWorld(true);
        const rootWorldQ = new THREE.Quaternion();
        gltfInst.pivot.getWorldQuaternion(rootWorldQ);

        const relaxTPoseArm = (armBone, foreBone, sideSign) => {
          if (!armBone) return;
          const childRef = foreBone || armBone.children.find(c => c.isBone);
          if (!childRef) return;
          const pA = new THREE.Vector3(), pB = new THREE.Vector3();
          armBone.getWorldPosition(pA);
          childRef.getWorldPosition(pB);
          const vArm = pB.sub(pA);
          if (vArm.lengthSq() < 1e-6) return;
          vArm.normalize();
          // 若手臂為水平 T-pose（|y| < 0.65），精確旋轉至自然垂放姿勢
          if (vArm.y > -0.65) {
            const vTarget = new THREE.Vector3(sideSign * 0.19, -0.975, 0.05).normalize();
            const qWorldDelta = new THREE.Quaternion().setFromUnitVectors(vArm, vTarget);
            const parentWQ = new THREE.Quaternion();
            if (armBone.parent) armBone.parent.getWorldQuaternion(parentWQ);
            const qLocalDelta = parentWQ.clone().invert().multiply(qWorldDelta).multiply(parentWQ);
            armBone.quaternion.premultiply(qLocalDelta);
            armBone.updateMatrixWorld(true);
          }
        };
        relaxTPoseArm(procBones.leftArm, procBones.leftForeArm, 1);
        relaxTPoseArm(procBones.rightArm, procBones.rightForeArm, -1);

        // 記錄垂放後的基準四元數，並計算各骨骼對應角色世界 X 軸（前後擺動）的局部旋轉軸
        gltfInst.pivot.updateMatrixWorld(true);
        const worldRightAxis = new THREE.Vector3(1, 0, 0);
        const worldUpAxis = new THREE.Vector3(0, 1, 0);
        for (const [key, b] of Object.entries(procBones)) {
          b.userData._restQuat = b.quaternion.clone();
          const bWQ = new THREE.Quaternion();
          b.getWorldQuaternion(bWQ);
          const invBWQ = bWQ.clone().invert();
          b.userData._swingAxis = worldRightAxis.clone().applyQuaternion(invBWQ).normalize();
          b.userData._yawAxis = worldUpAxis.clone().applyQuaternion(invBWQ).normalize();
          if (key === 'leftForeArm' || key === 'rightForeArm') {
            // 手肘自然微彎
            const qBend = new THREE.Quaternion().setFromAxisAngle(b.userData._swingAxis, -0.18);
            b.quaternion.multiply(qBend);
            b.userData._restQuat = b.quaternion.clone();
          }
        }
      }

      let mixer = null, idleAction = null, walkAction = null, runAction = null;
      const anims = gltfInst.animations || [];
      if (anims.length > 0) {
        mixer = new THREE.AnimationMixer(gltfInst.modelClone);
        const valid = anims.filter(a => !/tpose|t-pose|bind|samba|dance/i.test(a.name));
        const pool = valid.length > 0 ? valid : anims;
        const idleClip = pool.find(a => /idle|stand|wait|breathe/i.test(a.name)) || pool[0];
        const walkClip = pool.find(a => /^walk$|^walking$/i.test(a.name)) || pool.find(a => /walk/i.test(a.name) && !/back/i.test(a.name)) || pool.find(a => a !== idleClip) || idleClip;
        const runClip = pool.find(a => /run|sprint|jog/i.test(a.name)) || walkClip;

        if (idleClip) {
          idleAction = mixer.clipAction(idleClip);
          idleAction.setEffectiveWeight(1);
          idleAction.play();
        }
        if (walkClip && walkClip !== idleClip) {
          walkAction = mixer.clipAction(walkClip);
          walkAction.setEffectiveWeight(0);
          walkAction.play();
        }
        if (runClip && runClip !== walkClip && runClip !== idleClip) {
          runAction = mixer.clipAction(runClip);
          runAction.setEffectiveWeight(0);
          runAction.play();
        }
        mixer.update(Math.random() * 2.4);
      }

      const h = gltfInst.fittedHeight || 2.12;
      // 精準對齊寫實真人頭頂與五官比例，避免墨鏡／警帽／護目鏡浮在臉前或頭頂上方
      const hatBaseY = isFemale ? h * 0.905 : h * 0.915;
      hatGroup.position.set(0, hatBaseY, 0);
      hatGroup.scale.setScalar(0.42);
      group.add(hatGroup);

      // 針對高面數男性骨骼真人（58.7k 面）建立極輕量中遠距 LOD 替身（< 180 面，零骨骼蒙皮），遠處 NPC 自動切換可省 85% GPU 蒙皮負荷！
      let lodMesh = null;
      if (!isFemale) {
        lodMesh = new THREE.Group();
        const lShirt = new THREE.MeshStandardMaterial({ color: coatHex, roughness: 0.8 });
        const lPants = new THREE.MeshStandardMaterial({ color: 0x263244, roughness: 0.88 });
        const lSkin = new THREE.MeshStandardMaterial({ color: 0xe6bc98, roughness: 0.65 });
        const lHair = new THREE.MeshStandardMaterial({ color: 0x1e1916, roughness: 0.85 });
        const lBody = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.17, 0.62, 8), lShirt);
        lBody.position.y = 1.28;
        const lLegs = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.12, 0.94, 8), lPants);
        lLegs.position.y = 0.47;
        const lHead = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), lSkin);
        lHead.position.y = 1.82;
        const lCap = new THREE.Mesh(new THREE.SphereGeometry(0.165, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), lHair);
        lCap.position.y = 1.84;
        lodMesh.add(lBody, lLegs, lHead, lCap);
        lodMesh.visible = false;
        group.add(lodMesh);
      }

      group.userData = {
        isGLTF: true,
        isFemale,
        pivot: gltfInst.pivot,
        lodMesh,
        mixer,
        procBones: (!mixer && hasProcBones) ? procBones : null,
        idleAction,
        walkAction,
        runAction,
        moveWeight: 0,
        _skipFrame: false,
        tintMats,
        shadowMeshes,
        _shadowOn: true,
        badgeMat,
        hatGroup,
        hatBaseY,
        ring,
        ringMat,
        coatHex,
        accentHex,
        hatType
      };
      this.applyHumanAppearance(group, coatHex, accentHex, hatType);
      return group;
    }

    // ---------- 高寫實比例 GTA 街頭真人（自然頭身比、真實膚色髮型、雙關節四肢與球鞋） ----------
    const bodyGroup = new THREE.Group();
    group.add(bodyGroup);

    const skinTones = [0xebc2a0, 0xe2b490, 0xf1ccb0, 0xd8a37f];
    const skinHex = skinTones[Math.abs(coatHex) % skinTones.length];
    const skinMat = new THREE.MeshStandardMaterial({ color: skinHex, roughness: 0.62, metalness: 0.02 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x1f1916, roughness: 0.82 });
    const bodyMat = new THREE.MeshStandardMaterial({ color: coatHex, roughness: 0.78, metalness: 0.04 });
    const pantsPalette = [0x263244, 0x3b4252, 0x4b5342, 0x1f2937, 0x5c4f42];
    const pantsHex = (coatHex === 0x1d4ed8 || coatHex === 0x2563eb || coatHex === 0x1e40af) ? 0x172554 : pantsPalette[Math.abs(coatHex) % pantsPalette.length];
    const pantsMat = new THREE.MeshStandardMaterial({ color: pantsHex, roughness: 0.88 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.55 });
    const soleMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.9 });
    const beltMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.6, metalness: 0.25 });

    const shoulderW = isFemale ? 0.23 : 0.27;
    const hipW = isFemale ? 0.13 : 0.135;
    const torsoScaleX = isFemale ? 0.86 : 1.0;

    // 骨盆與皮帶
    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.38 * torsoScaleX, 0.18, 0.22), pantsMat);
    pelvis.position.y = 0.96;
    pelvis.castShadow = true;
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.40 * torsoScaleX, 0.055, 0.235), beltMat);
    belt.position.y = 1.05;

    // 上半身軀幹（T-shirt / 襯衫 / 夾克真實比例）
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.44 * torsoScaleX, 0.56, 0.24), bodyMat);
    torso.position.y = 1.34;
    torso.castShadow = true;
    torso.receiveShadow = true;

    // 頸部與真實橢圓頭型
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.078, 0.14, 10), skinMat);
    neck.position.y = 1.67;
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.84, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.165, 14, 12), skinMat);
    head.scale.set(0.88, 1.06, 0.95);
    head.castShadow = true;
    // 髮型（自然短髮 / 女性中長髮）
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.172, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
    hairCap.scale.set(0.90, 1.04, 0.98);
    hairCap.position.set(0, 0.015, -0.015);
    headGroup.add(head, hairCap);
    if (isFemale) {
      const backHair = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.12), hairMat);
      backHair.position.set(0, -0.05, -0.11);
      headGroup.add(backHair);
    }
    // 五官（眼白＋深瞳孔＋鼻樑）
    const scleraMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
    for (const sx of [-0.055, 0.055]) {
      const eyeW = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), scleraMat);
      eyeW.position.set(sx, 0.01, 0.138);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.013, 6, 6), pupilMat);
      pupil.position.set(sx, 0.01, 0.153);
      headGroup.add(eyeW, pupil);
    }
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.048, 0.036), skinMat);
    nose.position.set(0, -0.02, 0.156);
    headGroup.add(nose);

    // 雙關節左右手臂（短袖上衣＋裸露前臂＋手掌）
    const makeArm = (side) => {
      const armPivot = new THREE.Group();
      armPivot.position.set(side * shoulderW, 1.56, 0);
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.062, 0.24, 10), bodyMat);
      sleeve.position.y = -0.12;
      sleeve.castShadow = true;
      const foreArmPivot = new THREE.Group();
      foreArmPivot.position.y = -0.25;
      const foreArm = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.044, 0.30, 10), skinMat);
      foreArm.position.y = -0.15;
      foreArm.castShadow = true;
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.046, 8, 8), skinMat);
      hand.position.y = -0.32;
      foreArmPivot.add(foreArm, hand);
      armPivot.add(sleeve, foreArmPivot);
      armPivot.userData = { foreArmPivot };
      return armPivot;
    };
    const leftArm = makeArm(-1);
    const rightArm = makeArm(1);

    // 雙關節左右腿（褲管＋小腿＋真實球鞋與鞋底）
    const makeLeg = (side) => {
      const legPivot = new THREE.Group();
      legPivot.position.set(side * hipW, 0.90, 0);
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.074, 0.44, 10), pantsMat);
      thigh.position.y = -0.22;
      thigh.castShadow = true;
      const shinPivot = new THREE.Group();
      shinPivot.position.y = -0.44;
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.055, 0.39, 10), pantsMat);
      shin.position.y = -0.195;
      shin.castShadow = true;
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.085, 0.24), shoeMat);
      shoe.position.set(0, -0.41, 0.045);
      shoe.castShadow = true;
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.116, 0.025, 0.25), soleMat);
      sole.position.set(0, -0.45, 0.045);
      shinPivot.add(shin, shoe, sole);
      legPivot.add(thigh, shinPivot);
      legPivot.userData = { shinPivot };
      return legPivot;
    };
    const leftLeg = makeLeg(-1);
    const rightLeg = makeLeg(1);

    bodyGroup.add(pelvis, belt, torso, neck, headGroup, leftArm, rightArm, leftLeg, rightLeg);

    hatGroup.position.set(0, 1.98, 0.01);
    hatGroup.scale.setScalar(0.52);
    bodyGroup.add(hatGroup);

    group.userData = {
      isGLTF: false,
      isFemale,
      bodyGroup,
      leftLeg, rightLeg, leftArm, rightArm, torso, bodyMat, badgeMat,
      hatGroup, hatBaseY: 1.98, ring, ringMat,
      coatHex, accentHex, hatType
    };
    this.applyHumanAppearance(group, coatHex, accentHex, hatType);
    return group;
  },

  // 讓寫實真人角色在車內呈現坐姿（雙腿彎曲、雙手前伸握方向盤，隱藏腳底光環）或恢復站姿
  setSeatedPose(group, seated) {
    if (!group || !group.userData) return;
    const u = group.userData;
    u.isSeated = !!seated;
    if (u.ring) u.ring.visible = !seated;

    if (u.isGLTF && u.procBones) {
      const pb = u.procBones;
      if (!this._tmpQuat) this._tmpQuat = new THREE.Quaternion();
      const setBoneAngle = (bone, angle) => {
        if (!bone || !bone.userData._restQuat || !bone.userData._swingAxis) return;
        if (angle === 0) {
          bone.quaternion.copy(bone.userData._restQuat);
        } else {
          this._tmpQuat.setFromAxisAngle(bone.userData._swingAxis, angle);
          bone.quaternion.copy(bone.userData._restQuat).multiply(this._tmpQuat);
        }
      };
      if (seated) {
        // 雙大腿向前平抬、小腿下彎收進腳踏區，雙臂前舉輕握方向盤
        setBoneAngle(pb.leftUpLeg, -1.35);
        setBoneAngle(pb.rightUpLeg, -1.35);
        setBoneAngle(pb.leftLeg, 1.32);
        setBoneAngle(pb.rightLeg, 1.32);
        setBoneAngle(pb.leftArm, -0.92);
        setBoneAngle(pb.rightArm, -0.92);
        setBoneAngle(pb.leftForeArm, -0.35);
        setBoneAngle(pb.rightForeArm, -0.35);
        setBoneAngle(pb.spine, 0);
      } else {
        for (const b of Object.values(pb)) setBoneAngle(b, 0);
      }
    } else if (u.leftLeg && u.rightLeg) {
      if (seated) {
        u.leftLeg.rotation.x = -1.35;
        u.rightLeg.rotation.x = -1.35;
        if (u.leftLeg.userData && u.leftLeg.userData.shinPivot) {
          u.leftLeg.userData.shinPivot.rotation.x = 1.32;
          u.rightLeg.userData.shinPivot.rotation.x = 1.32;
        }
        if (u.leftArm && u.rightArm) {
          u.leftArm.rotation.x = -0.95;
          u.rightArm.rotation.x = -0.95;
        }
      } else {
        u.leftLeg.rotation.x = 0;
        u.rightLeg.rotation.x = 0;
        if (u.leftLeg.userData && u.leftLeg.userData.shinPivot) {
          u.leftLeg.userData.shinPivot.rotation.x = 0;
          u.rightLeg.userData.shinPivot.rotation.x = 0;
        }
        if (u.leftArm && u.rightArm) {
          u.leftArm.rotation.x = 0;
          u.rightArm.rotation.x = 0;
        }
      }
    }
  },

  // 車內可見的 AI 駕駛員（若寫實真人 glTF 已載入則優先使用真實坐姿模型，不再用方塊假人）
  createSeatedDriver(coatHex = 0x1e293b, hatType = 'cap') {
    if (GLTFAssetManager.isReady('human')) {
      const h = this.createHumanMesh(coatHex, 0x38bdf8, hatType, false);
      this.setSeatedPose(h, true);
      h.scale.setScalar(0.84);
      h.position.y = -0.86;
      return h;
    }
    const g = new THREE.Group();
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xebc2a0, roughness: 0.62 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x1f1916, roughness: 0.82 });
    const shirtMat = new THREE.MeshStandardMaterial({ color: coatHex, roughness: 0.78 });

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.46, 12), shirtMat);
    torso.position.y = 0.23;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 12, 10), skinMat);
    head.scale.set(0.88, 1.05, 0.94);
    head.position.y = 0.64;
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.162, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
    hair.scale.set(0.90, 1.04, 0.98);
    hair.position.set(0, 0.655, -0.015);
    g.add(torso, head, hair);

    if (hatType && hatType !== 'none') {
      const hg = new THREE.Group();
      hg.position.set(0, 0.77, 0.01);
      hg.scale.setScalar(0.48);
      this.applyHat(hg, hatType, 0x38bdf8);
      g.add(hg);
    }
    return g;
  },

  // 台灣街頭路邊白線機車格的 125cc 寫實速克達機車（增添西門町與台北真實街景）
  createScooter(colorHex = 0xe2e8f0) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.45 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
    const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.14, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    const wF = new THREE.Mesh(wheelGeo, darkMat); wF.position.set(0, 0.24, 0.52);
    const wR = new THREE.Mesh(wheelGeo, darkMat); wR.position.set(0, 0.24, -0.52);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 1.05), darkMat); deck.position.set(0, 0.34, 0);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.68), darkMat); seat.position.set(0, 0.72, -0.22);
    const rearBody = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.34, 0.64), bodyMat); rearBody.position.set(0, 0.54, -0.24);
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.64, 0.16), bodyMat); shield.position.set(0, 0.66, 0.44); shield.rotation.x = -0.18;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.07, 0.08), darkMat); bar.position.set(0, 1.02, 0.36);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.12), new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xfde68a, emissiveIntensity: 0.6 }));
    head.position.set(0, 0.96, 0.48);
    g.add(wF, wR, deck, seat, rearBody, shield, bar, head);
    return g;
  },

  // 可被車輛撞飛翻滾的台灣橘白施工三角錐
  createTrafficCone() {
    const g = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.06, 0.46),
      new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.88 })
    );
    base.position.y = 0.03;
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.68, 10), coneMat);
    cone.position.y = 0.37;
    cone.castShadow = true;
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.12, 0.14, 10),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0xe2e8f0, emissiveIntensity: 0.35, roughness: 0.3 })
    );
    band.position.y = 0.43;
    g.add(base, cone, band);
    return g;
  },

  applyHumanAppearance(group, coatHex, accentHex, hatType) {
    if (!group || !group.userData) return;
    const u = group.userData;
    u.coatHex = coatHex;
    u.accentHex = accentHex;
    u.hatType = hatType;

    if (u.isGLTF && u.tintMats && u.tintMats.length > 0) {
      const tint = new THREE.Color(coatHex).lerp(this._whiteCol, 0.42);
      for (const m of u.tintMats) {
        const base = (m.userData && m.userData.baseColor) ? m.userData.baseColor : this._whiteCol;
        m.color.setRGB(
          Math.min(1.3, base.r * tint.r * 1.18),
          Math.min(1.3, base.g * tint.g * 1.18),
          Math.min(1.3, base.b * tint.b * 1.18)
        );
      }
    } else if (u.bodyMat) {
      u.bodyMat.color.setHex(coatHex);
    }

    if (u.badgeMat) {
      u.badgeMat.color.setHex(accentHex);
      u.badgeMat.emissive.setHex(accentHex);
    }
    if (u.ringMat) {
      u.ringMat.color.setHex(accentHex);
    }
    if (u.hatGroup) {
      this.applyHat(u.hatGroup, hatType, accentHex);
    }
  },

  animateHuman(group, moving, walkPhase, dt, isFast = false, throttle = false) {
    if (!group || !group.userData) return;
    const u = group.userData;
    if (u.isGLTF && u.mixer) {
      if (!u.walkAction && !u.runAction && u.idleAction) {
        // 單一走路動畫骨架（如 CesiumMan.glb）：移動時順暢邁步、站立時停在自然站姿
        u.idleAction.setEffectiveWeight(1);
        u.idleAction.timeScale = moving ? (isFast ? 1.45 : 1.05) : 0.0;
        if (moving) {
          if (throttle) {
            u._skipFrame = !u._skipFrame;
            if (!u._skipFrame) u.mixer.update(dt * 2);
          } else {
            u.mixer.update(dt);
          }
        }
      } else {
        const targetW = moving ? 1 : 0;
        u.moveWeight += (targetW - u.moveWeight) * Math.min(1, dt * 10);
        if (u.idleAction) u.idleAction.setEffectiveWeight(1 - u.moveWeight);
        const activeMove = (isFast && u.runAction) ? u.runAction : (u.walkAction || u.runAction);
        if (u.walkAction && u.walkAction !== activeMove) u.walkAction.setEffectiveWeight(0);
        if (u.runAction && u.runAction !== activeMove) u.runAction.setEffectiveWeight(0);
        if (activeMove) activeMove.setEffectiveWeight(u.moveWeight);

        if (throttle) {
          u._skipFrame = !u._skipFrame;
          if (!u._skipFrame) u.mixer.update(dt * 2);
        } else {
          u.mixer.update(dt);
        }
      }
      if (u.hatGroup) {
        u.hatGroup.position.y = u.hatBaseY + (moving ? Math.abs(Math.sin(walkPhase)) * 0.03 : 0);
      }
    } else if (u.isGLTF && u.procBones) {
      // 針對無內建 Walk 動畫的寫實真人骨骼（如 VALID）：使用精確四元數自然垂手與前後邁步擺動
      if (throttle) {
        u._skipFrame = !u._skipFrame;
        if (u._skipFrame) return;
      }
      const pb = u.procBones;
      const amp = moving ? (isFast ? 0.52 : 0.38) : 0.0;
      const s = Math.sin(walkPhase) * amp;
      const c = Math.cos(walkPhase);
      if (!this._tmpQuat) this._tmpQuat = new THREE.Quaternion();
      const applySwing = (bone, angle, useYaw = false) => {
        if (!bone || !bone.userData._restQuat) return;
        const axis = useYaw ? bone.userData._yawAxis : bone.userData._swingAxis;
        if (!axis) return;
        this._tmpQuat.setFromAxisAngle(axis, angle);
        bone.quaternion.copy(bone.userData._restQuat).multiply(this._tmpQuat);
      };
      applySwing(pb.leftUpLeg, -s);
      applySwing(pb.rightUpLeg, s);
      applySwing(pb.leftLeg, moving ? Math.max(0, s * 1.15) : 0);
      applySwing(pb.rightLeg, moving ? Math.max(0, -s * 1.15) : 0);
      applySwing(pb.leftArm, s * 0.65);
      applySwing(pb.rightArm, -s * 0.65);
      applySwing(pb.spine, moving ? c * 0.06 : 0, true);
    } else if (u.leftLeg && u.rightLeg) {
      const amp = moving ? (isFast ? 0.62 : 0.46) : 0;
      const s = Math.sin(walkPhase) * amp;
      u.leftLeg.rotation.x = s;
      u.rightLeg.rotation.x = -s;
      if (u.leftLeg.userData && u.leftLeg.userData.shinPivot) {
        u.leftLeg.userData.shinPivot.rotation.x = moving ? Math.max(0, -s * 1.15) : 0;
        u.rightLeg.userData.shinPivot.rotation.x = moving ? Math.max(0, s * 1.15) : 0;
      }
      if (u.leftArm && u.rightArm) {
        u.leftArm.rotation.x = -s * 0.75;
        u.rightArm.rotation.x = s * 0.75;
        if (u.leftArm.userData && u.leftArm.userData.foreArmPivot) {
          u.leftArm.userData.foreArmPivot.rotation.x = moving ? -0.35 - Math.max(0, s * 0.45) : -0.12;
          u.rightArm.userData.foreArmPivot.rotation.x = moving ? -0.35 - Math.max(0, -s * 0.45) : -0.12;
        }
      }
      if (u.bodyGroup) {
        u.bodyGroup.position.y = moving ? Math.abs(Math.sin(walkPhase)) * 0.055 : 0;
      }
    }
  },

  applyHat(hatGroup, hatType, accentHex) {
    while (hatGroup.children.length) hatGroup.remove(hatGroup.children[0]);
    if (hatType === 'tophat') {
      const m = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.06, 14), m);
      brim.position.y = 0.14;
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.30, 0.44, 14), m);
      top.position.y = 0.38;
      hatGroup.add(brim, top);
    } else if (hatType === 'cap') {
      const m = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.6 });
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), m);
      dome.position.set(0, 0.02, 0);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.05, 0.28), m);
      visor.position.set(0, 0.03, 0.26);
      hatGroup.add(dome, visor);
    } else if (hatType === 'helmet') {
      const m = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4, metalness: 0.2 });
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), m);
      dome.position.y = -0.02;
      hatGroup.add(dome);
    } else if (hatType === 'visor') {
      // 貼合臉部的細緻科技透明眼鏡（不再出現浮空大藍塊）
      const m = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 0.45, transparent: true, opacity: 0.72, roughness: 0.15 });
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.075, 0.05), m);
      visor.position.set(0, -0.10, 0.21);
      hatGroup.add(visor);
    } else if (hatType === 'bun') {
      const m = new THREE.MeshStandardMaterial({ color: 0x3b2f2f, roughness: 0.8 });
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), m);
      bun.position.set(0, 0.05, -0.22);
      hatGroup.add(bun);
    } else if (hatType === 'shades') {
      // 貼合鼻樑的雙鏡片墨鏡（左右鏡片＋中橋，絕不浮空突出）
      const m = new THREE.MeshStandardMaterial({ color: 0x090d16, metalness: 0.82, roughness: 0.18 });
      const lensGeo = new THREE.BoxGeometry(0.14, 0.075, 0.035);
      const lLens = new THREE.Mesh(lensGeo, m);
      lLens.position.set(-0.085, -0.10, 0.21);
      const rLens = new THREE.Mesh(lensGeo, m);
      rLens.position.set(0.085, -0.10, 0.21);
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.022, 0.03), m);
      bridge.position.set(0, -0.09, 0.215);
      hatGroup.add(lLens, rLens, bridge);
    }
  },

  /**
   * 建立外星真身 3D 模型（優先使用 glTF 骨骼模型＋外星紫光環；備援懸浮晶體）
   */
  createAlienMesh() {
    const group = new THREE.Group();

    // 旋轉能量光環與紫色外星點光源（所有模式保留）
    const orbitMat = new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.8 });
    const orbitRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.05, 8, 28), orbitMat);
    orbitRing.rotation.x = Math.PI / 2.4;
    orbitRing.position.y = 1.25;
    group.add(orbitRing);

    const alienLight = new THREE.PointLight(0xa855f7, 1.5, 9);
    alienLight.position.y = 1.6;
    group.add(alienLight);

    const gltfInst = GLTFAssetManager.instantiateSlot('alien');
    if (gltfInst) {
      group.add(gltfInst.pivot);
      gltfInst.modelClone.traverse((obj) => {
        if (!obj.isMesh) return;
        obj.castShadow = true;
        obj.receiveShadow = true;
        const enhanceAlien = (m) => {
          if (!m) return m;
          const cm = m.clone();
          cm.userData = { ...cm.userData, sharedGLTF: false };
          if (cm.emissive) {
            cm.emissive.setHex(0x7e22ce);
            cm.emissiveIntensity = Math.max(cm.emissiveIntensity || 0, 0.45);
          }
          return cm;
        };
        obj.material = Array.isArray(obj.material) ? obj.material.map(enhanceAlien) : enhanceAlien(obj.material);
      });

      let mixer = null, idleAction = null, moveAction = null;
      const anims = gltfInst.animations || [];
      if (anims.length > 0) {
        mixer = new THREE.AnimationMixer(gltfInst.modelClone);
        const idleClip = anims.find(a => /idle|stand|dance/i.test(a.name)) || anims[0];
        const walkClip = anims.find(a => /run|walk/i.test(a.name));
        if (idleClip) {
          idleAction = mixer.clipAction(idleClip);
          idleAction.setEffectiveWeight(1);
          idleAction.play();
        }
        if (walkClip && walkClip !== idleClip) {
          moveAction = mixer.clipAction(walkClip);
          moveAction.setEffectiveWeight(0);
          moveAction.play();
        }
      }

      group.userData = { isGLTF: true, orbitRing, mixer, idleAction, moveAction, moveWeight: 0 };
      return group;
    }

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x9333ea, emissive: 0x6b21a8, emissiveIntensity: 0.85, roughness: 0.25, metalness: 0.4
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 1), bodyMat);
    core.position.y = 1.4;
    core.scale.set(0.85, 1.45, 0.85);
    core.castShadow = true;
    group.add(core);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.46, 14, 12), bodyMat);
    head.position.y = 2.25;
    head.scale.set(1.0, 1.2, 0.95);
    head.castShadow = true;
    group.add(head);

    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x5eead4 });
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), eyeMat);
    eyeL.scale.set(1.3, 0.8, 0.6);
    eyeL.position.set(-0.18, 2.28, 0.38);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.18;
    group.add(eyeL, eyeR);

    group.userData = { isGLTF: false, core, orbitRing };
    return group;
  },

  animateAlien(group, moving, elapsed, dt) {
    if (!group || !group.userData) return;
    const au = group.userData;
    if (au.orbitRing) au.orbitRing.rotation.z = elapsed * 2.5;
    if (au.isGLTF && au.mixer) {
      const targetW = moving && au.moveAction ? 1 : 0;
      au.moveWeight += (targetW - au.moveWeight) * Math.min(1, dt * 10);
      if (au.idleAction) au.idleAction.setEffectiveWeight(1 - au.moveWeight);
      if (au.moveAction) au.moveAction.setEffectiveWeight(au.moveWeight);
      au.mixer.update(dt);
      group.position.y = au.moveAction ? 0 : (Math.sin(elapsed * 4.5) * 0.12 + 0.12);
    } else {
      group.position.y = Math.sin(elapsed * 4.5) * 0.18 + 0.18;
    }
  },

  /**
   * 建立擬態物件 3D 模型（支援自訂 glTF 擬態物件；預設 3D 盆栽 / 實驗室推車）
   */
  createPropMesh(isLab = false) {
    if (!isLab) {
      const gltfInst = GLTFAssetManager.instantiateSlot('prop');
      if (gltfInst) {
        const group = new THREE.Group();
        gltfInst.modelClone.traverse((o) => {
          if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
        });
        group.add(gltfInst.pivot);
        return group;
      }
    }
    const group = new THREE.Group();
    if (isLab) {
      const metal = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6, roughness: 0.35 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 0.75), metal);
      box.position.y = 0.65;
      box.castShadow = true;
      const vial = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.14, 0.45, 10),
        new THREE.MeshStandardMaterial({ color: 0x2dd4bf, emissive: 0x14b8a6, emissiveIntensity: 0.6 })
      );
      vial.position.set(0.18, 1.25, 0);
      group.add(box, vial);
    } else {
      // 陶土盆栽
      const pot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.34, 0.68, 10),
        new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.85 })
      );
      pot.position.y = 0.34;
      pot.castShadow = true;
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.7 });
      const bush1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.52, 0), leafMat);
      bush1.position.y = 0.98;
      bush1.castShadow = true;
      const bush2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), leafMat);
      bush2.position.set(0.24, 1.25, 0.12);
      group.add(pot, bush1, bush2);
    }
    return group;
  },

  /**
   * 建立街景樹木（支援自訂 glTF 樹木；預設松樹）
   */
  createTree(x, z, scale = 1) {
    const g = new THREE.Group();
    const gltfInst = GLTFAssetManager.instantiateSlot('tree');
    if (gltfInst) {
      gltfInst.modelClone.traverse((o) => {
        if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
      g.add(gltfInst.pivot);
      g.position.set(x, 0, z);
      g.scale.setScalar(scale);
      return g;
    }
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.32, 1.4, 6),
      new THREE.MeshStandardMaterial({ color: 0x452c1e, roughness: 0.9 })
    );
    trunk.position.y = 0.7;
    trunk.castShadow = true;
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f5d34, roughness: 0.85 });
    const c1 = new THREE.Mesh(new THREE.ConeGeometry(1.35, 2.3, 7), leafMat);
    c1.position.y = 2.1;
    c1.castShadow = true;
    const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.9, 7), leafMat);
    c2.position.y = 3.3;
    c2.castShadow = true;
    g.add(trunk, c1, c2);
    g.position.set(x, 0, z);
    g.scale.setScalar(scale);
    return g;
  },

  /**
   * 建立台灣街頭可駕駛寫實載具（支援超跑、小黃計程車、派出所警車與廂型貨車 glTF / 程序化備援）
   */
  createCar(colorHex = 0x8b1a1a, preferTruck = false, variant = 'sports') {
    const g = new THREE.Group();
    const isTruck = preferTruck || variant === 'truck';
    // 全面恢復使用真實 3D glTF 車輛素材（超跑／小黃計程車／巡邏警車皆用完整 ferrari.glb，貨車用 CesiumMilkTruck.glb）
    const slotKey = (isTruck && GLTFAssetManager.isReady('truck'))
      ? 'truck'
      : (GLTFAssetManager.isReady('car') ? 'car' : null);

    const attachRoofAccessory = (roofY = 1.48) => {
      if (variant === 'taxi') {
        const taxiTex = TextureFactory.neonSign('TAXI 計程車', '#facc15', '#111827', false);
        const sign = new THREE.Mesh(
          new THREE.BoxGeometry(0.75, 0.24, 0.32),
          new THREE.MeshStandardMaterial({
            map: taxiTex, emissive: 0xfde047, emissiveIntensity: 0.95, roughness: 0.3
          })
        );
        sign.position.set(0, roofY, -0.1);
        g.add(sign);
      } else if (variant === 'police') {
        const bar = new THREE.Group();
        bar.position.set(0, roofY, -0.08);
        const rMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 2.8 });
        const bMat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x3b82f6, emissiveIntensity: 2.8 });
        const rBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.26), rMat);
        rBox.position.x = -0.26;
        const bBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.26), bMat);
        bBox.position.x = 0.26;
        bar.add(rBox, bBox);
        g.add(bar);
        g.userData.policeBar = { rMat, bMat };
      }
    };

    if (slotKey) {
      const gltfInst = GLTFAssetManager.instantiateSlot(slotKey);
      if (gltfInst) {
        const bodyHex = variant === 'taxi' ? 0xfacc15 : (variant === 'police' ? 0xf8fafc : colorHex);
        const paintMat = new THREE.MeshStandardMaterial({
          color: bodyHex,
          metalness: variant === 'taxi' ? 0.38 : 0.74,
          roughness: variant === 'taxi' ? 0.32 : 0.22
        });
        const policeTrimMat = new THREE.MeshStandardMaterial({
          color: 0x1e3a8a, metalness: 0.65, roughness: 0.28
        });
        const glassMat = new THREE.MeshStandardMaterial({
          color: 0x162231,
          metalness: 0.72,
          roughness: 0.08,
          transparent: true,
          opacity: 0.42
        });

        gltfInst.modelClone.traverse((obj) => {
          if (!obj.isMesh) return;
          obj.receiveShadow = true;
          if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere();
          const rad = obj.geometry.boundingSphere ? obj.geometry.boundingSphere.radius : 1;
          // 保留全部完整車輛零件，僅由主車殼與大結構投射陰影以兼顧外觀完整與 60 FPS
          obj.castShadow = rad > 0.55;

          const remapCarMat = (m) => {
            if (!m) return m;
            const mName = (m.name || obj.name || '').toLowerCase();
            if (/glass|window|windshield/.test(mName)) {
              return glassMat;
            }
            if (variant === 'police' && /trim|carbon|bumper|door/.test(mName)) {
              return policeTrimMat;
            }
            if (slotKey === 'car' && (mName === 'body' || (/body|paint|car_paint|exterior|shell/.test(mName) && !/trim|wheel|tire|tyre|rim|brake|light|leather|interior|carbon|grill/.test(mName)))) {
              return paintMat;
            }
            if (slotKey === 'truck' && m.map && !/wheel|tire|window|glass/.test(mName)) {
              const cm = m.clone();
              cm.userData = { ...cm.userData, sharedGLTF: false };
              cm.color.copy(new THREE.Color(bodyHex)).lerp(this._whiteCol, 0.68);
              return cm;
            }
            return m;
          };
          obj.material = Array.isArray(obj.material) ? obj.material.map(remapCarMat) : remapCarMat(obj.material);
        });

        g.add(gltfInst.pivot);
        attachRoofAccessory((gltfInst.fittedHeight || 1.35) + 0.08);
        return g;
      }
    }

    // ---------- 輕量高速寫實 GTA 房車／計程車／警車模型（< 500 面，流暢 60 FPS） ----------
    const bodyHex = variant === 'taxi' ? 0xfacc15 : (variant === 'police' ? 0xf8fafc : colorHex);
    const paintMat = new THREE.MeshStandardMaterial({
      color: bodyHex,
      metalness: variant === 'taxi' ? 0.35 : 0.62,
      roughness: variant === 'taxi' ? 0.32 : 0.25
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: variant === 'police' ? 0x1e3a8a : 0x1e293b,
      metalness: 0.5,
      roughness: 0.4
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x162231,
      metalness: 0.72,
      roughness: 0.08,
      transparent: true,
      opacity: 0.44
    });
    const wheelMat = new THREE.MeshStandardMaterial({
      color: 0x111111,
      roughness: 0.88,
      metalness: 0.1
    });
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0x9ca3af,
      metalness: 0.85,
      roughness: 0.25
    });

    // 車身主體 (1.84w x 0.68h x 4.25l) + 保桿飾條
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.68, 4.25), paintMat);
    body.position.y = 0.64;
    body.castShadow = true;
    body.receiveShadow = true;
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.22, 4.32), trimMat);
    skirt.position.y = 0.34;
    g.add(skirt);

    // 警車深藍車側線條
    if (variant === 'police') {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.18, 4.27), trimMat);
      stripe.position.y = 0.70;
      g.add(stripe);
    }

    // 車艙玻璃 (1.6w x 0.6h x 2.2l) 略偏後方
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 2.2), glassMat);
    cabin.position.set(0, 1.25, -0.22);
    cabin.castShadow = true;

    // 車頂烤漆蓋
    const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.08, 1.95), paintMat);
    roofCap.position.set(0, 1.56, -0.22);
    roofCap.castShadow = true;

    g.add(body, cabin, roofCap);

    // 四顆輪胎
    const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.3, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.32, 10);
    hubGeo.rotateZ(Math.PI / 2);
    const wheelOffsets = [
      [-0.88, 0.38, 1.32], [0.88, 0.38, 1.32],
      [-0.88, 0.38, -1.32], [0.88, 0.38, -1.32]
    ];
    for (const [wx, wy, wz] of wheelOffsets) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, wy, wz);
      w.castShadow = true;
      const hub = new THREE.Mesh(hubGeo, rimMat);
      hub.position.set(wx, wy, wz);
      g.add(w, hub);
    }

    // 車頭燈與尾燈（自發光供 Bloom 泛光）
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xfff7e6, emissive: 0xffe4b5, emissiveIntensity: 1.6, roughness: 0.2
    });
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626, emissive: 0xef4444, emissiveIntensity: 1.4, roughness: 0.2
    });
    const lightGeo = new THREE.BoxGeometry(0.36, 0.16, 0.08);
    for (const ox of [-0.58, 0.58]) {
      const hl = new THREE.Mesh(lightGeo, headMat);
      hl.position.set(ox, 0.72, 2.13);
      const tl = new THREE.Mesh(lightGeo, tailMat);
      tl.position.set(ox, 0.72, -2.13);
      g.add(hl, tl);
    }

    attachRoofAccessory(1.68);
    return g;
  }
};
