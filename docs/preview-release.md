# Keyvotion Console 3.7.0 Preview

## Kurulum

`Keyvotion-Console-Setup-3.7.0-x64.exe` dosyasını aç. Türkçe sihirbaz hesabına kurar, Keyvotion ikonlu masaüstü ve Başlat menüsü kısayolları ekler. Açık Keyvotion pencerelerini önce kapat. Güncelleme profilini ve projelerini silmez. Taşınabilir ZIP de bulunur.

## Gerçek çalışma ve iletişim

- Lider sohbetindeki üretim isteği artık yalnız bir model yanıtı değildir: yönetici planı, uzman üretimi ve dosya kontrolü gerçekten yürütülür. Algılanmayan isteği “Ekiple çalış” ile açıkça başlatabilirsin.
- Çalışma kartı Sohbet, Ekip, Pano ve Raporlar’da aynı kaydı gösterir. Hangi aşamanın çalıştığı, bekleme süresi, ekip içi aktarımlar ve çıktı dosyaları görünür.
- Ekipte çalışan göstergesi gerçek istek sürerken yanar. Bir iş biterken aynı ajanın diğer işi varsa gösterge kaybolmaz.
- İş sürerken “ne oldu” diye sorabilirsin; durum yerel kayıttan hemen yanıtlanır. Yeni notun sonraki aşamaya aktarılır. Başlamış model isteğinin içeriği geriye dönük değişmez.
- Plan, üretim, kontrol ve sonuç aynı konuşmaya eklenir. Yan panel ve ekip lider masası güncellenir. Görev panosu ve sade rapor gerçek sonuçla bağlanır.
- Metin/kod çıktıları proje içinde yeni bir `Keyvotion-Ciktilari` klasörüne kaydedilir. Mevcut dosyalar üzerine yazılmaz. Görsel istekleri uygun sağlayıcının gerçek görsel üretim servisini kullanır; model yoksa eksik açıkça gösterilir.
- Dosya varlığı/boyutu, JSON ve desteklenen düz JavaScript sözdizimi kontrol edilir. Çıktı bulunmadan veya bu kontrol geçmeden başarı raporu verilmez.

## Kesinti ve devam

- Durdur, bekleyen HTTP isteğini iptal eder. Geç gelen yanıt durdurulan işi tamamlandı yapamaz.
- Uygulama kapanınca aktif iş “kesildi” olarak saklanır. Yeniden açıp Devam et ile tamamlanan aşamaları koruyarak sürdürebilirsin. Kontrol hatasında plan korunur ve üretim yeniden denenir.
- Çalışma kaydı, dosyalar, pano ve rapor diskte saklanır. Proje değiştirsen bile devam eden işin çıktısı kendi proje kökünde kalır.
- Model çağrısında toplam süre sınırı vardır. Zaman aşımı, yetki sorunu ve istek sınırı birbirinden ayrılır. Hata durumunda sonsuz bekleyen sahte çalışma yerine yeniden denenebilir durum gösterilir.
- Önceki otomatik yerel sunucu ve aralıklı yeniden bağlantı korunur. Kullanıcının sunucuyu durdurma tercihi korunur. Harici servislerin sürekli erişilebilirliği garanti edilemez.

## Bağlantılar ve düzen

- GitHub OAuth uygulaması yapılandırılmamışsa gerçek token alanı ve token oluşturma bağlantısı gösterilir. Kayıttan sonra bağlantı testi yapılır; sır kullanıcı arayüzüne geri dönmez.
- Yapılandırılmamış diğer OAuth bağlantıları bağlandı gibi gösterilmez. İlgili sağlayıcı hazırlığı hâlâ gerekebilir.
- MCP şablonu yalnız kaydedilmez: süreç başlatılıp bağlantı denenir, hata görünür. Windows npm/npx başlatma gerçek Node CLI üzerinden yapılır. Bunlar için yerel Node/npm ve gerekirse internet gerekir.
- Bağlantı formu galeriyle üst üste yığılmaz. Çalışma sırasında tanıtım alanı gizlenir; ekip kurma düğmeleri görünür kalır. Önceki etkileşimli rehber ve Votion komutları korunur.

## Kapsam ve doğrulama

Bu bir imzasız test sürümüdür. Windows yayıncı doğrulaması içermez. Model/görsel servisleri kendi sağlayıcını gerektirir ve ücretli olabilir. İptal daha önce başlayan isteğin ücretini geri almaz. Görsel desteği OpenAI uyumlu görüntü uç noktası ve tanınan bir görsel modeline bağlıdır.

Bu sürüm yeni dosya üretir; mevcut depoyu kendi başına değiştirip bağımlılık kurmaz, kabuk komutu çalıştırmaz veya projeyi yayınlamaz. Dosya kontrolü uygulamanın işlevsel olarak test edildiği anlamına gelmez. İnternette araştırma yapıldığı veya desteklenmeyen bir dış hizmet işleminin tamamlandığı iddia edilmez. Votion’ın bilgisayar erişimi desteklenen komutlarla sınırlıdır.

Yerel testler kalıcı iş akışı, iptal/geç yanıt, yeniden başlatma sonrası devam, güvenli çıktı yolu ve bağlantı hatalarını kapsar. Gerçek Electron denemesi HTTP test sağlayıcısıyla canlı ekip durumu, eşzamanlı durum sorusu, dosya ve görsel üretimi, pano/rapor, durdur/devam ve GitHub kurulumunu yürütür. Gerçek npm MCP süreci de ayrıca denenir. Bu testler ücretli harici sağlayıcının üretimdeki erişilebilirliğini ölçmez.

Windows yayın hattı hedef testleri, gerçek Electron denemelerini, paketlemeyi, ikonlu NSIS kurulumunu ve sessiz kurulum/kaldırma ile kısayol/profil koruma kontrolünü tamamladıktan sonra bu sürümü yayımlar. Mikrofon ve kurulum sihirbazının elle etkileşim testi bu otomatik kontrollerin kapsamında değildir.

## Geri bildirim

Windows sürümünü, uygulama sürümünü, izlediğin adımları ve beklediğin/gördüğün sonucu yaz. Anahtar, parola ve özel sohbet paylaşma.
