/* ReaTune — glossy crimson liquid pour.
   Real WebGL2 stable-fluids sim: ping-pong velocity/pressure/dye FBOs,
   vorticity confinement, Jacobi pressure solve, semi-Lagrangian advection.
   Continuous pour emitters up top, cursor stir, viscous cling around UI
   obstacles (cards/buttons/hero) via a DOM mask, oxblood glossy shading
   with specular + wet rim highlights.
   Falls back to a static crimson wash if WebGL2/floats are unavailable. */
(() => {
  const cv = document.getElementById('liquid-canvas')
  if (!cv) return

  const gl = cv.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
  })

  if (!gl || !gl.getExtension('EXT_color_buffer_float')) {
    cv.style.background =
      'radial-gradient(ellipse 90% 70% at 50% 0%, rgba(224,17,47,0.16), transparent 60%)'
    return
  }

  // ================= shaders =================
  const VS = `#version 300 es
    layout(location=0) in vec2 aPos;
    out vec2 vUv;
    void main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos,0.,1.); }`

  const FS = {
    splat: `#version 300 es
      precision highp float; precision highp sampler2D;
      uniform sampler2D uTarget; uniform float aspect; uniform vec3 color;
      uniform vec2 point; uniform float radius;
      in vec2 vUv; out vec4 frag;
      void main(){
        vec2 p = vUv - point.xy;
        p.x *= aspect;
        vec3 splat = exp(-dot(p,p)/radius) * color;
        vec3 base = texture(uTarget, vUv).xyz;
        frag = vec4(base + splat, 1.0);
      }`,
    advection: `#version 300 es
      precision highp float; precision highp sampler2D;
      uniform sampler2D uVelocity, uSource, uMask; uniform vec2 texelSize;
      uniform vec2 dyeTexelSize; uniform float dt; uniform float dissipation;
      uniform float uDamp;
      uniform float uFall;
      uniform float uRepel;
      uniform float uTime;
      uniform float uWobble;
      uniform vec3 uAttr; // cursor attractor: xy=pos, z=strength
      in vec2 vUv; out vec4 frag;
      vec4 bilerp(sampler2D sam, vec2 uv, vec2 tsize){
        vec2 st = uv/tsize - 0.5;
        vec2 iuv = floor(st), fuv = fract(st);
        vec4 a = texture(sam, (iuv + vec2(0.5,0.5))*tsize);
        vec4 b = texture(sam, (iuv + vec2(1.5,0.5))*tsize);
        vec4 c = texture(sam, (iuv + vec2(0.5,1.5))*tsize);
        vec4 d = texture(sam, (iuv + vec2(1.5,1.5))*tsize);
        return mix(mix(a,b,fuv.x), mix(c,d,fuv.x), fuv.y);
      }
      void main(){
        float m = texture(uMask, vUv).r;
        vec2 coord = vUv - dt * bilerp(uVelocity, vUv, texelSize).xy * texelSize;
        coord.y += uFall * dt * (1.0 - m * 0.55); // gravity: slower on UI surfaces
        // liquid feel: streams sway/stretch sinusoidally as they fall
        coord.x += (sin(vUv.y * 22.0 + vUv.x * 11.0 + uTime * 1.9) * 0.6
                  + sin(vUv.y * 51.0 - vUv.x * 7.0 - uTime * 3.1) * 0.4)
                  * uWobble * dt * 10.0;
        // magnet: dye is pulled toward the cursor within a local radius
        float ad = distance(vUv, uAttr.xy);
        float infl = exp(-ad * ad / 0.09);
        coord += (uAttr.xy - vUv) * infl * uAttr.z * dt * 6.0;
        vec4 result = bilerp(uSource, coord, dyeTexelSize);
        // snow crystals (bright white dye) persist on UI surfaces
        float sw = smoothstep(0.10, 0.40, min(result.rgb.r, min(result.rgb.g, result.rgb.b)));
        float decay = 1.0 + dissipation * dt * (1.0 - sw * m * 0.85);
        result /= decay;
        // real interaction: divert flow around UI obstacles via mask gradient
        float mE = m * (1.0 - m) * 4.0;
        if (uRepel > 0.0 && mE > 0.001) {
          vec2 g = vec2(
            texture(uMask, vUv + vec2(texelSize.x, 0.0)).r - texture(uMask, vUv - vec2(texelSize.x, 0.0)).r,
            texture(uMask, vUv + vec2(0.0, texelSize.y)).r - texture(uMask, vUv - vec2(0.0, texelSize.y)).r);
          vec2 dir = -normalize(g + vec2(1e-4, 1e-4));
          result.xy += dir * mE * uRepel;
        }
        // viscous cling: liquid slows and thins near UI obstacles
        result.rgb *= 1.0 - m * uDamp * (1.0 - sw * 0.9);
        frag = result;
      }`,
    mask: `#version 300 es
      precision highp float;
      uniform vec4 uRects[32];
      uniform int uCount;
      in vec2 vUv; out vec4 frag;
      void main(){
        float m = 0.0;
        for (int i = 0; i < 32; i++) {
          if (i >= uCount) break;
          vec4 r = uRects[i];
          vec2 d = abs(vUv - r.xy) - r.zw;
          float sd = max(d.x, d.y);
          m = max(m, 1.0 - smoothstep(-0.0015, 0.0015, sd));
        }
        frag = vec4(m, 0.0, 0.0, 1.0);
      }`,
    divergence: `#version 300 es
      precision highp float; precision highp sampler2D;
      uniform sampler2D uVelocity; uniform vec2 texelSize;
      in vec2 vUv; out vec4 frag;
      void main(){
        float L = texture(uVelocity, vUv - vec2(texelSize.x,0)).x;
        float R = texture(uVelocity, vUv + vec2(texelSize.x,0)).x;
        float T = texture(uVelocity, vUv + vec2(0,texelSize.y)).y;
        float B = texture(uVelocity, vUv - vec2(0,texelSize.y)).y;
        vec2 C = texture(uVelocity, vUv).xy;
        if (vUv.x - texelSize.x < 0.0) { L = -C.x; }
        if (vUv.x + texelSize.x > 1.0) { R = -C.x; }
        if (vUv.y - texelSize.y < 0.0) { B = -C.y; }
        if (vUv.y + texelSize.y > 1.0) { T = -C.y; }
        float div = 0.5 * (R - L + T - B);
        frag = vec4(div, 0.0, 0.0, 1.0);
      }`,
    curl: `#version 300 es
      precision highp float; precision highp sampler2D;
      uniform sampler2D uVelocity; uniform vec2 texelSize;
      in vec2 vUv; out vec4 frag;
      void main(){
        float L = texture(uVelocity, vUv - vec2(texelSize.x,0)).y;
        float R = texture(uVelocity, vUv + vec2(texelSize.x,0)).y;
        float T = texture(uVelocity, vUv + vec2(0,texelSize.y)).x;
        float B = texture(uVelocity, vUv - vec2(0,texelSize.y)).x;
        frag = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
      }`,
    vorticity: `#version 300 es
      precision highp float; precision highp sampler2D;
      uniform sampler2D uVelocity, uCurl; uniform vec2 texelSize;
      uniform float curl; uniform float dt;
      in vec2 vUv; out vec4 frag;
      void main(){
        float L = texture(uCurl, vUv - vec2(texelSize.x,0)).x;
        float R = texture(uCurl, vUv + vec2(texelSize.x,0)).x;
        float T = texture(uCurl, vUv + vec2(0,texelSize.y)).x;
        float B = texture(uCurl, vUv - vec2(0,texelSize.y)).x;
        float C = texture(uCurl, vUv).x;
        vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
        force /= length(force) + 0.0001;
        force *= curl * C;
        force.y *= -1.0;
        vec2 vel = texture(uVelocity, vUv).xy;
        frag = vec4(vel + force * dt, 0.0, 1.0);
      }`,
    pressure: `#version 300 es
      precision highp float; precision highp sampler2D;
      uniform sampler2D uPressure, uDivergence; uniform vec2 texelSize;
      in vec2 vUv; out vec4 frag;
      void main(){
        float L = texture(uPressure, vUv - vec2(texelSize.x,0)).x;
        float R = texture(uPressure, vUv + vec2(texelSize.x,0)).x;
        float T = texture(uPressure, vUv + vec2(0,texelSize.y)).x;
        float B = texture(uPressure, vUv - vec2(0,texelSize.y)).x;
        float divergence = texture(uDivergence, vUv).x;
        frag = vec4((L + R + B + T - divergence) * 0.25, 0.0, 0.0, 1.0);
      }`,
    gradientSubtract: `#version 300 es
      precision highp float; precision highp sampler2D;
      uniform sampler2D uPressure, uVelocity; uniform vec2 texelSize;
      in vec2 vUv; out vec4 frag;
      void main(){
        float L = texture(uPressure, vUv - vec2(texelSize.x,0)).x;
        float R = texture(uPressure, vUv + vec2(texelSize.x,0)).x;
        float T = texture(uPressure, vUv + vec2(0,texelSize.y)).x;
        float B = texture(uPressure, vUv - vec2(0,texelSize.y)).x;
        vec2 velocity = texture(uVelocity, vUv).xy;
        velocity.xy -= vec2(R - L, T - B);
        frag = vec4(velocity, 0.0, 1.0);
      }`,
    display: `#version 300 es
      precision highp float; precision highp sampler2D;
      uniform sampler2D uDye, uMask;
      uniform vec2 uTexel;
      uniform vec2 uMaskTexel;
      uniform float uTime;
      uniform vec3 uThin, uDeep, uWarm;
      uniform float uIce; // 0=blood, 1=snow
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
                   mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
      }
      in vec2 vUv; out vec4 frag;
      void main(){
        vec3 dye = texture(uDye, vUv).rgb;
        float dens = clamp(dye.r * 1.4 + dye.g * 0.4, 0.0, 1.0);

        // obstacle mask: glowing wet rim where liquid meets UI edges
        float m  = texture(uMask, vUv).r;
        float rim = m * (1.0 - m) * 4.0; // peaks at the mask boundary

        if (dens < 0.004 && rim < 0.02) { frag = vec4(0.0); return; }

        // glossy shading: fake surface normal from dye gradient -> specular
        float lx = texture(uDye, vUv - vec2(uTexel.x, 0.0)).r;
        float rx = texture(uDye, vUv + vec2(uTexel.x, 0.0)).r;
        float by = texture(uDye, vUv - vec2(0.0, uTexel.y)).r;
        float ty = texture(uDye, vUv + vec2(0.0, uTexel.y)).r;
        vec2 grad = vec2(rx - lx, ty - by);
        vec3 n = normalize(vec3(-grad * 8.0, 1.0));
        vec3 lightDir = normalize(vec3(-0.35, 0.85, 0.55));
        float diff = max(dot(n, lightDir), 0.0);
        vec3 halfDir = normalize(lightDir + vec3(0.0, 0.0, 1.0));
        float spec = pow(max(dot(n, halfDir), 0.0), 56.0);

        // oxblood ramp: thin film = hot crimson rim, thick body = near-black blood
        vec3 thin = uThin;
        vec3 deep = uDeep;
        vec3 col = mix(thin, deep, smoothstep(0.04, 0.85, dens));
        col *= 0.55 + 0.95 * diff;
        // snow crystals render icy white regardless of blood palette
        float sw = smoothstep(0.10, 0.40, min(dye.r, min(dye.g, dye.b)));
        col = mix(col, vec3(0.88, 0.93, 1.0) * (0.55 + 0.65 * diff), sw);
        col += uWarm * pow(diff, 2.0) * (1.0 - sw);   // broad wet sheen
        col += vec3(1.0) * spec * 3.2;              // tight specular

        // fresnel-ish edge glow
        float edge = smoothstep(0.22, 0.0, dens) * 0.3;
        col += uWarm * 1.4 * edge * (1.0 - sw) + vec3(0.8, 0.9, 1.0) * edge * sw * 0.6;

        // rim glow removed — real flow deflection replaces it

        // white foam: animated bubbles on thin, agitated blood edges
        float n1 = vnoise(vUv * vec2(120.0, 170.0) + vec2(0.0, -uTime * 3.2));
        float n2 = vnoise(vUv * vec2(60.0, 85.0) + vec2(uTime * 0.6, -uTime * 2.0));
        float n3 = vnoise(vUv * vec2(240.0, 340.0) + vec2(-uTime * 0.4, -uTime * 4.0));
        float foamN = smoothstep(0.78, 0.99, n1 * 0.45 + n2 * 0.33 + n3 * 0.22);
        float foamZone = smoothstep(0.55, 0.10, dens) * smoothstep(0.015, 0.09, dens);
        float foam = foamN * foamZone * 0.15;
        col = mix(col, vec3(1.0), foam * 0.0); // TEMP: foam off

        // snow sparkle: glinting crystals (only in snow mode)
        float sp = vnoise(vUv * vec2(280.0, 280.0) + vec2(uTime * 0.4, -uTime * 0.25));
        float glint = smoothstep(0.74, 0.97, sp) * dens * uIce * sw;
        col += vec3(1.0) * glint * 1.7;
        float alpha = max(smoothstep(0.001, 0.08, dens) * 0.95, glint * 0.9);
        frag = vec4(col, alpha);
      }`,
  }

  const compile = (type, src) => {
    const s = gl.createShader(type)
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error('liquid shader:', gl.getShaderInfoLog(s))
      return null
    }
    return s
  }
  const program = (fragSrc) => {
    const vs = compile(gl.VERTEX_SHADER, VS)
    const fs = compile(gl.FRAGMENT_SHADER, fragSrc)
    if (!vs || !fs) return null
    const p = gl.createProgram()
    gl.attachShader(p, vs); gl.attachShader(p, fs)
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.error('liquid link:', gl.getProgramInfoLog(p))
      return null
    }
    const u = {}
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i)
      u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name)
    }
    return { p, u }
  }

  const splatP = program(FS.splat)
  const advP = program(FS.advection)
  const divP = program(FS.divergence)
  const curlP = program(FS.curl)
  const vortP = program(FS.vorticity)
  const presP = program(FS.pressure)
  const gradP = program(FS.gradientSubtract)
  const dispP = program(FS.display)
  const maskP = program(FS.mask)
  if (!splatP || !advP || !divP || !curlP || !vortP || !presP || !gradP || !dispP || !maskP) return

  // fullscreen triangle
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

  // ================= framebuffers =================
  const fbo = (w, h, ifmt, fmt, type, filter) => {
    const tex = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, null)
    const fb = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    gl.viewport(0, 0, w, h)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    return {
      tex, fb, w, h, texel: [1 / w, 1 / h],
      attach(id) {
        gl.activeTexture(gl.TEXTURE0 + id)
        gl.bindTexture(gl.TEXTURE_2D, tex)
        return id
      },
    }
  }

  const RGBA16F = gl.RGBA16F, F16 = gl.HALF_FLOAT, LIN = gl.LINEAR
  const R16F = gl.R16F, RED = gl.RED, NEAR = gl.NEAREST

  // ================= sim state (ping-pong pairs) =================
  const SIM = 224
  let simW, simH, dyeW, dyeH
  let vel = [], dye = [], pres = []
  let vi = 0, di = 0, pi = 0 // index of current (read/front) buffer

  const build = () => {
    // canvas spans the whole document so liquid falls through every section
    cv.style.width = '100%'
    cv.style.height = Math.max(innerHeight, document.documentElement.scrollHeight) + 'px'
    const dpr = 1 // document-sized canvas: keep memory sane, liquid is soft anyway
    const W = cv.clientWidth || innerWidth
    const H = cv.clientHeight || innerHeight
    cv.width = Math.max(2, W * dpr | 0)
    cv.height = Math.max(2, H * dpr | 0)
    const aspect = W / H
    simH = SIM
    simW = Math.max(2, Math.round(SIM * Math.min(2.4, Math.max(0.55, aspect * 2.0))))
    dyeW = simW * 3
    dyeH = simH * 3

    vel = [fbo(simW, simH, RGBA16F, gl.RGBA, F16, LIN), fbo(simW, simH, RGBA16F, gl.RGBA, F16, LIN)]
    dye = [fbo(dyeW, dyeH, RGBA16F, gl.RGBA, F16, LIN), fbo(dyeW, dyeH, RGBA16F, gl.RGBA, F16, LIN)]
    pres = [fbo(simW, simH, R16F, RED, F16, NEAR), fbo(simW, simH, R16F, RED, F16, NEAR)]
    vi = di = pi = 0

    return {
      curl: fbo(simW, simH, R16F, RED, F16, NEAR),
      div: fbo(simW, simH, R16F, RED, F16, NEAR),
      mask: fbo(simW, simH, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, LIN),
    }
  }

  let aux = build()

  const velCur = () => vel[vi]
  const dyeCur = () => dye[di]
  const presCur = () => pres[pi]

  const blit = (target) => {
    if (target == null) {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    } else {
      gl.viewport(0, 0, target.w, target.h)
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb)
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  const useProg = (p) => gl.useProgram(p.p)

  // theme palettes: 0 = blood, 1 = snow
  const BLOOD_DYE = [0.30, 0.002, 0.025], SNOW_DYE = [0.92, 0.94, 1.0]
  const lerp3 = (a, b, t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t]
  let snowMix = 0
  let snowTarget = localStorage.getItem('rt-snow') === '1' ? 1 : 0
  let fadeBoost = 0
  const dyeCol = () => lerp3(BLOOD_DYE, SNOW_DYE, snowMix)

  // ================= obstacle mask (DOM rects -> uv space) =================
  const MASK_PAD = 5 // px of "wet rim" around each element
  // block elements mask as one box; text elements mask per rendered line
  const BLOCK_SEL = '.btn'
  const TEXT_SEL = '.hero-title, .hero-sub, .meta-line, .section-title, .about-text, .download-sub, .social-link, .nav-name'
  let W = innerWidth, H = innerHeight
  // canvas spans the document: convert viewport rects to document space
  const toRect = r => {
    const top = r.top + scrollY, bottom = r.bottom + scrollY
    return [
      (r.left + r.width / 2) / W,
      1 - (top + r.height / 2) / H, // uv: y up, origin at page top
      (r.width / 2 + MASK_PAD) / W,
      (r.height / 2 + MASK_PAD) / H,
    ]
  }
  const updateMask = () => {
    W = cv.clientWidth || innerWidth
    H = cv.clientHeight || innerHeight
    const rects = []
    const push = r => {
      if (r.width < 4 || r.height < 4) return
      const top = r.top + scrollY, bottom = r.bottom + scrollY
      if (bottom < 0 || top > H || r.right < 0 || r.left > W) return
      rects.push(toRect(r))
    }
    document.querySelectorAll(BLOCK_SEL).forEach(push)
    // per-line text boxes via Range — liquid parts around each line of text
    const range = document.createRange()
    if (snowTarget !== 1) document.querySelectorAll(TEXT_SEL).forEach(el => {
      try {
        range.selectNodeContents(el)
        for (const r of range.getClientRects()) push(r)
      } catch (_) {}
    })
    range.detach()
    useProg(maskP)
    const n = Math.min(rects.length, 32)
    gl.uniform1i(maskP.u.uCount, n)
    gl.uniform4fv(maskP.u.uRects, new Float32Array(rects.slice(0, 32).flat()))
    blit(aux.mask)
  }
  updateMask()
  let maskTick = false
  const scheduleMask = () => {
    if (maskTick) return
    maskTick = true
    requestAnimationFrame(() => { maskTick = false; updateMask() })
  }
  addEventListener('scroll', scheduleMask, { passive: true })
  addEventListener('resize', scheduleMask)
  setInterval(scheduleMask, 1200) // catch late layout shifts (fonts, images)

  // ================= splats =================
  const splatField = (field, getIdx, x, y, r, g, b, radius, aspect) => {
    const i = getIdx()
    const front = field[i]
    const back = field[1 - i]
    useProg(splatP)
    gl.uniform1i(splatP.u.uTarget, front.attach(0))
    gl.uniform1f(splatP.u.aspect, aspect)
    gl.uniform2f(splatP.u.point, x, y)
    gl.uniform1f(splatP.u.radius, radius)
    gl.uniform3f(splatP.u.color, r, g, b)
    blit(back)
    if (field === vel) vi ^= 1
    else if (field === dye) di ^= 1
  }

  // oxblood dye

  const splatVel = (x, y, vx, vy, radius = 0.0022) =>
    splatField(vel, () => vi, x, y, vx, vy, 0, radius, simW / simH)
  const splatDye = (x, y, strength = 0.5, radius = 0.0034) =>
    splatField(dye, () => di, x, y,
      dyeCol()[0] * strength, dyeCol()[1] * strength, dyeCol()[2] * strength,
      radius, dyeW / dyeH)
  const SNOW_COL = [0.92, 0.94, 1.0]
  const splatSnow = (x, y, strength = 0.6, radius = 0.0025) =>
    splatField(dye, () => di, x, y,
      SNOW_COL[0] * strength, SNOW_COL[1] * strength, SNOW_COL[2] * strength,
      radius, dyeW / dyeH)

  // pour emitters biased toward the hero text (left-center of viewport)
  const emitters = []
  const snowEmitters = []
  const buildEmitters = () => {
    emitters.length = 0
    snowEmitters.length = 0
    const hero = document.querySelector('.hero')
    const hr = hero ? hero.getBoundingClientRect() : null
    const W = cv.clientWidth || innerWidth
    const n = Math.max(8, Math.min(14, Math.round(W / 170)))
    for (let i = 0; i < n; i++) {
      const fx = (i + 0.5) / n
      const px = fx * W
      const bias = hr
        ? Math.exp(-Math.pow((px - (hr.left + hr.width * 0.3)) / (W * 0.42), 2))
        : 0
      emitters.push({
        x: fx,
        edge: false,
        fall: -330 - Math.random() * 160,
        rate: 1.1 + Math.random() * 1.2 + bias * 2.0,
        acc: Math.random(),
      })
    }
    // wall streams: slow rivulets that hug the left/right edges
    emitters.push({ x: 0.022, edge: true, fall: -280 - Math.random() * 110, rate: 0.5 + Math.random() * 0.4, acc: Math.random() })
    emitters.push({ x: 0.978, edge: true, fall: -300 - Math.random() * 120, rate: 0.5 + Math.random() * 0.4, acc: Math.random() })
    // snow crystals: many small flakes, slow fall, gentle flutter
    const sn = Math.max(30, Math.round(W / 42))
    for (let i = 0; i < sn; i++) {
      snowEmitters.push({
        x: (i + 0.5) / sn + (Math.random() - 0.5) * 0.02,
        fall: -(90 + Math.random() * 130),
        rate: 0.3 + Math.random() * 0.7,
        acc: Math.random(),
        ph: Math.random() * 6.28,
      })
    }
  }
  buildEmitters()

  const pointer = { x: 0, y: 0, px: 0, py: 0, down: false, has: false }
  const toSim = e => {
    const r = cv.getBoundingClientRect()
    return {
      x: (e.clientX - r.left) / r.width,
      y: 1 - (e.clientY - r.top) / r.height, // sim space: y up, pour falls -y
    }
  }
  addEventListener('pointermove', e => {
    const p = toSim(e)
    if (!pointer.has) { pointer.px = p.x; pointer.py = p.y }
    pointer.x = p.x; pointer.y = p.y
    pointer.has = true
  })
  addEventListener('pointerdown', e => {
    const p = toSim(e)
    pointer.x = pointer.px = p.x
    pointer.y = pointer.py = p.y
    pointer.down = true
    pointer.has = true
  })
  addEventListener('pointerup', () => { pointer.down = false })
  addEventListener('pointerleave', () => { pointer.has = false })

  // ================= sim step =================
  const step = (dt) => {
    const V = velCur(), D = aux.div, C = aux.curl, P = presCur()

    // bind obstacle mask once for this step's advection passes
    const maskUnit = 2
    gl.activeTexture(gl.TEXTURE0 + maskUnit)
    gl.bindTexture(gl.TEXTURE_2D, aux.mask.tex)

    // curl of velocity
    useProg(curlP)
    gl.uniform2fv(curlP.u.texelSize, V.texel)
    gl.uniform1i(curlP.u.uVelocity, V.attach(0))
    blit(C)

    // vorticity confinement -> writes back into velocity (ping-pong)
    useProg(vortP)
    gl.uniform2fv(vortP.u.texelSize, V.texel)
    gl.uniform1f(vortP.u.curl, 30)
    gl.uniform1f(vortP.u.dt, dt)
    gl.uniform1i(vortP.u.uVelocity, V.attach(0))
    gl.uniform1i(vortP.u.uCurl, C.attach(1))
    blit(vel[1 - vi])
    vi ^= 1

    // divergence
    const V2 = velCur()
    useProg(divP)
    gl.uniform2fv(divP.u.texelSize, V2.texel)
    gl.uniform1i(divP.u.uVelocity, V2.attach(0))
    blit(D)

    // pressure: clear then Jacobi ping-pong
    gl.bindFramebuffer(gl.FRAMEBUFFER, pres[0].fb)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    pi = 0
    useProg(presP)
    gl.uniform2fv(presP.u.texelSize, V2.texel)
    gl.uniform1i(presP.u.uDivergence, D.attach(0))
    for (let i = 0; i < 20; i++) {
      gl.uniform1i(presP.u.uPressure, pres[pi].attach(1))
      blit(pres[1 - pi])
      pi ^= 1
    }

    // subtract pressure gradient -> velocity
    useProg(gradP)
    gl.uniform2fv(gradP.u.texelSize, V2.texel)
    gl.uniform1i(gradP.u.uPressure, pres[pi].attach(0))
    gl.uniform1i(gradP.u.uVelocity, V2.attach(1))
    blit(vel[1 - vi])
    vi ^= 1

    // advect velocity (strong cling to obstacles)
    const V3 = velCur()
    useProg(advP)
    gl.uniform2fv(advP.u.texelSize, V3.texel)
    gl.uniform2fv(advP.u.dyeTexelSize, V3.texel)
    gl.uniform1f(advP.u.dt, dt)
    gl.uniform1f(advP.u.dissipation, 0.3)
    gl.uniform1i(advP.u.uMask, maskUnit)
    gl.uniform1f(advP.u.uDamp, 0.78)
    gl.uniform1f(advP.u.uFall, 0.3)
    gl.uniform1f(advP.u.uRepel, 160)
    gl.uniform1f(advP.u.uTime, 0)
    gl.uniform1f(advP.u.uWobble, 0.015)
    gl.uniform3f(advP.u.uAttr, 0, 0, 0)
    gl.uniform1i(advP.u.uVelocity, V3.attach(0))
    gl.uniform1i(advP.u.uSource, V3.attach(1))
    blit(vel[1 - vi])
    vi ^= 1

    // advect dye (uses new velocity field; gentler thinning near obstacles)
    const V4 = velCur()
    const Dc = dyeCur()
    gl.uniform2fv(advP.u.texelSize, V4.texel)
    gl.uniform2fv(advP.u.dyeTexelSize, Dc.texel)
    gl.uniform1f(advP.u.dissipation, 0.01 + fadeBoost * 0.14) // slow fade — glossy trails linger
    gl.uniform1f(advP.u.uDamp, 0.06)
    gl.uniform1f(advP.u.uFall, 0.45)
    gl.uniform1f(advP.u.uRepel, 0)
    gl.uniform1f(advP.u.uTime, (window.__t || 0))
    gl.uniform1f(advP.u.uWobble, 0)
    gl.uniform3f(advP.u.uAttr, pointer.has ? pointer.x : 0, pointer.has ? pointer.y : 0, pointer.has ? 0.3 : 0)
    gl.uniform1i(advP.u.uVelocity, V4.attach(0))
    gl.uniform1i(advP.u.uSource, Dc.attach(1))
    blit(dye[1 - di])
    di ^= 1
  }

  // ================= render =================
  const render = (now) => {
    useProg(dispP)
    gl.uniform1i(dispP.u.uDye, dyeCur().attach(0))
    gl.uniform2fv(dispP.u.uTexel, dyeCur().texel)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, aux.mask.tex)
    gl.uniform1i(dispP.u.uMask, 2)
    gl.uniform2fv(dispP.u.uMaskTexel, [1 / simW, 1 / simH])
    gl.uniform1f(dispP.u.uTime, now / 1000)
    const sm = snowMix
    gl.uniform3f(dispP.u.uThin, ...lerp3([0.26,0.008,0.025],[0.92,0.95,1.0],sm))
    gl.uniform3f(dispP.u.uDeep, ...lerp3([0.04,0.001,0.01],[0.5,0.65,0.85],sm))
    gl.uniform3f(dispP.u.uWarm, ...lerp3([0.65,0.05,0.11],[0.75,0.85,1.0],sm))
    gl.uniform1f(dispP.u.uIce, 1)
    blit(null)
  }

  // ================= snowflake sprite layer (snow mode only) =================
  const flakeCv = document.createElement('canvas')
  flakeCv.id = 'flake-canvas'
  flakeCv.style.cssText = 'position:absolute;top:0;left:0;width:100%;pointer-events:none;z-index:2;display:block'
  document.body.appendChild(flakeCv)
  const fctx = flakeCv.getContext('2d')
  const sizeFlakes = () => {
    flakeCv.width = cv.clientWidth || innerWidth
    flakeCv.height = cv.clientHeight || innerHeight
  }
  // crystal sprite: 6 arms with side branches
  const flakeSprite = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64
    const x = c.getContext('2d'); x.translate(32, 32)
    x.strokeStyle = 'rgba(255,255,255,0.95)'; x.lineWidth = 1.5; x.lineCap = 'round'
    for (let a = 0; a < 6; a++) {
      x.save(); x.rotate(a * Math.PI / 3)
      x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -24)
      x.moveTo(0, -15); x.lineTo(4.5, -20); x.moveTo(0, -15); x.lineTo(-4.5, -20)
      x.moveTo(0, -8); x.lineTo(3, -12); x.moveTo(0, -8); x.lineTo(-3, -12)
      x.stroke(); x.restore()
    }
    return c
  })()
  const flakes = []
  const seedFlakes = () => {
    flakes.length = 0
    const W = flakeCv.width, H = flakeCv.height
    const n = Math.max(60, Math.round(W / 12))
    for (let i = 0; i < n; i++) flakes.push({
      x: Math.random() * W, y: Math.random() * H,
      r: 2.5 + Math.random() * 4, vy: 0.4 + Math.random() * 0.9,
      ph: Math.random() * 6.28, rot: Math.random() * 6.28, rv: (Math.random() - 0.5) * 0.02,
    })
  }
  const drawFlakes = (now, dt, sm) => {
    const w = flakeCv.width, h = flakeCv.height
    fctx.clearRect(0, 0, w, h)
    if (sm < 0.02) return
    fctx.globalAlpha = sm
    for (const f of flakes) {
      f.y += f.vy * dt * 60
      f.x += Math.sin(now / 1300 + f.ph) * 0.35 * dt * 60
      f.rot += f.rv * dt * 60
      if (f.y > h + 10) { f.y = -10; f.x = Math.random() * w }
      if (f.x < -10) f.x = w + 10; else if (f.x > w + 10) f.x = -10
      fctx.save()
      fctx.translate(f.x, f.y); fctx.rotate(f.rot)
      const sz = f.r * 2.4
      fctx.drawImage(flakeSprite, -sz / 2, -sz / 2, sz, sz)
      fctx.restore()
    }
    fctx.globalAlpha = 1
  }
  sizeFlakes(); seedFlakes()

  const clearDye = () => {
    for (const d of dye) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, d.fb)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
  }

  // ================= main loop =================
  let last = performance.now()
  let raf = 0
  window.__liquidFrames = 0

  const frame = (now) => {
    window.__liquidFrames++
    try {
    const dt = Math.min((now - last) / 1000, 1 / 30)
    snowMix += (snowTarget - snowMix) * Math.min(1, dt * 2.2)
    fadeBoost = Math.max(0, fadeBoost - dt * 0.8)
    last = now

    // pour emitters: oxblood dye + downward velocity, denser near hero
    for (const e of emitters) {
      e.acc += e.rate * (1 - snowMix * 0.85) * dt * 60 // blood recedes in snow mode
      while (e.acc >= 1) {
        e.acc -= 1
        // random falling: rivulets wander, wall streams stay pinned to edges
        // linear fall: rivulets stay in their lanes
        const sm = snowMix
        const jx = e.edge ? e.x + (Math.random() - 0.5) * 0.005 : Math.random() * 0.94 + 0.03
        const bead = Math.random() < 0.14
        splatVel(jx, 1.04, 0, (e.fall * (1 - sm) + (-170 - Math.random() * 120) * sm) * (bead ? 1.3 : 1), (e.edge ? 0.0032 : (bead ? 0.0045 : 0.003)) * (1 - sm * 0.5))
        splatDye(jx, 1.04, ((e.edge ? 0.8 : 1.0) + Math.random() * 0.6) * (bead ? 1.7 : 1) * (1 - sm * 0.5), (e.edge ? 0.006 : 0.0045) * (0.6 + Math.random() * 0.9) * (bead ? 1.5 : 1) * (1 - sm * 0.4))
      }
    }

    // snow crystals: flutter down slowly, white dye
    for (const e of snowEmitters) {
      e.acc += e.rate * snowMix * 0.05 * dt * 60 // almost no sim snow — flakes carry the snowfall // sparse dust that settles on surfaces — flakes do the falling
      while (e.acc >= 1) {
        e.acc -= 1
        const jx = Math.min(0.98, Math.max(0.02, e.x + Math.sin(now / 900 + e.ph) * 0.012 + (Math.random() - 0.5) * 0.02))
        splatVel(jx, 1.04, (Math.random() - 0.5) * 40, e.fall, 0.0012)
        splatSnow(jx, 1.04, 0.55 + Math.random() * 0.5, 0.0018 + Math.random() * 0.002)
      }
    }

    // (canvas is document-space now — no scroll drag needed)

    // splash: droplets bounce where the rivulets land at the bottom
    if (Math.random() < dt * 9 * (1 - snowMix)) { // blood-only splash
      const sx = 0.04 + Math.random() * 0.92
      const up = 200 + Math.random() * 340
      const side = (Math.random() - 0.5) * 260
      splatVel(sx, 0.03, side, up, 0.0018)
      splatDye(sx, 0.03, 0.5 + Math.random() * 0.4, 0.0028)
    }

    // pointer: drag stirs hard + adds dye; hover leaves a soft wake
    if (pointer.has) {
      const dx = pointer.x - pointer.px
      const dy = pointer.y - pointer.py
      pointer.px = pointer.x; pointer.py = pointer.y
      if (pointer.down) {
        const k = 1400
        splatVel(pointer.x, pointer.y, dx * k, dy * k, 0.0032)
        splatDye(pointer.x, pointer.y, 0.55 + Math.random() * 0.4, 0.004)
      } else if (Math.abs(dx) + Math.abs(dy) > 0.0004) {
        splatVel(pointer.x, pointer.y, dx * 420, dy * 420, 0.0022)
        splatDye(pointer.x, pointer.y, 0.16, 0.0035) // cursor smears the liquid
      }
      // constant presence: the liquid is always aware of the cursor
      splatVel(pointer.x, pointer.y, (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 40 - 20, 0.0035)
      splatDye(pointer.x, pointer.y, 0.05, 0.004)
    }

    window.__t = now / 1000
    drawFlakes(now, dt, snowMix)
    step(dt * 1.5) // slightly slowed time = heavier, more viscous feel
    render(now)
    } catch (err) {
      window.__liquidErr = String(err && err.stack || err)
      return
    }
    raf = requestAnimationFrame(frame)
  }

  let rT
  const onResize = () => {
    clearTimeout(rT)
    rT = setTimeout(() => {
      for (const arr of [vel, dye, pres])
        for (const f of arr) { gl.deleteFramebuffer(f.fb); gl.deleteTexture(f.tex) }
      for (const k in aux) { gl.deleteFramebuffer(aux[k].fb); gl.deleteTexture(aux[k].tex) }
      aux = build()
      buildEmitters()
      updateMask()
      sizeFlakes(); seedFlakes()
    }, 250)
  }
  addEventListener('resize', onResize)
  addEventListener('load', () => setTimeout(onResize, 300))
  // blood <-> snow theme toggle
  document.documentElement.classList.toggle('snow-mode', snowTarget === 1)
  const themeBtn = document.getElementById('theme-toggle')
  if (themeBtn) {
    const applyTheme = t => {
      document.documentElement.classList.toggle('snow-mode', t === 1)
      themeBtn.classList.toggle('is-snow', t === 1)
    }
    applyTheme(snowTarget)
    themeBtn.addEventListener('click', () => {
      snowTarget = snowTarget ? 0 : 1
      localStorage.setItem('rt-snow', String(snowTarget))
      applyTheme(snowTarget)
      clearDye() // wipe accumulated liquid/snow so old theme cannot linger
      fadeBoost = 1 // wash old theme out while new one falls in
    })
  }


  // debug hook: readPixels the dye/velocity fields from devtools
  window.__liquid = {
    get dyeFb() { return dye[di].fb },
    get dyeW() { return dye[di].w },
    get dyeH() { return dye[di].h },
    get velFb() { return vel[vi].fb },
    get velW() { return vel[vi].w },
    get velH() { return vel[vi].h },
  }

  raf = requestAnimationFrame(frame)
})()
