import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

/**
 * Imprimir un documento propio (Guardar como PDF): el documento solo se monta mientras se imprime
 * (botón o Ctrl+P) y el título de la página es el nombre del archivo.
 */
export function usePrintDocument(fileName: (d: Date) => string) {
  const [printAt, setPrintAt] = useState<Date | null>(null)
  const savedTitle = useRef<string | null>(null)
  const name = useRef(fileName)
  name.current = fileName
  const start = useRef(() => {
    const now = new Date()
    if (savedTitle.current === null) savedTitle.current = document.title
    document.title = name.current(now)
    flushSync(() => setPrintAt(now))
  })
  useEffect(() => {
    const before = start.current
    const after = () => {
      if (savedTitle.current !== null) { document.title = savedTitle.current; savedTitle.current = null }
      setPrintAt(null)
    }
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); after() }
  }, [])
  return { printAt, print: () => { start.current(); window.print() } }
}
