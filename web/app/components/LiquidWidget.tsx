import { useEffect, useRef } from 'react'
import { engine, BANDS } from '../lib/engine'

/**
 * Official glossy liquid glass blob - darker, more glassy than the original.
 * Features: deeper shadows, specular highlights, frosted glass effect, smoother liquid motion.
 */

const VERT = `#version 300 es
layout(location=0) in vec2 a_pos;
void main(){ gl_Position = vec4(a_pos, 0.0, 1.0); }
`

const FRAG = `#version 300 es
precision highp float;
out vec4 frag;

uniform vec2  u_res;
uniform float u_time;
uniform float u_level;
uniform float u_bands[${BANDS}];
uniform vec3  u_crimson;
uniform vec3  u_glow;
uniform vec3  u_accent;
uniform float u_progress;
uniform float u_beat_strength;  // 0 = subtle, 1 = moderate, 2 = intense
uniform float u_color_mode;     // 0 = album, 1 = liquid red, 2 = custom

const float TAU = 6.2831853;

float noise(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

float smoothNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f*f*(3.0-2.0*f);
  return mix(
    mix(noise(i), noise(i+vec2(1,0)), u.x),
    mix(noise(i+vec2(0,1)), noise(i+vec2(1,1)), u.x),
    u.y
  );
}

float edge(vec2 p, float ang, float r) {
  float e = 0.0;
  float bass = u_bands[0]*0.9 + u_bands[1]*0.8 + u_bands[2]*0.7 + u_bands[3]*0.6;
  float mid  = u_bands[4]*0.7 + u_bands[5]*0.7 + u_bands[6]*0.6 + u_bands[7]*0.6
             + u_bands[8]*0.5 + u_bands[9]*0.5 + u_bands[10]*0.4 + u_bands[11]*0.4;
  float high = 0.0;
  for (int i = 12; i < ${BANDS}; i++) high += u_bands[i];
  high /= 12.0;

  float beatScale = 1.0;
  if (u_beat_strength > 1.5) beatScale = 1.8;
  else if (u_beat_strength > 0.5) beatScale = 1.3;

  e += bass * 0.12 * sin(ang*2.0 + u_time*0.8) * beatScale;
  e += bass * 0.08 * sin(ang*3.0 - u_time*0.6 + 1.3) * beatScale;
  e += mid  * 0.09 * sin(ang*5.0 + u_time*1.5) * beatScale;
  e += mid  * 0.05 * sin(ang*7.0 - u_time*1.0 + 0.6) * beatScale;
  e += high * 0.04 * sin(ang*11.0 + u_time*2.4);
  e += high * 0.02 * sin(ang*17.0 - u_time*2.8);

  // organic noise for liquid feel
  float n = smoothNoise(p * 3.0 + u_time * 0.5);
  e += (n - 0.5) * 0.03 * (1.0 - u_level * 0.5);

  // gentle idle breathing
  e += 0.01 * sin(u_time*1.2) * (1.0 - u_level);

  return 1.0 + e;
}

void main(){
  vec2 uv = (gl_FragCoord.xy - 0.5*u_res) / (0.5*min(u_res.x,u_res.y));
  float ang = atan(uv.y, uv.x);
  float r = length(uv);

  float R = 0.58;
  float prof = edge(uv, ang, r);
  float d = r - R*prof;

  float inside = smoothstep(0.003, -0.003, d);
  if (inside > 0.001) {
    float t = clamp((R*prof - r) / (R*prof), 0.0, 1.0);

    // Darker glass-like body with depth
    vec3 baseCrimson = mix(u_crimson*0.3, u_crimson*0.6, t);
    vec3 baseGlow = u_glow * 0.7;
    vec3 body = mix(baseCrimson, baseGlow, pow(t, 1.8));

    // Color mode blend
    vec3 finalColor = body;
    if (u_color_mode < 0.5) {
      // Album color mode - strong bleed
      float bleed = smoothstep(0.8, 0.1, length(uv - vec2(0.25,-0.25)));
      finalColor = mix(finalColor, u_accent*1.2, bleed * (0.4 + 0.5*u_level));
    } else if (u_color_mode < 1.5) {
      // Liquid red mode - pure crimson gradient
      vec3 liquidRed = mix(vec3(0.3, 0.02, 0.06), vec3(1.0, 0.25, 0.38), pow(t, 1.2));
      finalColor = liquidRed;
    } else {
      // Custom mode - use accent more prominently
      float customBleed = smoothstep(0.9, 0.2, r);
      finalColor = mix(finalColor, u_accent, customBleed * 0.6);
    }

    // Glass specular - sharper, more defined
    vec2 g1 = uv - vec2(-0.28, 0.32);
    float gloss1 = exp(-dot(g1,g1)*28.0) * (0.6 + 0.4*u_level);
    vec2 g2 = uv - vec2(0.20, -0.15);
    float gloss2 = exp(-dot(g2,g2)*35.0) * 0.3;

    // Frosted glass texture
    float frost = smoothNoise(uv * 8.0 + u_time * 0.3) * 0.04;

    // Rim light - subtle, glassy
    float rim = smoothstep(0.12, 0.0, abs(d)) * 0.6;

    // Inner shadow at edges
    float edgeShadow = smoothstep(0.15, 0.0, t) * 0.3;

    vec3 col = finalColor;
    col += vec3(1.0,0.9,0.92) * gloss1 * 0.9;
    col += vec3(1.0,0.85,0.9) * gloss2 * 0.5;
    col += vec3(1.0,1.0,1.0) * frost * 0.3;
    col += u_glow * rim * 0.4;
    col -= u_crimson * edgeShadow * 0.5;

    // Center hot spot on beats
    float hot = pow(max(0.0, 1.0 - r/(R*0.45)), 4.0) * u_level;
    col += u_glow * hot * 0.4;

    // Progress ring subtle indicator
    if (u_progress > 0.0 && u_progress < 1.0) {
      float ringR = R * 1.15;
      float ringDist = abs(r - ringR);
      if (ringDist < 0.015) {
        float ringAngle = atan(uv.y, uv.x) / TAU + 0.5;
        if (ringAngle < u_progress) {
          col += u_glow * 0.3;
        }
      }
    }

    frag = vec4(col, inside);
    return;
  }

  // Exterior aura - softer, more glassy
  float aura = exp(-max(d,0.0)*6.0) * (0.15 + 0.4*u_level);
  vec3 accentColor = u_color_mode < 0.5 ? u_accent : (u_color_mode < 1.5 ? vec3(0.8, 0.1, 0.2) : u_accent);
  vec3 acol = mix(u_crimson, accentColor, 0.4) * aura;
  frag = vec4(acol, aura*0.85);
}
`

export interface WidgetSettings {
  beatStrength: number // 0, 1, or 2
  colorMode: number // 0 = album, 1 = liquid red, 2 = custom
}

export function LiquidWidget({ size = 320, settings }: { size?: number; settings?: WidgetSettings }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const settingsRef = useRef<WidgetSettings>(settings ?? { beatStrength: 1, colorMode: 0 })

  useEffect(() => {
    if (settings) settingsRef.current = settings
  }, [settings])

  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    const gl = cv.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true })
    if (!gl) return

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.error(gl.getShaderInfoLog(s))
        return null
      }
      return s
    }
    const vs = compile(gl.VERTEX_SHADER, VERT)
    const fs = compile(gl.FRAGMENT_SHADER, FRAG)
    if (!vs || !fs) return
    const prog = gl.createProgram()!
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error(gl.getProgramInfoLog(prog))
      return
    }
    gl.useProgram(prog)

    // fullscreen triangle
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'a_pos')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)

    const uRes = gl.getUniformLocation(prog, 'u_res')
    const uTime = gl.getUniformLocation(prog, 'u_time')
    const uLevel = gl.getUniformLocation(prog, 'u_level')
    const uBands = gl.getUniformLocation(prog, 'u_bands')
    const uCrimson = gl.getUniformLocation(prog, 'u_crimson')
    const uGlow = gl.getUniformLocation(prog, 'u_glow')
    const uAccent = gl.getUniformLocation(prog, 'u_accent')
    const uProgress = gl.getUniformLocation(prog, 'u_progress')
    const uBeatStrength = gl.getUniformLocation(prog, 'u_beat_strength')
    const uColorMode = gl.getUniformLocation(prog, 'u_color_mode')

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    cv.width = size * dpr
    cv.height = size * dpr

    const crimson = hexToVec3('#3d0810') // darker crimson
    const glow = hexToVec3('#ff3058') // brighter glow
    let accent = hexToVec3('#e0112f')
    let raf = 0
    const t0 = performance.now()

    const frame = () => {
      engine.sample()
      const dur = engine.track?.buffer?.duration ?? 0
      const pos = dur > 0 ? engine.position() / dur : 0
      accent = hexToVec3(engine.track?.color ?? '#e0112f')

      gl.viewport(0, 0, cv.width, cv.height)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform2f(uRes, cv.width, cv.height)
      gl.uniform1f(uTime, (performance.now() - t0) / 1000)
      gl.uniform1f(uLevel, engine.level)
      gl.uniform1fv(uBands, engine.bands)
      gl.uniform3fv(uCrimson, crimson)
      gl.uniform3fv(uGlow, glow)
      gl.uniform3fv(uAccent, accent)
      gl.uniform1f(uProgress, pos)
      gl.uniform1f(uBeatStrength, settingsRef.current.beatStrength)
      gl.uniform1f(uColorMode, settingsRef.current.colorMode)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [size])

  return <canvas ref={ref} style={{ width: size, height: size }} />
}

function hexToVec3(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
