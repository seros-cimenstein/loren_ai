# MISSING

Gaps /strictly-docs filled without the documents saying how. /documentize asks about each one and moves the answer into PROJECT.md.

## Yapı: modüller ve bağlar
- **Masa kartlarının şekli, rengi ve boyutu** (2026-11-16)
  - Missing: beş kartın `shape`/`color` değerleri ve `CARD_SIZE` boyutları yazmıyor; yalnız risk renginin `level`'e göre tuvalde değişeceği var.
  - Built: hepsi `shape: note`; renkler mevcut kartların diliyle: todo `muted`, ask `accent`, finding `c6`, decision `c3`, risk `warning` (tuval `level`'e göre boyar). Boyutlar mevcut kartlarla orantılı: todo 230×170, ask 250×200, finding 240×150, decision 230×150, risk 220×130.
  - Where: `src/spacedoc.ts:598-602`, `src/spacedoc.ts:1153-1157`
  - Alternatives: risk'i `muted` bırakmak; decision'a `accent`; todo için `box`/`pill`; başka ölçüler.
- **`about` bağının rengi** (2026-11-16)
  - Missing: yalnız "noktalı, ok yok" deniyor.
  - Built: renk verilmedi; bağ türlerinin varsayılan rengi.
  - Where: `src/spacedoc.ts:603`
  - Alternatives: `muted`, `accent`.

## Akışlar
- **Sohbet gerektirmeyen tam tuval modu** (2026-11-16)
  - Missing: kullanıcı uygulamadan ayrılmadan yalnız tuval üstü düğmelerle çalışmak, büyük sohbet/seçim çubuklarını gizlemek ve kapı, soru, düzenleme ile gezinmeyi küçük bağlamsal denetimlerle yapmak istedi; `PROJECT.md` bu modu tarif etmiyor.
  - Built: `Maximize space` başlık, sohbet, breadcrumb ve seçim çubuğunu gizler. Nesnenin yanında en çok üç eylem ve taşma menüsü; köşede alan eylemleri ve çıkış denetimi vardır. Yanıtlar ve serbest sorular geçici tuval editöründen gönderilir; istekler ajana sonuçları kartlara koymasını söyler. Alt alanlar ve üst alana dönüş bu modda çalışır; tercih cihazda saklanır, çıkış eski sohbet tercihini geri getirir. Ayar/düzenleme/onay diyalogları yalnız bilerek açıldığında görünür.
  - Where: `src/canvas/canvas-only.ts`, `src/canvas/canvas-composer.ts`, `src/canvas/panel.ts`, `src/canvas/chat.ts`, `src/canvas/canvas.css`, `src/canvas/prefs.ts`, `e2e/loren.test.ts` (`10`, `11`).
  - Alternatives: yalnız CSS ile sohbeti gizlemek ama eylemleri erişilemez bırakmak; tam genişlikte sabit başka bir araç çubuğu eklemek.

- **Uzun seçeneklerin okunabilirliği** (2026-11-16)
  - Missing: `ask` ve `Check` kartlarında uzun seçeneklerin satırlara bölünmesi, dokunma yüksekliği ve eski küçük kart boyutlarının nasıl ele alınacağı belirtilmiyor.
  - Built: seçenekler normal yazı boyutuyla çok satıra sarılır; dosya adı gibi bölünmeyen sözcükler de gerektiğinde parçalanır. Her seçeneğin tamamı tek dokunma alanıdır; kart en az bütün içeriği gösterecek yüksekliğe büyür. Ölçülen yükseklik yerleşime kaydedilir, ajana kullanıcı taşıması diye bildirilmez.
  - Where: `src/canvas/spaceview.ts` (`questionHeight`, `drawOption`, `wrap`), `src/canvas/panel.ts` (`onCardSized`), `e2e/loren.test.ts` (`7e`).
  - Alternatives: metni tek satıra sıkıştırmak; seçenekleri kesmek; kart içinde kaydırma eklemek.

- **Çalışma ağacı ve odağı çalmayan bildirimler** (2026-11-16)
  - Missing: kullanıcı kavramsal derinliğin aşağı ilerlemesini, aynı düzeydekilerin yan yana kalmasını, sorudan görünen yan dallar açılmasını, büyüme animasyonlarını ve otomatik soru odağı yerine nabız/kenar oku istedi. `PROJECT.md` ise yeni soruya otomatik yakınlaşma ve bekleyen soru rozeti tarif ediyor; yeni istek bu davranışın yerine geçiyor.
  - Built: çalışma yerleşimi önkoşul derinliğini ve soru/malzeme sahipliğini ayırır; `branches_to` ve `study door/reveal --from QUESTION` dalın kaynağını korur. Yeni konumlar mevcut elle yerleştirmeleri değiştirmez; açık `tidy` ağacı yeniden düzenler. İlk yükleme dışında yeni düğüm/bağlar büyüyerek görünür; kamera sabit kalır. Görünen yanıtsız kart hafifçe yanıp söner, dışarıdaki kart yön oku alır; oka dokunmak açık gezinme isteğidir. Azaltılmış hareket tercihi gözetilir; soru bekliyor rozeti kaldırılır.
  - Where: `src/spacedoc.ts`, `src/study.ts`, `bin/loren.ts`, `src/canvas/spaceview.ts`, `src/canvas/study.ts`, `src/canvas/panel.ts`, `e2e/loren.test.ts`, `STUDY.md`, `skill/SKILL.md`.
  - Alternatives: derinliği sağa ilerletmek; her eklemede tüm alanı yeniden dizmek; yeni soruya otomatik kamera taşımayı korumak.

- **Kurulumsuz, karttan başlayan çalışma** (2026-11-16)
  - Missing: kullanıcı çalışma modunun boş alanda soru kartıyla başlamasını, klasör öğelerini kaynak almasını ve çoğunlukla tek/çok seçimli; ara sıra kişisel, merak uyandıran sorular sormasını istedi. `PROJECT.md` bu başlangıcın ayrıntılarını içermiyor.
  - Built: başlangıç formu kaldırıldı; yinelenmeyen `study_start` ask kartı doğrudan tuvale konur. Kullanıcı niyeti belirginleşince ajan `normal`/`plan` ile başlatır; klasör istenirse gerçek `root` öğelerini ve mevcut tuval malzemesini inceler, boş klasör de geçerlidir. Ayarlar sonradan değişebilir. Çoğu soru tek seçim veya n seçenekten z doğruyu seçme; başlangıç, kapanış veya ilgi düştüğünde özgün örnek istenir. Film vektörü gibi öznel örneklerde zevk değil temsil değerlendirilir.
  - Where: `src/canvas/study.ts` (`start`, `startupReplyContext`), `src/canvas/panel.ts`, `src/canvas/chat.ts`, `skill/SKILL.md`, `STUDY.md`, `e2e/loren.test.ts`.
  - Alternatives: başlangıçta formu korumak; dosya veya konu seçimini zorunlu kılmak; her soruyu yazılı yapmak.

- **`-2` son eki oturum kimliği olmayan yolda** (2026-11-16)
  - Missing: "tam kimlikle `-2` kalkar" deniyor; DevDeck+ daemon'da oturum kimliği henüz yokken (pane hedefi) adlandırma yazmıyor.
  - Built: kimlik varsa tam ad + kısa ad geri dönüşü (`-2` yok); kimlik yoksa eski `space_create` (`-2`) korunur.
  - Where: `../devdeck-plus/devdeck.py:6636-6653`, `../devdeck-plus/devdeck.py:4121-4131`
  - Alternatives: pane hedefini tam yazmak veya hash'lemek.
- **Kısa ve tam adlı dosya yarışı** (2026-11-16)
  - Missing: yeni dosya oluşturulurken eski kısa adlı dosya belirirse hangisinin kullanılacağı yazmıyor.
  - Built: kilit tam ad üzerinden alınır, kilitten sonra seçim yinelenir; kısa adlı dosya belirmişse o kullanılır (yazılmaz, adlandırılmaz). Testler için `ensureSessionSpace`'e isteğe bağlı `spaces` klasörü parametresi.
  - Where: `omp-ext/loren/session-space.ts:66-89`, `../devdeck-plus/devdeck.py:4139-4152`
  - Alternatives: iki adı birden kilitlemek; eski dosyayı yeniden adlandırmak (belge yasaklıyor).
- **Bağlı oturumun izin istekleri: düğmesiz kart** (2026-11-16)
  - Missing: "önce omp API'si kontrol edilir; izin vermiyorsa düğmesiz haber kartı" deniyor; kartın olay biçimi ve `agent_ui_answer`'ın akıbeti tanımlı değil.
  - Built: omp API'si bekleyen araç onayını eklentiden cevaplamaya izin vermiyor (omp kaynağı `packages/coding-agent/src/extensibility/extensions/wrapper.ts:420-441,478`: olaylar yalnız yayınlanır, onay TUI diyaloğundan alınır; `types.ts:1400-1414` olaylarda cevap alanı yok; `omp://extensions.md` olayları "observability" sayar, dışarıdan cevap yalnız `resolvePlanReview`). Bu yüzden eklenti `tool_approval_requested`'da `ui_request {readonly: true}` (başlık "Approval needed", gövde "Waiting for approval in the terminal: <tool> <summary>", omp `reason` verdiyse ikinci satır; özet `tool_call` argümanlarından) gönderir, `tool_approval_resolved`'da `ui_done`. `agent_ui_answer` eklenmedi; tarayıcıdan yine cevap gelirse `stale`. Eski `unsupported` yolu kalktı. Metin arayüz İngilizce olduğu için İngilizce.
  - Where: `omp-ext/loren/relay.ts:21-38,128-148`, `omp-ext/loren/index.ts`, `src/server/agents.ts:145-159,199-204`, `src/protocol.ts:91-96`, `web/chat.ts:243-249`, `web/app.css`
  - Alternatives: ayrı bir `ChatEvent` türü; `notice` olayı (id'siz, kendiliğinden kalkmaz).
- **Silinme kaydetme sırasında olursa** (2026-11-16)
  - Missing: dosya tam kaydetme sırasında silinirse (`flush` → `gone`) ne olacağı yazmıyor.
  - Built: `flush`'ın `gone` yolu da aynı "bir üst seviye + toast" yoluna gider; bekleyen op'lar düşer, silinen dosyanın cihaz önbelleği temizlenir.
  - Where: `src/canvas/panel.ts:192-205`, `src/canvas/panel.ts:368`, `src/canvas/panel.ts:562`
  - Alternatives: yalnız `fetch`'in `gone` yolunu ele almak.
- **`desk put` bayraklarının alanlara eşlenmesi** (2026-11-16)
  - Missing: `decision.chosen` ve `ask.prompt` zorunlu ama `--chosen`/`--prompt` bayrağı yok; `--body`'nin hangi alana gittiği yazmıyor.
  - Built: decision'da `--body` (yoksa etiket) → `chosen`, `--why` → `why`; ask'te `--body` (yoksa etiket) → `prompt`, `--options`/`--many` → `options`/`select`; diğerlerinde `--body` gövde. Etiket her zaman kart başlığı.
  - Where: `src/desk.ts:232-245`, `bin/loren.ts:513-534`
  - Alternatives: ayrı `--chosen`/`--prompt` bayrakları.
- **Yanlış türde bayrak** (2026-11-16)
  - Missing: `--steps`, `--options`, `--why`, `--level`, `--source` yanlış kart türünde verilirse ne olacağı; `--many`'nin `--options` isteyip istemediği.
  - Built: `DeskError` ile red; `--many` seçenek listesi ister (sessiz veri kaybı yerine açık hata).
  - Where: `src/desk.ts:218-231`
  - Alternatives: bayrağı yok saymak; uyarıyla devam etmek.
- **Kart kimlikleri** (2026-11-16)
  - Missing: kimlik kuralı yazmıyor (örneklerde `t_migrate`, `a_auth`, `f_cache`, `d_db`, `r_lock`).
  - Built: tür başına tek harf öneki (`t`, `a`, `f`, `d`, `r`) + etiketten `makeId`; çakışmada `_2`, `_3`.
  - Where: `src/desk.ts:36-37`, `src/desk.ts:181-190`
  - Alternatives: düz `makeId`; `desk_` öneki; sıra numarası.
- **`desk status`un "neyin değiştiği" ve çıktı biçimi** (2026-11-16)
  - Missing: değişiklik geçmişi tutulmuyor; "neyin değiştiği"nin nasıl türetileceği ve listenin biçimi yazmıyor.
  - Built: kartın mevcut alanlarından özet (todo `steps X/Y done` + sıradaki adım; ask cevap/seçenek; finding kaynak/gövde; decision chosen/why; risk level/gövde), `open`/`done` ve `unseen` işaretleri, 80 karakter kesme. İlk satır `desk: N open, M unseen (T cards)`, sonra kart başına bir satır; boşsa `desk: no cards`, yeni yoksa `desk: nothing new (...)`.
  - Where: `src/desk.ts:325-385`
  - Alternatives: önceki status'u saklayıp fark vermek; JSON çıktı.
- **`strike --undo`** (2026-11-16)
  - Missing: geri almada `struck: false` mı yazılır, alan mı silinir.
  - Built: `struck: false` yazılır.
  - Where: `src/desk.ts:301-305`
  - Alternatives: alanı silmek.
- **Alanın ajanı yokken masa mesajı** (2026-11-16)
  - Missing: her harekette omp'ye mesaj gider deniyor; ajan hiç başlamamışken başlatılıp başlatılmayacağı yazmıyor.
  - Built: sohbetin ilk mesajıyla aynı akış: `host.chat.ensureAgent` (gerekirse omp başlar) → `host.chat.send`; ajan başlarken host kuyruğa alır.
  - Where: `src/canvas/panel.ts:620-634`
  - Alternatives: yalnız çalışan ajana göndermek (mesaj kaybolur); çekmece açılana kadar biriktirmek.
- **Taşımada "next to <düğüm>"** (2026-11-16)
  - Missing: "yanında"nın nasıl belirleneceği (mesafe, kartların sayılması, yakında düğüm yoksa).
  - Built: 260 alan birimi içindeki en yakın, masa kartı olmayan düğüm; yoksa `next to` yazılmaz.
  - Where: `src/canvas/desk.ts:120-139`, `src/canvas/panel.ts:312-318`
  - Alternatives: mesafesiz en yakın düğüm; `autoPlace` komşuluğu.
- **Örneklerde olmayan masa hareketlerinin satırı** (2026-11-16)
  - Missing: yalnız answer/step/strike/add/link/move örnekleri var; geri alma, bağ kaldırma, silme ve düzenleyici değişikliği yazmıyor.
  - Built: `Desk: unticked ...`, `unstruck`, `unlinked`, `deleted`, `edited <tür> <id>`; cevap tek satıra indirilip JSON tırnağıyla yazılır.
  - Where: `src/canvas/desk.ts:34-54`
  - Alternatives: alan başına ayrıntılı satır; küçük düzenlemelerde mesaj göndermemek.
- **Toplama penceresinin sınırı** (2026-11-16)
  - Missing: alan değişirken veya tuval kapanırken 2 sn içinde bekleyen hareketlerin ne olacağı.
  - Built: başka dosyaya geçmeden ve kapanmadan önce kuyruk hemen gönderilir; başlık ilk hareketin alanından alınır, mesaj yanlış ajana gitmez.
  - Where: `src/canvas/panel.ts:159-161,249-251`, `src/canvas/desk.ts:73-110`
  - Alternatives: bekleyenleri atmak.
- **Biten kartın açılması** (2026-11-16)
  - Missing: dokununca açılan biten kartın yeniden kapanıp kapanmayacağı, boyutunun yerleşime yazılıp yazılmayacağı; "küçültülmüş"ün ne kadar olduğu.
  - Built: biten kart %22 küçük ve soluk çizilir; dokunuş yalnız görünümü büyütür, `.space.layout` değişmez, oturum boyunca açık kalır, yeniden yüklemede yine küçük/soluk.
  - Where: `src/canvas/spaceview.ts:260-269,394-400`
  - Alternatives: açılınca `w/h` yazmak; ikinci dokunuşta kapatmak.
- **Ask cevap editörü** (2026-11-16)
  - Missing: "check kartınınkiyle aynı" deniyor; check editöründeki Sketch/Say it düğmelerinin ask'ta olup olmayacağı yazmıyor.
  - Built: aynı yazma kutusu (Cancel/Send) ve seçenek dokunuşu; Sketch/Say it yalnız check'te (sketch'in check notlama yolu var, ask'ta karşılığı yok).
  - Where: `src/canvas/panel.ts:1334-1362`
  - Alternatives: tüm düğmeleri ask'ta da göstermek.

## Veri
- **Çalışma yanıtlarının gelişim aynasına aktarılması** (2026-11-16)
  - Missing: `Concept.first` ve `Concept.mine` tanımlı fakat kapı açılırken tahminin nasıl korunacağı, son yanıtın ne zaman aktarılacağı ve yanıtsız geçmiş kartın geçide sayılıp sayılmayacağı belirtilmiyor.
  - Built: kapı açılınca tahmin kartlarının bağları kavrama taşınır; ilk boş olmayan tahmin `first` olur. Notlama en son tahmin dışı öğrenci yanıtını (`not_yet` dahil) `mine` alanına aktarır; geçiş eksik geçmişi tamamlar. Yanıtsız kart geçide sayılmaz. Yanıt zaman damgası olmadığından ilk yanıt için kart sırası kullanılır; anlamayı değerlendirmek ajanın görevidir.
  - Where: `src/study.ts` (`reveal`, `grade`, `gateMissing`, `pass`), `src/study.test.ts`, `STUDY.md`.
  - Alternatives: her yanıt için ayrı zaman damgalı geçmiş tutmak; geçmiş alanlarını yalnız ajanın elle doldurması.

- **Todo adımında işaretsiz satır ve sahip/tarih sırası** (2026-11-16)
  - Missing: `[ ]`/`[x]` olmayan düz adımın nasıl okunacağı; `@sahip`/`~tarih`in başka sırada gelmesi.
  - Built: işaretsiz adım açık sayılır; `@sahip` ve `~YYYY-MM-DD` yalnız satır sonundan okunur; yazarken kanonik sıra `[x] metin @sahip ~tarih`.
  - Where: `src/desk.ts:52-80`
  - Alternatives: işaretsiz adımı hata saymak; sahip/tarihi metnin her yerinde aramak.
- **Ask kartında `select` varsayılanı** (2026-11-16)
  - Missing: `select`'in `one` olarak yazılıp yazılmayacağı.
  - Built: yalnız `--many` iken `select: many` yazılır; yoksa alan yok (tuval `one` varsayar, check kartı deseni).
  - Where: `src/desk.ts:235-236`
  - Alternatives: her ask kartına `select: one` yazmak.
- **Masa kartı düzenleyicisi** (2026-11-16)
  - Missing: `by`/`seen`/`struck` düzenleyicide görünür mü; todo sahibi/tarihi nasıl düzenlenir.
  - Built: bu üç alan düzenleyiciden gizli (tuval yazar); `steps` tek metin alanında satır başına `[ ] metin @sahip ~YYYY-MM-DD` olarak düzenlenir ve kanonik yazılır.
  - Where: `src/canvas/sheets.ts:102-167,194-200`
  - Alternatives: adım başına ayrı satır editörü; `struck`'u düzenleyiciye koymak.
- **Sohbet dosyasının adı, izinleri ve `fresh`** (2026-11-16)
  - Missing: `<alan yolunun sha1[:16]>` ham mı çözülmüş yol mu; dosya modu; "New conversation" (`fresh`) diskteki geçmişi ne yapar; cevapsız `ui_request` satırı dosyada kalır mı.
  - Built: çözülmüş mutlak yol hash'lenir; dizin `0700`, dosya `0600` (`state.ts` geleneği); `fresh` dosyayı da boşaltır (bağlı oturumda `fresh` zaten yok sayılır); `ui_request` yazılır ama yüklemede cevapsız olanlar atılır. Yazma atomik (tmp + rename).
  - Where: `src/server/chatlog.ts:27-101`, `src/server/agents.ts:77,93-99,326-365`
  - Alternatives: ham yolu hash'lemek; `fresh`'te dosyayı bırakmak; `ui_request`'ı hiç yazmamak.

## Kurulum, çalıştırma, dağıtım
- **Başlatma kilidinde deneme sayısı ve eklentinin beklemesi** (2026-11-16)
  - Missing: "bekler (en çok 2 sn, sonra yeniden dener)" — kaç kez deneneceği ve hepsi dolunca ne olacağı; `/space` eklentisi kilidi alamazsa ne yapacağı.
  - Built: `startServerOnce` en çok 3 deneme (her biri 2 sn kilit beklemesi + `/health` yoklaması), sonra "another loren serve is still starting; try again in a moment". Eklenti kilidi alamazsa kendisi başlatmaz, ilkinin `server.json`'ını 5 sn'ye kadar yoklar, gelmezse hata verir.
  - Where: `src/server/app.ts:349-384`, `src/server/cli.ts:103-121`, `omp-ext/loren/server.ts:74-97`
  - Alternatives: tek deneme; süresiz beklemek; eklentinin kilidi yeniden alıp başlatması.
- **`startServer` kilitsiz kaldı** (2026-11-16)
  - Missing: süreç içi/test kullanımının tek örnek kilidini kullanıp kullanmayacağı.
  - Built: tek örnek koruması `startServerOnce`'da (CLI ve `/space` kullanır); `startServer` testlerin ayrı durum klasörleriyle çok sunucu başlatabilmesi için ham bağlayıcı.
  - Where: `src/server/app.ts:67-348`
  - Alternatives: `startServer`'a `single` seçeneği.

## Test ve doğrulama
- **Test arayüzünün kurulumu ve `view()`** (2026-11-16)
  - Missing: `<meta name="loren-test">`'i kimin okuyacağı, panel kapanınca arayüzün kalkıp kalkmayacağı, `view()`'ün dönüşü, meta'nın nasıl ekleneceği.
  - Built: ortak tuval (`SpacePanel`) meta varsa `window.__lorenTest`'i kurar, panel kapanınca siler; `view()` kamera `{x, y, k}` döner; `serveStatic` `loren-home` deseniyle meta'yı yalnız `test: true`'da ekler; `testkit.harness({test})` geçirir.
  - Where: `src/canvas/panel.ts:164,178-186`, `src/canvas/spaceview.ts:20-25`, `src/server/app.ts:43-47,133,425-442`, `src/server/testkit.ts:18,39`
  - Alternatives: `web/main.ts`'te kurmak; arayüzü hiç kaldırmamak; ayrı test betiği.
- **Kart parçalarının kaydı** (2026-11-16)
  - Missing: `step:<i>` gibi parçaların nasıl üretileceği; check kartının "Send" düğmesinin anahtarı.
  - Built: `SpaceView.registerPart(id, key, ...)` kamu API'si; kart çizilirken parçalarını kaydeder (`option:<i>`, `reply`, `send`, `step:<i>`); `cardPartRect` anahtarla arar.
  - Where: `src/canvas/spaceview.ts:256-283`
  - Alternatives: `cardPartRect` içinde kart türüne göre ölçü hesabı.
- **Frame başlık şeridi testte türetiliyor** (2026-11-16)
  - Missing: arayüzde frame başlığı sorgusu yok, senaryo 1 ona dokunuyor.
  - Built: düğüm rect'inin üstünden `30 * k` yukarı (frame çizim sabiti).
  - Where: `e2e/loren.test.ts:140-143`
  - Alternatives: arayüze `frameTitleRect(id)` eklemek.
- **Gerçek omp testleri: nasıl sürülür** (2026-11-16)
  - Missing: L1–L4'ün tarayıcıyla mı sunucu protokolüyle mi sürüleceği; omp'nin onay istemesi; `bun run e2e`'nin canlı testi dışarıda tutması; omp yoksa ne olacağı.
  - Built: `e2e/live.test.ts` sunucuyu süreç içinde (`harness`) gerçek `omp` ile başlatır ve WebSocket istemcisiyle (`chat_send`, `chat_event`) konuşur — çekmece aynı olayları çizer; mesaj tuvalin biçiminde (`[Space ...]`, `About:`). omp'nin onay/soru kartları otomatik onaylanır (confirm: evet, select/ask: ilk veya önerilen seçenek). L4'te kullanıcının ask kartı dosyaya yazılıp tuvalin `Desk: added ask ...` mesajı gönderilir. `omp` veya `loren` PATH'te yoksa testler atlanır. `bun run e2e` artık yalnız `e2e/loren.test.ts`'i çalıştırır; `e2e:live` ayrı script.
  - Where: `e2e/live.test.ts`, `package.json:14-15`
  - Alternatives: Playwright ile tarayıcıdan sürmek; canlı testi ortam değişkeniyle atlatmak.

## Riskler, güvenlik, kısıtlar
- **Senkron kilit tutucularda tazeleme** (2026-11-16)
  - Missing: "işlem sürdükçe her 1 sn'de `at` yeniler" deniyor; olay döngüsünü bloke eden senkron yazmalarda zamanlayıcının çalışamayacağı söylenmiyor.
  - Built: genel `withFileLock` (her kilit için 1 sn `setInterval`, süreler test için enjekte edilebilir); senkron gövdede zamanlayıcı tetiklenemez, bırakma yine "içerik hâlâ benim mi" denetimli olduğundan başkasının kilidi silinmez, kilit kaybedilmişse `LockBusy`. Python daemon iş parçacığıyla tazeler. `withSpaceLock` bunun üzerinden çalışır.
  - Where: `src/lock.ts:113-199`, `src/lock.ts:79-96`, `bin/loren.ts:127-140`, `../devdeck-plus/devdeck.py:4038-4094`
  - Alternatives: senkron işleri worker'a taşımak; senkron işlerde bayatlama süresini büyütmek.
- **Kilit kaybedilince gövdenin yazdıkları** (2026-11-16)
  - Missing: "değilse işlemi `busy` ile bırakır" — gövdenin disk yan etkilerinin geri alınıp alınmayacağı yazmıyor.
  - Built: tazeleme içerik değişimini görünce durur, gövde bitince `LockBusy`; yapılan yazı geri alınmaz, başkasının kilidi silinmez.
  - Where: `src/lock.ts:138-183`, `../devdeck-plus/devdeck.py:4066-4094`
  - Alternatives: iptal edilebilir callback; yazmayı rev denetimiyle yeniden denemek.
