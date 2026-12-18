import { useEffect, useRef, type ReactNode } from 'react'

/** Ortak modal: native <dialog>, Esc kapatır; tuşlar sahneye (Esc → geri) sızmaz */
export function Modal({ title, onClose, children, className = '', labelId }: { title: string; onClose: () => void; children: ReactNode; className?: string; labelId: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dialog.current
    if (d && !d.open) d.showModal()
  }, [])
  // Esc: odak gövdeye düşse bile (form kapanınca) yalnız en üstteki modalı kapatır
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const open = document.querySelectorAll('dialog[open]')
      if (open[open.length - 1] !== dialog.current) return
      e.preventDefault()
      e.stopPropagation()
      close.current()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])
  return <dialog ref={dialog} className={'sheet ' + className} aria-labelledby={labelId}
    onCancel={e => { e.preventDefault(); onClose() }} onKeyDown={e => e.stopPropagation()}
    onClick={e => { if (e.target === dialog.current) onClose() }}>
    <header className="sheet-head">
      <h2 id={labelId}>{title}</h2>
      <button className="btn ghost small" onClick={onClose} aria-label="Kapat">Kapat ✕</button>
    </header>
    {children}
  </dialog>
}

/** Onay penceresi (silme / iptal gibi geri alınamaz işlemler) */
export function Confirm({ title, message, confirmLabel, onConfirm, onClose }: { title: string; message: ReactNode; confirmLabel: string; onConfirm: () => void; onClose: () => void }) {
  return <Modal title={title} onClose={onClose} className="confirm" labelId="confirm-title">
    <div className="confirm-body">{message}</div>
    <div className="form-actions">
      <button className="btn ghost" autoFocus onClick={onClose}>Vazgeç</button>
      <button className="btn danger" onClick={() => { onConfirm(); onClose() }}>{confirmLabel}</button>
    </div>
  </Modal>
}
