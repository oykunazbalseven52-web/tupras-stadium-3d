import { useDesktop } from '../useDesktop'
import { getBlock } from '../../data/blocks'
import { useStore } from '../../store'
import { tl } from './format'
import { useMultiplier, withMultiplier } from '../../db'
import { Roll } from './Roll'

export function BlockCard() {
  const desktop = useDesktop()
  const id = useStore((s) => s.hoveredBlockId)
  const b = id ? getBlock(id) : undefined
  const mult = useMultiplier()
  return (
    <details open={desktop || undefined} className="card blockcard" aria-live="polite"><summary className="blockcard-summary">{id ? `Blok ${id} · ${b?.standName} · ${b ? tl(withMultiplier(b.price, mult)) : ''}` : 'Bir blok seçin · Bilgi için dokunun'}</summary><div className="blockcard-content">
      {id ? (
        <>
          <span className="mono dim">Blok</span>
          <Roll className="bignum" value={id} />
          <div className="bc-name">{b?.standName ?? 'Tribün'}{b?.tag ? ` — ${b.tag}` : ''}</div>
          <dl className="bc-meta">
            <div><dt className="mono dim">Kat</dt><dd>{b ? (b.tier === 'lower' ? 'Alt kat' : 'Üst kat') : '—'}</dd></div>
            <div><dt className="mono dim">Fiyat</dt><dd>{b ? `${tl(withMultiplier(b.price, mult))}’den başlayan` : '—'}</dd></div>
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
    </div></details>
  )
}
