import type { ExhibitionFilm } from '~/utils/exhibition-films'

// Each position holds a distinct work. The middle position stays available to
// hit-testing while its image is being shown by the floating preview.
const positions = [
  { name: 'middle', offset: 0, drift: 1 },
  { name: 'west', offset: 11, drift: -1 },
  { name: 'east', offset: 1, drift: 0.8 },
  { name: 'southeast', offset: 3, drift: -0.7 },
  { name: 'west-edge', offset: 7, drift: 0.6 },
  { name: 'northwest', offset: 2, drift: -0.6 },
  { name: 'north', offset: 4, drift: 0.5 },
  { name: 'northeast', offset: 10, drift: -0.5 },
  { name: 'east-edge', offset: 8, drift: 0.7 },
  { name: 'inner-west', offset: 9, drift: -0.8 },
  { name: 'south', offset: 5, drift: 0.5 },
  { name: 'inner-south', offset: 6, drift: -0.6 },
  { name: 'upper-west', offset: 12, drift: 0.5 },
  { name: 'outer-west', offset: 13, drift: -0.6 },
  { name: 'inner-east', offset: 14, drift: 0.7 },
  { name: 'lower-east', offset: 15, drift: -0.5 },
] as const

export function useFilmWall(films: readonly ExhibitionFilm[], selected: Ref<number>, inspect: (film: number) => void, leave: () => void) {
  const stage = ref<HTMLElement | null>(null)
  const plane = ref<HTMLElement | null>(null)
  const focus = ref<HTMLElement | null>(null)
  const count = films.length
  const slots = positions.filter(slot => slot.offset < count)
  const around = (center: number) => slots.map(slot => (center + slot.offset + count) % count)
  const order = ref(around(0))
  const tiles = computed(() => {
    return slots.map((slot, i) => {
      const index = order.value[i]!
      const work = films[index]!
      return { name: slot.name, index, work, show: index !== selected.value }
    })
  })
  const reducedMotion = ref(false)
  const desktop = ref(false)
  const paused = ref(false)
  const visible = ref(true)
  const moving = computed(() => desktop.value && !reducedMotion.value && !paused.value && visible.value)
  let frames: { element: HTMLElement, x: number, y: number, width: number, height: number }[] = []
  let box: DOMRect | undefined
  let originX = 0, originY = 0, halfWidth = 0, halfHeight = 0
  let x = 0, y = 0, targetX = 0, targetY = 0, field = 0
  let elapsed = 0, raf = 0, previous = 0
  let tracking = false, inputAt = 0, candidate = -1, candidateSince = 0, announced = -1
  let pointerX = 0, pointerY = 0
  let cleanup: (() => void) | undefined

  function recenter(index: number) {
    tracking = false
    targetX = targetY = 0
    candidate = announced = -1
    if (order.value[0] === index || !count) return
    const from = order.value.indexOf(index)
    if (from < 0) {
      order.value = around(index)
      return
    }
    // Exchange only the two works involved. The rest of the hang stays put.
    const next = [...order.value]
    next[from] = next[0]!
    next[0] = index
    order.value = next
  }

  function pointerLeave() {
    if (!tracking) return
    recenter(selected.value)
    leave()
  }

  function pointerMove(event: PointerEvent) {
    if (!moving.value || event.pointerType !== 'mouse' || !box) return
    const localX = event.clientX - box.left
    const localY = event.clientY - box.top
    pointerX = localX
    pointerY = localY
    const top = Math.min(box.height / 2, halfHeight + 74)
    targetX = Math.max(halfWidth + 16, Math.min(box.width - halfWidth - 16, localX)) - originX
    targetY = Math.max(top, Math.min(box.height - halfHeight - 74, localY)) - originY
    tracking = true
    inputAt = performance.now()
  }

  function paint(now: number) {
    const choosing = tracking && now - inputAt < 650
    let nearest = -1, closest = Infinity
    for (const [i, frame] of frames.entries()) {
      const tile = tiles.value[i]!
      if (!frame.width) continue
      const drift = Math.sin(elapsed * 0.13) * slots[i]!.drift * Math.min(24, frame.width * 0.07)
      const dx = frame.x + drift - (originX + x)
      const dy = frame.y - (originY + y)
      const distance = Math.hypot(frame.x + drift - pointerX, frame.y - pointerY)
      if (choosing && distance < closest) {
        closest = distance
        nearest = tile.index
      }
      // Scale the radial falloff to both frames. A wide still and a portrait
      // need different clearances as the pointer opens space between them.
      const clearanceX = halfWidth + frame.width / 2 + 26
      const clearanceY = halfHeight + frame.height / 2 + 26
      const separation = Math.max(Math.abs(dx) / clearanceX, Math.abs(dy) / clearanceY)
      const push = field * Math.max(0, 1 - separation / 2) ** 2
      const shiftX = drift + push * (separation > 0.001 ? dx / separation : clearanceX)
      const shiftY = push * (separation > 0.001 ? dy / separation : 0)
      frame.element.style.transform = `translate(-50%, -50%) translate3d(${shiftX.toFixed(2)}px, ${shiftY.toFixed(2)}px, 0) rotate(var(--tilt))`
    }
    if (focus.value) focus.value.style.transform = `translate(-50%, -50%) translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`
    if (!choosing || nearest < 0) return
    if (nearest !== candidate) {
      candidate = nearest
      candidateSince = now
    } else if (candidate !== announced && now - candidateSince >= 125) {
      announced = candidate
      inspect(candidate)
    }
  }

  function frame(now: number) {
    const dt = previous ? Math.min(now - previous, 48) : 0
    previous = now
    elapsed += dt / 1000
    const follow = 1 - Math.exp(-dt / 62)
    x += (targetX - x) * follow
    y += (targetY - y) * follow
    field += ((tracking ? 1 : 0) - field) * follow
    paint(now)
    raf = requestAnimationFrame(frame)
  }

  function measure() {
    if (!stage.value || !plane.value || !focus.value) return
    box = stage.value.getBoundingClientRect()
    originX = focus.value.offsetLeft
    originY = focus.value.offsetTop
    halfWidth = focus.value.offsetWidth / 2
    halfHeight = focus.value.offsetHeight / 2
    frames = Array.from(plane.value.children, (child) => {
      const element = child as HTMLElement
      return { element, x: element.offsetLeft, y: element.offsetTop, width: element.offsetWidth, height: element.offsetHeight }
    })
  }

  function syncAnimation() {
    cancelAnimationFrame(raf)
    previous = 0
    pointerLeave()
    recenter(selected.value)
    x = y = field = 0
    measure()
    paint(performance.now())
    if (moving.value && count) raf = requestAnimationFrame(frame)
  }

  onMounted(() => {
    if (!stage.value || !plane.value) return
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const mouse = window.matchMedia('(min-width: 761px) and (hover: hover) and (pointer: fine)')
    let onScreen = true
    const updateVisibility = () => { visible.value = !document.hidden && onScreen }
    const updateMedia = () => { reducedMotion.value = motion.matches; desktop.value = mouse.matches }
    updateMedia()
    updateVisibility()
    const stop = watch([moving, reducedMotion], syncAnimation, { flush: 'post' })
    const resize = new ResizeObserver(measure)
    resize.observe(stage.value)
    const observer = new IntersectionObserver(([entry]) => { onScreen = !!entry?.isIntersecting; updateVisibility() })
    observer.observe(stage.value)
    motion.addEventListener('change', updateMedia)
    mouse.addEventListener('change', updateMedia)
    document.addEventListener('visibilitychange', updateVisibility)
    window.addEventListener('scroll', measure, { passive: true })
    syncAnimation()
    cleanup = () => {
      stop()
      cancelAnimationFrame(raf)
      resize.disconnect()
      observer.disconnect()
      motion.removeEventListener('change', updateMedia)
      mouse.removeEventListener('change', updateMedia)
      document.removeEventListener('visibilitychange', updateVisibility)
      window.removeEventListener('scroll', measure)
    }
  })
  onBeforeUnmount(() => cleanup?.())
  return { stage, plane, focus, tiles, reducedMotion, paused, visible, recenter, pointerMove, pointerLeave }
}
