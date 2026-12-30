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

  // ---- now-playing art pulses on every track change ----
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
    })
    npIO.observe(npText, { subtree: true, childList: true, characterData: true })
  }
}
