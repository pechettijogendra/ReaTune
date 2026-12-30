// ReaTune app — Anime.js v5 interface animations
import { animate, stagger, scrambleText } from '../../anime5.esm.min.js'

let inited = false

export function initFx() {
  if (inited) return
  inited = true
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return

  // ---- entrance: chrome slides in ----
  const chrome = document.querySelectorAll('.sidebar, .topbar, .nowbar')
  if (chrome.length) {
    animate(chrome, { opacity: 0, y: 16, duration: 0 })
    animate(chrome, {
      opacity: [0, 1],
      y: [16, 0],
      duration: 700,
      delay: stagger(90),
      ease: 'out(3)',
    })
  }

  // ---- brand name scramble-decode ----
  const brand = document.querySelector('.brand-name')
  if (brand) {
    animate(brand, {
      innerHTML: scrambleText({ cursor: '░▒▓█' }),
      duration: 1200,
      ease: 'inOutSine',
      delay: 250,
    })
  }

  // ---- track rows stagger in whenever the list changes ----
  const list = document.querySelector('.track-list')
  if (list) {
    const rowIO = new MutationObserver(muts => {
      for (const m of muts) {
        m.addedNodes.forEach(n => {
          if (n instanceof HTMLElement && n.classList.contains('track-row')) {
            animate(n, {
              opacity: [0, 1],
              x: [-14, 0],
              duration: 450,
              ease: 'out(3)',
            })
          }
        })
      }
    })
    rowIO.observe(list, { childList: true })
    // stagger the initial batch
    animate(list.querySelectorAll('.track-row'), {
      opacity: [0, 1],
      x: [-14, 0],
      duration: 450,
      delay: stagger(28),
      ease: 'out(3)',
    })
  }

  // ---- now-playing transitions on every track change ----
  const npText = document.querySelector('.np-text')
  if (npText) {
    const npIO = new MutationObserver(() => {
      const art = document.querySelector('.np-art')
      if (art) {
        animate(art, {
          scale: [1, 1.12, 1],
          rotate: [0, 3, 0],
          duration: 550,
          ease: 'out(3)',
        })
      }
      // title/artist slide-swap
      animate(npText.querySelectorAll('.np-title, .np-sub'), {
        opacity: [0, 1],
        y: [10, 0],
        duration: 420,
        delay: stagger(40),
        ease: 'out(3)',
      })
    })
    npIO.observe(npText, { subtree: true, childList: true, characterData: true })
  }

  // ---- play/pause button pulse on toggle ----
  const playBtn = document.querySelector('.tbtn-play')
  if (playBtn) {
    const pbIO = new MutationObserver(() => {
      animate(playBtn, {
        scale: [1, 0.8, 1.1, 1],
        rotate: [0, -7, 5, 0],
        duration: 420,
        ease: 'out(3)',
      })
    })
    pbIO.observe(playBtn, { childList: true, characterData: true, subtree: true })
  }

  // ---- settings option buttons pop on select ----
  document.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest?.('.settings-btn')
    if (btn) {
      animate(btn, {
        scale: [1, 0.88, 1],
        duration: 320,
        ease: 'out(3)',
      })
    }
  })

  // ---- empty-state fade when it appears ----
  const main = document.querySelector('.main')
  if (main) {
    const emptyIO = new MutationObserver(muts => {
      for (const m of muts) {
        m.addedNodes.forEach(n => {
          if (n instanceof HTMLElement && n.classList.contains('empty')) {
            animate(n, {
              opacity: [0, 1],
              y: [12, 0],
              duration: 500,
              ease: 'out(3)',
            })
          }
        })
      }
    })
    emptyIO.observe(main, { childList: true, subtree: true })
  }
}
