import type { Ticket } from '../../data/repo'
export const tl = (n: number) => '₺' + Math.round(n).toLocaleString('tr-TR')

export const seatsText = (t: Pick<Ticket, 'row' | 'seats'>) =>
  `Sıra ${t.row} · Koltuk ${t.seats[0]}${t.seats.length > 1 ? `–${t.seats[t.seats.length - 1]}` : ''}`
