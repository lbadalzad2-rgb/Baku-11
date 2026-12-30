# Bakı 1:1 — V20 Avtobus sərnişinləri və dayanacaqlar

## V20 yenilikləri
- Avtobus salonunda görünən oturacaqlar, sürücü və sərnişin fiqurları.
- Marşrut yollarının kənarında avtobus dayanacaqları, sığınacaq, lövhə və gözləyən sərnişinlər.
- AI avtobusları dayanacaqlarda qısa müddət dayanır.
- Piyada rejimində dayanmış avtobusa yaxınlaşıb E düyməsi ilə minmək mümkündür. Avtobusa mindikdən sonra onu idarə etmək olur; E ilə düşmək mümkündür.
- Trafikdə avtobusların sayı artırıldı.
- Oyunçunun idarə etdiyi əsas avtomobil `assets/r8.fbx` faylından Audi R8 modeli ilə əvəz edilir.

## İşə salmaq (Windows)
1. ZIP-i yeni qovluğa çıxart.
2. Qovluqda PowerShell aç.
3. `py -m http.server 8000` yaz.
4. Chrome-da `http://localhost:8000` aç.
5. PowerShell pəncərəsini bağlama.

## Qeyd
Trafik avtomobilləri mövcud Three.js geometriyaları ilə lokal qurulur; orijinal istehsalçı CAD/GLB modelləri bu paketə daxil deyil. Xarici model serverinə qoşulma mümkün olmadıqda belə avtomobillər görünür.


## Yeni avtomobillər və toqquşma düzəlişi
- Trafikə Lamborghini Aventador Roadster, Auburn 851 Speedster (1935), 2025 Kuhl Racing A90 GR Supra və Spy Hypersport modelləri əlavə edildi.
- Avtomobillər arasında toqquşma yalnız real OBB kəsişməsi yarandıqda və əvvəlki kadrda artıq təmas olmadığı halda qeydə alınır; yaxın paralel keçidlər qəza sayılmır.


## Online multiplayer və brauzerdə yayımlama

Layihə Node.js + WebSocket serveri ilə işləyir. Eyni server həm oyunun fayllarını yayımlayır, həm də `/ws` üzərindən oyunçuların mövqelərini paylaşır.

### Lokal test
1. Node.js 20+ quraşdır.
2. Bu qovluqda `npm install` və sonra `npm start` işlət.
3. Brauzerdə `http://localhost:3000` aç. Multiplayer-i yoxlamaq üçün eyni linki iki ayrı brauzer pəncərəsində aç və **ONLINE QOŞUL** düyməsinə bas.

### İnternetə yerləşdirmə
Bu ZIP-i tam şəkildə aç və içindəki `Baki_1_1` qovluğunu GitHub repozitoriyasının kökünə yüklə (yəni repozitoriyada `Baki_1_1` qovluğu görünməlidir). Render-də **New → Web Service** seçib həmin repozitoriyanı qoş. `render.yaml` avtomatik olaraq Root Directory-ni `Baki_1_1`, Build Command-u `npm install`, Start Command-u `npm start` kimi təyin edir. Əl ilə qurursansa, eyni dəyərləri yaz. Yayımlandıqdan sonra verilən HTTPS linkini dostlarınla paylaş. WebSocket bağlantısı avtomatik WSS istifadə edəcək.

Qeyd: Multiplayer hazırda oyunçuların maşın mövqeyini və istiqamətini sinxronlaşdıran ilkin versiyadır; trafik, tapşırıqlar, pul və fizika serverdə sinxron deyil. Server işləmədən brauzer oyunu təkoyunçu rejimində açılır.


### Bağlantı problemi üçün yoxlama
Yayımlandıqdan sonra Render servisinin statusu **Live** olmalıdır. Əvvəlcə `https://SENIN-SERVISIN.onrender.com/healthz` ünvanını aç: cavabda `ok:true` görünməlidir. Sonra oyunu həmin `https://...onrender.com` ünvanında aç və **ONLINE QOŞUL** düyməsinə bas. Oyundakı WebSocket ünvanı eyni host üzərindən avtomatik `wss://.../ws` olur. Render Free servisi bir müddət istifadə edilməyəndə yuxuya gedə bilər; ilk açılış bir az gecikə bilər.
\n\n### Online çat\nOyunçu adı ilə daxil ol və sağ yuxarıdakı ONLINE ÇAT bölməsindən eyni serverdəki oyunçulara mesaj göndər. Chat üçün serverin `chat` WebSocket mesajlarını dəstəkləyən bu versiyası deploy edilməlidir.\n

## V21 — Bakı City Life Expansion

### Yeni şəhər obyektləri
- Böyük Bakı Şəhər Hospitalı: qəbul, təcili yardım şöbəsi, reanimasiya/sağalma palataları, çarpayılar, həkimlər, tibb bacıları və Baş Cərrah.
- Xəstəxana həyətində üç təcili yardım avtomobili, qırmızı-ağ kuzov, işıq siqnalları və yaxınlaşanda eşidilən elektron siren.
- Xəstəxanada `E`/`F` ilə müayinə, sağalma və avtomobil təmiri menyusu.
- Böyük Baku Əyləncə Parkı: dönmə çarxı, roller-coaster, düşmə qülləsi, karusel, bumper-car zonası, yemək köşkləri, turistlər, skamyalar, ağaclar və itlər.
- Futbol, voleybol və basketbol meydançalarında hərəkət edən oyunçu NPC-ləri.
- Rams Park-da ayrıca futbolçu girişi və meydançanın ətrafında əlavə mühafizəçilər.
- Piyada Bakı Polisi: polis forması, patrul, oğru NPC-lərinin təqibi və saxlanması.

### Sürüş və qaydalar
- Tüstü hissəcikləri maşınların arxa hissəsindən görünür; zədələnmiş oyunçu maşınında tüstü tündləşir.
- Bütün cərimələr sabit `-30 ₼`-dir.
- Avtomobilin maksimal sürəti 200 km/saat olaraq saxlanılıb.
- Piyada normal hərəkət edir, `Shift` və mobil `QAÇ` düyməsi ilə sprint maksimum 50 km/saatdır.
- Bəzi avtobuslar üstü açıq ikimərtəbəli variantda yaradılır; üst göyərtədə oturacaqlar və sərnişinlər var.
- AI avtobusların hədəf sürəti 90 km/saatdır; marşrut, svetofor və qarşıdakı maneə yoxlaması yenə işləyir.
- Ağac və işıq dirəkləri avtomobil üçün maneədir; toqquşmada obyekt yıxılır və avtomobil zədələnir.

### İdarəetmə
- `W`/`↑`: qaz; `S`/`↓`: əyləc/geri; `A`/`←`: sola; `D`/`→`: sağa.
- `Shift` (və mobil `QAÇ`): piyada sprinti.
- `E`: maşından en/min, `F`: istifadə/qarşılıqlı əlaqə, `C`: kamera, `M`: xəritə, `Space`: əl əyləci.
- Hospital yaxınlığında piyada ikən `F` ilə hospital menyusu açılır.

### Texniki qeydlər
- Xəstəxana və əyləncə parkı oyundakı xəritə koordinatlarında yaradılan əlavə oyun obyektləridir; bu əlavələr rəsmi şəhər GIS məlumatı deyil.
- Polis davranışı və attraksionlar oyun simulyasiyasıdır; server-tərəfli multiplayer AI sinxronizasiyası hələ yoxdur.
- Siren və stadion qol səsi Web Audio ilə yaradılır; brauzer icazəsi üçün oyunçu ilk dəfə ekrana/klaviaturaya toxunmalıdır.
- Sintaksis, arxiv bütövlüyü və obyekt/fayl siyahısı yoxlanılmalıdır; real brauzer/cihaz oynanış testi ayrıca tələb olunur.


## V21.1 — Son düzəlişlər
- Roller-coaster vaqonuna trek əyrisi bağlandı; attraksion artıq dövr etməlidir.
- Təcili yardım sireni yalnız dispetçer çağırışı aktiv olanda və ya xəstəxananın yaxınlığında işləyir; əvvəlki timer yoxlaması düzəldildi.
- Ağac və işıq dirəyi toqquşması aşağı sürətdə də obyektin yıxılmasına və avtomobil zədəsinə səbəb olur.
- Bakı Polisi və mühafizəçilərin formalarına görünən `BAKI POLİSİ` nişanı əlavə edildi.
- Bakı Mega Əyləncə Parkı 320 x 240 metr ölçüyə genişləndirildi; böyük attraksion və bumper-car zonaları avtomobil toqquşma sahələrinə əlavə edildi.
- Oyunçu 220 km/saat-a qədər sürə bilər; 200 km/saat-dan yuxarı sürət pozuntusu cərimələnir. Bütün cərimələr `-30 ₼` olaraq qalır.

## Test qeydi
`node --check script.js`, `node --check server.js` və ZIP CRC bütövlüyü yoxlanılır. Bu, real brauzer renderi və multiplayer şəbəkə sınağını əvəz etmir.

- Əyləncə parkının əsas girişində hasarın orta hissəsində piyada keçidi açıq saxlanıldı.


## V21.2 — Donma/performance düzəlişi

- Real-time shadow map söndürüldü; bu, çoxsaylı bina və stadion obyektlərində GPU yükünü azaldır.
- Renderer antialias söndürülüb, başlanğıc pixel ratio masaüstündə maksimum 1.0, telefonda 0.85-dir.
- FPS 27-dən aşağı düşərsə render ölçüsü avtomatik azaldılır.
- 557 min üzlü şəhər mesh-ində hər üçbucağı şəffaf/pəncərə qruplarına ayıran sinxron `glazeWindows()` əməliyyatı ləğv edilib. Mənbə vertex rəngləri saxlanılır.
- Xarici yüksək poliqonlu trafik FBX/GLB modellərinin klonlanması dayandırılıb; şəhərin yerli, daha yüngül avtomobil modelləri istifadə olunur.
- Audi R8 modeli ilk səhnə açıldıqdan sonra idle/delay ilə yüklənir; başlanğıcda standart avtomobil görünür.
- Stadion azarkeşləri PC-də 620, mobil telefonda 220 instansiyaya endirilib.
- Trafik AI 20 Hz, şəhər sakinləri 15 Hz, stadion simulyasiyası 20 Hz, minimap 10 Hz yenilənir; oyunçu idarəetməsi və render hər frame işləyir.
- Runtime xətası render dövrünü tam dayandırmır və ilk xətanı ekranda xəbər verir.

## İşə salmaq
Bu multiplayer layihədir: Node.js 20+ tələb olunur. PowerShell-də `npm.cmd install`, sonra `npm.cmd start` yazın. Chrome-da `http://localhost:3000` açın.
