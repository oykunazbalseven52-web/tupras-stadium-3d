import { useState, type FormEvent } from 'react'
import { useDb } from '../../db'
import { COMPETITIONS, ValidationError, formatMatchDate, matchTitle, type Competition, type Match, type MatchInput } from '../../data/repo'
import { useStore } from '../../store'
import { Confirm, Modal } from './Modal'

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const blank = (): MatchInput => ({ opponent: '', date: today(), time: '20:00', competition: 'Süper Lig', priceMultiplier: 1 })

function MatchForm({ initial, submitLabel, onSubmit, onCancel }: { initial: MatchInput; submitLabel: string; onSubmit: (v: MatchInput) => void; onCancel?: () => void }) {
  const [v, setV] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const field = <K extends keyof MatchInput>(k: K, value: MatchInput[K]) => { setV({ ...v, [k]: value }); setErrors({ ...errors, [k]: '' }) }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    try { onSubmit(v); setErrors({}) } catch (err) {
      if (err instanceof ValidationError) setErrors(err.fields)
      else throw err
    }
  }
  const err = (k: string) => errors[k] ? <span className="field-error" role="alert">{errors[k]}</span> : null
  return <form className="crud-form" onSubmit={submit} noValidate>
    <label className="field wide"><span className="mono dim">Rakip</span>
      <input value={v.opponent} onChange={e => field('opponent', e.target.value)} placeholder="ör. Galatasaray" maxLength={40} required aria-invalid={!!errors.opponent} name="opponent"/>{err('opponent')}</label>
    <label className="field"><span className="mono dim">Tarih</span>
      <input type="date" value={v.date} onChange={e => field('date', e.target.value)} required aria-invalid={!!errors.date} name="date"/>{err('date')}</label>
    <label className="field"><span className="mono dim">Saat</span>
      <input type="time" value={v.time} onChange={e => field('time', e.target.value)} required aria-invalid={!!errors.time} name="time"/>{err('time')}</label>
    <label className="field"><span className="mono dim">Organizasyon</span>
      <select value={v.competition} onChange={e => field('competition', e.target.value as Competition)} name="competition">{COMPETITIONS.map(c => <option key={c}>{c}</option>)}</select>{err('competition')}</label>
    <label className="field"><span className="mono dim">Fiyat çarpanı</span>
      <input type="number" min={0.5} max={3} step={0.1} value={v.priceMultiplier} onChange={e => field('priceMultiplier', e.target.value === '' ? NaN : Number(e.target.value))} aria-invalid={!!errors.priceMultiplier} name="priceMultiplier"/>{err('priceMultiplier')}</label>
    <div className="form-actions wide">
      {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Vazgeç</button>}
      <button type="submit" className="btn primary">{submitLabel}</button>
    </div>
  </form>
}

export function MatchesPanel() {
  const matches = useDb(s => s.matches)
  const tickets = useDb(s => s.tickets)
  const activeId = useDb(s => s.activeMatchId)
  const [mode, setMode] = useState<'list' | 'new' | string>('list')
  const [toDelete, setToDelete] = useState<Match | null>(null)
  const close = () => useStore.getState().setPanel(null)
  const notify = useStore.getState().notify
  const count = (id: string) => tickets.filter(t => t.matchId === id).length
  const sorted = [...matches].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const editing = matches.find(m => m.id === mode)

  return <Modal title="Maç fikstürü" onClose={close} className="panel-sheet" labelId="matches-title">
    <p className="mono dim sheet-sub">Maç ekleyin, düzenleyin, silin. Seçili maç; fiyatları, doluluğu ve biletleri belirler.</p>
    {mode === 'new' && <section className="crud-card"><h3>Yeni maç</h3>
      <MatchForm initial={blank()} submitLabel="Maçı ekle" onCancel={() => setMode('list')} onSubmit={v => {
        const m = useDb.getState().addMatch(v)
        useDb.getState().setActiveMatch(m.id)
        notify(`${matchTitle(m)} eklendi`)
        setMode('list')
      }}/></section>}
    {mode === 'list' && <button className="btn primary add-btn" onClick={() => setMode('new')}>+ Yeni maç ekle</button>}
    {!matches.length && <p className="empty">Fikstürde maç yok. Bilet satışı için bir maç ekleyin.</p>}
    <ul className="crud-list" aria-label="Maçlar">{sorted.map(m => <li key={m.id} className={'crud-item' + (m.id === activeId ? ' is-active' : '')}>
      {editing?.id === m.id ? <section className="crud-card"><h3>Maçı düzenle</h3>
        <MatchForm initial={m} submitLabel="Kaydet" onCancel={() => setMode('list')} onSubmit={v => {
          const u = useDb.getState().editMatch(m.id, v)
          notify(`${matchTitle(u)} güncellendi`)
          setMode('list')
        }}/></section> : <>
        <div className="crud-main">
          <strong>{matchTitle(m)}</strong>
          <span className="mono dim">{m.competition} · {formatMatchDate(m)}</span>
          <span className="mono dim">Fiyat ×{m.priceMultiplier.toLocaleString('tr-TR')} · {count(m.id)} bilet</span>
        </div>
        <div className="crud-actions">
          {m.id === activeId ? <span className="pill">Seçili maç</span>
            : <button className="btn ghost small" onClick={() => { useDb.getState().setActiveMatch(m.id); notify(`${matchTitle(m)} seçildi`) }}>Seç</button>}
          <button className="btn ghost small" onClick={() => setMode(m.id)} aria-label={`${matchTitle(m)} düzenle`}>Düzenle</button>
          <button className="btn ghost small danger-text" onClick={() => setToDelete(m)} aria-label={`${matchTitle(m)} sil`}>Sil</button>
        </div>
      </>}
    </li>)}</ul>
    {toDelete && <Confirm title="Maçı sil" confirmLabel="Maçı sil"
      message={<p>{matchTitle(toDelete)} ({formatMatchDate(toDelete)}) silinecek.{count(toDelete.id) ? <> Bu maça ait <strong>{count(toDelete.id)} bilet</strong> de iptal edilecek.</> : ''} Bu işlem geri alınamaz.</p>}
      onClose={() => setToDelete(null)}
      onConfirm={() => { useDb.getState().removeMatch(toDelete.id); notify('Maç silindi') }}/>}
  </Modal>
}
