import { useCallback, useEffect, useRef } from 'react'

export function usePixelDialog(onDismiss: () => void) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const dismiss = useRef(onDismiss)

  useEffect(() => { dismiss.current = onDismiss }, [onDismiss])

  useEffect(() => {
    const node = dialogRef.current
    const opener = document.activeElement
    if (node && !node.open) node.showModal()
    return () => {
      if (node?.open) node.close()
      if (opener instanceof HTMLElement && opener.isConnected &&
        (document.activeElement === document.body || node?.contains(document.activeElement))) {
        opener.focus({ preventScroll: true })
      }
    }
  }, [])

  const close = useCallback(() => {
    const node = dialogRef.current
    if (!node?.open) return
    node.close()
    const exits = node.getAnimations().filter((animation) => animation.playState === 'running' || animation.pending)
    if (!exits.length) {
      dismiss.current()
      return
    }
    void Promise.allSettled(exits.map((animation) => animation.finished)).then(() => {
      if (dialogRef.current === node && !node.open) dismiss.current()
    })
  }, [])

  return { dialogRef, close }
}
