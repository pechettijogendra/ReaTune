declare module '*anime5.esm.min.js' {
  export function animate(targets: unknown, params?: Record<string, unknown>): unknown
  export function stagger(value: unknown, params?: Record<string, unknown>): unknown
  export function scrambleText(params?: Record<string, unknown>): unknown
  export function splitText(targets: unknown): { words: unknown[]; chars: unknown[] }
  export function random(params?: Record<string, unknown>): number
  export function createTimeline(params?: Record<string, unknown>): unknown
  export function createScope(params?: Record<string, unknown>): { add: (fn: (ctx: { matches: Record<string, boolean> }) => void) => void }
}
