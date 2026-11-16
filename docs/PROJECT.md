# Loren Space

Projeler, kod tabanları ve çalışma konuları için, düğüm ve bağ türlerini kullanıcının kendisinin tanımladığı düz metin `.space` diyagramları: `loren` CLI'si ve omp skill'i ile omp bu diyagramları okur ve büyütür; Loren'in kendi tarayıcı tuvalinde (`loren serve`) ve DevDeck+ telefonunda canlı görünür ve düzenlenir.

> Durum: güncelleme mülakatı tamamlandı (2026-11-16, 11 konu). v5 turu (ortak tuval paketi, tarayıcı tuvali, alt alanlar, `loren serve` + `/space`, ortak dosya kilidi, DevDeck+ geçişi) **kodda yapıldı**; bu belge onu "var" olarak anlatır, her iddia dosya yoluyla. Sıradaki inşa turu **v6 "omp masada"** ve bu güncellemede kararlaşan düzeltmelerdir; inşa edilecek her şey "YAPILACAK" ile işaretli. `/strictly-docs`'un önceki belgesiz çözümleri (eski `MISSING.md`) kullanıcıya soruldu ve ilgili bölümlere işlendi. *Ajan kararı* işaretliler Decisions'ta toplu. Belge kendi kendine yeter: kaynak planlama belgeleri (`archive/VISION.md`, `archive/DRAFT.md`) buraya işlenip `docs/archive/`'e taşındı; `README.md`, `FORMAT.md` ve `STUDY.md` projenin ürün belgeleri olarak yerinde kalır, içerikleri buraya da yazıldı. `/strictly-docs` yalnız bu belgeden inşa eder.

## Amaç ve kullanıcılar

Kaynak: `archive/DRAFT.md`, `archive/VISION.md`, `FORMAT.md`, `STUDY.md` ve kullanıcı cevapları.
- **Amaç:** UML ve Mermaid'de damgalar (düğüm türleri) ve kurallar sabittir; burada **kullanıcı kendi sözlüğünü** tanımlar: `kind` (ad; `shape`: box, round, circle, diamond, hex, note, store, pill; `color`: c1–c6 ve muted, accent, success, warning, error; ikon; tipli `fields`) ve `link kind` (ad; yön `->`, `<->`, `--`; ok biçimi filled, open, none, diamond; çizgi solid, dashed, dotted; etiket; izin verilen `from`/`to` türleri; `acyclic`; `route`: curved, straight, orthogonal). Kurallar hata değil **yumuşak uyarı**dır: ihlal bir uyarı rozeti gösterir, hiçbir şeyi engellemez. Tek grafik, çok görünüm (canvas, outline, table, lanes, path) — diyagram türleri ayrı dosyalar değil. Depolama düz metindir: git'te diff'lenir, ajan elle düzenleyebilir.
- **Neden "şema değil, masa":** salt şema kutu ve oktan ibarettir; eksik bıraktıkları: **malzeme** (not, kod, resim, PDF, çizim, cevap), **yer** (yakın/uzak, kümeler, bölgeler), **derinlik** (kutunun içine girince küçük bir dünya), **canlılık** (çalışan, bozulan, biten, şu an değişen şeyler), **üzerinde çalışılan yüzey** (omp ile birlikte), **hikâye** (nasıl ve hangi sırayla büyüdüğü). Kartlar malzemeyi, serbest yerleşim yeri, alt alanlar derinliği bugün karşılamaya başlar; canlılık, omp masada, çizim → görev, atlas, zaman ve lensler Yol haritası "Sonra"da.
- **omp'nin işi (ortak yazar):** alanı okur; damga/düğüm ekler; toparlar (tidy); seçileni veya bir frame'i açıklar, frame'i tek düğüme özetler; kuralları çalıştırıp düzeltme önerir; etiketleri kapatıp sınav yapar; `loren apply` ile yazar; Mermaid, SVG/PNG, Markdown dışa aktarır. Ayrıca repoyu haritalar (kodu okuyup Service/Module düğümleri kurar), PDF/ders notunu kavram haritasına çevirir, tarif edilen türü/paketi icat eder.
- **Uzun vadeli hedef (keşif; kararlaşmadı):** "odalar atlası" — Loren, içinde düşünülen bir dünya; her oda bir **masa**, kullanıcı + omp + gerçek proje aynı yüzeyde, her derinlikte ve her zaman diliminde. Katmanlar: (1) **atlas** — Ompsidian grafiği, her nokta bir oda, üzerinden uçup birine inilir; (2) **oda** — sonsuz masa, üstünde kutu değil *malzeme* (not, kod, resim, PDF sayfası, el yazısı, omp'nin düzenli kartları), konum anlam taşır; (3) **derinlik** — her kart bir kapı, içine girince küçük oda (projenin içinde parser, bölümün içinde teorem); (4) **canlılık** — bazı kartlar gerçek şeylere pencere (testler, git, omp'nin şu anki işi, oynanabilir küçük model); (5) **omp masada** — planı, soruları, bulguları, kararları kart olarak masaya düşer; haritacı çizer, iş arkadaşı taşır/yorumlar, rehber gezdirir; (6) **niyet eyleme döner** — çizim veya kesikli kart bir dilek, "bunu inşa et" deyince görev olur, bitince düzleşir; (7) **zaman** — her oda nasıl değiştiğini hatırlar, geri sarılır veya tur oynatılır; (8) **lensler** — aynı oda harita, zaman çizgisi, pano, tablo, outline veya öğrenme yolu olarak. Her yerde değişmeyen: **tek dünya, tek dosya biçimi, oda başına tek omp**; her yön bu dünyada bulunmanın bir yolu, ayrı bir özellik değil. Kullanıcı "hepsi" dedi (kaynak: `archive/VISION.md`); hangi katmanın ne zaman geleceği Yol haritası'nda.
- Kullanıcı: önce tek kişi (sahibi). Sonra başkaları da **kendi kurulumlarıyla**, kendi PC + telefonlarında kullanabilmeli (kullanıcı cevabı). Aynı alanda gerçek zamanlı ortak çalışma hedef değil. Sonuç: kişiye özel yollar (`~/projects/...`, `~/.omp`) varsayılan olabilir ama sabit kodlanmamalı; kurulum ve belgeler başkasının makinesinde de çalışacak şekilde yazılmalı.
- Tuval: bugün yalnız DevDeck+ telefonunda. Başkalarının da kullanabilmesi için Loren'in **kendi PC tarayıcı görüntüleyicisi** olacak (kullanıcı cevabı); DevDeck+ tuvali de kalır.
- Dört kullanım eşit ağırlıkta, aynı alanda bir arada: **anlamak** (proje/kod haritası), **düşünmek** (omp ile ortak masa), **yapmak** (çizim → görev → kod), **öğrenmek** (çalışma modu). Bunlar ayrı modlar değil; aynı `.space` dosyası ve aynı tuvalde, paketler ve kart türleriyle bir arada çalışır (kullanıcı cevabı; kaynak: `archive/VISION.md`). Yeni bir özellik diğer üçünden birini bozmamalı.
- omp'nin üç rolü, aynı alanda (kaynak: `archive/VISION.md`): **haritacı** — çizer ve büyütür, keşfedilmemiş bir şeyin iç katmanlarını yakınlaştırınca kurar; **masadaki iş arkadaşı** — ayrı bir sohbet değil, aynı masada ikinci el: planı, açık soruları, bulguları, kararları masaya bırakır, kullanıcı taşır/üstünü çizer/bağlar, o geri okur; **rehber** — odayı gezdirir ("auth akışını anlat", "beni buradan geçir").

## Kapsam: içinde / dışında

Bu depoda yapılanlar (v1–v5; v1–v4 kaynağı: `archive/DRAFT.md` "Built so far"; v5 koddan):
- **v1 — biçim ve CLI:** `.space` biçimi, kayıpsız ayrıştırıcı/yazıcı, paketler (`software`, `project`, `study`), uyarı denetimleri, op'lar, otomatik yerleşim, Mermaid dışa aktarımı: `src/spacedoc.ts` (+ `bun test`). `loren` CLI: `check, fmt, new, show, apply, tidy, mermaid, packs, study, guide` (v5'te `serve` eklendi): `bin/loren.ts`, `install.sh` ile `~/.local/bin/loren`.
- **v1 — tuval ve depolama:** telefon tuvali (tür, bağ, frame, paket, denetimler, `progress`, "Ask omp") DevDeck+ taşma menüsünden "Space"; daemon depolaması `devdeck.py` (`space_list/get/put/layout/delete`, rev kontrolü).
- **v2 — kök klasör ve ajan:** alana `root` (proje klasörü); alan başına ayrı omp terminali (`space_agent`, çıkarsa sürdürülür, sohbet çubuğundan değiştirilir); tuvalde katlanır sohbet çekmecesi; tüm alan veya çoklu seçim (düğüm, bağ, frame; uzun basış) hakkında soru; tek dokunuşla Explain / Expand / Work on it / Check against code; PC düzenlemelerinin canlı itilmesi (`space_watch` → `space_changed`, ~0.5 sn) ve yeni düğümlerin parlaması; yeni alanda "map the project now"; kod tabanını küçük adımlarla haritalayan skill.
- **v3 — her omp terminalinden açma:** alanı PC'deki omp'den `/space`, telefondan `/space` + oturum menüsü açar, o omp alanın ajanı olur; sohbet DevDeck'in tam sohbet penceresidir (yeniden boyutlandırılabilir); kesişmeyi en aza indiren katmanlı tidy, uzun bağlara büküm noktası (`loren tidy`); alan ve bağ türü başına çizgi stili (curved/straight/elbows).
- **v4 — oturum başına alan:** ilk kullanımda `~/spaces/<proje>/` altında, oturumun klasörü `root` olacak şekilde bir alan; Space, oturum menüsü, telefondaki `/space` ve omp'deki `/space` onu doğrudan o omp ile açar; alan listesi ve "New space" sayfası kalktı.
- **Çalışma modu ("sis ve sınır"):** gizli plan (`.plan`), hazır konular (fringe), sisli `Door`'lar, `Check`'ler, geçit kuralı, `Wonder`'lar, `Far` komşular, yanma izi: `src/study.ts`, `loren study`, tasarım `STUDY.md` (kuralları Veri: çalışma modu).
- **Skill ve kurulum:** `skill/SKILL.md` omp'ye alanı nasıl büyüteceğini anlatır (küçük adımlar, 8–25 düğüm, kartlar, çalışma döngüsü; v5'te alt alanlar ve `loren serve`); `install.sh` `bun install --frozen-lockfile` çalıştırır, `loren`'i `~/.local/bin`'e, skill'i `~/.omp/agent/skills/loren-space`'e, omp eklentisini `~/.omp/agent/extensions/loren`'e bağlar (`PI_CODING_AGENT_DIR` omp klasörünü değiştirir), `~/spaces` oluşturur; `uninstall` bağları ve `node_modules`'u siler, alanlar kalır. `README.md` (ürün belgesi) önkoşulları, kurulumu, `/space`, `loren serve` ve geliştirme komutlarını anlatır.

**v5.1 — ortak tuval paketi loren_ai'de** (kullanıcı cevabı; yapıldı: `src/canvas/`). Tuval çizimi ve etkileşimi (önceden `../devdeck-plus/web/src/spaceview.ts` ve `web/src/space.ts`'nin alanla ilgili kısmı) ve `spacedoc.ts` bu depoda; DevDeck+ ile Loren tarayıcı tuvali **aynı kodu** kullanır. Elle kopyalama bitti (`devdeck-plus/web/src/spacedoc.ts` ve `spaceview.ts` silindi); DevDeck+ paketi `../devdeck-plus/web/package.json` içinde `"loren-space": "file:../../loren_ai"` ile içe aktarır. DevDeck+'a özgü kısımlar (telefon yerel köprüsü, daemon WebSocket mesajları, DevDeck sohbet penceresi) DevDeck+'ta kalır ve paketin `SpaceHost`/`ChatHost` arayüzü üzerinden bağlanır (Yapı).

**v5.2 — Loren tarayıcı tuvali** (kullanıcı cevabı; yapıldı: `web/`, `loren serve`): PC tarayıcısında açılan, DevDeck+ telefon tuvalinin **tam karşılığı**: kaydır/yakınlaştır, seçim ve çoklu seçim, düğüm/bağ/frame/kart ekleme-düzenleme-silme, tür ve bağ türü düzenleyici, paket seçimi, uyarılar, yeniden boyutlandırma, çizim kalemi (ink), tidy ve çizgi stili, PC'deki değişikliklerin canlı gelmesi, omp sohbeti (seçime göre soru, Explain/Expand/Work on it/Check against code), çalışma modu kartları (subject, door, check, wonder, far; kartta cevaplama, iz/trail). Davranış referansı DevDeck+ telefon tuvali (`../devdeck-plus/README.md` "Space"); ikisi aynı `src/canvas/` kodunu çalıştırır. Girdi: fare + klavye (tekerlekle yakınlaştırma, sürükleme, kısayollar) **ve** dokunma (tek parmak kaydır, iki parmak yakınlaştır, uzun basış = çoklu seçim/ekleme menüsü), mobil görünüm alanına uyumlu (kullanıcı cevabı). Sunucu yalnız `127.0.0.1` olduğundan dokunma dokunmatik ekranlı PC'lerde kullanılır; telefonda tuval DevDeck+'tadır (kullanıcı cevabı 2026-11-16: ağdan erişim gerekmez).

**v5.3 — alt alanlar ("kapılar")** (kullanıcı cevabı; yapıldı: `src/subspace.ts`, `src/canvas/trail.ts`, `src/canvas/panel.ts`): bir düğüm başka bir `.space` dosyasını açabilir; bu, şemanın eksik bıraktığı **derinlik**tir — bir kart kendi başına bir oda olur, içine girilir, tuvalin üstünde breadcrumb (iz yolu) ile geri çıkılır, her seviye kendi düğüm/bağ/frame'lerini taşır. Her türdeki düğüm, türü bildirmese de yerleşik `space` alanıyla bir alt alan taşıyabilir; yol kartların `src`/`path`'i gibi göreli, `~/...` veya mutlak olabilir ve başka bir projenin alanını da gösterebilir (atlasa giden yol). İçine girildiğinde tuval o dosyayı yükler; alt alanı olan düğümde rozet, hedefi bulunamayan düğümde kırık bağ rozeti görünür. CLI ve omp skill'i bunu bilir: `loren check` kırık yolu uyarır, `loren new` alt alanı oluşturur. Ayrıntılar Veri ve Akışlar bölümlerinde. (kaynak: `archive/VISION.md` "Doors")

**v5.4 — `loren serve` + omp `/space` bağlantısı** (kullanıcı cevabı; yapıldı: `src/server/`, `omp-ext/loren/`): `loren serve` tek başına çalışan yerel sunucu (Bun HTTP + WebSocket): tarayıcı tuvalini sunar, alan dosyalarını okur/yazar, değişiklikleri izleyip iter, sohbeti bir omp'ye iletir. Bağlı oturum yoksa sohbet için kendisi `omp --mode rpc-ui` başlatır (onay istekleri tarayıcıya gelsin diye; Riskler). omp'de `/space` yazılınca (loren'in omp eklentisi) o oturum çalışan sunucuya bağlanır ve alanın ajanı olur; sunucu kapalıysa başlatır.

**v5.5 — ortak dosya kilidi** (kullanıcı cevabı; yapıldı: `src/lock.ts`, `bin/loren.ts`, `src/server/store.ts`, `../devdeck-plus/devdeck.py` `space_file_lock`): kuralları Riskler'de.

**`/space` komutunun sahibi Loren** (kullanıcı cevabı; yapıldı): tek bir `/space` var, Loren'in omp eklentisinde (`omp-ext/loren/index.ts`). Oturumun alanını tarayıcıda açar; DevDeck+ kuruluysa (kontrol soketi `$XDG_STATE_HOME/devdeck-plus/ctl.sock` veya `DEVDECK_CTL` varsa) `space_open` isteğiyle telefona da gönderir (`omp-ext/loren/open.ts`). DevDeck+'ın kendi `/space` komutu (`omp-ext/devdeck/space.ts`) silindi.

**v6 — omp masada (sonraki tur, YAPILACAK)** (kullanıcı cevabı, 2026-11-16: bu turun kapsamı yalnız bu; "çizim → görev" ve sonrası Yol haritası "Sonra"da kalır). omp işini sohbet çekmecesine akıtmak yerine masaya kart olarak bırakır, bulgularını ilgili oldukları şeyin yanına koyar; kullanıcı kartları taşır, üstünü çizer, bağlar, cevaplar; omp bunu geri okur — beyaz tahtada birlikte düşünmek gibi, ayrı bir sohbet değil aynı masada ikinci el (kaynak: `archive/VISION.md` §4 "A thinking surface you share with omp"):
- **Beş masa kartı türü** (kullanıcı cevabı): **todo** (plan/yapılacaklar: adımlar, her adım işaretlenebilir), **ask** (soru: omp sorar, kullanıcı kartın üstünde cevaplar), **finding** (bulgu: omp'nin kodda/kaynakta bulduğu şey), **decision** (karar: seçilen şey + gerekçesi), **risk** (dikkat edilecek, bozulabilecek şey). Adlar, çalışma modunun `.plan` dosyası ve `study` paketinin `Question` türüyle karışmasın diye `plan`/`question` değil (kullanıcı cevabı). Alanları ve yerleri Veri bölümünde; akışları Akışlar'da.
- **Kartları ikisi de koyar** (kullanıcı cevabı): omp `loren` CLI ile; kullanıcı tuvalin ekle menüsünden. Kullanıcının koyduğu kartı omp görür (ör. kullanıcının soru kartını omp cevaplar, karar kartına uyar).
- Ortak tuval (`src/canvas/`) değiştiği için kartlar hem tarayıcı tuvalinde hem DevDeck+ telefonunda aynı çalışır; DevDeck+ tarafında yalnız paket güncellenir (yeni daemon mesajı gerekmedikçe).
- Kapsam dışı (bu tur): çizim → görev, canlı kartlar, atlas, zaman/tur, lensler, PDF kartları, flashcard.

Bu depoda olmayanlar (kalıcı):
- DevDeck+ telefon uygulaması ve PC daemon'u (`devdeck.py`: `space_*` depolama, `space_watch`, oturum başına alan, ortak kilit): `../devdeck-plus`. DevDeck+ ortak tuval paketini `package.json` bağımlılığı olarak alır (bugün `"loren-space": "file:../../loren_ai"`; git adresi Open questions'ta; kullanıcı cevabı).
- Aynı alanda gerçek zamanlı çok kullanıcılı ortak çalışma.

Henüz yapılmayanlar (sıra Yol haritası'nda; kullanıcı yalnız "Sonra" adımlarının **sırasını** sabitledi, içerikleri keşif):
- **Lensler:** aynı verinin başka görünümleri — *outline* (ağaç), *table* (bir türün tüm düğümleri, alanları sütun), *path* (`prereq_of` bağlarına göre sıralı öğrenme yolu); *lanes* (sıra/zaman şeritleri) de sayılır. Lens değiştirmek veriyi kopyalamaz; aynı dünyanın başka açısıdır (kaynak: `archive/DRAFT.md`).
- **Flashcard / aralıklı tekrar:** düğüm alanlarından üretilen kart (ön = etiket, arka = seçilen alan), aralıklı tekrar takvimiyle sorulur.
- **Quiz / notlama:** ajan grafiğin parçalarını maskeler, kullanıcı yeniden kurar, sonuç notlanır (bugünkü `Check` kartları bunun ilk hâli).
- **PDF kartları:** PDF sayfası/dosyası tuvalde kart olarak görünür, ajan ondan alıntı yapar; bugünkü kart türleri yalnız `note`, `image`, `code`, `weblink`.
- **Çizim → görev, canlı kartlar, atlas, zaman/tur, lensler:** her birinin ne olduğu ve hangi kararları beklediğiyle Yol haritası "Sonra"da.
- **Ağdan (LAN) erişim yok** (kullanıcı cevabı 2026-11-16): tarayıcı tuvali yalnız aynı bilgisayardan (`127.0.0.1`) açılır; telefonda tuval için DevDeck+ yeterli. Tarayıcı tuvalinin dokunma desteği dokunmatik ekranlı PC'ler içindir.

## Yapı: modüller ve bağlar

Hepsi koddan (v5 sonrası). Paket: `package.json` `name: "loren-space"`, `type: module`; `exports`: `.` → `src/spacedoc.ts`, `./study` → `src/study.ts`, `./canvas` → `src/canvas/index.ts`; `bin: loren`. DevDeck+ paketi `package.json` bağımlılığı ile alır (kullanıcı cevabı).

| Modül | Yol | Görev |
|---|---|---|
| spacedoc | `src/spacedoc.ts` | Tokenizer + `parse`/`print` (kayıpsız, yorumlar korunur), `PACKS` (software, project, study), `resolve` (Model + uyarı/hata `Diag`), `applyOp` (op'lar), `autoPlace`/`tidyLayout`/`pruneLayout` (yerleşim), `toMermaid`, `summary`; yerleşik `space` alanı (`SPACE_FIELD`, `SPACE_FIELD_DEF`). Bağımlılıksız; DOM'a ve dosya sistemine dokunmaz. |
| study | `src/study.ts` | `startStudy, fringe, door, reveal, check, grade, pass, wonder, answer, far, status`; geçit kuralı `gateMissing`. `spacedoc`'a bağlı. |
| subspace | `src/subspace.ts` | Saf metin işi: `defaultSubspaceRef` (`<üst stem>/<düğüm id>.space`), `resolveSpaceRef` (göreli/`~`/mutlak → mutlak yol), `subspaceText` (yeni alt alanın metni). CLI, sunucu ve tuval paylaşır. |
| lock | `src/lock.ts` | Ortak dosya kilidi `NAME.space.lock` (Riskler). |
| protocol | `src/protocol.ts` | `loren serve` WebSocket mesaj tipleri (tarayıcı ↔ sunucu, eklenti ↔ sunucu), `DEFAULT_PORT = 7357`, `server.json` tipi. |
| canvas (ortak tuval) | `src/canvas/` | DevDeck+'tan taşınan çizim + etkileşim: `spaceview.ts` (canvas 2D çizim, isabet testi), `panel.ts` (alan paneli, menüler, "Open inside", breadcrumb), `sheets.ts` (tür/bağ/düğüm düzenleyicileri), `study.ts` (çalışma kartları), `chat.ts` (sohbet çekmecesi, "About" şeridi, mesaj sarma), `trail.ts` (breadcrumb yığını), `pending.ts` (bekleyen op'ların yeni metne yeniden uygulanması), `ui.ts`/`dom.ts`/`canvas.css` (Panel, Sheet, menü, toast, ikonlar, stiller), `host.ts` (arayüzler), `index.ts` (giriş). Bağımlılıksız. |
| server | `src/server/` → `loren serve` | `cli.ts` (argümanlar, tek örnek), `app.ts` (Bun HTTP + WebSocket, `/`, `/app.js`, `/app.css`, `/ws`, `/health`, belirteç/`Host`/`Origin` denetimi), `store.ts` (kilit + rev kontrollü okuma/yazma, varlık, dosya okuma), `watch.ts` (değişiklik izleme ve itme), `agents.ts` (alan başına omp: bağlı `/space` oturumu veya kendi `omp --mode rpc-ui` süreci, sohbet günlüğü, onay kartları), `paths.ts` (erişim kuralları), `state.ts` (`server.json`, `agents.json`), `testkit.ts` (testler için süreç içi sunucu). |
| web | `web/` | Tarayıcı uygulaması: `index.html`, `main.ts` (`WsSpaceHost`: `SpaceHost`'u WebSocket ile uygular, geri çekilmeli yeniden bağlanır, `mountSpace` çağırır; `?space=` yoksa karşılama sayfası), `chat.ts` (`WsChatHost`: sohbet görünümü, markdown, onay kartları), `app.css`, `build.ts` (`Bun.build` → `web/dist/`). |
| omp eklentisi | `omp-ext/loren/` | `index.ts` (`/space` komutu, oturum notu), `session-space.ts` (oturum alanını bulur/oluşturur), `server.ts` (`loren serve`'ü bulur/başlatır), `bridge.ts` (sunucuya WebSocket, `agent_hello/event/bye`), `relay.ts` (oturum olaylarını `ChatEvent`'e çevirir, `agent_prompt`'u oturuma iletir), `open.ts` (tarayıcıyı açar, DevDeck+'a `space_open`). |
| loren CLI | `bin/loren.ts`, `bin/loren` (sh → `bun loren.ts`) | `check, fmt, new, show, apply, tidy, mermaid, packs, study, guide, serve`; yazmalar kilit içinde `atomicWrite` (tmp + rename); `apply` sonrası yerleşimi budar ve yeni düğümleri yerleştirir; `check` kırık alt alanı uyarır. |
| skill | `skill/SKILL.md` | omp'nin alanları nasıl büyüteceği (küçük adımlar, 8–25 düğüm, kartlar, çalışma döngüsü, alt alanlar, `loren serve`). |
| install | `install.sh` | Kurulum bölümü. |

**Tuval giriş noktası** (`src/canvas/index.ts`): `mountSpace(element, host, path, agent?, onClose?)` → `SpaceHandle { path; open(path, agent?); remoteChanged(path); useAgent(target); persistNow(); close() }`. `element` tam yükseklikte bir kutudur, panel onun içine kayar; `agent` alanın çalışacağı omp, `onClose` kullanıcı tuvali kapatınca çağrılır.

**`SpaceHost`** (`src/canvas/host.ts`; tuvalin dış dünyadan istediği her şey; kullanıcı onayladı: DevDeck+ daemon mesajlarının birebir karşılığı, böylece telefonda davranış değişmez; depolama semantiği daemon'un `do_space_*` mesajlarıyla aynı, rev = `sha1(içerik)[:12]`):
- `get(path, have?)` → `{path, rev, lrev, text?, layout?, unchanged?}` (elindeki rev'ler güncelse yalnız `unchanged`); `put(path, base, text)` → `{rev}` (`base: null` yeni alan oluşturur; varsa `exists`); `layout(path, patch)` → `{lrev}` (`nodes`/`edges`/`ink` birleştirilir, `null` girdiyi siler, `routing` verilirse çizgi stilini ayarlar); `asset(path, name, base64)` → `{src}` (`<stem>.assets/`'e, alan dosyasına göre göreli); `remove(path, base)`; `read(path)` → `{path, size, mime?, kind: text|image|binary, text?, data?, truncated?}`; `exists(path)`; `watch(path|null, onChange)`.
- Ortam: `online()`, `errorText(e)`, `cacheGet/cachePut` (cihazdaki son kopya), `prefGet/prefSet` (küçük senkron tercihler: alan başına görünüm, çekmece durumu), `homeDir()`, `openUrl`, `openFile` (`.space` dosyası alan olarak açılır), `copyText`, `onHide(fn)` (sayfa gizlenince kaydet), `chat: ChatHost`.
- Hata: `HostError(message, code)`, `code` ∈ `stale` (rev ilerledi), `gone` (dosya yok), `exists`, `busy` (kilit), `""`.

**`ChatHost`**: `ensureAgent(path, {target?, fresh?})` → `{target, state: running|started|created, cwd}`; `attach(body, strip, agent, decorate)` (sohbet görünümünü host çizer: görünüm `strip`'in önüne, yazma kutusu arkasına; yazılan mesaj `decorate`'ten geçer: tuval alanı, breadcrumb'ı ve seçimi ekler); `detach()`; `status(agent)` → `{title, ready, state: ""|working|asking}`; `send(agent, text)` (ajan başlarken kuyruklanır); `setDraft(agent, text)`; `menu(agent, path)` → ek menü satırları. Çekmece, "About" şeridi ve mesaj sarma tuvalindir.

**DevDeck+ geçişi yapıldı** (kullanıcı cevabı): `devdeck-plus/web/src/spacedoc.ts` ve `spaceview.ts` silindi; `web/src/space.ts` artık `loren-space/canvas`'ı içe aktaran adaptördür ve `SpaceHost`'u daemon mesajlarıyla (`space_get/put/layout/watch/agent/asset`, `read`) uygular; `omp-ext/devdeck/space.ts` silindi. Telefondaki davranış değişmedi (`devdeck-plus/README.md` "Space"). **Ortak UI parçaları tek kopya Loren'de** (kullanıcı onayladı): Panel, Sheet, menü, toast, ikonlar ve stiller `src/canvas/ui.ts`, `dom.ts`, `canvas.css`'te; DevDeck+ `web/src/ui.ts`/`util.ts` bunları yeniden dışa aktarır, `web/build.ts` `canvas.css`'i `app.css`'in önüne ekler, böylece renkler (tema) host'un kalır.

**v6 eklemeleri — omp masada (YAPILACAK)**:

| Modül | Yol | Görev |
|---|---|---|
| masa kartı türleri | `src/spacedoc.ts` `BUILTIN_SRC` | Beş kart türü **her alanda hazır**, `note`/`image` gibi; paket gerekmez (kullanıcı cevabı). Adları ve alanları Veri bölümünde. |
| desk | `src/desk.ts` (yeni; `src/study.ts` deseni) | Saf işlevler: kart koyma (kartı oluşturur, ilgili düğüme bağlar), todo adımını işaretleme, ask kartını cevaplama, üstünü çizme, `status` (masada ajanın henüz görmediği değişiklikler). `spacedoc`'a bağlı; dosya sistemine dokunmaz. Paket `exports`'a `./desk` eklenir. |
| loren CLI | `bin/loren.ts` `case "desk"` | `loren desk ...` alt komutları (kullanıcı cevabı: özel komutlar + durum listesi; tam liste Akışlar'da). Yazmalar diğer komutlar gibi kilit içinde. |
| ortak tuval | `src/canvas/` (yeni `desk.ts` + `spaceview.ts`, `panel.ts`, `sheets.ts`) | Kartların çizimi, todo adımı işaretleme, ask kartında cevap kutusu, üstünü çizme, ekle menüsünde beş tür. Telefon ve tarayıcı aynı kodu alır. |
| skill | `skill/SKILL.md` | omp'ye masa kartlarını ne zaman ve nasıl koyacağını, `loren desk status`'u ne zaman okuyacağını anlatan bölüm. |
| belgeler | `FORMAT.md`, `README.md` | Yeni kart türleri ve `loren desk`. |

## Akışlar

Akışlar 1–8 bugün var (koddan); "YAPILACAK" işaretli paragraflar ve 9 (v6) inşa edilecek.

1. **omp bir alanı büyütür** (var): omp → `loren apply FILE '<op JSON>'` → `parse` → `applyOp` → `resolve`; yeni hata varsa hiçbir şey yazılmaz → `atomicWrite(.space)` → `pruneLayout` + `autoPlace` → `atomicWrite(.space.layout)` (`bin/loren.ts` `case "apply"`). Değişmez.
2. **Tuval canlı görür** (var): DevDeck+ daemon açık alanı ~0.5 sn'de bir `stat` eder (`SPACE_WATCH_S`), değişince `space_changed` iter. `loren serve` aynısını yapar (`src/server/watch.ts`): izlenen her alanın `.space` ve `.space.layout`'unu 500 ms'de bir `stat` ile yoklar (dosya izleyici değil: Linux ve macOS'ta aynı, atomik yeniden adlandırmayı kaçırmaz), değişince izleyen bağlantılara `space_changed` iter; tuval yeniden çizer, yeni düğümler bir an parlar.
3. **Tuvalden düzenleme** (var, `src/canvas/panel.ts`): tuval metni kendisi değiştirir (`applyOp`), tüm metni dayandığı rev ile kaydeder (`host.put(path, base, text)`). Diskteki kopya ilerlemişse (ör. omp `loren apply` çalıştırdı) yazma `stale` ile reddedilir; tuval yeni metni alır ve **kaydedilmemiş op'larını üstüne yeniden uygular** (`src/canvas/pending.ts`). Rev içerik hash'idir (`sha1[:12]`); sunucu ve daemon eski `base` ile gelen yazmayı reddeder.
   **Bağlantı yokken** (kullanıcıya anlatıldı, onaylandı): dosyalar hep PC'dedir (`~/spaces/...`). Telefon tuvali PC'ye ulaşamazsa (laptop kapalı, ağ yok; `host.online()` yanlış) cihazda saklanan son kopyayı (`cacheGet("sp:<yol>")`: metin, rev'ler, yerleşim, bekleyen op'lar) gösterir, düzenlemeleri bekleyen op olarak tutar (sayfa gizlenince ve 600 ms sonra `persistNow` ile cihaza yazar) ve bağlantı dönünce gönderir; arada PC'de değişiklik olduysa yukarıdaki yeniden uygulama çalışır. Tarayıcı tuvali PC'nin içinde çalıştığı için PC ile birlikte kapanır; yeniden bağlanınca (`WsSpaceHost` geri çekilmeli yeniden bağlanma) aynı yoldan devam eder.
   **Kapanış bildirimi** (kullanıcı onayladı): `mountSpace`'in isteğe bağlı `onClose`'u kullanıcı tuvali kapatınca çağrılır; DevDeck+ adaptörü böylece tutamacı bırakır. Panelin bağlanacağı eleman da isteğe bağlıdır (varsayılan `#app`, `src/canvas/ui.ts`).
4. **Oturum alanı açma** (var, `omp-ext/loren/index.ts`, `session-space.ts`): omp'de `/space` (Loren eklentisi; alt ajanda çalışmaz, kimliği olan oturum gerekir) → alan `~/spaces/<proje>/<oturum id>.space` (`<proje>` oturum klasörünün adı); yoksa oluşturulur: `space "<proje>"`, `root "<oturum klasörü>"`, `use software` (`devdeck.py` `space_for` ile aynı kural, kullanıcı cevabı) → `loren serve` çalışmıyorsa başlatılır → oturum alanın ajanı olarak sunucuya bağlanır → tarayıcıda açılır → DevDeck+ kontrol soketi varsa `space_open {path}` ile telefona da gönderilir. Oturuma alan dosyasını adlandıran bir not düşülür (`NOTE_TYPE = "loren-space"`), böylece "alan" o dosya demektir.
   **Dosya adı: tam oturum kimliği** (kullanıcı cevabı 2026-11-16; YAPILACAK — bugün kod ilk 8 karakteri kullanıyor): `<oturum id>` oturum kimliğinin **tamamı**dır, böylece iki oturum hiçbir zaman aynı dosyaya düşmez. Eski dosyalar için geriye dönük bulma (kullanıcı cevabı): tam adlı dosya yoksa ama eski kısa adlı `<ilk 8 karakter>.space` varsa o kullanılır (yeniden adlandırılmaz); ikisi de yoksa tam adla yeni dosya oluşturulur. Aynı kural hem Loren eklentisinde (`omp-ext/loren/session-space.ts`) hem DevDeck+ daemon'unda (`devdeck.py` `space_for`) uygulanır; tam kimlikle çakışma olmadığından daemon'un `-2` son eki kalkar.
5. **Sohbet** (tarayıcıya eklenir): tuvalde soru (tüm alan veya seçim için) → sunucu → alanın ajanı: bağlı `/space` oturumu varsa ona (eklenti mesajı oturuma kullanıcı mesajı olarak iletir, cevabı akış olarak sunucuya geri yollar), yoksa sunucunun başlattığı `omp --mode rpc-ui --cwd <root>` sürecine. Mesaja alan dosyası, root ve seçim (`About: node ...`) eklenir (`skill/SKILL.md` "Messages from the phone" biçimi). Cevap akış olarak tuvalin sohbet çekmecesine gelir; omp'nin onay istekleri onay kartı olur.
   **Bağlı oturumda kopma ve oturum değişimi** (kullanıcı onayladı, `omp-ext/loren/bridge.ts`, `index.ts`): eklenti sunucuya WebSocket ile bağlıdır; bağlantı kopukken oturumdaki olaylar tarayıcıya gitmez ve sonradan da gönderilmez (tampon/geri oynatma yok). Eklenti geri çekilerek yeniden dener; her denemede `server.json`'dan adresi ve belirteci yeniden okur (yeniden başlatılmış sunucuyu da bulur; yanıt veren sunucu yoksa başlatır) ve bağlanınca yalnız `agent_hello` gönderir. omp başka bir oturuma geçerse bağ kapanır (`agent_bye`), tarayıcı sohbeti sunucunun kendi omp'sine döner; yeni oturumun alanın ajanı olması için orada `/space` yeniden yazılır. Aynı oturumda ikinci `/space` eski bağın yerine geçer.
   **Bağ neden kopar:** terminalde omp'yi kapatmak (oturum biter), omp içinde başka bir oturuma geçmek (yeni konuşma veya eski bir konuşmayı açmak), `loren serve`'ün kapanıp yeniden başlaması, laptopun uyuyup uyanması. İlk ikisinde bağ kalıcı olarak kapanır; son ikisinde eklenti kendiliğinden yeniden bağlanır.
   **Bağ kapandıktan sonra sohbet** (kullanıcı onayladı, `src/server/agents.ts`): tarayıcıdan gelen bir sonraki mesajda sunucu kendi `omp --mode rpc-ui` sürecini başlatır ve **yeni bir konuşma** açar (terminaldeki konuşmanın geçmişini bilmez; alan dosyasını ve kartları görür). Bağlı oturum `agents.json`'a yazılmaz. Alan başına tek ajan olduğu için `space_agent.target` (başka ajan seçimi) yok sayılır; bağlı oturum varken `fresh` ("New conversation") da yok sayılır.
   **Tarayıcı kapanınca** (kullanıcı onayladı, `src/server/app.ts` `close`): yalnız o tarayıcı bağlantısının izlemesi ve sohbet aboneliği kalkar. Terminal oturumu alanın ajanı olarak bağlı kalır, `loren serve` çalışmaya devam eder, konuşma bellekte tutulur; tarayıcı yeniden açılınca `chat_history` geçmişi geri getirir.
   **Bağlı oturumun izin istekleri** (kullanıcı cevabı 2026-11-16; YAPILACAK — bugün eklenti izin isteğini hiç iletmiyor, gelirse kart `unsupported` hatası veriyor: `omp-ext/loren/relay.ts`, `src/server/agents.ts`): terminale bağlı oturumda omp bir araç için izin isterse tarayıcıda da görünür ve **tarayıcıdan da cevaplanabilir**; terminal ve tarayıcıdan ilk gelen cevap geçerlidir, diğer taraftaki soru kapanır. Yol: eklenti `tool_approval_requested` olayında `ui_request` (onay kartı: araç adı + komut/özet, Approve/Deny) gönderir, `tool_approval_resolved` olayında `ui_done` gönderir; tarayıcının cevabı sunucudan eklentiye yeni bir `agent_ui_answer {path, answer}` mesajıyla gider ve eklenti onu omp'ye iletir. **Önce omp API'si kontrol edilir** (kullanıcı cevabı): omp'nin eklenti API'si bekleyen bir araç onayını dışarıdan cevaplamaya izin vermiyorsa (bugünkü belgelerde yalnız plan incelemesi için `resolvePlanReview` var) kart **düğmesiz bir haber kartı** olur: "Terminalde izin bekliyor: <araç> <özet>"; terminalde cevaplanınca kart kendiliğinden kalkar. Hangi yolun seçildiği `README.md`'ye ve skill'e yazılır.
6. **Çalışma döngüsü** (var): `study new` (alana `use study` + `Subject` kartı + boş plan) → omp gizli planı `.plan`'a kurar (`Concept` düğümleri, `prereq_of` bağları, frame'ler bölge; *grow* modunda plan boş başlar ve `loren apply FILE.plan` ile büyür) → `fringe` (planı önkoşulları bilinen, henüz açılmamış Concept'ler) → `door` (sisli kapı, üzerinde teaser sorusu) → kapıda tahmin kartı (`type: guess`; geçide sayılmaz) → `reveal` (kapı `Concept` olur, bölgesinde, bilinen önkoşullarına bağlanır) → `check` (soru kartı) → kartta cevap (`reply`) → `grade` (passed/not_yet + `feedback`) → `pass` (geçit kuralı, Veri: çalışma modu). Kart cevabı tuvalde `reply` alanına yazılır ve ajana mesaj olarak gider; ajanın geri bildirimi kartın `feedback` alanında görünür.
7. **Alt alana girme** (yeni, kullanıcı cevabı): seçili düğümün kartında **"İçine gir"** düğmesi. Düğümün alt alanı yoksa ilk basışta boş bir alt alan dosyası oluşturulur (yeri ve bağlantısı Veri bölümünde), üst alanın `root`'u ve `use` paketleri kalıtılır, düğüm ona bağlanır; varsa doğrudan açılır. Tuvalin üstünde breadcrumb (ör. `Auth › API`); bir öğeye dokunmak o seviyeye döner, geri tuşu bir üst seviyeye çıkar. Alt alanı olan düğüm tuvalde bir rozetle gösterilir. omp aynı şeyi CLI ile yapabilir (Veri bölümündeki alan + `loren new`).
   **Kırık bağda** (kullanıcı onayladı, `src/canvas/panel.ts` `openInside`): düğümün `space` yolu bir dosyaya çözülmüyorsa "Open inside" bir "Create it again?" onay penceresi açar; evet denirse aynı yola boş bir alt alan (aşağıdaki varsayılan metinle) yazılır ve açılır, hayır denirse hiçbir şey olmaz.
   **Düğmenin yeri** (kullanıcı onayladı, `src/canvas/panel.ts`, `sheets.ts`): "Open inside" her düğümün kartında vardır: kutular, `note`/`image`/`code`/`weblink`, çalışma kartları ve v6 masa kartları dahil. Düğüm düzenleyicide `space` alanı yalnız düğümde zaten varsa düzenlenebilir; yoksa onu "Open inside" oluşturur.
   **Alt alandayken dosyası silinirse** (kullanıcı cevabı 2026-11-16; YAPILACAK — bugün tuval tamamen kapanıyor): tuval breadcrumb'da bir üst seviyeye döner ve "This space was deleted" bildirimi (toast) gösterir; silinen seviye izden düşer. Silinen dosya izin en üst seviyesiyse (üstü yoksa) tuval eskisi gibi kapanır. DevDeck+ telefonunda da aynı (ortak kod).
   **Dışarıdan açılınca iz** (kullanıcı onayladı, `src/canvas/trail.ts` `openCrumb`, `SpaceHandle.open`): host bir alanı dışarıdan açtığında (`/space`, DevDeck+ Files, `space_open`, kod kartından `.space` dosyası) iz baştan başlar ve yalnız o dosyayı gösterir; dosya zaten izde bir seviyeyse iz o seviyeye kısalır, altındakiler düşer. "Open inside" ise izin sonuna ekler (`pushCrumb`; izde olan dosyaya dönmek de o seviyeye kısaltır, A → B → A döngüsü serbest).
8. **Alt alanın ajanı** (kullanıcı cevabı: her alt alana ayrı omp oturumu): alt alanın sohbetindeki ilk mesajda, sunucu (veya DevDeck+'ta daemon, bugünkü `space_agent` gibi) o alt alan için ayrı bir omp oturumu başlatır, çalışma klasörü alanın `root`'u. Oturum alan dosyası başına kaydedilir ve sonraki açılışlarda yeniden kullanılır / sürdürülür. *Ajan kararı:* ilk mesaj alt alan dosyasını ve üst alan dosyalarının yolunu (breadcrumb sırası) adlandırır; ajan bağlamı gerekirse oradan okur.
9. **omp masada** (v6, YAPILACAK; kullanıcı cevapları 2026-11-16):
   - **omp ne zaman kart koyar** (kullanıcı cevabı: kendiliğinden): alanla bağlı çalışırken (`/space` bağlı oturum ya da tuval sohbetinin ajanı) omp iş yaptıkça uygun kartı bırakır: çok adımlı bir işe başlarken **todo**, kodda/kaynakta bir şey bulunca **finding**, bir seçim yapınca **decision** (+ gerekçe), bozulabilecek/dikkat isteyen bir şey görünce **risk**; kullanıcıya bir şey soracaksa sohbet yerine **ask** kartı. Kural `skill/SKILL.md`'de yazılır. Kart, ilgili olduğu düğüm(ler)e bağlanır ve onun yanına yerleşir (`autoPlace` yeni düğümü bağlı komşusunun yanına koyar); hiçbir düğümle ilgili değilse *ajan kararı*: alanın `desk` frame'ine ("Desk"; yoksa oluşturulur) girer.
   - **omp'nin komutları** (`loren desk`, *ajan kararı* adlar; kullanıcı cevabı: özel komutlar + durum listesi): `loren desk put FILE todo|ask|finding|decision|risk "etiket" [--on NODE,...] [--body "..."] [--steps "a|b|c"] [--why "..."] [--options "a|b|c"] [--many] [--level low|medium|high] [--source "yol:satırlar"]` (kartı `by: omp` ile oluşturur, `--on` düğümlerine `about` bağıyla bağlar, kimliği yazdırır) · `loren desk step FILE CARD N done|open` (todo adımı, 1'den sayılır) · `loren desk answer FILE CARD "metin"` (kullanıcının koyduğu ask kartını omp cevaplar) · `loren desk strike FILE CARD [--undo]` · `loren desk status FILE` (açık kartlar ve `seen: false` olan kartlar, her biri neyin değiştiğiyle; okununca `seen: true` yazılır). Hepsi kilit içinde yazar; alan biçimleri Veri'de.
   - **Kullanıcının hareketleri** (tuvalde; telefon ve tarayıcı aynı): todo adımını işaretlemek/kaldırmak, sahibini/tarihini düzenlemek, ask kartında cevap yazmak veya seçenek seçmek (çalışma modu check kartındaki cevap kutusunun aynısı), kartın üstünü çizmek/geri almak, ekle menüsünden beş türden birini koymak (`by: user`), kartı bir düğüme bağlamak, kartı taşımak, kartı silmek.
   - **omp nasıl öğrenir** (kullanıcı cevabı: her değişiklikte hemen haber): yukarıdaki her hareket kaydedildikten sonra tuval alanın ajanına kendiliğinden bir sohbet mesajı gönderir (kullanıcı yazmış gibi; `ChatHost.send`), biçim: `[Space <dosya> · root <root>]` satırı, ardından `Desk: <ne oldu>` satır(lar)ı, ör. `Desk: answered ask a_auth "JWT kullan"`, `Desk: ticked step 2 of todo t_migrate`, `Desk: struck finding f_cache`, `Desk: added decision d_db "Postgres" (by user)`, `Desk: linked risk r_lock -> api`, `Desk: moved finding f_cache next to db`. *Ajan kararı:* 2 sn içinde art arda gelen hareketler tek mesajda toplanır (ör. üç adım hızlıca işaretlenirse bir mesaj); ajan o sırada çalışıyorsa mesaj `ChatHost.send` kuyruğunda bekler. `loren desk status` aynı bilgiyi toplu verir (kaçan mesaj, yeni oturum).
   - **Biten kartlar** (kullanıcı cevabı: yerinde kalsın, soluk görünsün): cevaplanmış ask, bütün adımları işaretli todo ve üstü çizilmiş kart yerinde kalır, tuvalde soluk (düşük opaklık) ve küçültülmüş çizilir; dokununca normal boyutta açılır. Silinmez, arşive taşınmaz; temizlik elle (silme) yapılır.

## Veri

| Dosya | İçerik | Kim görür |
|---|---|---|
| `NAME.space` | Anlam: `space`, `root`, `use`, `kind`, `link`, `node`, kenarlar, `frame` (`FORMAT.md`) | tuval + omp |
| `NAME.space.layout` | JSON: `nodes` (x, y, w, h), `edges` (büküm noktaları), `ink` (çizim), `routing` | tuval + omp |
| `NAME.plan` | Gizli çalışma planı (aynı biçim) | yalnız omp; tuval asla yüklemez |
| `NAME.assets/` | Fotoğraflar, çizim cevapları | tuval + omp |
| `~/spaces/<proje>/<oturum id>.space` | omp oturumu başına alan (Akışlar 4) | tuval + omp |

Kurallar (kaynak: `FORMAT.md`): kimlikler harf/`_` ile başlar, anahtar kelimeler kimlik olamaz; alan tipleri `text md number bool enum list ref url code date`; kayıt kanoniktir, `#` yorumları korunur, `{ }` içindeki yorumlar korunmaz. Hatalar tuvali salt okunur açar, uyarılar engellemez. Bu kurallar değişmez.

**İfadeler** (satır başına bir tane; `;` de ayırır; kaynak: `FORMAT.md`):
- `space "Başlık"` — alanın başlığı; `root "~/projects/auth"` — alanın anlattığı proje klasörü (isteğe bağlı); `use software, study` — paketler.
- `kind Queue { shape: store; color: c4; fields { broker: enum(kafka, nats)!  retention: number } }` — kendi türün; `!` zorunlu alan (eksikse uyarı). Aynı adlı kendi `kind`/`link` tanımı paketinkini değiştirir.
- `link publishes { arrow: open; style: dashed; from: [Api]; to: [Queue]; acyclic: true; route: curved }` — `from`/`to` yalnız izin verilen türler (uyuşmazsa uyarı), `acyclic` döngüde uyarı, `route` o bağ türünün çizimi.
- `node api: Service "Auth API" { owner: "sabetay" }`; türsüz düğüm `note` olur: `node idea "Rate limit?"`.
- Bağlar: `api -publishes-> q` (tipli) veya `api --> idea "maybe"` (düz, etiketli).
- `frame identity "Identity" { api q }` — grup; üyeleri frame olabilir, kendini içeren frame hatadır.
- Değerler: `"metin"`, `"""çok satırlı"""`, sayı, `true`/`false`, çıplak sözcük (enum değeri, düğüm referansı), liste `[a, "b", 3]`.

**Kartlar** (`card:` alanı taşıyan tür etiket değil malzeme gösterir; bu dördü her zaman vardır):

| tür | alanlar | tuvalde ne görünür |
|---|---|---|
| `note` | `body: md` | etiket başlık, altında gövde metni |
| `image` | `src!`, `caption` | `src`'deki resim — göreli, `~/...` veya mutlak yol; web URL'si yok |
| `code` | `body: code`, `lang`, `path`, `lines` | `body` ya da `path`'teki dosyanın `lines` (`"10-40"`) satırları |
| `weblink` | `url!`, `title` | başlık ve site; telefonda *Open* açar |

Telefonla çekilen resimler alanın yanına, `<ad>.assets/` klasörüne gider.

**Yerleşim** (`NAME.space.layout`, JSON; tuval yazar): `nodes` (merkez `x`, `y`; yeniden boyutlandırılan kutu/kartta `w`, `h`), `edges` (uzun bağların büküm noktaları, tidy yazar), `ink` (serbest çizim: kimlik → `{pts: [x0, y0, x1, y1, …], color, w}`, alan koordinatlarında, her şeyin üstünde çizilir), `routing` (alanın varsayılan çizgisi: `curved` varsayılan, `straight`, `orthogonal`; bağ türünün `route`'u `routing`'i yener). `loren tidy` katmanlı yerleştirir (bağlar en az kesişsin), yeniden boyutlandırılmış boyutları korur; bir kutuyu taşımak bağlarının büküm noktalarını düşürür; sketch tidy ile taşınmaz.

**Paketler** (`src/spacedoc.ts` `PACKS`): `software` — Service, Module, Entity, Actor, Event, Store / calls, depends_on, owns, emits, reads, writes · `project` — Goal, Task, Milestone, Risk, Decision, Person / blocks, part_of, owned_by, decided_by · `study` — Concept, Example, Question, Source, Exercise / prereq_of, explains, example_of, contradicts, cites. `note`, `image`, `code`, `weblink` her zaman vardır. Çalışma türleri `progress: enum(unseen, learning, known)` taşır; tuval bunu renkli nokta olarak gösterir.

**Denetimler** (`loren check` / `resolve`): **Hata** — sözdizimi, aynı kimliğin iki kez kullanılması, bilinmeyen `kind`/`link`/paket/bağ ucu, frame'in kendini içermesi; tuval dosyayı salt okunur açar. **Uyarı** — zorunlu alan eksik, yanlış tipte değer, türün bildirmediği alan (yerleşik `space` her türde serbest), `from`/`to` uyuşmazlığı, `acyclic` bağda döngü; gösterilir, engellemez.

**op'lar** (`loren apply FILE '<op>'`; JSON nesnesi veya dizisi): `addNode`, `setNode`, `renameNode`, `deleteNode`, `addLink`, `setLink`, `deleteLink`, `addFrame`, `setFrame`, `deleteFrame`, `setKind`, `setLinkKind`, `deleteKind`, `deleteLinkKind`, `setTitle`, `setRoot`, `use`. `addNode` kimliği verilmezse etiketten üretir; `setNode` alanları `fields` ile değiştirir, `null` değer alanı siler; `setLink` `newKind`/`reverse` ile bağı yeniden yazar. JSON'da çıplak sözcük (enum değeri, şekil, renk, düğüm referansı) `{"sym":"sözcük"}` olarak yazılır, düz string tırnaklı metindir.

**Yeni: alt alan bağı** (kullanıcı cevabı):
- Her türdeki düğüm yerleşik bir `space` alanı taşıyabilir (`text`; tür bildirmese de uyarı vermez, `card`/`progress` gibi her türe açık): `node api: Service "API" { space: "auth/api.space" }`.
- Yol, düğümün bulunduğu `.space` dosyasına göre göreli, `~/...` veya mutlak olabilir (kartların `src`/`path` kuralıyla aynı). **Herhangi bir `.space`** gösterilebilir; başka bir projenin oturum alanı da (atlasa doğru).
- "İçine gir" ile oluşturulan varsayılan yer: üst alanın adında klasör, düğüm kimliğiyle: `auth.space` içindeki `api` → `auth/api.space`; daha derinde `auth/api/handler.space`. Yeni dosya: `space "<düğüm etiketi>"`, üstün `root`'u, üstün `use` paketleri.
- Hedef dosya yoksa: `spacedoc.ts` dosya sistemine dokunmadığı için kontrol `loren check` ve host tarafındadır (kullanıcı onayladı, `bin/loren.ts` `report`, `src/spacedoc.ts` `SPACE_FIELD_DEF`). `loren check` yalnız **uyarı** verir, biçimi `FILE:LINE: warning: <düğüm id>: space: file not found: <yazılan yol> (<çözülmüş mutlak yol>)`; yine `ok` yazar ve çıkış kodu 0'dır. Değer tipi `text`: tırnaksız çıplak sözcük de text sayılır (`space: auth`), sayı/bool/liste tip uyarısı verir; bir tür `space`'i kendisi başka tiple bildirse de yerleşik kural önce gelir. Tuval düğümde kırık bağ rozeti gösterir, "Open inside" "Create it again?" diye sorar (Akışlar 7).
- Varlık sorgusu (`SpaceHost.exists`, kullanıcı onayladı): `loren serve`'de ayrı `space_exists` mesajı var (`src/protocol.ts`); DevDeck+ daemon'una yeni mesaj eklenmedi, adaptör (`../devdeck-plus/web/src/space.ts`) `space_get` ister ve `gone` hatası gelirse dosyayı yok sayar.
- Döngü (A → B → A) yasak değil; breadcrumb her girişte yığına ekler, aynı dosya ikinci kez açılırsa o seviyeye döner.
- Op'lar: mevcut `setNode` ile `fields.space`; ek bir op gerekmez. `loren new` ile oluşturulur. Çalışma modunun `Door` türü (sisli kapı) ayrı kavramdır; biçimde "door" sözcüğü alt alan için kullanılmaz.

**v6: masa kartları** (YAPILACAK; kullanıcı cevapları 2026-11-16; tür adları kullanıcı cevabı, alanlar ve sözdizimi *ajan kararı*). `src/spacedoc.ts` `BUILTIN_SRC`'ye eklenir, her alanda hazırdır (paket gerekmez). Küçük harfli adlar, `project` paketinin `Decision`/`Risk` kutularından ayrıdır (onlar diyagram kutusu, bunlar masa kartı); çalışma modunun `.plan` dosyası ve `study` paketinin `Question` türüyle karışmasın diye plan kartı `todo`, soru kartı `ask` adını taşır (kullanıcı cevabı):

| tür | `card:` | alanlar | tuvalde |
|---|---|---|---|
| `todo` | todo | `steps: list` (adımlar), `body: md` | başlık + adım listesi, her adımda işaret kutusu; adımın sahibi ve tarihi sağda, tarihi geçmiş ve işaretsiz adım kırmızı |
| `ask` | ask | `prompt: md!`, `options: list`, `select: enum(one, many)`, `reply: md`, `answered: bool` | soru, seçenekler, altında cevap; cevap kutusu çalışma modu check kartınınkiyle aynı |
| `finding` | finding | `body: md`, `source: text` (`yol:satırlar`, `~/...` veya `http(s)` adresi) | başlık, açıklama, kaynak; dosya kaynağı *Open* ile kod görüntüleyicide, adres tarayıcıda açılır |
| `decision` | decision | `chosen: md!`, `why: md` | başlık, seçilen, "Why:" altında gerekçe |
| `risk` | risk | `body: md`, `level: enum(low, medium, high)` | başlık, açıklama; renk `level`'e göre (low muted, medium warning, high error) |

- **Ortak alanlar** (beşinde de): `by: enum(omp, user)` (kim koydu), `struck: bool` (üstü çizili), `seen: bool` (omp son değişikliği gördü mü; tuval kullanıcı her değiştirdiğinde `false` yazar, `loren desk status` okuyunca `true` yapar).
- **Todo adımı sözdizimi** (kullanıcı cevabı: adımlara kim/tarih eklensin): `steps` listesinin her öğesi bir metindir: `"[ ] Şemayı taşı @omp ~2026-12-01"`. `[ ]` / `[x]` işaret durumu, `@ad` sahibi (`@omp` veya kişi adı; isteğe bağlı), `~YYYY-MM-DD` bitiş tarihi (isteğe bağlı), geri kalanı adım metni. Tuvalde sahip ve tarih düzenlenebilir; `loren desk put --steps "a @omp ~2026-12-01|b"` aynı sözdizimini alır.
- **`about` bağ türü** (yerleşik): `card -about-> node`, noktalı çizgi, ok yok; bir kartı ilgili düğüm(ler)e bağlar, `autoPlace` kartı onların yanına koyar. Hiçbir düğüme bağlı olmayan kart `desk` frame'inde ("Desk") durur.
- **Biten kart** (soluk ve küçük çizilir, Akışlar 9): `ask` `answered: true`; `todo` bütün adımları `[x]`; herhangi bir kart `struck: true`.
- Örnek:
  ```
  node t_migrate: todo "Veritabanı geçişi" { steps: ["[x] Şemayı çıkar @omp", "[ ] Göç betiği @omp ~2026-12-01", "[ ] Elle doğrula @sabetay"]; by: omp; seen: true }
  node r_lock: risk "Kilit bayatlaması" { body: "5 sn'den uzun yazma kilidi kaybedebilir"; level: medium; by: omp; seen: true }
  t_migrate -about-> db
  r_lock -about-> lock
  ```

**Sunucu durumu** (var, `src/server/state.ts`; *ajan kararı*): `loren serve`'ün durumu `$XDG_STATE_HOME/loren/` (varsayılan `~/.local/state/loren/`) altında: `server.json` (port, pid, erişim belirteci), `agents.json` (alan dosyası → sunucunun başlattığı omp'nin oturum kimliği/oturum dosyası, alt alan ajanlarını `--resume` ile sürdürmek için; bağlı `/space` oturumları yazılmaz); YAPILACAK: `server.lock` (eşzamanlı başlatma kilidi, Kurulum) ve `chats/<sha1[:16]>.jsonl` (sohbet geçmişi, Riskler). Alan içeriği hiçbir zaman burada tutulmaz.

**Çalışma modu ("sis ve sınır")** — bugün var; tuval ve sunucu bunu bilmek zorunda (kaynak: `STUDY.md`, `src/study.ts`):
- **Fikir:** konunun tamamı baştan gösterilmez. omp bütün konuyu gizli bir planda tutar (`NAME.plan`, aynı biçim, `use study`); tuvalde yalnız bilinenler ve **fringe** (şimdi öğrenmeye hazır birkaç konu) görünür, fringe konuları **sisli kapı** (`Door`) olarak, üzerinde bir merak sorusuyla. İlerleme "yananlar" olarak görünür, asla "N'den x". Konu ancak geçit geçilince *bilinir* sayılır; merak izleri her zaman açıktır (geçide sayılmaz, kendi bölgesine büyüyebilir); arada ufuk komşusu (`Far`) kartı düşer.
- **Türler ve alanlar:** `Subject` (kart subject; `about`, `strictness: gentle/normal/strict`, `mode: plan/grow`, `done`: biten bölge frame kimlikleri; alanda bir tane) · `Concept` (daire; `progress`, `summary`, `first` (ilk tahmin), `mine` (son kendi açıklaması), `lit` (tarih), `order` (yanma sırası)) · `Door` (kart door; `teaser!`, `leads` gizli plan kimliği) · `Check` (kart check; `ask!`, `type: guess/explain/solve/apply/quiz/sketch`, `options`, `select: one/many`, `reply`, `status: open/passed/not_yet`, `feedback`, `on`) · `Wonder` (kart wonder; `answered`, `answer`; `wonders` frame'inde "Wonder wall") · `Far` (kart far; `body`, `from`).
- **Bağlar:** `prereq_of` (Concept → Concept, iki dosyada da), `opens` (Concept → Door), `checks` (Check → Concept). Kapıya bağlı `guess` kartı geçide sayılmaz.
- **Geçit kuralı** (`loren study pass` uygular; ajan atlayamaz): gentle 1 geçmiş check; normal farklı türde 2; strict farklı türde 3, biri `apply`, en az 2 ayrı günde. `--prior` (ilk sohbette zaten bilinenler) kuralı atlar.
- **Bölgeler:** Concept'lerden oluşan frame; açıldıkça oluşur (boş olmaz, tüm plan olmaz). Plandaki frame'in bütün Concept'leri bilinince bölge biter, frame kimliği `Subject.done`'a bir kez yazılır; `status` biten bölgeleri bu kuraldan raporlar, açık bölgede yalnız açılmış üyeler görünür — gizli üye veya sayı yok.
- **Komutlar:** `loren study new FILE --subject "S" [--about "..."] [--mode plan|grow] [--strictness gentle|normal|strict] [--root DIR]` · `status` · `fringe` · `door FILE ID "teaser"` · `reveal FILE ID` · `check FILE CONCEPT [--type T] "soru" [--options "a|b|c"] [--many]` · `grade FILE CHECK passed|not_yet ["geri bildirim"]` · `pass FILE CONCEPT [--prior]` · `wonder FILE "soru"` · `answer FILE WONDER "cevap"` · `far FILE CONCEPT "etiket" "gövde" [--from "..."]`.
- **Tuval davranışı (telefon; tarayıcı aynısı):** başlıkta "N yandı · M bölge bitti", toplam yok. Kartta cevaplama: seçenek tıklanır ve hemen gönderilir; yazılı cevap için tuvalin üstüne sabitlenmiş editör (klavye gizlemesin: Send, Sketch, Say it); cevap kartın `reply` alanına yazılır, ajana gider, `feedback` altında görünür. Yeni soru kartları kendiliğinden ekrana gelir, "soru bekliyor" rozeti geri getirir, tıklanamayacak kadar küçük kart önce yakınlaşır. Kapı → *Open this door* (omp yanına tahmin kartı koyar), Wonder → *Ask about it*, Concept → *Explain it back*. Menüde *Study settings* (strictness, mode) ve *My trail* (yanma sırası tarihlerle, ilk tahmin son açıklamanın yanında — gelişim aynası); ekle menüsünde *Wonder*; sohbette *What's next?*, *Quiz me*, *Something far away*.
- **Cesaretlendirme kuralları:** ileri değil geriye bak (yananların izi); bölgeler küçük (3–7 konu) ve kapanışta küçük kutlama; yeni konu "zaten ne biliyorsun" sohbetiyle açılır, bilinenler yanmış başlar; başarısız geçit "henüz değil" der, yeni açı ve ipucu verir, işe işaret eder (kişiye değil); ara sıra eski cevap yeni cevabın yanında gösterilir; omp sınavcı değil yol arkadaşıdır. Sıradaki kapılar 2–3 seçenek olarak, en hızlı gelişilen yere göre sıralanır.
- **Merak:** kapı başlık değil soru taşır, yarı emin olunan noktaya nişan alınır; cevaptan önce tahmin alınır (cümle, çizim, seçim); her soru "Wonder wall"a kart olur ve kendin cevaplayınca yanar; "peki ya..." yan iz açar; ara sıra `Far` komşu gelir (başka alandan aynı fikir, bir kişi, bir hikâye); kıvılcım küçük bir göreve ya da kendi projesine/hayatına bağlanır; anında tam cevap, bilgi seli, puan veya baskı yok.

## Dış bağımlılıklar ve servisler

- **Çalışma zamanı:** Bun (test edilen 1.4.4) + TypeScript (`bin/loren` → `bun loren.ts`, `tsconfig.json` `types: ["bun"]`). `package.json` (kilit: `bun.lock`, `bun install --frozen-lockfile`): `dependencies` `markdown-it` 15.0.3, `dompurify` 3.4.17, `highlight.js` 11.12.0 (yalnız tarayıcı sohbet görünümü, `web/chat.ts`); `devDependencies` `@types/bun` 1.4.3, `@types/markdown-it` 14.2.0, `playwright` 1.65.1 (uçtan uca testler, Chromium), `typescript` 7.0.2.
- **Bağımlılık kuralı** (kullanıcı cevabı): `spacedoc.ts`, `study.ts` ve ortak tuval (`src/canvas/`: çizim, etkileşim, kartlar, düzenleyiciler) **bağımlılıksız** kalır; yalnız tarayıcı API'leri (Canvas 2D, Pointer/Touch/Wheel olayları). Tek istisna sohbet görünümü: `markdown-it` 15.0.3, `dompurify` 3.4.17, `highlight.js` 11.12.0 (DevDeck+ ile aynı, sabit sürümler). Başka kütüphane eklenmez.
- **Tarayıcı paketi derleme** (var, `web/build.ts`): `Bun.build` ile `web/dist/` (`app.js`, `app.css` ve sayfa); `loren serve` açılışta gerekiyorsa derler (Kurulum) veya `bun run build`. `web/dist/` git'e girmez (`.gitignore`). v6 yeni bağımlılık eklemez.
- **omp:** skill'i okur, CLI'yi çağırır; `omp --mode rpc-ui` (sohbet + onay istekleri; `--mode text|json|rpc|rpc-ui`, `--cwd`, `--resume`); omp eklenti API'si (`@oh-my-pi/pi-coding-agent` `ExtensionAPI`: `registerCommand`, mesaj/araç olayları, `sendUserMessage`; `omp-ext/loren/`). Eklenti omp'nin içinde yüklenir, paket `package.json`'da yok; `tsconfig.json` `include` `omp-ext`'i kapsamaz, yani `bunx tsc -p .` eklentiyi denetlemez.
- **DevDeck+** (isteğe bağlı): telefon tuvali + PC daemon'u, ayrı depo `../devdeck-plus`; kontrol soketi `$XDG_STATE_HOME/devdeck-plus/ctl.sock` (veya `DEVDECK_CTL`), JSON satır protokolü, `space_open`. Loren DevDeck+ olmadan tam çalışır.
- **Tarayıcı:** güncel Chromium/Firefox masaüstü + mobil; ağ servisi veya bulut yok.

## Kurulum, çalıştırma, dağıtım

Hepsi var (koddan; kaynak ayrıca `README.md`):
- **Kurulum:** `./install.sh` (Bun yoksa hata verip çıkar): `bun install --frozen-lockfile`; `loren` → `~/.local/bin/loren`; skill → `$PI_CODING_AGENT_DIR/skills/loren-space`; omp eklentisi → `$PI_CODING_AGENT_DIR/extensions/loren` (varsayılan `PI_CODING_AGENT_DIR` = `~/.omp/agent`); `~/spaces` oluşturur. Hepsi çalışma kopyasına symlink; mutlak yol `cd ... && pwd -P` ile çözülür (macOS'ta `readlink -f` gerekmez). Yeni omp oturumları skill'i ve eklentiyi alır. `./install.sh uninstall` bağları ve `node_modules`'u siler; `~/spaces` kalır. Paketleme/sürüm yok.
- **`loren serve [--port N] [--open [FILE]]`** (`src/server/cli.ts`, `app.ts`): **yalnız `127.0.0.1`'e bağlanır** (kullanıcı cevabı). Varsayılan port 7357 (*ajan kararı*); doluysa sonraki boş port. Her başlatmada rastgele bir belirteç üretilir ve `server.json`'a yazılır; sunucu açılış URL'sini (`http://127.0.0.1:<port>/?t=<belirteç>`) yazdırır. `?t=` ile gelen ilk istek belirteci `loren_t` adlı `HttpOnly; SameSite=Strict` çereze taşır ve adres çubuğundan siler (302). Her istek belirteç (sorgu veya çerez) ister; `Host` `127.0.0.1:<port>`/`localhost:<port>` değilse ve WebSocket `Origin`'i aynı köken değilse 403 (*ajan kararı*: başka yerel süreçler ve DNS rebinding/CSRF'e karşı). Yollar: `/` (sayfa), `/app.js`, `/app.css`, `/ws` (WebSocket), `/health`. `--open` tarayıcıyı açar, `FILE` verilirse o alanla (`?space=<yol>`). Aynı kullanıcı için tek örnek: çalışan sunucu varsa yenisi başlamaz, onun adresini yazar.
- **Sunucu çalışıyor mu** (kullanıcı onayladı; `src/server/app.ts`, `state.ts`, `omp-ext/loren/server.ts`): `loren serve` ve `/space` eklentisi `server.json`'daki pid yaşıyorsa **ve** belirteçli `GET /health` (`{ok, pid, port}`) aynı pid ile cevap veriyorsa sunucuyu çalışıyor sayar; aksi hâlde yenisini başlatır (yeniden kullanılmış bir pid yanıltmaz).
- **Eşzamanlı başlatma** (kullanıcı cevabı 2026-11-16; YAPILACAK — bugün iki aynı anda başlatma iki sunucu açabiliyor, `server.json`'u sonuncusu yazıyor): başlatma, `src/lock.ts`'deki ortak kilit mekanizmasıyla `$XDG_STATE_HOME/loren/server.lock`'u tutarak yapılır: kilit alınır → "çalışıyor mu" kontrolü (yukarıdaki pid + `/health`) → çalışan varsa kilit bırakılır ve onun adresi kullanılır; yoksa port bağlanır, `server.json` yazılır, sonra kilit bırakılır. İkinci başlatıcı kilidi bekler (en çok 2 sn, sonra yeniden dener) ve ilkinin sunucusunu bulur. `loren serve` ve `/space` eklentisi aynı kilidi kullanır; sonuç: aynı kullanıcı için hep tek sunucu.
- **Tarayıcı paketinin yeniden derlenmesi** (kullanıcı onayladı; `web/build.ts` `webDistStale`, `src/server/app.ts`): `loren serve` açılışta `web/` ve `src/` altındaki en yeni kaynak dosyanın zamanını `web/dist/` içindeki `index.html`, `app.js`, `app.css`'in en eskisiyle karşılaştırır; kaynak daha yeniyse ya da çıktılardan biri yoksa derler. Böylece `git pull` sonrası elle derleme gerekmez.
- **Ev klasörü tarayıcıya** (kullanıcı onayladı; `src/server/app.ts`, `web/main.ts`): sunucu `index.html`'i gönderirken `<meta name="loren-home" content="<ev klasörü>">` ekler; `WsSpaceHost.homeDir()` bunu okur, tuval `~/...` yollarını onunla çözer.
- **omp'de `/space`** (`omp-ext/loren/server.ts`, `open.ts`): sunucuyu gerekirse arka planda başlatır ve tarayıcıyı `http://127.0.0.1:<port>/?space=<yol>&t=<belirteç>` ile açar (Linux `xdg-open`, macOS `open`).
- **Dağıtım** (kullanıcı cevabı): `git clone <depo> loren_ai && cd loren_ai && ./install.sh`; güncelleme `git pull` (+ bağımlılıklar değiştiyse `./install.sh` tekrar). npm yayını yok. `README.md` (ürün belgesi, var) ne olduğunu, önkoşulları (Linux/macOS, Bun, omp; DevDeck+ isteğe bağlı), kurulumu, `/space`, `loren serve`, "Open inside" ve geliştirme komutlarını (`bun test src`, `bun run e2e`, `bunx tsc -p .`) anlatır; v6'da `loren desk` ve masa kartları eklenir.
- **Desteklenen sistemler** (kullanıcı cevabı): Linux ve macOS. Windows yok. Tarayıcı açma Linux'ta `xdg-open`, macOS'ta `open`; durum dizini iki sistemde `$XDG_STATE_HOME/loren` yoksa `~/.local/state/loren`; dosya izleme `stat` yoklamasıyla (platformdan bağımsız).

## Test ve doğrulama

Bugün (koddan; 2026-11-16'da çalıştırıldı): **`bun test src` → 96 test, 9 dosya, hepsi geçti; `bun run e2e` → 8 senaryo geçti (~17 sn); `bunx tsc -p .` temiz.** `loren check FILE` her elle düzenlemeden sonra.
- **Mantık (`bun test src`)**: `src/spacedoc.test.ts` (ayrıştırma/yazma, resolve, op'lar, yerleşim, Mermaid, `space` alanı), `src/study.test.ts` (sınır, kapı, geçit, pass, wonder/far/status), `src/subspace.test.ts` (varsayılan yol `auth.space` + `api` → `auth/api.space`, iç içe, yol çözme, `loren check` kırık bağ uyarısı), `src/lock.test.ts` (kilit, bayat kilit, bekleme), `src/server/server.test.ts` (rev çakışmasında red ve güncel metin, itme, belirteç/`Host`/`Origin` reddi, tek örnek, port seçimi, erişim kuralları), `src/server/agents.test.ts` (rpc ajanı, onay kartları, günlük sınırı, boşta kapatma), `src/canvas/pending.test.ts` (bekleyen op'ların yeni metne yeniden uygulanması), `src/canvas/hit.test.ts` (isabet sırası düğüm → bağ → frame başlığı), `src/canvas/trail.test.ts` (breadcrumb yığını, döngü, dışarıdan açma).
- **Uçtan uca (`e2e/loren.test.ts`, Playwright + Chromium, yalnız geliştirme bağımlılığı)**: sunucu geçici bir klasörle süreç içinde (`startServer`, `src/server/testkit.ts`) başlar; senaryolar: (1) ekle/düzenle/bağla/frame/sil, dosya kanonik kalır; (2) kutu sürükleme ve kart boyutlandırma `.space.layout`'a x/y ve w/h yazar; (3) dışarıdan `loren apply` ~1 sn içinde tuvalde görünür; (4) aynı anda tuval ve CLI düzenlemesi ikisi de dosyaya girer; (5) "Open inside" alt alanı oluşturur, bağlar, breadcrumb geri götürür; (6) dokunma ile kaydırma, iki parmak yakınlaştırma, uzun basışla ekle menüsü; (7) check kartında seçeneğe dokunmak `reply`'ı yazar; (8) sohbet çekmecesi sahte omp'ye ulaşır ve bir onay kartını cevaplar. *Ajan kararı:* omp yerine `LOREN_OMP` ile verilen, rpc protokolünü konuşan sahte ajan (`e2e/fake-omp.ts`; gerçek model çağrısı yok); gerçek omp ile sohbet elle doğrulanır.
- **Testlerin tuvaldeki yeri bulması** (kullanıcı cevabı 2026-11-16; YAPILACAK — bugün tuval görünümünü salt okunur `data-view="x,y,k"` özniteliği olarak yayınlıyor, testler ekran koordinatını `.space.layout`'tan hesaplıyor; `src/canvas/spaceview.ts`, `e2e/loren.test.ts`): tuvale **testlere özel bir sorgu arayüzü** eklenir ve `data-view` kaldırılır. *Ajan kararı* biçim: `window.__lorenTest = { nodeRect(id), cardPartRect(id, part), linkMid(from, to, kind?), view() }`; dikdörtgenler sayfa (CSS piksel) koordinatında `{x, y, w, h}`, `part` check/ask kartının seçenekleri (`option:<i>`), cevap kutusu (`reply`) ve todo adımları (`step:<i>`) için. Arayüz yalnız sunucu test modunda başlatılınca var olur (`startServer({test: true})` sayfaya `<meta name="loren-test">` ekler; tuval o zaman `__lorenTest`'i kurar); normal kullanımda tanımsızdır. Uzun basış testte gerçek 700 ms beklenir.
- **DevDeck+**: kendi testleri ve `tsc` geçer; telefon davranışı `devdeck-plus/README.md` "Space" listesine göre elle kontrol edilir.
- **v6 ve bu güncellemedeki YAPILACAK'lar için eklenecek testler**: `src/desk.test.ts` (kart koyma + `about` bağı, todo adımı sözdizimi `[x] metin @sahip ~tarih` ayrıştırma/yazma, `status`'un görülmemiş değişiklikleri listeleyip `seen` yazması, biten kart kuralı); tuvalin hareket → `Desk:` mesajı üretimi ve 2 sn toplama; tam oturum kimliği + kısa adlı eski dosyayı bulma (`omp-ext/loren/session-space.ts` ve `devdeck.py` için); eşzamanlı iki `loren serve` başlatmasında tek sunucu; kilit tazeleme; sohbet geçmişinin yeniden başlatmadan sonra dönmesi; alt alandayken dosya silinince bir üst seviyeye dönüş. Uçtan uca: (9) omp `loren desk put` ile kart koyar, tuvalde ilgili düğümün yanında görünür; kullanıcı todo adımını işaretler ve ask kartını cevaplar, sahte omp'ye `Desk:` mesajı ulaşır; biten kart soluklaşır.
- **Gerçek omp ile test** (kullanıcı cevabı 2026-11-16; YAPILACAK): ayrı komut `bun run e2e:live` (`e2e/live.test.ts`), normal `bun run e2e`'ye girmez; **her inşa turu "bitti" sayılmadan önce çalıştırılır ve geçmelidir** (Yol haritası). `LOREN_OMP` verilmez, `PATH`'teki gerçek `omp --mode rpc-ui` kullanılır; `omp` yoksa testler "atlandı" diye çıkar. *Ajan kararı* senaryolar (geçici klasörde küçük bir proje + alan, her biri en çok 5 dk): (L1) tuval sohbetinden bir düğüm hakkında soru → çekmecede boş olmayan cevap gelir; (L2) "bu düğümü genişlet" → omp `loren apply` ile en az bir düğüm ekler, tuvalde görünür; (L3) v6: omp'den bir işi planlaması istenir → alana en az bir `todo` kartı (`by: omp`) düşer ve ilgili düğüme `about` ile bağlıdır; (L4) v6: kullanıcı tuvalde bir `ask` kartı koyar → omp `loren desk answer` ile cevaplar, kart `answered: true` olur. Cevapların içeriği değil, dosyadaki yapısal sonuç denetlenir (model çıktısı değişkendir).
- Komutlar: `bun test src` (mantık), `bun run e2e` (uçtan uca), `bunx tsc -p .` (tip; `omp-ext/` dahil değil).

## Riskler, güvenlik, kısıtlar

- **Eşzamanlı yazıcılar → ortak dosya kilidi** (kullanıcı cevabı; var: `src/lock.ts`, `bin/loren.ts` `locked`, `src/server/store.ts`, `../devdeck-plus/devdeck.py` `space_file_lock`). `loren` CLI (`loren study` dahil), `loren serve` ve DevDeck+ daemon bir alanın `.space`, `.space.layout` veya `.plan`'ını **oku-değiştir-yaz** boyunca `NAME.space.lock` kilidini tutar (`x.space`, `x.space.layout`, `x.plan` → `x.space.lock`). Kilit: `O_CREAT|O_EXCL` ile oluşturulan dosya, içinde `{pid, at}`; 5 sn'den eski veya pid'i ölmüş kilit bayat sayılıp silinir (*ajan kararı*); bir kilit ancak hâlâ silenin gördüğü içeriği taşıyorsa silinir (kenara adlandırılır, karşılaştırılır, değilse geri konur), böylece bayat kilidi temizleyen ile geç bırakan başkasının taze kilidini silmez. Kilit alınamazsa 50 ms aralıkla en çok 2 sn denenir, sonra hata `space is busy` (host kodu `busy`). Rev kontrolü (tuvalin `base`'i) kilidin içinde yapılır; atomik yazma (tmp + rename) korunur.
  - **Ayrıntılar** (kullanıcı onayladı): kilit tutan süreç çökerse kilit dosyası kalır, sonraki yazıcı ölü pid'i görüp hemen temizler; yeni bir alanın klasörü kilitten önce oluşturulur, varlık kontrolü ve yazma kilit içindedir.
  - **DevDeck+ daemon'da kilit sırası** (kullanıcı onayladı; `../devdeck-plus/devdeck.py` `space_file_lock`): daemon önce kendi iş parçacığı kilidini (`SPACE_LOCK`), sonra ortak dosya kilidini (en çok 2 sn bekleyerek) alır; dosya kilidi hiçbir zaman önce alınmadığı için iki kilit birbirini kilitleyemez.
  - **Uzun işte kilit tazeleme** (kullanıcı cevabı 2026-11-16; YAPILACAK — bugün nabız yok, 5 sn'den uzun bir işlem kilidini kaybedebilir): kilidi tutan süreç işlem sürdükçe her 1 sn'de kilit dosyasının `at` değerini yeniler (aynı "içerik hâlâ benim mi" denetimiyle; değilse işlemi `busy` ile bırakır), böylece 5 sn bayatlama yalnız gerçekten ölmüş ya da donmuş bir tutucuya uygulanır. CLI, `loren serve` ve DevDeck+ daemon aynı kuralı uygular.
- **Kopya kayması** (çözüldü): DevDeck+ tuval kodunu ortak paketten alır; elle kopya yok (Yapı).
- **Gizli plan sızması**: çalışma modunun `.plan` dosyası (bütün konu, `prereq_of` bağları ve bölgeler) tuvale asla gönderilmez — tuval onu yüklemez, sunucu adı `.plan` ile biten **veya içinde `.plan.` geçen** (yedekler, ör. `x.plan.bak`) her yolu okuma/yazma isteğinde reddeder; planı yalnız omp görür (kullanıcı onayladı).
- **Dosya erişimi** (*ajan kararı*; `src/server/paths.ts`, `store.ts`): `loren serve` yalnız `$HOME` altındaki yolları okur/yazar (kod kartının `path`'i, resim `src`'si, alt alan `space`'i dahil); `..` ile dışarı çıkan veya sembolik bağla `$HOME` dışına çözülen yollar reddedilir. Yazma yalnız `.space`, `.space.layout` ve `NAME.assets/` içine.
- **Boyut sınırları** (kullanıcı onayladı; `src/server/store.ts`): `.space` ve `.space.layout` (okuma ve yazma) en çok 2 MiB (DevDeck+ daemon ile aynı); yüklenen varlık (resim) en çok 8 MiB; kod kartı için dosya okuma ilk 1 MiB (fazlası `truncated: true`).
- **Yerel saldırı yüzeyi ve izinler**: sohbet omp'ye ulaşır, omp kabuk komutu çalıştırabilir. Sunucu yalnız `127.0.0.1`; belirteç + `Host`/`Origin` denetimi (Kurulum). Sunucunun başlattığı omp kullanıcının normal omp ayarlarıyla (izinler, modeller) çalışır; Loren ek yetki vermez (kullanıcı cevabı). omp bir onay/soru istediğinde (`omp --mode rpc-ui` arayüz istekleri: select, confirm, input, editor, ask) tarayıcıdaki sohbet çekmecesinde bir **onay kartı** çıkar; cevap omp'ye geri gider (`chat_ui_answer` → `extension_ui_response`). Cevap gelmezse omp bekler; tuval kapalıysa istek bir sonraki açılışta yine gösterilir. Bağlı `/space` oturumunda izin istekleri tarayıcıdan da cevaplanır (Akışlar 5, YAPILACAK; omp API'si izin vermezse düğmesiz haber kartı).
- **Ajan sayısı ve maliyet**: her alt alana ayrı omp oturumu (Akışlar 8) model maliyetini ve süreç sayısını artırır; v6'da her masa hareketi omp'ye mesaj gönderir (kullanıcı cevabı; 2 sn toplama ile). Oturumlar ilk sohbet mesajında başlar (alan açmak ajan başlatmaz); *ajan kararı*: `loren serve`'ün başlattığı, 30 dk sohbetsiz kalan rpc süreçleri kapatılır, oturumları sonra `--resume` ile sürdürülür. 30 dk son sohbet mesajı ya da onay cevabından ölçülür; omp bir tur yürütürken kapatılmaz (kullanıcı onayladı, `src/server/agents.ts` `IDLE_MS`). rpc süreci çıkınca bekleyen onay kartları kapanır.
- **Sohbet geçmişi** (`src/server/agents.ts` `CHAT_LOG_CAP`): bellekte alan başına son 400 olay; cevap bekleyen onay kartları sınırdan bağımsız tutulur (kullanıcı onayladı). **Diske de yazılır** (kullanıcı cevabı 2026-11-16; YAPILACAK — bugün yalnız bellekte, sunucu yeniden başlayınca tarayıcıdaki geçmiş kaybolur): *ajan kararı* biçim: `$XDG_STATE_HOME/loren/chats/<alan yolunun sha1[:16]>.jsonl`, her satır bir `ChatEvent` (`delta`'lar yazılmaz, yalnız biten `message`'lar ve diğer olaylar); dosya da 400 olayda kırpılır. Sunucu açılınca bir alanın ilk `chat_history` isteğinde dosyadan yüklenir. Bekleyen onay kartları yeniden başlatmadan sonra geri getirilmez (onları soran omp süreci artık yok). Alan içeriği bu dosyaya girmez; yalnız sohbet.
- **Biçim uyumluluğu**: bilinmeyen alanlar asla düşmez, kayıpsız ayrıştırma/yazma kuralı değişmez; v6 kart türlerini bilmeyen eski bir kopya onları sıradan türsüz düğüm + bilinmeyen alan olarak korur (kaynak: `archive/DRAFT.md`).
- **Kapsam şişmesi**: en büyük risk Figma/Miro'yu yeniden yazmaya kaymak; önlem: önce grafik, serbest çizim sonra (çizim kalemi sade bir katman). Diğer önlemler: biçime kilitlenmemek için kayıpsız ayrıştırıcı + JSON dışa aktarım; ajanın dosyayı bozmasını önlemek için `loren apply` yazmadan önce doğrular ve geçersiz op'u gerekçesiyle reddeder; düzen değişikliği `git` diff'ini kirletmesin diye `.space.layout` ayrı dosyada. v6'nın kapsamı yalnız "omp masada" + bu güncellemede kararlaşan düzeltmeler (kaynak: `archive/DRAFT.md` §8; kullanıcı cevabı 2026-11-16).

## Yol haritası

**v5 bitti** (2026-11-16 itibarıyla kodda): ortak dosya kilidi + `space` alanı; ortak tuval paketi ve DevDeck+ geçişi; `loren serve` + tarayıcı tuvali; sohbet köprüsü ve onay kartları; Loren `/space` eklentisi; alt alanlar; kurulum, README, skill, FORMAT güncellemesi. Uçtan uca senaryolar 1–8 geçiyor.

**v6 — bu tur** (kullanıcı cevabı: kapsam yalnız "omp masada" + bu güncellemede kararlaşan düzeltmeler; iç sıra *ajan kararı*; her adım sonunda `bun test src`, `bun run e2e`, `bunx tsc -p .` geçer ve telefon çalışır kalır; **tur bitmeden `bun run e2e:live` de geçmelidir**, kullanıcı cevabı):

| # | Adım | Bitti sayılır |
|---|---|---|
| 1 | Düzeltmeler: tam oturum kimliğiyle alan dosyası + kısa adlı eskiyi bulma (eklenti + `devdeck.py`); eşzamanlı başlatma kilidi (`server.lock`); kilit tazeleme (CLI, sunucu, daemon); sohbet geçmişinin diske yazılması | İlgili yeni mantık testleri geçer |
| 2 | Tuval düzeltmeleri: alt alandayken silinme → bir üst seviye + bildirim; testlere özel `window.__lorenTest` arayüzü (`data-view` kalkar), e2e testleri ona geçer | Uçtan uca 1–8 yeni arayüzle geçer |
| 3 | Bağlı oturumun izin istekleri: omp API'si kontrol edilir; varsa tarayıcıdan cevaplama (`agent_ui_answer`), yoksa düğmesiz haber kartı | Sahte eklenti olayıyla test; seçilen yol README'de |
| 4 | Masa kartı türleri (`BUILTIN_SRC`: todo, ask, finding, decision, risk; `about` bağı; `desk` frame), `src/desk.ts` + `loren desk` komutları, `FORMAT.md` | `src/desk.test.ts` geçer; `loren desk put/step/answer/strike/status` çalışır |
| 5 | Tuval: masa kartlarının çizimi (todo adımları, sahip/tarih, ask cevap kutusu, risk rengi, üstü çizme, biten kartın soluklaşması), ekle menüsü, hareket → `Desk:` mesajı (2 sn toplama) | Uçtan uca senaryo 9 geçer (tarayıcı); telefonda elle kontrol |
| 6 | Skill (masa kartlarını ne zaman koyacağı, `loren desk status`), README | `bun run e2e:live` L1–L4 geçer |

**Sonra** (kullanıcı cevabı: adımların **sırası** aşağıdaki gibi; içerikleri keşif, kararlaşmadı; kaynak: `archive/VISION.md`):

3. ~~omp masada~~ → v6'ya alındı (yukarıda).
4. **Çizim → görev:** elle çizilmiş bir sketch veya kesikli (dashed) bir kart bir *dilek*tir: seçip "bunu inşa et" deyince görev olur, omp kodu yazar, kart kesikliden düz (solid) duruma geçer ve iş ilerledikçe dolar (planlama çizerek yapılır, harita planın kendisidir). Açık: kesikli/düz durumun nerede tutulduğu (çizgi stili mi, `status` alanı mı), görevin neye bağlandığı.
5. **Canlı kartlar:** bazı kartlar gerçek şeylere açılan penceredir — testler (geçen/kalan), git durumu ve "2 dk önce değişti" bilgisi, omp'nin şu an üzerinde çalıştığı düğümün nabzı; testi kırılan servis kutusu kırmızı parlar. Bugünkü canlı itme (`space_changed`) ve alanın kendi omp oturumu başlangıç noktasıdır. Açık: canlı verinin nereden, hangi sıklıkla ve hangi alanlarda toplandığı.
6. **Atlas:** Ompsidian'ın grafiği (`../ompsidian`; DevDeck+ Workspace kullanıyor) giriş kapısı olur: projeler, konular ve oturumlar birer nokta; uzaktan bakılır, bir odanın içine inilir. Odalar arası bağ bugünkü alt alan (`space` alanı) ve dosya yollarıyla kurulabilir. Açık: atlasın bu dosyalardan mı yoksa ayrı bir dizinden mi üretildiği.
7. **Zaman:** her oda nasıl değiştiğini hatırlar (git benzeri zaman çizgisi); geri sarılır; "oynat" ile oda kendini anlatır (A'ya yakınlaş, nedenini söyle, B'ye geç) veya "auth akışını gezdir" istenir. Açık: geçmişin dosya başına mı merkezî mi tutulduğu, turun veri biçimi.
8. **Lensler:** aynı oda harita, zaman çizgisi, pano (kolonlar), tablo, outline veya öğrenme yolu olarak görünür; lens değiştirmek hiçbir şeyi kopyalamaz, aynı dünyanın başka açısıdır. Ardından **explorables**: bir düğüm minik etkileşimli bir şey olur (bir vektörü sürükle, aralık değişsin; bir girdiyi değiştir, sistemin hangi parçaları etkilendiğini gör); omp öğrenilen kavram için bu küçük widget'ı kurar. Bugünkü tek model + çok renderer zemini (`spacedoc.ts`) bunun başlangıcı.

Ayrıca bekleyenler (sıraya bağlı değil): **PDF kartları** (PDF sayfası/dosyası tuvalde kart olarak görünür; bugünkü kart türleri yalnız `note`, `image`, `code`, `weblink`), **flashcard / aralıklı tekrar** (düğüm alanlarından kart: ön = etiket, arka = seçilen alan).

## Sözlük

Arayüz dili **İngilizce**, DevDeck+ ile aynı terimler (kullanıcı cevabı); kod, dosya biçimi ve arayüz aynı sözcükleri kullanır. Belgeler Türkçe olabilir, terimler aşağıdaki gibi kalır.

| Terim | Anlamı | Nerede |
|---|---|---|
| **space** (alan) | Bir `.space` dosyası ve onun sonsuz tuvali; bir "oda" | Veri (ifadeler) |
| **layout** | `NAME.space.layout`: konumlar, boyutlar, büküm noktaları, ink, routing | Veri (yerleşim) |
| **root** | Alanın anlattığı proje klasörü | Veri (ifadeler) |
| **kind** / **link kind** | Kullanıcı tanımlı düğüm / bağ türü | Veri (ifadeler) |
| **node** / **link** (edge) / **frame** | Düğüm / tipli bağ / grup kutusu | Veri (ifadeler) |
| **pack** | Hazır tür paketi: `software`, `project`, `study` | `src/spacedoc.ts` `PACKS` |
| **card** | Malzeme gösteren düğüm: `note`, `image`, `code`, `weblink` (+ çalışma kartları) | Veri (kartlar) |
| **op** | `loren apply`'ın JSON değişiklik komutu (`addNode`, `setNode`...) | Veri (op'lar) |
| **rev** | Dosya içeriğinin sürüm özeti; yazma onun üstüne yapılır | `devdeck.py` `space_rev` |
| **tidy** | Kesişmeleri en aza indiren yeniden yerleşim | `tidyLayout` |
| **ink** / sketch | Tuvalin üstündeki serbest çizim katmanı | Veri (yerleşim) |
| **sub-space** ("Open inside", alt alan) | Bir düğümün `space` alanıyla gösterdiği başka `.space`; içine girilir | Veri (alt alan bağı) |
| **breadcrumb** | Alt alanlarda nerede olduğunu gösteren üst şerit (`Auth › API`) | Akışlar 7 |
| **SpaceHost** / **ChatHost** | Ortak tuvalin dış dünyayla (depolama, sohbet) konuştuğu arayüzler; DevDeck+ ve `loren serve` ayrı uygular | Yapı |
| **agent** (alanın ajanı) | Alanın sohbetine bağlı omp oturumu: bağlı `/space` oturumu ya da sunucunun başlattığı `omp --mode rpc-ui` | Akışlar 5, 8 |
| **session** (oturum) | omp ile yapılan bir konuşmanın tamamı; kendi kimliği ve geçmişi var, sürdürülebilir; her oturumun bir alan dosyası olur | Akışlar 4 |
| **bound session** (bağlı oturum) | omp'de `/space` yazılmış, alanın ajanı olarak sunucuya bağlı terminal oturumu | Akışlar 5 |
| **desk** (masa) | Alanın, omp ile birlikte çalışılan yüzey olarak görülmesi; v6 masa kartları ve `Desk` frame'i | Akışlar 9 |
| **todo / ask / finding / decision / risk** | v6 masa kartları: plan (adımlar), soru, bulgu, karar, risk; `todo` ≠ çalışma modunun `.plan`'ı, `ask` ≠ `study` paketinin `Question` türü | Veri (masa kartları) |
| **about** | Masa kartını ilgili düğüme bağlayan yerleşik bağ türü | Veri (masa kartları) |
| **struck** / **seen** | Kartın üstü çizili / omp kullanıcının son değişikliğini gördü | Veri (masa kartları) |
| **loren serve** | Tarayıcı tuvalini sunan yerel sunucu (`127.0.0.1`, belirteçli) | Kurulum |
| **Subject / Concept / Door / Check / Wonder / Far** | Çalışma modu türleri; **Door** sisli kapıdır, alt alan değil | Veri (çalışma modu) |
| **check** | Soru kartı: `ask`, `type`, `options`, `reply`, `status`, `feedback` | Veri (çalışma modu) |
| **wonder** | Kendi sorduğun sorunun kartı; cevaplayınca yanar | Veri (çalışma modu) |
| **far** (ufuk komşusu) | Başka alandan aynı fikir, bir kişi ya da hikâye; ufku genişletir | Veri (çalışma modu) |
| **region** (bölge) | Concept'lerden oluşan frame; bütün üyeleri bilinince biter | Veri (çalışma modu) |
| **plan** | Çalışma modunun gizli `.plan` dosyası (masa kartı olan plan `todo` adını taşır) | Veri (çalışma modu) |
| **fringe** / **gate** / **trail** | Hazır konular / geçit kuralı / yanmış konuların sırası | Veri (çalışma modu) |
| **strictness** | Geçidin sıkılığı: gentle, normal, strict | Veri (çalışma modu) |

## Map

Kaynak: `docs/PROJECT.space` (`loren mermaid docs/PROJECT.space`).

```mermaid
flowchart LR
  subgraph n_loren_ai_pc["loren_ai (PC)"]
    n_cli("loren CLI")
    n_spacedoc("spacedoc")
    n_study("study")
    n_skill("loren-space skill")
    n_install("install.sh")
    n_canvas("ortak tuval")
    n_server["loren serve"]
    n_web("tarayıcı tuvali")
    n_ext("/space eklentisi")
  end
  subgraph n_dosyalar["Dosyalar"]
    n_space_file[("NAME.space")]
    n_layout_file[("NAME.space.layout")]
    n_plan_file[("NAME.plan")]
    n_assets[("NAME.assets/")]
    n_subspace[("alt alan .space")]
    n_state[("sunucu durumu")]
  end
  subgraph n_devdeck["DevDeck+"]
    n_devdeck_web["DevDeck+ telefon tuvali"]
    n_devdeck_daemon["DevDeck+ daemon"]
  end
  n_user(("Kullanıcı"))
  n_omp(("omp ajanı"))
  n_lock("ortak kilit")
  n_desk("desk (v6)")
  n_omp -.->|"depends on: okur"| n_skill
  n_omp -->|"calls"| n_cli
  n_cli -->|"calls"| n_spacedoc
  n_cli -->|"calls: loren study"| n_study
  n_study -.->|"depends on"| n_spacedoc
  n_cli -->|"writes: kilit + atomik"| n_space_file
  n_study -->|"reads: sketch cevapları"| n_assets
  n_user -->|"calls: dokunma/çizim"| n_devdeck_web
  n_devdeck_web -->|"calls: WebSocket space_*"| n_devdeck_daemon
  n_devdeck_web -.->|"depends on"| n_spacedoc
  n_devdeck_daemon -->|"writes: kilit + rev"| n_space_file
  n_devdeck_daemon -->|"writes"| n_layout_file
  n_devdeck_daemon -->|"calls: space_agent sohbet"| n_omp
  n_install -->|"owns: symlink"| n_skill
  n_install -->|"owns: symlink"| n_cli
  n_web -.->|"depends on"| n_canvas
  n_canvas -.->|"depends on"| n_spacedoc
  n_web -->|"calls: WebSocket"| n_server
  n_server -->|"writes: kilit + rev"| n_space_file
  n_server -->|"calls: sohbet / rpc"| n_omp
  n_ext -->|"calls: bağlan/başlat"| n_server
  n_ext -->|"calls: space_open"| n_devdeck_daemon
  n_user -->|"calls: tarayıcı"| n_web
  n_devdeck_web -.->|"depends on: package.json"| n_canvas
  n_space_file -->|"owns: space:"| n_subspace
  n_server -->|"writes"| n_state
  n_cli -->|"writes: autoPlace/tidy"| n_layout_file
  n_study -->|"reads"| n_plan_file
  n_cli -.->|"depends on"| n_lock
  n_server -.->|"depends on"| n_lock
  n_install -->|"owns: symlink"| n_ext
  n_cli -->|"calls: loren desk"| n_desk
  n_desk -.->|"depends on"| n_spacedoc
  n_canvas -.->|"depends on: masa kartları"| n_desk
```

## Decisions

Kullanıcının bana bıraktığı veya cevaplardan zorunlu çıkan, **ajan kararı** olan ayrıntılar (kullanıcı onaylamadı; değiştirilebilir):

- **Dizin yapısı ve paket** (yapıldı): `src/canvas/`, `src/server/`, `web/`, `omp-ext/loren/`; `package.json` `exports`: `.`, `./study`, `./canvas`; v6'da `./desk` (Yapı).
- **Alt alan ajanının ilk mesajı** alt alan dosyasını ve breadcrumb sırasıyla üst alan yollarını adlandırır (Akışlar 8).
- **Alt alan bağı biçimi**: her türe açık yerleşik `space` alanı; "door" sözcüğü çalışma moduna ait kaldığı için kullanılmaz; kırık bağ kontrolü `loren check` ve host'ta, `spacedoc.ts`'de değil; döngüler serbest (Veri).
- **Sunucu durumu** `$XDG_STATE_HOME/loren/` (`server.json`, `agents.json`; v6'da `server.lock`, `chats/<sha1[:16]>.jsonl`) (Veri, Riskler).
- **`127.0.0.1`'de bile belirteç + `Host`/`Origin` denetimi**; belirteç `loren_t` çerezine taşınır; varsayılan port 7357 (Kurulum).
- **Dosya kilidi temel değerleri**: `NAME.space.lock`, `O_CREAT|O_EXCL`, 5 sn bayatlama, 50 ms × 2 sn deneme; v6 tazeleme aralığı 1 sn (Riskler).
- **Dosya erişimi** yalnız `$HOME` altı; yazma yalnız `.space`, `.space.layout`, `NAME.assets/` (Riskler).
- **Boşta kalan rpc süreçleri** 30 dk sonra kapatılır, `--resume` ile sürdürülür (Riskler).
- **Uçtan uca testlerde omp yerine** `LOREN_OMP` ile verilen sahte ajan (`e2e/fake-omp.ts`); gerçek omp testlerinin (L1–L4) senaryoları ve 5 dk sınırı (Test).
- **Test arayüzü biçimi**: `window.__lorenTest` (`nodeRect`, `cardPartRect`, `linkMid`, `view`), yalnız `startServer({test: true})` ile (Test).
- **Bağlı oturum izin köprüsü**: `tool_approval_requested/resolved` → `ui_request`/`ui_done`, tarayıcı cevabı `agent_ui_answer` mesajıyla eklentiye (Akışlar 5).
- **Eşzamanlı başlatma kilidi** `server.lock`, `src/lock.ts` mekanizmasıyla (Kurulum).
- **Silinen alt alan bildirimi** metni "This space was deleted" (Akışlar 7).
- **v6 masa kartlarının alanları** (`steps`, `prompt`, `options`, `select`, `reply`, `answered`, `body`, `source`, `chosen`, `why`, `level`, `by`, `struck`, `seen`), `about` bağ türü, `Desk` frame'i, todo adım sözdizimi `[ ] metin @sahip ~YYYY-MM-DD` (Veri).
- **`loren desk` komut adları ve bayrakları**; `Desk:` mesaj biçimi ve 2 sn toplama (Akışlar 9).
- **v6 turunun iç sırası** (Yol haritası tablosu).

Bu güncellemede kullanıcı onayıyla ajan kararı olmaktan çıkanlar: `SpaceHost`/`ChatHost` ayrıntısı, `mountSpace` ek parametreleri, ortak UI parçaları, kırık bağda "Create it again?", "Open inside" her kartta, dışarıdan açılınca iz, `loren check` uyarı biçimi, DevDeck+ `exists`, `/health` canlılığı, yeniden derleme kuralı, `loren-home` meta, kilit ayrıntıları ve daemon kilit sırası, `.plan.` reddi ve boyut sınırları, sohbet günlüğü sınırı ve boşta kapatma ölçümü.

## Open questions

- **Depo uzak adresi ve DevDeck+ bağımlılığının biçimi** (kullanıcı cevabı 2026-11-16: şimdilik yerel, internete koymak sonra düşünülecek): depo yalnız bu bilgisayarda (henüz commit yok); `git clone <depo>` adresi boş. DevDeck+ Loren'i `"loren-space": "file:../../loren_ai"` ile almaya devam eder; depo bir adrese konunca (GitHub, açık ya da gizli: karar verilmedi) README'deki `<repo>` ve DevDeck+ bağımlılığı git adresine çevrilir.
