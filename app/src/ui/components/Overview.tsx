import { BLOCKS, getBlock } from '../../data/blocks'
import { useStore } from '../../store'
import { tl } from './format'
import { Roll } from './Roll'

export function BlockCard() {
  const id = useStore((s) => s.hoveredBlockId)
  const b = id ? getBlock(id) : undefined
  return (
    <section className="card blockcard" aria-live="polite">
      {id ? (
        <>
          <span className="mono dim">Blok</span>
          <Roll className="bignum" value={id} />
          <div className="bc-name">{b?.standName ?? 'Tribün'}{b?.tag ? ` — ${b.tag}` : ''}</div>
          <dl className="bc-meta">
            <div><dt className="mono dim">Kat</dt><dd>{b ? (b.tier === 'lower' ? 'Alt kat' : 'Üst kat') : '—'}</dd></div>
            <div><dt className="mono dim">Fiyat</dt><dd><Roll value={b ? tl(b.price) : '—'} /></dd></div>
            <div>
              <dt className="mono dim">Görüş</dt>
              <dd>{b ? <><Roll value={b.viewScore.toFixed(1)} /><span className="dim"> / 10</span></> : '—'}</dd>
            </div>
          </dl>
          <div className="meter" aria-hidden="true"><i style={{ transform: `scaleX(${b ? b.viewScore / 10 : 0})` }} /></div>
        </>
      ) : (
        <>
          <span className="mono dim">Blok seçimi</span>
          <div className="hint">Bir blok seçin</div>
          <p className="dim small">Üzerine gelin, tıklayarak tribüne dalın.</p>
        </>
      )}
    </section>
  )
}

export function PriceLegend() {
  const prices = BLOCKS.map((b) => b.price)
  const min = prices.length ? Math.min(...prices) : 0
  const max = prices.length ? Math.max(...prices) : 0
  return (
    <aside className="card legend" aria-label="Fiyat aralığı">
      <span className="mono dim">Fiyat</span>
      <div className="ramp" aria-hidden="true" />
      <div className="legend-ends mono">
        <span>{prices.length ? tl(min) : 'Düşük'}</span>
        <span>{prices.length ? tl(max) : 'Yüksek'}</span>
      </div>
    </aside>
  )
}
