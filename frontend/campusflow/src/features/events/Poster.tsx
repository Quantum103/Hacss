import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Cover } from '../../domain/model'
import { PixelTiles } from '../../components/PixelTiles'
import styles from './events.module.css'

export function Poster({
  cover, className = '', priority = false, thumbnail = false, revealOnScroll = false, sizes = '(max-width: 700px) 100vw, 45vw', transitionId, children,
}: {
  cover: Cover
  className?: string
  priority?: boolean
  thumbnail?: boolean
  revealOnScroll?: boolean
  sizes?: string
  transitionId?: string
  children?: ReactNode
}) {
  const [failed, setFailed] = useState<Cover | null>(null)
  const [nearViewport, setNearViewport] = useState(false)
  const poster = useRef<HTMLDivElement>(null)
  const defer = thumbnail && typeof IntersectionObserver === 'function'
  const small = new URL(`../../assets/posters/${cover}-640.webp`, import.meta.url).href
  const large = new URL(`../../assets/posters/${cover}-1280.webp`, import.meta.url).href

  useEffect(() => {
    if (!defer || nearViewport || !poster.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      setNearViewport(true)
    }, { rootMargin: '90px 0px' })
    observer.observe(poster.current)
    return () => observer.disconnect()
  }, [defer, nearViewport])

  return <div
    ref={poster}
    className={`${styles.poster} ${styles[cover]} ${className}`}
    data-pixel-scroll-art={revealOnScroll ? '' : undefined}
    style={transitionId ? { viewTransitionName: `cf-poster-${transitionId.replace(/[^\w-]/g, '')}` } : undefined}
  >
    {failed !== cover && (!defer || nearViewport) && <picture>
      <source media={thumbnail ? '(max-width: 1500px)' : '(max-width: 760px)'} srcSet={small} />
      <img
        alt=""
        src={small}
        srcSet={`${small} 640w, ${large} 1280w`}
        sizes={sizes}
        width={640}
        height={cover === 'cinema' ? 640 : 800}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : undefined}
        decoding={priority ? 'auto' : 'async'}
        onError={() => setFailed(cover)}
      />
    </picture>}
    {revealOnScroll && <PixelTiles mode="scroll" />}
    {children}
  </div>
}
