// ==================== 3.5 內嵌 HDR 後製管線（MSAA + 雙層 Bloom + ACES + 調色） ====================
class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    this.exposure = 1.0;
    this.bloomStrength = 0.45;
    this.bloomEnabled = true;

    this.isWebGL2 = !!renderer.capabilities.isWebGL2;
    const hasHalfFloat = this.isWebGL2
      ? !!(renderer.extensions.get('EXT_color_buffer_float') || renderer.extensions.get('EXT_color_buffer_half_float'))
      : !!(renderer.extensions.get('EXT_color_buffer_half_float') || renderer.extensions.get('OES_texture_half_float'));
    this.rtType = hasHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;

    const baseOpts = {
      type: this.rtType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter
    };
    const bloomOpts = {
      ...baseOpts,
      depthBuffer: false,
      stencilBuffer: false
    };

    if (this.isWebGL2 && typeof THREE.WebGLMultisampleRenderTarget === 'function') {
      this.sceneRT = new THREE.WebGLMultisampleRenderTarget(2, 2, baseOpts);
      // 2x MSAA 兼顧銳利抗鋸齒與大幅降低 GPU 填充負擔
      this.sceneRT.samples = 2;
    } else {
      this.sceneRT = new THREE.WebGLRenderTarget(2, 2, baseOpts);
    }

    this.halfA = new THREE.WebGLRenderTarget(2, 2, bloomOpts);
    this.halfB = new THREE.WebGLRenderTarget(2, 2, bloomOpts);
    this.quarterA = new THREE.WebGLRenderTarget(2, 2, bloomOpts);
    this.quarterB = new THREE.WebGLRenderTarget(2, 2, bloomOpts);
    this.halfW = 2; this.halfH = 2;
    this.quarterW = 2; this.quarterH = 2;

    // 1x1 黑色貼圖供關閉 Bloom 時綁定
    this.blackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
    this.blackTex.needsUpdate = true;

    this.fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.fsScene = new THREE.Scene();
    this.fsQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    this.fsQuad.frustumCulled = false;
    this.fsScene.add(this.fsQuad);

    const vert = `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `;

    this.brightMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        threshold: { value: 1.0 }
      },
      vertexShader: vert,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float threshold;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float k = smoothstep(threshold, threshold + 0.5, l);
          gl_FragColor = vec4(c * k, 1.0);
        }
      `
    });

    this.blurMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        dir: { value: new THREE.Vector2(0.001, 0.0) }
      },
      vertexShader: vert,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 dir;
        varying vec2 vUv;
        void main() {
          vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.2270270270;
          sum += texture2D(tDiffuse, vUv + dir * 1.0).rgb * 0.1945945946;
          sum += texture2D(tDiffuse, vUv - dir * 1.0).rgb * 0.1945945946;
          sum += texture2D(tDiffuse, vUv + dir * 2.0).rgb * 0.1216216216;
          sum += texture2D(tDiffuse, vUv - dir * 2.0).rgb * 0.1216216216;
          sum += texture2D(tDiffuse, vUv + dir * 3.0).rgb * 0.0540540541;
          sum += texture2D(tDiffuse, vUv - dir * 3.0).rgb * 0.0540540541;
          sum += texture2D(tDiffuse, vUv + dir * 4.0).rgb * 0.0162162162;
          sum += texture2D(tDiffuse, vUv - dir * 4.0).rgb * 0.0162162162;
          gl_FragColor = vec4(sum, 1.0);
        }
      `
    });

    this.compositeMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: null },
        tBloom1: { value: this.blackTex },
        tBloom2: { value: this.blackTex },
        bloomStrength: { value: this.bloomStrength },
        exposure: { value: this.exposure },
        uTime: { value: 0.0 }
      },
      vertexShader: vert,
      fragmentShader: `
        uniform sampler2D tScene;
        uniform sampler2D tBloom1;
        uniform sampler2D tBloom2;
        uniform float bloomStrength;
        uniform float exposure;
        uniform float uTime;
        varying vec2 vUv;

        vec3 aces(vec3 x) {
          return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
        }

        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        void main() {
          vec3 col = texture2D(tScene, vUv).rgb;
          if (bloomStrength > 0.001) {
            vec3 b1 = texture2D(tBloom1, vUv).rgb;
            vec3 b2 = texture2D(tBloom2, vUv).rgb;
            col += (b1 * 0.6 + b2 * 0.4) * bloomStrength;
          }
          col *= exposure;
          col = aces(col);
          col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(lum), col, 1.1);
          col = (col - 0.5) * 1.05 + 0.5;
          col *= vec3(1.015, 1.0, 0.975);
          float vig = 1.0 - smoothstep(0.3, 0.85, distance(vUv, vec2(0.5)));
          col *= mix(1.0, vig, 0.35);
          float grain = (hash12(gl_FragCoord.xy + fract(uTime) * 137.0) - 0.5) * 0.024;
          col = clamp(col + grain, 0.0, 1.0);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
  }

  setSize(cssW, cssH, pixelRatio) {
    const w = Math.max(2, Math.floor(cssW * pixelRatio));
    const h = Math.max(2, Math.floor(cssH * pixelRatio));
    this.halfW = Math.max(2, Math.floor(w / 2));
    this.halfH = Math.max(2, Math.floor(h / 2));
    this.quarterW = Math.max(2, Math.floor(w / 4));
    this.quarterH = Math.max(2, Math.floor(h / 4));

    this.sceneRT.setSize(w, h);
    this.halfA.setSize(this.halfW, this.halfH);
    this.halfB.setSize(this.halfW, this.halfH);
    this.quarterA.setSize(this.quarterW, this.quarterH);
    this.quarterB.setSize(this.quarterW, this.quarterH);
  }

  _runPass(mat, target) {
    this.fsQuad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.fsScene, this.fsCam);
  }

  render(scene, camera, time) {
    const r = this.renderer;
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);

    if (this.bloomEnabled) {
      this.brightMat.uniforms.tDiffuse.value = this.sceneRT.texture;
      this._runPass(this.brightMat, this.halfA);

      this.blurMat.uniforms.tDiffuse.value = this.halfA.texture;
      this.blurMat.uniforms.dir.value.set(1.0 / this.halfW, 0.0);
      this._runPass(this.blurMat, this.halfB);

      this.blurMat.uniforms.tDiffuse.value = this.halfB.texture;
      this.blurMat.uniforms.dir.value.set(0.0, 1.0 / this.halfH);
      this._runPass(this.blurMat, this.halfA);

      this.blurMat.uniforms.tDiffuse.value = this.halfA.texture;
      this.blurMat.uniforms.dir.value.set(1.0 / this.quarterW, 0.0);
      this._runPass(this.blurMat, this.quarterB);

      this.blurMat.uniforms.tDiffuse.value = this.quarterB.texture;
      this.blurMat.uniforms.dir.value.set(0.0, 1.0 / this.quarterH);
      this._runPass(this.blurMat, this.quarterA);

      this.compositeMat.uniforms.tBloom1.value = this.halfA.texture;
      this.compositeMat.uniforms.tBloom2.value = this.quarterA.texture;
      this.compositeMat.uniforms.bloomStrength.value = this.bloomStrength;
    } else {
      this.compositeMat.uniforms.tBloom1.value = this.blackTex;
      this.compositeMat.uniforms.tBloom2.value = this.blackTex;
      this.compositeMat.uniforms.bloomStrength.value = 0.0;
    }

    this.compositeMat.uniforms.tScene.value = this.sceneRT.texture;
    this.compositeMat.uniforms.exposure.value = this.exposure;
    this.compositeMat.uniforms.uTime.value = time || 0.0;
    this._runPass(this.compositeMat, null);
  }
}
