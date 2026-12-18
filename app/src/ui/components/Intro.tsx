import { useEffect, useState } from 'react'
import { useStore } from '../../store'

const NAME = 'BEŞİKTAŞ'

/** Açılış ekranı: harf harf isim + ince ilerleme çizgisi, phase 'intro' bitince fade. */
export function Intro() {
  const phase = useStore((s) => s.phase)
  const setPhase = useStore((s) => s.setPhase)
  const [gone, setGone] = useState(false)
  const [faded, setFaded] = useState(false)
  const leaving = faded || phase !== 'intro'
  useEffect(() => { const t = window.setTimeout(() => setFaded(true), 1100); return () => window.clearTimeout(t) }, [])

  useEffect(() => {
    // Kamera ekibi geçişi yönetmezse güvenli çıkış
    if (phase !== 'intro') return
    const t = window.setTimeout(() => {
      if (useStore.getState().phase === 'intro') setPhase('overview')
    }, 9000)
    return () => window.clearTimeout(t)
  }, [phase, setPhase])

  useEffect(() => {
    if (!leaving) return
    const t = window.setTimeout(() => setGone(true), 500)
    return () => window.clearTimeout(t)
  }, [leaving])

  if (gone) return phase === 'intro' ? <button className="btn intro-skip" onClick={() => window.dispatchEvent(new CustomEvent('stadium:skip-intro'))}>Atla</button> : null
  return (
    <div className={'intro' + (leaving ? ' intro-out' : '')} role="status" aria-label="Yükleniyor">
      <button className="btn intro-skip" onClick={() => window.dispatchEvent(new CustomEvent('stadium:skip-intro'))}>Atla</button>
      <div className="intro-in">
        <h1 className="intro-name" aria-label={NAME}>
          {[...NAME].map((c, i) => (
            <span key={i} aria-hidden="true" style={{ animationDelay: `${50 + i * 35}ms` }}>
              {c}
            </span>
          ))}
        </h1>
        <p className="mono dim intro-sub">Tüpraş Stadyumu · Bilet seçimi</p>
        <p className="mono dim intro-sub intro-note">Konsept demo · resmi kulüp sitesi değildir · gerçek satış yok</p>
        <div className="intro-line"><i /></div>
      </div>
    </div>
  )
}
