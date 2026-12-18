# Tüpraş Stadyumu 3D — koltuktan görünümlü bilet simülasyonu

**Canlı site:** https://oykunazbalseven52-web.github.io/tupras-stadium-3d/

Beşiktaş Tüpraş Stadyumu'nun Boğaz kıyısındaki etkileşimli 3D gece modeli. İstanbul üzerinden uçarak gelirsiniz, bir tribün bloğu ve koltuk seçersiniz, sahayı tam o koltuktan görürsünüz. Ardından bileti kaydeder ve **Biletlerim** ile **Maç fikstürü** panellerinden yönetirsiniz.

> **Resmî olmayan konsept demo.** Beşiktaş JK veya Tüpraş ile bağlantısı yoktur. Gerçek bilet satılmaz, ödeme alınmaz. Genel satış doluluğu ve fiyatlar örnek veridir.

![Genel görünüm](Ekran%20Resmi%202026-12-11%2013.28.55.png)

## Özellikler
- **Prosedürel stadyum:** 56 blok, 40.470 instanced koltuk, x-ray efektli PTFE çatı, cephe, LED panolar, çatı yazıları.
- **Gerçek çevre:** OpenStreetMap verisinden binalar, yollar ve Boğaz kıyı çizgisi. Gece renk düzenlemesi ve su yansımaları da var.
- **Sinematik kamera:**
  - Açılış uçuşu ve bloğa dalış.
  - Koltuk göz hizası (oturak + 0,78 m).
  - 360° dönüş ve tekerlekle yakınlaşma.
  - **Normal / İç görünüm / Kuş bakışı** görünümleri.
- **Koltuk haritası:** müsait, dolu ve sizin koltuklarınız 3D'de ayrı renklerde görünür. 1–4 yan yana koltuk seçilebilir.
- **Erişilebilirlik:** klavyeyle gezinme (ok tuşları, Enter, Esc), azaltılmış hareket desteği, uyarlanabilir çözünürlük, mobil yerleşim.

## CRUD işlemleri
Veriler tarayıcıda (`localStorage`) kalıcı olarak saklanır. Sayfa yenilense ya da tarayıcı kapansa da kaybolmaz. Her ziyaretçinin verisi kendi tarayıcısındadır. İlk açılışta örnek maçlar ve bir örnek bilet yüklenir.

### 1. Biletlerim (bilet yönetimi)
Bilet listesine üst bardaki **Biletlerim** düğmesiyle ulaşılır.

| İşlem | Nasıl |
|---|---|
| **Oluştur** | Blok ve koltuk seçin, kişi sayısını (1–4) belirleyin, **Bileti Al** deyin ve bilet sahibinin adını girin. Bilet, tutar ve QR desenli kartla kaydedilir. |
| **Listele** | Biletler maça göre filtrelenebilir. Toplam adet ve tutar gösterilir. **Koltuğa git**, aktif maçı biletin maçına çevirir ve kamerayı o koltuğa uçurur. |
| **Güncelle** | **Düzenle** ile bilet sahibi adı ve kişi sayısı değiştirilir. **Koltuk değiştir**, koltuk haritasını açar; yeni koltuğu seçip **Koltukları güncelle** deyin. Tutar yeniden hesaplanır. |
| **Sil** | **İptal et** ve onay. Koltuklar 3D haritada anında yeniden müsait olur. |

Kurallar:
- Aynı maçta bir koltuk iki kez satılamaz.
- Genel satışta dolu koltuk seçilemez.
- Koltuklar yan yana olmalıdır.
- Bilet sahibi adı 2–60 karakter olmalıdır.

### 2. Maç fikstürü (maç yönetimi)
Fikstüre üst bardaki maç adına tıklayarak ulaşılır.

| İşlem | Nasıl |
|---|---|
| **Oluştur** | **+ Yeni maç ekle** ile rakip, tarih, saat, organizasyon ve fiyat çarpanı (0,5–3) girin. |
| **Listele** | Maçlar tarih sırasıyla, bilet sayılarıyla gösterilir. **Seç** ile aktif maç değişir; fiyatlar, doluluk ve üst bar ona göre güncellenir. |
| **Güncelle** | **Düzenle** ile maç bilgileri değiştirilir. Fiyat çarpanı değişirse o maçın bilet tutarları yeniden hesaplanır. |
| **Sil** | **Sil** ve onay. Maça ait biletler varsa sayısı uyarıda gösterilir ve biletler de silinir. |

Formlar alan bazında doğrulanır ve hata mesajları Türkçe gösterilir.

### Veri katmanı
- `app/src/data/repo.ts`: saf TypeScript CRUD fonksiyonları.
  - `createMatch / updateMatch / deleteMatch`
  - `createTicket / updateTicket / deleteTicket`
  - Doğrulama, çakışma kontrolü ve `localStorage` okuma/yazma.
  - Bozuk ya da eksik kayıtlar yüklenirken ayıklanır.
- `app/src/db.ts`: bu fonksiyonları zustand deposuna bağlar ve her değişikliği kaydeder. 3D koltuklar ve arayüz bu depoya abone olur.

## Testler
```bash
cd app
npm test          # Vitest: 17 birim testi (CRUD, doğrulama, çakışma, kalıcılık)
npx tsc -b        # tip kontrolü
npm run build     # üretim derlemesi
```
Her `main` gönderiminde GitHub Actions testleri çalıştırır, siteyi derler ve GitHub Pages'e yayınlar (`.github/workflows/deploy.yml`). Testler geçmezse yayın yapılmaz.

Tarayıcıda uçtan uca elle test edilen akışlar:
- Maç ekleme, düzenleme, seçme ve silme (biletleriyle birlikte).
- Bilet oluşturma, ad ve kişi sayısı düzenleme, koltuk değiştirme, Koltuğa git, iptal.
- Sayfa yenilendikten sonra verinin korunması.
- Mobil yerleşim.

## Çalıştırma
```bash
cd app
npm install
npm run dev
```
Ardından http://localhost:5173 adresini açın.

## Yayın (GitHub Pages)
1. Repo **Settings → Pages → Build and deployment → Source** ayarını **GitHub Actions** yapın. Bu yalnızca bir kez gerekir.
2. `main` dalına gönderin. İş akışı siteyi `https://<kullanıcı>.github.io/tupras-stadium-3d/` adresine yayınlar.

Vite `base: './'` ile derlendiği için site herhangi bir alt dizinde çalışır.

## Teknolojiler
Vite · React 19 · TypeScript · three.js · @react-three/fiber · drei · postprocessing · GSAP · zustand · Vitest

## Proje yapısı
- `app/src/data`: bloklar, örnek doluluk, **CRUD veri katmanı** (`repo.ts`) ve testleri.
- `app/src/db.ts`: kalıcı uygulama deposu.
- `app/src/scene/stadium`: kase, koltuklar, çatı, cephe, seçim API'si.
- `app/src/scene/environment`, `app/src/scene/post`: şehir, su, gökyüzü, son işleme.
- `app/src/scene/camera`: kamera yönetmeni ve geçişler.
- `app/src/ui`: HUD, koltuk haritası, Biletlerim ve Maç fikstürü panelleri.
- `PROJECT_SPEC.md`: planlama notları.

## Ekran görüntüleri
![Kuş bakışı ve blok kartı](Ekran%20Resmi%202026-12-11%2013.29.12.png)
![Koltuk haritası](Ekran%20Resmi%202026-12-11%2013.29.20.png)
![Koltuktan görünüm](Ekran%20Resmi%202026-12-11%2013.29.30.png)

## Kaynaklar
- Harita verisi © OpenStreetMap katkıcıları, ODbL.
- `references/photos` içindeki referans fotoğraflar kendi lisanslarıyla Wikimedia Commons'tan alınmıştır; ayrıntılar `references/CREDITS.md` dosyasında.
- Yazı tipleri: Big Shoulders Display, Inter Tight, JetBrains Mono (SIL OFL, Google Fonts).
- Kulüp ve sponsor adları sahiplerine aittir; yalnızca gerçek mekânı tanımlamak için kullanılmıştır.
