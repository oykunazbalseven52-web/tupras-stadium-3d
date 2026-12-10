import { BlockHover } from './BlockHover'
import { Bowl } from './Bowl'
import { Facade } from './Facade'
import { Pitch } from './Pitch'
import { Roof } from './Roof'
import { Seats } from './Seats'

/** Tüpraş Stadyumu — tamamen prosedürel model (doku dosyası yok). */
export function Stadium() {
  return (
    <group name="stadium">
      <Pitch />
      <Bowl />
      <Seats />
      <Roof />
      <Facade />
      <BlockHover />
    </group>
  )
}

