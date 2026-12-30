// ReaTune landing — Anime.js v5 effects
import {
  animate, createScope, stagger, random, scrambleText, splitText,
} from './anime5.esm.min.js'

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
if (!reduced) {

  // ---------- scramble-decode headings ----------
  const scrambleIn = el => {
    if (!el) return
    el.dataset.text = el.textContent
    animate(el, {
      innerHTML: scrambleText({ cursor: '░▒▓█' }),
      duration: 1400,
      ease: 'inOutSine',
    })
  }

  // hero title scrambles line-by-line on load (keeps the <br> intact)
  document.querySelectorAll('.ht-line').forEach(scrambleIn)

  // section titles scramble when scrolled into view
  const titleIO = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (en.isIntersecting) {
        scrambleIn(en.target)
        titleIO.unobserve(en.target)
      }
    })
  }, { threshold: 0.4 })
  document.querySelectorAll('.section-title').forEach(el => {
    el.dataset.text = el.textContent
    titleIO.observe(el)
  })

  // ---------- split-text word reveal on paragraphs ----------
  const revealWords = el => {
    if (!el || el.dataset.split) return
    el.dataset.split = '1'
    const { words } = splitText(el)
    animate(words, {
      y: ['100%', '0%'],
      opacity: [0, 1],
      delay: stagger(50),
      duration: 700,
      ease: 'out(3)',
    })
  }

  const wordIO = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (en.isIntersecting) {
        revealWords(en.target)
        wordIO.unobserve(en.target)
      }
    })
  }, { threshold: 0.35 })
  document.querySelectorAll(
    '.hero-sub, .about-text, .download-sub, .feature-card p, .step-card p'
  ).forEach(el => wordIO.observe(el))

  // ---------- looping random drift ----------
  // floating dots wander organically — random targets, random delays
  animate('.float-dot', {
    x: () => random(-16, 16),
    y: () => random(-22, 22),
    rotate: () => random(-10, 10),
    duration: () => random(4000, 8000),
    delay: stagger(5, { from: 'random' }),
    ease: 'inOutSine',
    loop: true,
    alternate: true,
  })

  // dot-grid keeps breathing after the initial pulse wave
  const dots = document.querySelectorAll('#dot-grid .dot')
  if (dots.length) {
    animate(dots, {
      scale: [0.82, 1.12],
      opacity: [0.35, 0.8],
      duration: 2600,
      delay: stagger(120, { grid: [13, 13], from: 'center' }),
      ease: 'inOutSine',
      loop: true,
      alternate: true,
    })
  }

  // ---------- orientation-aware scope ----------
  // portrait: hero visuals drift vertically; landscape: horizontally
  createScope({
    mediaQueries: {
      portrait: '(orientation: portrait)',
    },
  }).add(({ matches }) => {
    const isPortrait = matches.portrait
    animate('.hero-abstract, .hero-planet', {
      y: isPortrait ? [-8, 8, -8] : 0,
      x: isPortrait ? 0 : [-10, 10, -10],
      duration: 6000,
      ease: 'inOutSine',
      loop: true,
    })
  })
}
