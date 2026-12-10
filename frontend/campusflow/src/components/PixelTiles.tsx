import { useEffect, useRef } from 'react'
import styles from './pixel-tiles.module.css'
import { watchPixelViewport } from './pixel-viewport'

const delays = Array.from({ length: 35 }, (_, index) => (index * 73 + 17) % 31)
const lastTile = delays.indexOf(Math.max(...delays))
const tileStyles = delays.map((delay) => ({ animationDelay: `${delay * 9}ms` }))
const scrollTileStyles = delays.map((delay) => ({ animationDelay: `${delay * 4}ms` }))

const marks = {
  empty: [
    '00000', '01110', '11011', '10001', '10101', '11111', '00000',
  ],
  workspace: [
    '00100', '00100', '01110', '11111', '01110', '00100', '00100',
  ],
  loading: [
    '00000', '01010', '00000', '10101', '00000', '01010', '00000',
  ],
  notice: [
    '00000', '00100', '01110', '11111', '01110', '00100', '00000',
  ],
  results: [
    '00000', '10000', '11000', '11100', '11110', '11111', '00000',
  ],
} as const

export function PixelTiles({ mode }: { mode: 'drum' | 'route' | 'scroll' | keyof typeof marks }) {
  const ref = useRef<HTMLDivElement>(null)
  const mask = mode === 'drum' || mode === 'route' || mode === 'scroll' ? undefined : marks[mode].join('')

  useEffect(() => {
    const surface = ref.current?.parentElement
    if (mode === 'scroll' && surface) return watchPixelViewport(surface)
  }, [mode])

  return <div className={styles.tiles} ref={ref} data-pixel-tiles={mode} aria-hidden="true" onAnimationEnd={(event) => {
    const layer = event.currentTarget
    if (event.target !== layer.children[lastTile]) return
    if (mode === 'route') layer.hidden = true
    if (mode === 'scroll' && layer.parentElement) delete layer.parentElement.dataset.pixelScrollEdge
  }}>
    {(mode === 'scroll' ? scrollTileStyles : tileStyles).map((style, index) =>
      <span key={index} data-lit={mask?.[index] === '1' ? '' : undefined} style={style} />)}
  </div>
}
