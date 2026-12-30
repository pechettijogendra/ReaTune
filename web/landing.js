document.addEventListener('DOMContentLoaded', () => {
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
