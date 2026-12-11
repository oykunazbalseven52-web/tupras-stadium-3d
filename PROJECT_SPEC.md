# PROJECT_SPEC — Tüpraş Stadyumu Sinematik Bilet Deneyimi

> HER GÖREVDEN ÖNCE bu dosyayı ve `NOTES.md` dosyasını oku. Context compact olduktan sonra da tekrar oku.
> Önemli karar / keşif / sorun → `NOTES.md` dosyasına tarihli kısa not düş.

## Amaç
Beşiktaş Tüpraş Stadyumu (eski Vodafone Park) için **tanıtım/portföy amaçlı**, yalnızca frontend, sinematik 3D bilet seçme simülasyonu. Referans: @jerrythewebdev "The future of ticketing" (Villa Park) reel'i. Hedef: kullanıcı "vay beeeee" desin. **Akıcılık (60 fps) ve gerçekçilik** en önemli iki kriter. Kullanıcı bilet seçerken **koltuğundan sahayı nasıl göreceğini** birebir görmeli.

Backend, veritabanı, ödeme YOK. Tüm veri mock (`src/data`).

## Referans akış (videodan)
1. **Overview (gece):** Stadyum 3/4 yukarı açıdan, çatı kenarında ışık bandı + isim, çevrede şehir ışıkları, stadyum etrafında ışık halesi. Kamera hafif "nefes alır". Blok üstüne hover → blok vurgulanır, sol altta blok no + tribün + fiyat anında değişir.
2. **Dive:** Blok tıklanınca kamera tek kesintisiz hareketle bloğa dalar (FOV + hız hissi, motion blur benzeri).
3. **Seat map:** Bloğun tepeden görünümü, koltuklar tek tek; müsait/dolu; hover/seçim vurgusu.
4. **Seat dive:** Koltuk seçilince kamera koltukların arasından geçerek koltuğa iner.
5. **Seat view:** Koltuk göz hizasından sahaya bakış (≈1.15 m oturma göz yüksekliği). Projektör bloom, hafif pus. Fare ile sınırlı bakınma. HUD: blok/sıra/koltuk, fiyat, "Bileti Al" (sahte), "Geri".
6. **Return:** Ters hareketle overview'a dönüş.

## Tüpraş'a uyarlama
- Renk: siyah / beyaz / gümüş; vurgu soğuk beyaz; kırmızı yalnız küçük detay (Türk bayrağı vb.). Turkuaz YOK.
- Çevre: Boğaz suyu (yansımalı), karşı kıyı (Üsküdar) ışıkları, Dolmabahçe Sarayı silüeti, Maçka parkı karanlık yeşil kütle, köprü ışıkları uzakta.
- Mimari gerçek fotoğraflara sadık: `../references/STADIUM_FACTS.md` + `../references/photos/`. Doğrulanmamış bilgiyi uydurma; parametre olarak bırak.
- Logo kullanımı: kulüp logosu dosyası EKLEME (telif). İsim metni + siyah-beyaz kimlik yeterli.

## Teknoloji (kesin)
Vite + React 19 + TypeScript, three, @react-three/fiber, @react-three/drei, @react-three/postprocessing, gsap, zustand. Blender YOK (kurulu değil) → stadyum **prosedürel kodla** üretilir. Remotion YOK.

## Koordinat sistemi (SÖZLEŞME)
- Birim metre, Y yukarı. Orijin = saha merkezi, zemin y=0.
- Saha uzun ekseni **X** (105 m), kısa ekseni **Z** (68 m).
- Kuzey/Boğaz yönleri `src/config/world.ts` içinde (araştırma sonucu ile doldurulur).

## Dosya sahipliği (ÇAKIŞMA YOK — kimse başkasının klasörüne yazmaz)
| Sahip | Klasör / dosya |
|---|---|
| Yönetici | `src/App.tsx`, `src/main.tsx`, `src/store.ts`, `src/config/*`, `src/data/types.ts`, bu dosya, NOTES.md |
| A — Stadyum | `src/scene/stadium/**`, `src/data/blocks.ts` (geometriye bağlı olduğu için) |
| B — Çevre & Işık | `src/scene/environment/**`, `src/scene/post/**` |
| C — Kamera yönetmeni | `src/scene/camera/**` |
| D — UI/HUD | `src/ui/**`, `src/index.css` |
| E — Veri | `src/data/seats.ts` |
| Jüriler | Sadece okur, rapor yazar: `reviews/*.md` |

## Paylaşılan sözleşmeler
- `src/store.ts` — zustand: `phase`, `hoveredBlockId`, `selectedBlockId`, `selectedSeat`, aksiyonlar.
- `src/data/types.ts` — `Block`, `Seat`, `SeatRef`.
- `src/scene/stadium/api.ts` (A sağlar, imza sabit):
  - `getBlockAnchor(blockId): { center: Vector3; outward: Vector3; topViewPos: Vector3 }`
  - `getSeatTransform(ref: SeatRef): { position: Vector3; facing: Vector3 }` (position = koltuk oturma noktası, facing = sahaya bakış yönü)
  - `<Stadium />` bileşeni; bloklar pointer event ile `store.hoverBlock/selectBlock` çağırır; seatmap fazında seçili bloğun koltukları tıklanabilir.
- Kamera (C) yalnızca store `phase` değişimini dinler ve GSAP ile geçiş yapar; geçiş bitince `store.setTransitioning(false)`.

## Performans bütçesi
- 60 fps M-serisi MacBook'ta; draw call < 300; koltuklar **InstancedMesh** (tek mesh / renk durumu instanceColor).
- Gerçek zamanlı gölge yalnız gerekirse; tercihen sahte AO / gradient.
- Toplam JS < 1.5 MB gz; doku yok ya da prosedürel.

## Kabul kriterleri
1. Overview → hover → dive → seat map → seat view → return akışı takılmadan çalışır.
2. Koltuk görünümü geometrik olarak doğru (o koltuğun gerçek konumundan bakış).
3. Stadyum siluetinden Tüpraş olduğu tanınır (çatı, kase formu, cephe, Boğaz konumu).
4. `npm run build` hatasız, konsolda hata yok.
5. Jürilerden (yazılım, müşteri, kalite) kritik bulgu kalmaz.

## Tur 2 — jüri düzeltmeleri (2026-12-11)
Jüri raporları: `reviews/yazilim.md`, `reviews/musteri.md`, `reviews/kalite.md`. Her ekip kendi klasöründeki tüm maddeleri düzeltir.
Yeni sözleşmeler:
- Göz yüksekliği: `getSeatTransform().position` = oturak yüzeyi. Kamera göz = position + (0, **0.78**, 0) (oturan yetişkin).
- A ekibi ek API: `getSeatInfo(ref): { distanceToPitch: number /*m, sahaya en yakın çizgiye yatay*/, heightAboveField: number, underRoof: boolean, viewAngleDeg: number /*orta noktaya göre*/ }` (api.ts, saf).
- A ekibi ek API: `getBlockAtAngle(angleRad, tier): string | null` (çatı/kase üzerinden hover için).
- Store: `notice` + `notify(text)` (dolu koltuk vb.), selectBlock/selectSeat faz kontrolü yapıyor.
- Overview'da çatı yarı saydam/x-ray (A), seatmap/block fazında çatı gizli (A zaten yapıyor).

## Tur 3 — son cila (2026-12-11)
Raporlar: `reviews/yazilim-2.md`, `reviews/musteri-2.md`, `reviews/kalite-2.md`.
Yeni sözleşmeler:
- A: seatmap'te dolu koltuğa hover edildiğinde de `hoverSeat(ref)` çağrılır (UI "Satılmış" kartı gösterir); tıklama hâlâ notify.
- A: overview'da hover edilen bloğun üstünde 3B blok numarası etiketi (A çizer).
- D: "Kişi sayısı" 1–4 → seçili koltuktan başlayarak aynı sırada yan yana müsait koltuklar `isSeatSold` ile UI'da hesaplanır, toplam tutar gösterilir. Store değişmez (selectedSeat = ilk koltuk).
- Görüş etiketi tek kaynak: `getSeatInfo().viewAngleDeg` → UI'daki tüm etiketler (mini harita dahil) aynı fonksiyondan.
