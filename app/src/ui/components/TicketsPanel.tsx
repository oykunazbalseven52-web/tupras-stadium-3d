import { useState, type FormEvent } from 'react'
import { useDb } from '../../db'
import { getBlock } from '../../data/blocks'
import { MAX_PARTY, ValidationError, formatMatchDate, matchTitle, type Ticket } from '../../data/repo'
import { useStore } from '../../store'
import { seatsText, tl } from './format'
import { Confirm, Modal } from './Modal'


/** kişi sayısı değişince önce sağa, olmazsa sola doğru yan yana koltuk dener */
function resize(t: Ticket, n: number): number[][] {
  const first = t.seats[0]
  const last = t.seats[t.seats.length - 1]
  const right = Array.from({ length: n }, (_, i) => first + i)
  const left = Array.from({ length: n }, (_, i) => last - n + 1 + i)
  return [right, left]
}

function TicketEdit({ t, onDone }: { t: Ticket; onDone: () => void }) {
  const [holder, setHolder] = useState(t.holder)
  const [count, setCount] = useState(t.seats.length)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const submit = (e: FormEvent) => {
    e.preventDefault()
    let last: unknown = null
    for (const seats of count === t.seats.length ? [t.seats] : resize(t, count)) {
      try {
        useDb.getState().editTicket(t.id, { holder, seats })
        useStore.getState().notify(`${t.id} güncellendi`)
        onDone()
        return
      } catch (err) {
        if (!(err instanceof ValidationError)) throw err
        last = err
        if (err.fields.holder) break
      }
    }
    if (last instanceof ValidationError) setErrors(last.fields.seats ? { ...last.fields, seats: `${count} kişilik yan yana boş koltuk yok. "Koltuk değiştir" ile başka yer seçin.` } : last.fields)
  }
  return <form className="crud-form" onSubmit={submit} noValidate>
    <label className="field wide"><span className="mono dim">Bilet sahibi</span>
      <input value={holder} onChange={e => { setHolder(e.target.value); setErrors({}) }} maxLength={60} aria-invalid={!!errors.holder} name="holder"/>
      {errors.holder && <span className="field-error" role="alert">{errors.holder}</span>}</label>
    <label className="field"><span className="mono dim">Kişi sayısı</span>
      <select value={count} onChange={e => { setCount(Number(e.target.value)); setErrors({}) }} name="count">{Array.from({ length: MAX_PARTY }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}</select>
      {errors.seats && <span className="field-error" role="alert">{errors.seats}</span>}</label>
    <div className="form-actions wide">
      <button type="button" className="btn ghost" onClick={onDone}>Vazgeç</button>
      <button type="submit" className="btn primary">Kaydet</button>
    </div>
  </form>
}

export function TicketsPanel() {
  const tickets = useDb(s => s.tickets)
  const matches = useDb(s => s.matches)
  const [filter, setFilter] = useState<string>('all')
  const [editId, setEditId] = useState<string | null>(null)
  const [toCancel, setToCancel] = useState<Ticket | null>(null)
  const close = () => useStore.getState().setPanel(null)
  const notify = useStore.getState().notify
  const byId = new Map(matches.map(m => [m.id, m]))
  const list = tickets.filter(t => filter === 'all' || t.matchId === filter).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const sum = list.reduce((s, t) => s + t.total, 0)

  const goToSeat = (t: Ticket) => {
    useDb.getState().setEditingTicket(null)
    useDb.getState().setActiveMatch(t.matchId)
    close()
    if (!useStore.getState().showSeat({ blockId: t.blockId, row: t.row, seat: t.seats[0] })) notify('Kamera geçişi bitince tekrar deneyin')
  }
  const changeSeats = (t: Ticket) => {
    const db = useDb.getState()
    db.setActiveMatch(t.matchId)
    db.setEditingTicket(t.id)
    close()
    const st = useStore.getState()
    notify(`${t.id}: yeni koltuğu seçin`)
    if (st.phase === 'overview') st.selectBlock(t.blockId)
    else if (st.phase === 'seat') st.back()
  }

  return <Modal title="Biletlerim" onClose={close} className="panel-sheet" labelId="tickets-title">
    <div className="sheet-sub tickets-toolbar">
      <label className="mono dim">Maç <select value={filter} onChange={e => setFilter(e.target.value)} name="filter">
        <option value="all">Tüm maçlar</option>
        {matches.map(m => <option key={m.id} value={m.id}>{matchTitle(m)} · {m.date}</option>)}
      </select></label>
      <span className="mono dim">{list.length} bilet · {tl(sum)}</span>
    </div>
    {!list.length && <p className="empty">Henüz bilet yok. Stadyumda bir blok ve koltuk seçip <strong>Bileti Al</strong> ile oluşturun.</p>}
    <ul className="crud-list" aria-label="Biletler">{list.map(t => {
      const m = byId.get(t.matchId)
      const b = getBlock(t.blockId)
      return <li key={t.id} className="crud-item">
        {editId === t.id ? <section className="crud-card"><h3>{t.id} · düzenle</h3><TicketEdit t={t} onDone={() => setEditId(null)}/></section> : <>
          <div className="crud-main">
            <span className="mono dim">{t.id}</span>
            <strong>{m ? matchTitle(m) : 'Maç silinmiş'}</strong>
            <span className="mono dim">{m ? `${m.competition} · ${formatMatchDate(m)}` : ''}</span>
            <span>{b?.standName} · Blok {t.blockId} · {seatsText(t)}</span>
            <span className="mono dim">{t.holder} · {t.seats.length} kişi · <strong className="ink">{tl(t.total)}</strong></span>
          </div>
          <div className="crud-actions">
            <button className="btn ghost small" onClick={() => goToSeat(t)}>Koltuğa git</button>
            <button className="btn ghost small" onClick={() => setEditId(t.id)} aria-label={`${t.id} düzenle`}>Düzenle</button>
            <button className="btn ghost small" onClick={() => changeSeats(t)}>Koltuk değiştir</button>
            <button className="btn ghost small danger-text" onClick={() => setToCancel(t)} aria-label={`${t.id} iptal et`}>İptal et</button>
          </div>
        </>}
      </li>
    })}</ul>
    {toCancel && <Confirm title="Bileti iptal et" confirmLabel="Bileti iptal et"
      message={<p>{toCancel.id} · Blok {toCancel.blockId} · {seatsText(toCancel)} iptal edilecek ve koltuklar yeniden satışa açılacak. Bu işlem geri alınamaz.</p>}
      onClose={() => setToCancel(null)}
      onConfirm={() => { useDb.getState().removeTicket(toCancel.id); notify('Bilet iptal edildi · koltuklar yeniden satışta') }}/>}
  </Modal>
}
