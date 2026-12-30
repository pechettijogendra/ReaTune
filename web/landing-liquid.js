/* ReaTune — glossy crimson liquid pour.
   Canvas 2D metaballs: viscous droplets fall, stretch, merge visually,
   carry specular highlights. Reacts to pointer; swells near hero text
   and feature cards (proximity = attraction + local thickening). */
(() => {
  const cv = document.getElementById('liquid-canvas')
  if (!cv) return
  const ctx = cv.getContext('2d')
  if (!ctx) return

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

  // interaction targets: hero headline + feature cards
  const targets = () => [
    ...document.querySelectorAll('.hero-title, .hero-sub, .btn-primary, .feature-card'),
  ]

  let W = 0, H = 0, dpr = 1
  const resize = () => {
    dpr = Math.min(devicePixelRatio || 1, 2)
    W = innerWidth; H = innerHeight
    cv.width = W * dpr; cv.height = H * dpr
    cv.style.width = W + 'px'; cv.style.height = H + 'px'
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  resize()
  addEventListener('resize', resize)

  // ---------- droplet field ----------
  // Each drop: x, y, vx, vy, r, stretch, seed (for wobble), life
  const drops = []
  const MAX = 90
  const pointer = { x: -9999, y: -9999, px: -9999, py: -9999, active: false }

  const spawn = (x, y, big) => {
    if (drops.length >= MAX) drops.shift()
    drops.push({
      x, y,
      vx: (Math.random() - 0.5) * 0.4,
      vy: big ? 0.6 + Math.random() * 0.8 : 0.3 + Math.random() * 0.6,
      r: big ? 10 + Math.random() * 18 : 4 + Math.random() * 9,
      stretch: 1,
      seed: Math.random() * 1000,
      wob: Math.random() * Math.PI * 2,
      life: 1,
    })
  }

  // stream emitters across the top — denser near hero text
  const emitters = []
  const buildEmitters = () => {
    emitters.length = 0
    const hero = document.querySelector('.hero')
    const hr = hero ? hero.getBoundingClientRect() : null
    const n = Math.max(6, Math.floor(W / 160))
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * W + (Math.random() - 0.5) * 60
      // bias emission toward the text side (left-center)
      const bias = hr ? Math.exp(-Math.pow((x - (hr.left + hr.width * 0.35)) / (W * 0.45), 2)) : 0
      emitters.push({ x, rate: 0.4 + Math.random() * 0.9 + bias * 1.6, acc: Math.random() })
    }
  }
  buildEmitters()
  let lastResizeW = W

  addEventListener('pointermove', e => {
    pointer.px = pointer.x; pointer.py = pointer.y
    pointer.x = e.clientX; pointer.y = e.clientY
    pointer.active = true
  })
  addEventListener('pointerleave', () => { pointer.active = false; pointer.x = -9999 })

  // ---------- glossy droplet rendering ----------
  const drawDrop = (d, t) => {
    const wob = Math.sin(t * 0.004 + d.seed) * 0.12
    const stretch = 1 + Math.min(d.vy * 0.12, 0.55) + wob
    const rx = d.r * (2 - stretch * 0.6) // wider when stretched vertically? keep blob-ish
    const ry = d.r * stretch

    ctx.save()
    ctx.translate(d.x, d.y)
    ctx.scale(1 / Math.sqrt(stretch), Math.sqrt(stretch))

    // outer glow
    const g = ctx.createRadialGradient(0, 0, d.r * 0.2, 0, 0, d.r * 2.1)
    g.addColorStop(0, 'rgba(224,17,47,0.28)')
    g.addColorStop(0.55, 'rgba(160,8,26,0.12)')
    g.addColorStop(1, 'rgba(224,17,47,0)')
    ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(0, 0, d.r * 2.1, 0, Math.PI * 2); ctx.fill()

    // body — deep crimson with vertical gradient (thick bottom, glossy top)
    const body = ctx.createRadialGradient(-d.r * 0.35, -d.r * 0.4, d.r * 0.1, 0, 0, d.r)
    body.addColorStop(0, '#ff5c7a')
    body.addColorStop(0.35, '#e0112f')
    body.addColorStop(0.8, '#7a0616')
    body.addColorStop(1, '#3d0810')
    ctx.fillStyle = body
    ctx.beginPath(); ctx.arc(0, 0, d.r, 0, Math.PI * 2); ctx.fill()

    // rim light bottom
    ctx.strokeStyle = 'rgba(255,120,140,0.35)'
    ctx.lineWidth = Math.max(1, d.r * 0.06)
    ctx.beginPath(); ctx.arc(0, 0, d.r * 0.92, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke()

    // specular highlight — offset upper-left, the "wet" tell
    const hx = -d.r * 0.38, hy = -d.r * 0.45
    const hl = ctx.createRadialGradient(hx, hy, 0, hx, hy, d.r * 0.55)
    hl.addColorStop(0, 'rgba(255,255,255,0.75)')
    hl.addColorStop(0.4, 'rgba(255,220,228,0.28)')
    hl.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = hl
    ctx.beginPath(); ctx.arc(hx, hy, d.r * 0.55, 0, Math.PI * 2); ctx.fill()

    // secondary tiny glint
    ctx.fillStyle = 'rgba(255,255,255,0.5)'
    ctx.beginPath(); ctx.arc(d.r * 0.3, -d.r * 0.62, d.r * 0.09, 0, Math.PI * 2); ctx.fill()

    ctx.restore()
  }

  // ---------- interaction ----------
  // proximity to pointer or targets pushes drops; targets add gentle attraction
  const interact = (d, t) => {
    // pointer: repel + drag
    if (pointer.active) {
      const dx = d.x - pointer.x, dy = d.y - pointer.y
      const dist = Math.hypot(dx, dy)
      const R = 140
      if (dist < R && dist > 0.01) {
        const f = (1 - dist / R) * 2.4
        d.vx += (dx / dist) * f * 0.12
        d.vy += (dy / dist) * f * 0.10 - 0.05 // slight lift = surface tension feel
        d.r += (1 - dist / R) * 0.06
      }
    }
    // targets (text/cards): drops swell & slow near them = liquid "clinging"
    const els = targets()
    for (const el of els) {
      const r = el.getBoundingClientRect()
      if (r.bottom < -50 || r.top > H + 50) continue
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2
      const dx = d.x - cx, dy = d.y - cy
      const dist = Math.hypot(dx, dy)
      const R = Math.max(r.width, r.height) * 0.9
      if (dist < R && dist > 0.01) {
        const f = 1 - dist / R
        // gentle pull toward element + thickening
        d.vx -= (dx / dist) * f * 0.05
        d.vy -= (dy / dist) * f * 0.04 - f * 0.03
        d.r += f * 0.05
        d.stretchBoost = (d.stretchBoost || 0) + f * 0.002
      }
    }
  }

  // ---------- main loop ----------
  let t = 0
  const step = () => {
    t += 16.7
    ctx.clearRect(0, 0, W, H)

    // emit
    for (const e of emitters) {
      e.acc += e.rate
      if (e.acc >= 1) {
        e.acc -= 1
        spawn(e.x + (Math.random() - 0.5) * 24, -12, Math.random() < 0.18)
      }
    }

    // occasional hero-text drip (heavier, glossy)
    if (!reduced && Math.random() < 0.02) {
      const hero = document.querySelector('.hero-title')
      if (hero) {
        const r = hero.getBoundingClientRect()
        spawn(r.left + Math.random() * r.width, r.bottom + 6, true)
      }
    }

    // physics + draw back-to-front by radius (big behind)
    for (const d of drops) {
      d.wob += 0.08
      interact(d)
      // viscous fall: terminal velocity by size
      const term = 0.9 + d.r * 0.045
      d.vy = Math.min(d.vy + 0.012, term)
      d.vx *= 0.985 // drag
      d.x += d.vx + Math.sin(d.wob) * 0.25 // wobble drift
      d.y += d.vy
      d.r = Math.max(2.5, d.r * 0.999) // slow evaporation/merge feel
      d.stretch = 1 + Math.min(d.vy * 0.12, 0.6)
      if (d.y > H + 40 || d.r < 2.5) d.life = 0
    }

    // cull
    for (let i = drops.length - 1; i >= 0; i--) if (drops[i].life <= 0) drops.splice(i, 1)

    // merge illusion: draw small drops first, large last (large overlap reads as coalesced)
    const sorted = [...drops].sort((a, b) => a.r - b.r)
    for (const d of sorted) drawDrop(d, t)

    requestAnimationFrame(step)
  }

  if (reduced) {
    // static glossy drops only
    for (let i = 0; i < 24; i++) spawn(Math.random() * W, Math.random() * H, i % 5 === 0)
    for (const d of drops) { d.vy = 0; drawDrop(d, 0) }
  } else {
    requestAnimationFrame(step)
  }

  // rebuild emitters on resize (debounced-ish)
  let rT
  addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(() => { resize(); buildEmitters() }, 200) })
})()
