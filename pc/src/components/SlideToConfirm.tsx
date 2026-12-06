import { useState } from 'react'
import { ChevronsRight } from 'lucide-react'

/**
 * «Deslice para confirmar»: hay que llevar el control hasta el final; si se suelta antes, vuelve al inicio.
 * Es un <input type="range"> (teclado: flechas o RePág), así que también es accesible. Tocar el final del riel no basta.
 */
export function SlideToConfirm({ label = 'Deslice para confirmar', danger, disabled, onConfirm }: {
  label?: string; danger?: boolean; disabled?: boolean; onConfirm: () => void
}) {
  const [value, setValue] = useState(0)
  const release = () => { if (value < 100) setValue(0) }
  const tone = danger ? 'bg-red-600' : 'bg-[var(--org-primary)]'
  return (
    <div className={`relative h-14 select-none overflow-hidden rounded-full bg-black/10 ${disabled ? 'opacity-60' : ''}`}>
      <div className={`absolute inset-y-0 left-0 ${tone} opacity-25`} style={{ width: `calc(3.5rem + (100% - 3.5rem) * ${value / 100})` }} aria-hidden />
      <span className="pointer-events-none absolute inset-0 grid place-items-center pl-10 text-sm font-semibold text-black/60">{label}</span>
      <span className={`pointer-events-none absolute top-1 grid size-12 place-items-center rounded-full ${tone} text-white shadow`}
        style={{ left: `calc(0.25rem + (100% - 3.5rem) * ${value / 100})` }} aria-hidden>
        <ChevronsRight className="size-6" />
      </span>
      <input type="range" min={0} max={100} step={1} value={value} disabled={disabled} aria-label={label}
        className="absolute inset-0 size-full cursor-grab opacity-0 active:cursor-grabbing"
        onChange={(e) => {
          const v = Number(e.target.value)
          // Un toque directo al final del riel no confirma: hay que deslizar (saltos grandes se ignoran).
          if (v - value > 25) return
          setValue(v)
          if (v >= 100) onConfirm()
        }}
        onPointerUp={release} onTouchEnd={release} onBlur={release} />
    </div>
  )
}
