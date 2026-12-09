import { useCallback, useEffect, useRef, useState } from 'react'
import { Play, Square } from 'lucide-react'
import styles from './vektor.module.css'

const previewUrl = new URL('./cinema-preview.mp4', import.meta.url).href

type PreviewState = 'poster' | 'loading' | 'playing' | 'error'

export function CinemaPreview() {
  const [state, setState] = useState<PreviewState>('poster')
  const video = useRef<HTMLVideoElement>(null)
  const playback = useRef<symbol | null>(null)
  const active = state === 'loading' || state === 'playing'

  const showPoster = useCallback((nextState: 'poster' | 'error') => {
    playback.current = null
    video.current?.pause()
    setState(nextState)
  }, [])

  useEffect(() => {
    const player = video.current!
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting && playback.current) showPoster('poster')
    })
    observer.observe(player)

    function onVisibilityChange() {
      if (document.hidden && playback.current) showPoster('poster')
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      observer.disconnect()
      playback.current = null
      player.pause()
      if (player.hasAttribute('src')) {
        player.removeAttribute('src')
        player.load()
      }
    }
  }, [showPoster])

  function toggle() {
    if (playback.current) {
      showPoster('poster')
      return
    }

    const player = video.current!
    const attempt = Symbol()
    playback.current = attempt
    setState('loading')

    if (!player.hasAttribute('src') || player.error) {
      player.src = previewUrl
    } else {
      player.currentTime = 0
    }

    void player.play().then(() => {
      if (playback.current === attempt) setState('playing')
    }).catch(() => {
      if (playback.current === attempt) showPoster('error')
    })
  }

  return <>
    <video
      ref={video}
      className={styles.previewVideo}
      data-playing={state === 'playing'}
      preload="none"
      muted
      playsInline
      aria-hidden="true"
      onPause={(event) => {
        if (playback.current && event.currentTarget.paused) showPoster('poster')
      }}
      onEnded={(event) => {
        if (playback.current && event.currentTarget.ended) showPoster('poster')
      }}
      onError={() => { if (playback.current) showPoster('error') }}
    />
    <span className={styles.previewStatus} role="status">
      {state === 'loading' ? 'Загрузка видео…' : state === 'error' ? 'Видео недоступно' : ''}
    </span>
    <button
      type="button"
      className={styles.previewToggle}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={toggle}
    >
      {active ? <Square size={13} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
      {active ? 'Остановить видео' : 'Оживить постер'}
    </button>
  </>
}
