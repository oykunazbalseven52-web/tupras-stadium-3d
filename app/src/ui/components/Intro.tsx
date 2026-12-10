import { useEffect, useState } from 'react'
import { useStore } from '../../store'

const NAME = 'BEŞİKTAŞ'

/** Açılış ekranı: harf harf isim + ince ilerleme çizgisi, phase 'intro' bitince fade. */
export function Intro() {
  const phase = useStore((s) => s.phase)
  const setPhase = useStore((s) => s.setPhase)
  const [gone, setGone] = useState(false)
  const leaving = phase !== 'intro'

  useEffect(() => {
    // Kamera ekibi geçişi yönetmezse güvenli çıkış
    if (phase !== 'intro') return
    const t = window.setTimeout(() => {
      if (useStore.getState().phase === 'intro') setPhase('overview')
    }, 5200)
    return () => window.clearTimeout(t)
  }, [phase, setPhase])

  useEffect(() => {
    if (!leaving) return
    const t = window.setTimeout(() => setGone(true), 1200)
    return () => window.clearTimeout(t)
  }, [leaving])

  if (gone) return null
  return (
    <div className={'intro' + (leaving ? ' intro-out' : '')} role="status" aria-label="Yükleniyor">
      <div className="intro-in">
        <h1 className="intro-name" aria-label={NAME}>
          {[...NAME].map((c, i) => (
            <span key={i} aria-hidden="true" style={{ animationDelay: `${300 + i * 90}ms` }}>
              {c}
            </span>
          ))}
        </h1>
        <p className="mono dim intro-sub">Tüpraş Stadyumu · Bilet seçimi</p>
        <div className="intro-line"><i /></div>
      </div>
    </div>
  )
}
