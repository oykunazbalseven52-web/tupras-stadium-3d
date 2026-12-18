import { BLOCKS } from '../../data/blocks'
import { blockAvailability } from '../../data/seats'
import { useStore } from '../../store'
import { useDb, useMultiplier, withMultiplier } from '../../db'
import { tl } from './format'

export function BlockList() {
  const mult = useMultiplier()
  const reserved = useDb(s => s.reserved)
  const mineIn = (id: string) => { let n = 0; for (const k of reserved) if (k.startsWith(id + ':')) n++; return n }
  return <details className="card block-list" data-focus-panel tabIndex={-1}>
    <summary>Blok listesi</summary>
    <div className="block-options">{['kapali', 'numarali', 'yeniAcik', 'eskiAcik'].map(stand => {
      const blocks = BLOCKS.filter(b => b.stand === stand)
      return <section key={stand}><h3>{blocks[0]?.standName}</h3>{blocks.map(b => <button key={b.id} className="block-option" onFocus={() => useStore.getState().hoverBlock(b.id)} onMouseEnter={() => useStore.getState().hoverBlock(b.id)} onMouseLeave={() => useStore.getState().hoverBlock(null)} onBlur={() => useStore.getState().hoverBlock(null)} onClick={() => useStore.getState().selectBlock(b.id)}>
        <strong>{b.id} · {b.tier === 'lower' ? 'Alt kat' : 'Üst kat'}</strong>
        <span>{tl(withMultiplier(b.price, mult))}’den başlayan · %{Math.round((blockAvailability(b.id, b.rows, b.seatsPerRow) - mineIn(b.id) / (b.rows * b.seatsPerRow)) * 100)} müsait</span>
      </button>)}</section>
    })}</div>
  </details>
}
