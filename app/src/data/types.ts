export type StandId = 'kapali' | 'numarali' | 'yeniAcik' | 'eskiAcik'
export type Tier = 'lower' | 'upper'

export interface Block {
  id: string // ör. "205"
  stand: StandId
  standName: string // Türkçe görünen ad
  tier: Tier
  /** Kase üzerinde bloğun yatay açı aralığı (radyan, saha merkezinden, +X ekseninden saat yönü tersine) */
  angleStart: number
  angleEnd: number
  rows: number
  seatsPerRow: number
  price: number // TL
  viewScore: number // 1-10, saha görüş kalitesi
  tag?: string // ör. "Kale Arkası", "Orta Saha"
}

export interface SeatRef {
  blockId: string
  row: number // 1 = sahaya en yakın
  seat: number // 1..seatsPerRow
}

export type SeatStatus = 'available' | 'sold' | 'selected'
