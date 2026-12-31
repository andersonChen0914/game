// ==================== 寫實真人自然貼地步行動作引擎（零跳躍、穩健交替跨步、自然垂臂與轉頭） ====================

const NPCMotionEngine = {
  _qTmp1: new THREE.Quaternion(),
  _qTmp2: new THREE.Quaternion(),
  _vRight: new THREE.Vector3(1, 0, 0),
  _vUp: new THREE.Vector3(0, 1, 0),

  // 掃描並綁定標準人形骨骼（VALID / ReadyPlayerMe / Mixamo）
  bindSkeleton(modelClone, pivot) {
    const bones = {};
    modelClone.traverse((obj) => {
      if (!obj.isBone) return;
      const bn = (obj.name || '').toLowerCase().replace(/^mixamorig[:_]?/, '');
      if (!bones.spine && /^(spine|spine_01|spine01|spine1)$/.test(bn)) bones.spine = obj;
      else if (!bones.neck && /^neck/.test(bn)) bones.neck = obj;
      else if (!bones.head && /^head$/.test(bn)) bones.head = obj;
      else if (!bones.leftArm && /^(leftarm|upperarm_l|upper_arm_l|l_upperarm)$/.test(bn)) bones.leftArm = obj;
      else if (!bones.rightArm && /^(rightarm|upperarm_r|upper_arm_r|r_upperarm)$/.test(bn)) bones.rightArm = obj;
      else if (!bones.leftForeArm && /leftforearm|lowerarm_l|forearm_l|left_elbow/.test(bn)) bones.leftForeArm = obj;
      else if (!bones.rightForeArm && /rightforearm|lowerarm_r|forearm_r|right_elbow/.test(bn)) bones.rightForeArm = obj;
      else if (!bones.leftUpLeg && /leftupleg|thigh_l|upperleg_l|left_hip|hip_l/.test(bn)) bones.leftUpLeg = obj;
      else if (!bones.rightUpLeg && /rightupleg|thigh_r|upperleg_r|right_hip|hip_r/.test(bn)) bones.rightUpLeg = obj;
      else if (!bones.leftLeg && /^(leftleg|calf_l|shin_l|lowerleg_l|left_knee|l_calf)$/.test(bn)) bones.leftLeg = obj;
      else if (!bones.rightLeg && /^(rightleg|calf_r|shin_r|lowerleg_r|right_knee|r_calf)$/.test(bn)) bones.rightLeg = obj;
    });

    if (!bones.leftUpLeg || !bones.rightUpLeg) return null;

    pivot.updateMatrixWorld(true);

    // 將 T-Pose 平舉手臂自然垂放至身體兩側
    const relaxArm = (armBone, foreBone, sideSign) => {
      if (!armBone) return;
      const childRef = foreBone || armBone.children.find(c => c.isBone);
      if (!childRef) return;
      const pA = new THREE.Vector3(), pB = new THREE.Vector3();
      armBone.getWorldPosition(pA);
      childRef.getWorldPosition(pB);
      const vArm = pB.sub(pA);
      if (vArm.lengthSq() < 1e-6) return;
      vArm.normalize();
      if (vArm.y > -0.78) {
        const vTarget = new THREE.Vector3(sideSign * 0.13, -0.985, 0.04).normalize();
        const qWorldDelta = new THREE.Quaternion().setFromUnitVectors(vArm, vTarget);
        const parentWQ = new THREE.Quaternion();
        if (armBone.parent) armBone.parent.getWorldQuaternion(parentWQ);
        const qLocalDelta = parentWQ.clone().invert().multiply(qWorldDelta).multiply(parentWQ);
        armBone.quaternion.premultiply(qLocalDelta);
        armBone.updateMatrixWorld(true);
      }
    };
    relaxArm(bones.leftArm, bones.leftForeArm, 1);
    relaxArm(bones.rightArm, bones.rightForeArm, -1);

    pivot.updateMatrixWorld(true);
    for (const [key, b] of Object.entries(bones)) {
      b.userData._restQuat = b.quaternion.clone();
      const bWQ = new THREE.Quaternion();
      b.getWorldQuaternion(bWQ);
      const invBWQ = bWQ.clone().invert();
      b.userData._swingAxis = this._vRight.clone().applyQuaternion(invBWQ).normalize();
      b.userData._yawAxis = this._vUp.clone().applyQuaternion(invBWQ).normalize();
      if (key === 'leftForeArm' || key === 'rightForeArm') {
        const qBend = new THREE.Quaternion().setFromAxisAngle(b.userData._swingAxis, -0.16);
        b.quaternion.multiply(qBend);
        b.userData._restQuat = b.quaternion.clone();
      }
    }

    return {
      bones,
      idlePhase: Math.random() * Math.PI * 2,
      glancePhase: Math.random() * Math.PI * 2,
      moveWeight: 0,
      smoothLookYaw: 0
    };
  },

  _applySwing(bone, angle, useYaw = false) {
    if (!bone || !bone.userData._restQuat) return;
    const axis = useYaw ? bone.userData._yawAxis : bone.userData._swingAxis;
    if (!axis) return;
    this._qTmp1.setFromAxisAngle(axis, angle);
    bone.quaternion.copy(bone.userData._restQuat).multiply(this._qTmp1);
  },

  // 穩健貼地的真人左右腳交替步行（絕不改動 Hips 位移，徹底杜絕「往前跳」問題！）
  update(rig, moving, walkPhase, dt, isFast = false, lookAtYaw = 0) {
    if (!rig || !rig.bones) return;
    const b = rig.bones;

    const targetMove = moving ? 1.0 : 0.0;
    rig.moveWeight += (targetMove - rig.moveWeight) * Math.min(1, dt * 9.0);
    rig.idlePhase += dt;

    const mw = rig.moveWeight;
    const amp = (isFast ? 0.50 : 0.36) * mw;
    const s = Math.sin(walkPhase) * amp;
    const c = Math.cos(walkPhase);

    // 雙腿：單腳著地支撐、對側腳自然前後交替跨步與適度屈膝（符合真實人類步行物理）
    this._applySwing(b.leftUpLeg, -s);
    this._applySwing(b.rightUpLeg, s);
    this._applySwing(b.leftLeg, Math.max(0, s * 0.95));
    this._applySwing(b.rightLeg, Math.max(0, -s * 0.95));

    // 雙臂：與對側腿反向自然擺動，手肘隨前擺微彎放鬆
    const armL = s * 0.58;
    const armR = -s * 0.58;
    this._applySwing(b.leftArm, armL);
    this._applySwing(b.rightArm, armR);
    this._applySwing(b.leftForeArm, -Math.max(0, -armL) * 0.45);
    this._applySwing(b.rightForeArm, -Math.max(0, -armR) * 0.45);

    // 脊椎微幅自然反向扭轉
    this._applySwing(b.spine, c * 0.05 * mw, true);

    // 頭部：平穩自然左右微轉看路人（不晃動身體）
    const glance = Math.sin(rig.idlePhase * 0.4 + rig.glancePhase) * 0.16 * (1 - mw * 0.6);
    const targetHead = Math.max(-0.45, Math.min(0.45, lookAtYaw * 0.65 + glance * (1 - Math.min(1, Math.abs(lookAtYaw) * 2))));
    rig.smoothLookYaw += (targetHead - rig.smoothLookYaw) * Math.min(1, dt * 4.5);
    this._applySwing(b.head, rig.smoothLookYaw, true);
  },

  // 真人駕駛座自然坐姿
  setSeated(rig, seated) {
    if (!rig || !rig.bones) return;
    const b = rig.bones;
    if (seated) {
      this._applySwing(b.leftUpLeg, -1.42);
      this._applySwing(b.rightUpLeg, -1.42);
      this._applySwing(b.leftLeg, 1.38);
      this._applySwing(b.rightLeg, 1.38);
      this._applySwing(b.leftArm, -0.82);
      this._applySwing(b.rightArm, -0.82);
      this._applySwing(b.leftForeArm, -0.35);
      this._applySwing(b.rightForeArm, -0.35);
    } else {
      for (const bone of Object.values(b)) {
        if (bone && bone.userData._restQuat) bone.quaternion.copy(bone.userData._restQuat);
      }
    }
  }
};
