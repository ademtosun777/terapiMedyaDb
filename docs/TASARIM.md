# Terapi App 2026 — Tasarım

Google Sheets'teki `terapi_db` çalışma kitabının yerini alacak ajans yönetim sistemi.
Teknoloji: web uygulaması + Supabase (PostgreSQL, giriş sistemi, satır bazlı yetki).

---

## 1. Roller

| Rol | Görebildikleri | Yapabildikleri |
|---|---|---|
| **admin** | Her şey | Her şey + kullanıcı/rol yönetimi, ayarlar, "Aylık Borçlandır", silme |
| **muhasebe** | Müşteriler, siparişler, tahsilatlar, giderler, hesaplar, raporlar | Sipariş/tahsilat/gider girişi ve düzeltme, "Aylık Borçlandır", reklam harcamalarını kontrol |
| **reklamcı** | Sadece sorumlu olduğu müşteriler ve onların reklam hizmetleri | O ayın reklam harcamasını girer/düzeltir. Ay borçlandırıldıktan sonra kayıt kilitlenir |
| **user** | Genel görünüm (ekranları görür) | Sadece okuma, hiçbir kayıt değiştiremez |

> `user` şimdilik genel, salt-okunur bir rol. Kapsamı ileride daraltılabilir.

---

## 2. Hesaplar (kasa / banka)

Her **gider** ve her **tahsilat** bir hesaba bağlanır.

| Hesap | Tür | Varsayılan para birimi |
|---|---|---|
| Terapi-Ankara | Kasa (Terapi Cash) | TRY |
| Terapi-Antalya | Kasa (Terapi Cash) | TRY |
| Terapi-INGBank | Banka | TRY |
| Terapi-YapıKredi | Banka | TRY |
| Terapi-QNB | Banka | TRY |
| Terapi-Dubai | Banka | AED |
| Adem-Personal | Şahsi | TRY |
| Tolga-Personal | Şahsi | TRY |

Böylece her hesabın bakiyesi ve hareket dökümü görülebilir. Hesaplar arası virman ileride eklenebilir.

### Şirketler (tüzel kişilik)

İki şirket var ve **ikisi de** raporlanır:

| Şirket | Ülke | Hesapları |
|---|---|---|
| Terapi Medya (TR) | Türkiye | Ankara, Antalya (Terapi Cash), INGBank, YapıKredi, QNB, Adem-Personal, Tolga-Personal |
| Terapi Media Global | BAE (Dubai) | Terapi-Dubai |

Her hesap bir şirkete bağlıdır. Her sipariş, tahsilat ve gider de bir şirkete bağlanır, böylece ciro/gider/kâr hem şirket bazında hem toplam olarak görülür. Tahsilat ve giderde şirket, seçilen hesaptan otomatik gelir.

---

## 3. Lookup'lar: ülke → şehir

Bondlio ve SMT'deki gibi **tek bir `lookups` tablosu** (TLookUps'ın karşılığı). Her kaydın bir `type`'ı var, alt kayıtlar `parent_id` ile üstüne bağlanır:

| type | Üstü | Örnek |
|---|---|---|
| country | — | Türkiye (TR), Birleşik Arap Emirlikleri (AE) |
| city | country | Antalya → Türkiye, Dubai → BAE |
| sector | — | Ağız ve Diş Sağlığı, Saç Ekimi |
| department | — | SEO, SM Ads Management |
| expense_type | — | Personel Giderleri, Fatura Ödemeleri |
| expense_category | expense_type | Maaş → Personel Giderleri |

- Sadece verilerde geçen ülkeler (başkentleriyle, `is_capital`) ve verilerde geçen şehirler yüklenir. Yeni ülke/şehir gerektiğinde eklenir.
- Müşteri kartında önce ülke seçilir, şehir listesi o ülkeye göre gelir.
- Veritabanı, şehrin bir ülkeye ve gider kaleminin bir gider türüne bağlı olmasını zorunlu tutar.
- Para birimleri ve hizmetler kendi tablolarında kalır (para birimi kodu her yerde anahtar; hizmetlerin fiyat/KDV kuralları var).

---

## 4. Müşteri yapısı

- **Firma** (`companies`): eski CID burada saklanır (`legacy_cid`). Sipariş, tahsilat, abonelik firmaya bağlanır.
- **Kişi** (`contacts`): telefon, e-posta. Bir kişi birden çok firmaya bağlanabilir (Önder Yalçınkaya → WahaAir, MagicWall, Dental A.R.T., Roxay).
- İçe aktarmada aynı kaydın farklı yazımları birleştirilir (WahaAir/Wahaair, Idea/İdea Dental, Akdeniz Dental/Akdeniz Dental Clinic vb.).

---

## 5. Abonelikler ve "Aylık Borçlandır"

### Abonelik
Bir firmanın düzenli aldığı hizmet: hizmet, para birimi, fiyat, KDV oranı, sorumlu, başlangıç/bitiş, durum (aktif / durduruldu / bitti).

İki tür fiyatlama:
- **Sabit:** her ay aynı tutar (SEO, sosyal medya…).
- **Reklam komisyonu:** oran + alt sınır ücreti, ya da sabit yönetim ücreti.

### Reklam komisyonu kuralı (mevcut veriden çıkarıldı)
```
Sabit ücretli ise ("-%")      → sabit ücret (harcama 0 olsa bile)
Harcama = 0 ise               → 0
Değilse                       → max(harcama × oran, alt sınır ücreti)
Gerekirse                     → elle tutar (override) + açıklama
```
Örnekler: Onur Oğan 73.982 × %10 = 7.398 → alt sınır 7.500. Ümit Küçüktepe sabit 9.000.
Idea Dental SM (2.377 harcama → 750) gibi istisnalar elle tutar olarak girilir.

### Aylık akış
1. Ay bitince reklamcılar **Reklamcı Paneli**'nden kendi müşterilerinin harcamasını girer (ayın 2'si, 3'ü olabilir). Google Sheets artık kullanılmaz.
   - Panel: dönem seçilir, reklamcının sorumlu olduğu reklam abonelikleri liste halinde gelir; her satıra harcama yazılır, hesaplanan ücret anında görünür.
   - Girilmemiş satırlar kırmızı görünür. Borçlandırılmış (kilitli) satırlar gri ve değiştirilemez.
2. Admin ya da muhasebe **"Aylık Borçlandır"** ekranını açar ve dönemi seçer (örneğin 2026-11).
3. Ekran bir **önizleme** gösterir:
   - o dönem aktif olan bütün abonelikler ve hesaplanan tutarlar,
   - **harcaması henüz girilmemiş reklam hizmetleri** (uyarı olarak),
   - yeni başlayan / biten abonelikler.
4. Satırlar tek tek düzeltilebilir ya da hariç tutulabilir.
5. **Onayla** → siparişler oluşur. Borçlandırılan reklam harcamaları kilitlenir.
6. Buton aynı dönem için tekrar basılabilir: **sadece henüz borçlandırılmamış** satırları ekler (sonradan gelen harcama, yeni müşteri). Aynı abonelik aynı dönem için asla iki kez borçlandırılmaz.

Hiçbir şey otomatik borçlandırılmaz.

---

## 6. Sipariş, tahsilat, cari

- Sipariş: şirket, firma, hizmet, dönem, tarih, vade, para birimi, maliyet, adet, birim fiyat, **fatura tipi**, KDV, toplam, sorumlu, not.
- Tahsilat: firma, **hesap** (zorunlu; şirket hesaptan gelir), tarih, para birimi, tutar, not.

### Fatura tipi

| Fatura tipi | KDV oranı | Açıklama |
|---|---|---|
| Faturalı | %20 | Normal fatura |
| Tevkifatlı | %14 | Tevkifatlı fatura (müşteriden tahsil edilen KDV) |
| Faturasız | — | Nakit, faturasız |

Reklam yönetimi faturalı kesilecekse her zaman tevkifatlıdır; veritabanı "faturalı" seçilen reklam aboneliğini/siparişini tevkifatlıya çevirir. Faturasız reklam yönetimi faturasız kalır.

KDV oranı fatura tipinden otomatik gelir. Abonelikte varsayılan fatura tipi tutulur, borçlandırmada siparişe kopyalanır. Raporlarda faturalı / faturasız ciro ayrı görülebilir.

### Tahsilatın siparişlere dağıtılması
- Tahsilat kaydedilince **otomatik** olarak o firmanın aynı para birimindeki açık siparişlerine, **en eski vadeden başlayarak** dağıtılır.
- İstenirse elle dağıtılır: hangi siparişe ne kadar düşüleceği tek tek seçilir, otomatik dağıtım geri alınıp yeniden yapılabilir.
- Dağıtılamayan kısım firmanın **avansı** olarak kalır ve yeni sipariş gelince "Avansı dağıt" ile kapatılır.
- Siparişin "Ödendi" durumu elle işaretlenmez; dağıtılan tutardan hesaplanır (Ödenmedi / Kısmi / Ödendi).
- Cari: firma bazında borç/alacak, para birimi bazında, gecikme günleriyle.

## 7. Döviz kurları

Her işlem kendi tarihindeki kurla saklanır (`fx_rate`). TRY raporları geçmişte doğru kalır.

- Kaynak: TCMB günlük kur dosyası, **döviz alış** (ForexBuying). USD, EUR, GBP, AED, CAD, AUD, CHF.
- TCMB sadece iş günleri yayınlar; hafta sonu ve tatilde bir önceki iş gününün kuru kullanılır.
- Günlük güncelleme: Genel Bakış'taki kur kartı, admin ya da muhasebe açtığında o günün kuru yoksa TCMB'den çeker (`POST /api/rates`). Kartta "Güncelle" düğmesi de var.
- Geçmiş: `node scripts/rates/tcmb.ts 2025-01-01` ile istenen tarihten itibaren yüklenir (tekrar çalıştırılabilir).
- Sheets'ten gelen eski kayıtlar kendi kurlarıyla kalır; TCMB kuru sadece yeni girilen dövizli kayıtlara uygulanır.

## 8. Raporlar

Her rapor şirket filtresiyle (TR / Dubai / toplam) çalışır.
Dashboard (ay/yıl ciro, tahsilat, açık alacak, gider, net kâr), borçlular listesi, hizmet bazında kâr, sorumlu bazında performans, reklam istatistikleri (AdsStats), hesap bakiyeleri.

---

## Kararlar (2026-12-02)

1. KDV: %20 faturalı, %14 tevkifatlı, boş faturasız nakit.
2. Terapi Media Global (Dubai) hem ayrı şirket hem Terapi-Dubai hesabı olarak tutulur.
3. `user` şimdilik genel salt-okunur rol.
4. Tahsilatlar hesaplara bağlı; siparişlere otomatik dağıtılır, elle de dağıtılabilir.
5. Reklam harcamaları Google Sheets yerine Reklamcı Paneli'nden girilir.
6. Sadece verilerde geçen ülke ve şehirler yüklenir.

---

## Uygulama (ilk ekranlar)

Next.js + Supabase. `npm run dev` ile açılır, ayarlar `.env.local`'da.

| Ekran | Kim görür | Ne yapar |
|---|---|---|
| Genel Bakış | admin, muhasebe, user | Ay ciro / tahsilat / gider / tahmini kâr / açık alacak, son 12 ay, en yüksek alacaklılar; şirket filtresi |
| Reklamcı Paneli | herkes (reklamcı sadece kendi müşterileri) | Ayın harcaması girilir, ücret anında hesaplanır; muhasebe elle tutar + gerekçe girebilir |
| Aylık Borçlandır | admin, muhasebe | `billing_preview` önizleme → seçilen satırlar `run_billing` ile siparişe dönüşür |
| Kullanıcılar | admin | Rol ve ekip üyesi ataması |

- Giriş hesabı Supabase panelinden açılır (Authentication → Add user). Açılan her hesaba otomatik "Kullanıcı" profili gelir, admin rolü verir.
- Önizleme, Sheets'ten gelen siparişleri tanır (aynı müşteri + hizmet + ay) ve "zaten borçlandırılmış" diye ayırır; böylece Kasım 2026 ve öncesi tekrar borçlandırılmaz.
- Borçlandırılan reklam harcaması kilitlenir ve ekrandan değiştirilemez. Müşterinin avansı yeni siparişlere otomatik dağıtılır.
- `node scripts/db/test-app.mjs` rolleri ve borçlandırmayı geri alınan bir işlem içinde test eder.
