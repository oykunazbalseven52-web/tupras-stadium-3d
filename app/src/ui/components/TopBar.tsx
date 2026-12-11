import { TOTAL_SEATS } from '../../data/blocks'
export function TopBar() {
  return (
    <header className="topbar">
      <div className="topbar-l">
        <span className="brand">BEŞİKTAŞ · TÜPRAŞ STADYUMU</span>
      </div>
      <div className="topbar-r">
        <span className="mono">Beşiktaş — Fenerbahçe · Süper Lig · 21:00</span>
        <span className="mono dim hide-sm" title="Modellenen koltuklara ek 1.903 loca koltuğu">Kapasite {TOTAL_SEATS.toLocaleString('tr-TR')} koltuk + loca</span>
      </div>
    </header>
  )
}
