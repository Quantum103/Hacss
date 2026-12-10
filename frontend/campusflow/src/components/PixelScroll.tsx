import { useEffect, useRef } from 'react'

export function PixelScroll() {
  const fill = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const indicator = fill.current
    if (!indicator) return
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let max = 0
    let lastProgress = -1

    function render() {
      frame = 0
      if (!indicator || motion.matches) return
      const progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0
      if (progress === lastProgress) return
      lastProgress = progress
      indicator.style.transform = `scaleX(${progress})`
    }

    function schedule() {
      if (!frame && !motion.matches) frame = requestAnimationFrame(render)
    }

    function measure() {
      max = document.documentElement.scrollHeight - document.documentElement.clientHeight
      schedule()
    }

    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    observer?.observe(document.body)
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', measure, { passive: true })
    motion.addEventListener('change', measure)
    measure()
    return () => {
      observer?.disconnect()
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', measure)
      motion.removeEventListener('change', measure)
      cancelAnimationFrame(frame)
    }
  }, [])

  return <div className="pixel-scroll" aria-hidden="true"><span ref={fill} /></div>
}
