import { useCallback, useLayoutEffect, useRef } from 'react'

interface DrumMotionOptions {
  count: number
  enabled: boolean
  frame: (position: number, moving: boolean) => void
  initialIndex?: number
}

interface Gesture {
  id: number
  startX: number
  startY: number
  lastX: number
  lastTime: number
  pixelsPerCard: number
  velocity: number
  active: boolean
}

interface DrumCommands {
  step: (delta: number, immediate?: boolean) => void
}

const dragThreshold = 9
const wheelPause = 120
const settlingTime = 66
const settlingDistance = 0.004

function wrap(value: number, count: number) {
  if (count < 2) return 0
  const remainder = value % count
  return remainder < 0 ? remainder + count : remainder
}

export function useDrumMotion({ count, enabled, frame, initialIndex = 0 }: DrumMotionOptions) {
  const stageRef = useRef<HTMLDivElement>(null)
  const currentFrame = useRef(frame)
  const currentPosition = useRef(initialIndex)
  const commands = useRef<DrumCommands | null>(null)

  useLayoutEffect(() => { currentFrame.current = frame }, [frame])

  useLayoutEffect(() => {
    let position = wrap(Math.round(currentPosition.current), count)
    let target = position

    function publish(moving: boolean) {
      currentPosition.current = wrap(position, count)
      currentFrame.current(currentPosition.current, moving)
    }

    publish(false)
    const surface = stageRef.current
    if (!surface || !enabled || count < 2) return
    const stage: HTMLDivElement = surface

    const lifetime = new AbortController()
    const { signal } = lifetime
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let animation = 0
    let previousFrame = 0
    let wheelTimer = 0
    let wheelAnchor = position
    let gesture: Gesture | null = null
    let suppressUntil = 0

    function stopFrame() {
      cancelAnimationFrame(animation)
      animation = 0
      previousFrame = 0
    }

    function settle() {
      stopFrame()
      position = wrap(Math.round(target), count)
      target = position
      publish(false)
    }

    function schedule() {
      if (!animation) animation = requestAnimationFrame(advance)
    }

    function rebase() {
      if (Math.abs(position) < count * 2) return
      const shift = Math.trunc(position / count) * count
      position -= shift
      target -= shift
      wheelAnchor -= shift
    }

    function advance(now: number) {
      animation = 0
      if (gesture?.active) {
        position = reduced.matches ? Math.round(target) : target
        rebase()
        publish(!reduced.matches)
        return
      }

      const gap = target - position
      if (Math.abs(gap) <= settlingDistance) {
        if (wheelTimer) {
          position = target
          previousFrame = 0
          publish(true)
        } else {
          settle()
        }
        return
      }

      const elapsed = previousFrame ? Math.min(now - previousFrame, 50) : 1000 / 60
      previousFrame = now
      position += gap * (1 - Math.exp(-elapsed / settlingTime))
      rebase()
      publish(true)
      schedule()
    }

    function stopWheel() {
      window.clearTimeout(wheelTimer)
      wheelTimer = 0
    }

    function navigate(destination: number, immediate = false) {
      stopWheel()
      target = destination
      if (immediate || reduced.matches) settle()
      else schedule()
    }

    function finishWheel() {
      const distance = target - wheelAnchor
      const nearest = Math.round(target)
      // A single short wheel notch still advances one item.
      const fallbackStep = nearest === wheelAnchor && Math.abs(distance) >= 0.18 ? Math.sign(distance) : 0
      navigate(nearest + fallbackStep)
    }

    function onWheel(event: WheelEvent) {
      if (event.ctrlKey || event.defaultPrevented || gesture?.active) return
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY)
      const canScroll = document.documentElement.scrollHeight > document.documentElement.clientHeight + 1
      if (!horizontal && canScroll) return

      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 140 : 1
      const delta = (horizontal ? event.deltaX : event.deltaY) * unit / 140
      if (!delta) return
      event.preventDefault()
      if (!wheelTimer) wheelAnchor = Math.round(target)
      target = Math.max(position - 4, Math.min(position + 4, target + delta))
      stopWheel()
      wheelTimer = window.setTimeout(finishWheel, wheelPause)
      if (!reduced.matches) schedule()
    }

    function onPointerDown(event: PointerEvent) {
      if (!event.isPrimary || event.button !== 0) return
      suppressUntil = 0
      if (event.target instanceof Element && event.target.closest('[data-drum-control]')) return
      gesture = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastTime: event.timeStamp,
        pixelsPerCard: Math.max(96, Math.min(310, stage.clientWidth * 0.23)),
        velocity: 0,
        active: false,
      }
    }

    function onPointerMove(event: PointerEvent) {
      if (!gesture || event.pointerId !== gesture.id) return
      if (!gesture.active) {
        const horizontal = Math.abs(event.clientX - gesture.startX)
        const vertical = Math.abs(event.clientY - gesture.startY)
        if (vertical > dragThreshold && vertical > horizontal) {
          gesture = null
          return
        }
        if (horizontal < Math.max(dragThreshold, vertical * 1.15)) return

        stopWheel()
        stopFrame()
        stage.setPointerCapture(event.pointerId)
        gesture.active = true
        stage.dataset.dragging = 'true'
        target = position
      }

      const delta = (gesture.lastX - event.clientX) / gesture.pixelsPerCard
      const elapsed = event.timeStamp - gesture.lastTime
      if (elapsed > 0) {
        gesture.velocity = 0.35 * gesture.velocity + 0.65 * delta / Math.max(elapsed, 8)
      }
      gesture.lastX = event.clientX
      gesture.lastTime = event.timeStamp
      target += delta
      schedule()
    }

    function onPointerEnd(event: PointerEvent) {
      if (event.type === 'lostpointercapture' && event.target !== stage) return
      if (!gesture || event.pointerId !== gesture.id) return
      const recentRelease = event.type === 'pointerup' && event.timeStamp - gesture.lastTime < 85
      finishGesture(recentRelease)
    }

    function finishGesture(withMomentum = false) {
      if (!gesture) return
      const finished = gesture
      gesture = null
      if (!finished.active) return
      delete stage.dataset.dragging
      if (stage.hasPointerCapture(finished.id)) stage.releasePointerCapture(finished.id)
      suppressUntil = performance.now() + 400
      const momentum = withMomentum && !reduced.matches ? finished.velocity * 125 : 0
      position = reduced.matches ? Math.round(target) : target
      navigate(Math.round(target + Math.max(-1.25, Math.min(1.25, momentum))))
    }

    function onClick(event: MouseEvent) {
      if (event.detail === 0 || performance.now() >= suppressUntil) return
      event.preventDefault()
      event.stopPropagation()
    }

    commands.current = { step: (delta, immediate) => navigate(Math.round(immediate ? position : target) + delta, immediate) }

    stage.addEventListener('wheel', onWheel, { passive: false, signal })
    stage.addEventListener('pointerdown', onPointerDown, { signal })
    window.addEventListener('pointermove', onPointerMove, { signal })
    window.addEventListener('pointerup', onPointerEnd, { signal })
    window.addEventListener('pointercancel', onPointerEnd, { signal })
    window.addEventListener('blur', () => finishGesture(), { signal })
    stage.addEventListener('lostpointercapture', onPointerEnd, { signal })
    stage.addEventListener('click', onClick, { capture: true, signal })
    reduced.addEventListener('change', () => {
      if (!reduced.matches) return
      if (gesture?.active) {
        stopFrame()
        position = Math.round(target)
        publish(false)
      } else {
        navigate(Math.round(target), true)
      }
    }, { signal })

    return () => {
      commands.current = null
      lifetime.abort()
      stopWheel()
      stopFrame()
      delete stage.dataset.dragging
      if (gesture && stage.hasPointerCapture(gesture.id)) stage.releasePointerCapture(gesture.id)
    }
  }, [count, enabled])

  const step = useCallback((delta: number, immediate?: boolean) => commands.current?.step(delta, immediate), [])
  return { stageRef, step }
}
