import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { TopBar } from './components/TopBar'
import { Intro } from './components/Intro'
import { BlockCard } from './components/Overview'
import { BlockList } from './components/BlockList'
import { ViewSwitch } from './components/ViewSwitch'
import { SeatmapPanels } from './components/Seatmap'
import { SeatPanel } from './components/SeatPanel'
import { MatchesPanel } from './components/MatchesPanel'
import { TicketsPanel } from './components/TicketsPanel'

export function HUD() {
  const phase = useStore(s => s.phase)
  const transitioning = useStore(s => s.transitioning)
  const notice = useStore(s => s.notice)
  const panel = useStore(s => s.panel)
  const [visibleNotice, setVisibleNotice] = useState(false)
  const queued = useRef(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat || e.defaultPrevented || document.querySelector('dialog[open]')) return
      e.preventDefault()
      if (useStore.getState().transitioning) queued.current = true
      else useStore.getState().back()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    if (transitioning) return
    if (queued.current) { queued.current = false; useStore.getState().back(); return }
    root.current?.querySelector<HTMLElement>('.layer.on [data-focus-panel]')?.focus()
  }, [phase, transitioning])
  useEffect(() => {
    if (!notice) return
    setVisibleNotice(true)
    const t = window.setTimeout(() => setVisibleNotice(false), 2500)
    return () => window.clearTimeout(t)
  }, [notice])
  const show = (p:string) => phase === p && !transitioning ? ' on' : ''
  return <div ref={root} className="hud" data-phase={phase}>
    <TopBar/>
    <div className={'layer ov'+show('overview')}>{phase === 'overview' && <><BlockList/><ViewSwitch/><div className="ov-bl"><BlockCard/></div></>}</div>
    <div className={'layer sm'+show('seatmap')}>{(phase === 'seatmap' || phase === 'block') && <SeatmapPanels/>}</div>
    <div className={'layer st'+show('seat')}>{phase === 'seat' && <SeatPanel/>}</div>
    <div className={'toast'+(visibleNotice ? ' on' : '')} role="status">{visibleNotice ? notice?.text : ''}</div>
    {panel === 'matches' && <MatchesPanel/>}
    {panel === 'tickets' && <TicketsPanel/>}
    <Intro/>
  </div>
}
