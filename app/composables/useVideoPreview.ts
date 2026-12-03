export function useVideoPreview(source: () => string | null, playing: () => boolean, unavailable: () => void) {
  const player = ref<HTMLVideoElement | null>(null)
  const framed = ref('')

  watch([player, source, playing], ([video, src, play], _, onCleanup) => {
    if (!video || !src || !play) return
    const element = video
    let current = true
    let frameId: number | undefined
    let rafId: number | undefined

    function reveal() {
      if (current) framed.value = src ?? ''
    }
    function onPlaying() {
      if (typeof element.requestVideoFrameCallback === 'function') frameId = element.requestVideoFrameCallback(reveal)
      else rafId = requestAnimationFrame(reveal)
    }
    function onError() {
      if (current) unavailable()
    }

    onCleanup(() => {
      current = false
      framed.value = ''
      element.removeEventListener('playing', onPlaying)
      element.removeEventListener('error', onError)
      if (frameId !== undefined) element.cancelVideoFrameCallback(frameId)
      if (rafId !== undefined) cancelAnimationFrame(rafId)
      element.pause()
      element.removeAttribute('src')
      element.load()
    })
    element.addEventListener('playing', onPlaying, { once: true })
    element.addEventListener('error', onError, { once: true })
    element.muted = true
    element.src = src
    void element.play().catch(onError)
  }, { flush: 'post' })

  return { player, framed }
}
