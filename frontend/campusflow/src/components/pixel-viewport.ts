let observer: IntersectionObserver | undefined
let registered = 0
let lastScrollY = 0
const measured = new WeakSet<Element>()

export function watchPixelViewport(surface: HTMLElement) {
  if (typeof IntersectionObserver !== 'function') return

  if (!observer) {
    lastScrollY = window.scrollY
    observer = new IntersectionObserver((entries) => {
      const currentY = window.scrollY
      const direction = Math.sign(currentY - lastScrollY)
      lastScrollY = currentY
      for (const { target, isIntersecting, boundingClientRect, rootBounds } of entries) {
        if (!(target instanceof HTMLElement)) continue
        const hadMeasurement = measured.has(target)
        measured.add(target)

        if (!isIntersecting) {
          delete target.dataset.pixelScrollEdge
        } else if (hadMeasurement && rootBounds) {
          const center = boundingClientRect.top + boundingClientRect.height / 2
          const entersFromTop = direction === 0 ? center < rootBounds.top + rootBounds.height / 2 : direction < 0
          target.dataset.pixelScrollEdge = entersFromTop ? 'top' : 'bottom'
        }
      }
    })
  }

  const active = observer
  active.observe(surface)
  registered += 1
  return () => {
    active.unobserve(surface)
    measured.delete(surface)
    delete surface.dataset.pixelScrollEdge
    registered -= 1
    if (registered === 0) {
      active.disconnect()
      observer = undefined
    }
  }
}
