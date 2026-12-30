document.addEventListener('DOMContentLoaded', () => {
  const hasAnime = typeof anime !== 'undefined'

  // ============ Anime.js entrance + scroll animations ============
  if (hasAnime) {
    // hero entrance: staggered rise of title, sub, buttons, meta
    anime.set('.hero-title, .hero-sub, .hero-meta, .hero .btn', { opacity: 0, translateY: 34 })
    anime({
      targets: '.hero-title',
      opacity: [0, 1], translateY: [34, 0],
      duration: 900, easing: 'easeOutExpo', delay: 100,
    })
    anime({
      targets: '.hero-sub',
      opacity: [0, 1], translateY: [26, 0],
      duration: 800, easing: 'easeOutExpo', delay: 320,
    })
    anime({
      targets: '.hero .btn',
      opacity: [0, 1], translateY: [20, 0], scale: [0.92, 1],
      duration: 700, easing: 'easeOutBack', delay: 480,
    })
    anime({
      targets: '.hero-meta .meta-line',
      opacity: [0, 1], translateY: [14, 0],
      duration: 600, easing: 'easeOutExpo',
      delay: anime.stagger(90, { start: 620 }),
    })
    anime({
      targets: '.hero-abstract, .hero-planet',
      opacity: [0, 1], scale: [0.85, 1],
      duration: 1200, easing: 'easeOutCubic', delay: 250,
    })

    // scroll reveals: cards/steps/tech items fade+rise when entering viewport
    const reveal = (sel, extra = {}) => {
      document.querySelectorAll(sel).forEach(el => {
        el.style.opacity = '0'
        el.style.transform = 'translateY(36px)'
      })
      const io = new IntersectionObserver(entries => {
        entries.forEach(en => {
          if (!en.isIntersecting) return
          io.unobserve(en.target)
          anime({
            targets: en.target,
            opacity: [0, 1], translateY: [36, 0],
            duration: 750, easing: 'easeOutExpo',
            ...extra,
          })
          en.target.style.transform = ''
        })
      }, { threshold: 0.15 })
      document.querySelectorAll(sel).forEach(el => io.observe(el))
    }
    reveal('.section-title', { duration: 700 })
    // stagger siblings that enter together
    document.querySelectorAll('.feature-grid, .step-grid, .tech-strip, .download-buttons').forEach(grid => {
      const kids = [...grid.children]
      const io = new IntersectionObserver(entries => {
        entries.forEach(en => {
          if (!en.isIntersecting) return
          io.unobserve(en.target)
          anime({
            targets: kids,
            opacity: [0, 1], translateY: [30, 0],
            duration: 700, easing: 'easeOutExpo',
            delay: anime.stagger(90),
          })
          kids.forEach(k => { k.style.opacity = ''; k.style.transform = '' })
        })
      }, { threshold: 0.12 })
      io.observe(grid)
    })

    // button micro-interaction: press squash
    document.querySelectorAll('.btn').forEach(btn => {
      btn.addEventListener('pointerdown', () =>
        anime({ targets: btn, scale: [1, 0.94], duration: 120, easing: 'easeOutQuad' }))
      btn.addEventListener('pointerup', () =>
        anime({ targets: btn, scale: [0.94, 1], duration: 300, easing: 'easeOutBack' }))
      btn.addEventListener('pointerleave', () =>
        anime({ targets: btn, scale: 1, duration: 200 }))
    })
  }

  // ============ pulsing dot grid (Anime.js timeline) ============
  const dotGrid = document.getElementById('dot-grid')
  if (dotGrid) {
    const frag = document.createDocumentFragment()
    for (let i = 0; i < 169; i++) {
      const d = document.createElement('div')
      d.className = 'dot'
      frag.appendChild(d)
    }
    dotGrid.appendChild(frag)

    if (hasAnime) {
      const options = {
        grid: [13, 13],
        from: 'center',
      }
      const io = new IntersectionObserver(entries => {
        entries.forEach(en => {
          if (!en.isIntersecting) return
          io.disconnect()
          anime({
            targets: dotGrid.querySelectorAll('.dot'),
            scale: anime.stagger([1.1, 0.75], options),
            ease: 'inOutQuad',
            duration: 900,
            delay: anime.stagger(200, options),
          })
        })
      }, { threshold: 0.3 })
      io.observe(dotGrid)
    }
  }

  // Smooth parallax on abstract shapes
  const hero = document.querySelector('.hero')
  const shapes = document.querySelectorAll('.abstract-shape, .abstract-sheen, .float-dot, .float-ring')
  if (hero && shapes.length) {
    hero.addEventListener('mousemove', (e) => {
      const r = hero.getBoundingClientRect()
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      const dx = (e.clientX - cx) / r.width
      const dy = (e.clientY - cy) / r.height
      shapes.forEach((shape, i) => {
        const f = 0.15 + i * 0.04
        shape.style.transform = `translate(${dx * 20 * f}px, ${dy * 14 * f}px)`
      })
    })
    hero.addEventListener('mouseleave', () => {
      shapes.forEach(shape => shape.style.transform = '')
    })
  }

  // smooth scroll for nav links
  document.querySelectorAll('.nav-links a, .social-link').forEach(a => {
    a.addEventListener('click', (e) => {
      const href = a.getAttribute('href')
      if (href && href.startsWith('#')) {
        e.preventDefault()
        const el = document.querySelector(href)
        if (el) el.scrollIntoView({ behavior: 'smooth' })
      }
    })
  })
})
