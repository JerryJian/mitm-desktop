import { ref, watch } from 'vue'

export function storedBoolean(key: string, fallback = false) {
  let saved = fallback
  try {
    const value = localStorage.getItem(key)
    if (value === 'true' || value === 'false') saved = value === 'true'
  } catch { /* optional preference */ }
  const state = ref(saved)
  watch(state, value => {
    try { localStorage.setItem(key, String(value)) } catch { /* optional preference */ }
  })
  return state
}

export function storedNumber(key: string, fallback: number, min: number, max: number) {
  let saved = fallback
  try {
    const value = Number(localStorage.getItem(key))
    if (Number.isFinite(value) && value >= min && value <= max) saved = value
  } catch { /* optional layout preference */ }
  const state = ref(saved)
  watch(state, value => {
    try { localStorage.setItem(key, String(value)) } catch { /* optional preference */ }
  })
  return state
}

export function drag(event: PointerEvent, update: (x: number) => void) {
  if (event.button !== 0) return
  event.preventDefault()
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)
  const move = (next: PointerEvent) => update(next.clientX)
  const cleanup = () => {
    target.removeEventListener('pointermove', move)
    target.removeEventListener('pointerup', cleanup)
    target.removeEventListener('pointercancel', cleanup)
    target.removeEventListener('lostpointercapture', cleanup)
  }
  target.addEventListener('pointermove', move)
  target.addEventListener('pointerup', cleanup)
  target.addEventListener('pointercancel', cleanup)
  target.addEventListener('lostpointercapture', cleanup)
}
