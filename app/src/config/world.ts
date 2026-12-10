/** Dünya yönleri ve stadyum ana ölçüleri. Kaynak: OpenStreetMap (config/osm.json), 2026-12-10. */
export const WORLD = {
  /** +X (saha uzun ekseni) pusula yönü: 142.3° (GD). +Z = +X'in 90° saat yönü (yukarıdan bakınca). */
  xAxisBearing: 142.3,
  /** Boğaz'a en yakın kıyı noktalarının ortalama yönü (XZ birim vektör); kıyı ~336 m */
  bosphorusDir: [0.91, 0.414] as [number, number],
  coastDistance: 336,
  pitch: { length: 105, width: 68 },
}
