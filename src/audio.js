// 線性色彩管線：將所有十六進位色票自動自 sRGB 轉換至線性空間，配合 HDR 後製與 ACES 色調映射
(function () {
  const _s = THREE.Color.prototype.setHex;
  THREE.Color.prototype.setHex = function (h) {
    _s.call(this, h);
    return this.convertSRGBToLinear();
  };
})();

/**
 * ============================================================================
 * 擬態讀心：外星潛伏沙盒 (Three.js 3D 版)
 * ----------------------------------------------------------------------------
 * 架構設計原則（預留未來連線擴充）：
 * 1. 控制權分離 (Entity vs. Controller)：角色邏輯與 3D 渲染模型解耦。
 * 2. 事件驅動 (Event Bus)：核心數值、秘密、謠言皆經由 dispatchEvent() 處理。
 * 3. 離線權重 AI (Utility AI)：透過玩家習慣計數器觸發小鎮反制（零 LLM 成本）。
 * 4. 全程序化 3D 美術：純 Three.js 幾何體、動態日夜光照、陰影與粒子，免外部貼圖。
 * ============================================================================
 */

// ==================== 1. Web Audio API 輕量音效引擎 ====================
class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  init() {
    if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioCtx();
      } catch (e) {
        this.enabled = false;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  playTone(freq, type = 'sine', duration = 0.15, gainVal = 0.12, slideTo = null) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, this.ctx.currentTime + duration);
      }
      gain.gain.setValueAtTime(gainVal, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + duration);
    } catch (e) {
      // 忽略瀏覽器音訊限制
    }
  }

  playMindToggle(on) { this.playTone(on ? 320 : 540, 'sine', 0.22, 0.1, on ? 680 : 280); }
  playDeepProbe() {
    this.playTone(440, 'triangle', 0.18, 0.12, 880);
    setTimeout(() => this.playTone(660, 'sine', 0.24, 0.1, 990), 90);
  }
  playShapeshift() {
    this.playTone(180, 'sawtooth', 0.25, 0.08, 420);
    setTimeout(() => this.playTone(300, 'sine', 0.18, 0.09, 220), 100);
  }
  playAlert() {
    this.playTone(580, 'square', 0.14, 0.09, 460);
    setTimeout(() => this.playTone(580, 'square', 0.18, 0.09, 420), 170);
  }
  playSuccess() {
    this.playTone(523.25, 'sine', 0.14, 0.1);
    setTimeout(() => this.playTone(659.25, 'sine', 0.14, 0.1), 100);
    setTimeout(() => this.playTone(783.99, 'sine', 0.25, 0.12), 200);
  }
  playRumor() { this.playTone(720, 'sine', 0.12, 0.05, 520); }
  playCrash(intensity = 0.7) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    const pwr = Math.max(0.2, Math.min(1.0, intensity));
    try {
      const now = this.ctx.currentTime;
      // 低頻車體重擊悶響
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(125 + pwr * 45, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.24);
      gain.gain.setValueAtTime(0.22 * pwr, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.26);

      // 金屬鈑金碰撞雜訊
      const bufLen = Math.floor(this.ctx.sampleRate * 0.22);
      const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.35));
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(750 + pwr * 600, now);
      filter.Q.setValueAtTime(1.4, now);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.24 * pwr, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.ctx.destination);
      src.start(now);
    } catch (e) {}
  }
  playConePop() {
    this.playTone(260, 'sine', 0.08, 0.08, 120);
  }
  playGunshot() {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      // 槍口爆裂聲（高通白雜訊極短脈衝）
      const bufLen = Math.floor(this.ctx.sampleRate * 0.11);
      const buf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.22));
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(1600, now);
      hp.Q.setValueAtTime(0.8, now);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.28, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      src.connect(hp);
      hp.connect(nGain);
      nGain.connect(this.ctx.destination);
      src.start(now);

      // 低頻膛壓衝擊波
      const osc = this.ctx.createOscillator();
      const oGain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.08);
      oGain.gain.setValueAtTime(0.18, now);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      osc.connect(oGain);
      oGain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.09);
    } catch (e) {}
  }
  playHit() {
    this.playTone(135, 'sawtooth', 0.11, 0.14, 55);
  }
}

const audio = new AudioEngine();
