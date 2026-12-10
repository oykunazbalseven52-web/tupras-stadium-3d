import { useEffect } from 'react'
import { useStore } from '../store'
import { TopBar } from './components/TopBar'
import { Intro } from './components/Intro'
import { BlockCard, PriceLegend } from './components/Overview'
import { SeatmapPanels } from './components/Seatmap'
import { SeatPanel } from './components/SeatPanel'

export function HUD() {
  const phase = useStore((s) => s.phase)
  const transitioning = useStore((s) => s.transitioning)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') useStore.getState().back()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const show = (p: string) => (phase === p && !transitioning ? ' on' : '')
  return (
    <div className="hud" data-phase={phase}>
      <TopBar />
      <div className={'layer ov' + (phase === 'overview' ? ' on' : '') + (transitioning ? ' busy' : '')}>
        {phase === 'overview' && (
          <>
            <div className="ov-bl"><BlockCard /></div>
            <div className="ov-br"><PriceLegend /></div>
          </>
        )}
      </div>
      <div className={'layer sm' + show('seatmap')}>{(phase === 'seatmap' || phase === 'block') && <SeatmapPanels />}</div>
      <div className={'layer st' + show('seat')}>{phase === 'seat' && <SeatPanel />}</div>
      <Intro />
    </div>
  )
}
