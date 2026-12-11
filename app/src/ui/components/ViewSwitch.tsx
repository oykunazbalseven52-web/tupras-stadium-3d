import { useStore, type OverviewView } from '../../store'

const OPTS: { v: OverviewView; label: string; title: string }[] = [
  { v: 'normal', label: 'Normal', title: 'Çatılı dış görünüm' },
  { v: 'interior', label: 'İç görünüm', title: 'Sahanın ortasına in, etrafına 360° bak' },
  { v: 'top', label: 'Kuş bakışı', title: 'Stadyuma tepeden bak' },
]

/** Overview görünüm seçici + kullanım ipucu */
export function ViewSwitch() {
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  return (
    <div className="viewswitch">
      <div className="seg card" role="group" aria-label="Görünüm">
        {OPTS.map((o) => (
          <button key={o.v} type="button" title={o.title} aria-pressed={view === o.v} onClick={() => setView(o.v)}>
            {o.label}
          </button>
        ))}
      </div>
      <p className="vs-hint mono dim">{view === 'interior' ? 'Sürükle: etrafına bak · Tekerlek: yükseklik' : 'Sürükle: döndür · Tekerlek: yakınlaş'}</p>
    </div>
  )
}
