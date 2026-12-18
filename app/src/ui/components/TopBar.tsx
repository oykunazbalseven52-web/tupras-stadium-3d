import { TOTAL_SEATS } from '../../data/blocks'
import { formatMatchDate, matchTitle } from '../../data/repo'
import { useDb } from '../../db'
import { useStore } from '../../store'

export function TopBar() {
  const match = useDb(s => s.matches.find(m => m.id === s.activeMatchId))
  const ticketCount = useDb(s => s.tickets.length)
  const setPanel = useStore(s => s.setPanel)
  return (
    <header className="topbar">
      <div className="topbar-l">
        <span className="brand">BEŞİKTAŞ · TÜPRAŞ STADYUMU</span>
      </div>
      <div className="topbar-r">
        <button className="match-btn" onClick={() => setPanel('matches')} aria-label="Maç fikstürü: maç seç, ekle, düzenle, sil">
          <span className="mono">{match ? `${matchTitle(match)} · ${match.competition}` : 'Maç yok · maç ekleyin'}</span>
          <span className="mono dim">{match ? formatMatchDate(match) : 'Fikstür'} ▾</span>
        </button>
        <button className="btn ghost small" onClick={() => setPanel('tickets')}>Biletlerim <span className="count">{ticketCount}</span></button>
        <span className="mono dim hide-sm cap" title="Modellenen koltuklara ek 1.903 loca koltuğu">Kapasite {TOTAL_SEATS.toLocaleString('tr-TR')} + loca</span>
      </div>
    </header>
  )
}
