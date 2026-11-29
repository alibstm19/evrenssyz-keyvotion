# Keyvotion Console 3.6.0 Preview

## Kurulum

`Keyvotion-Console-Setup-3.6.0-x64.exe` dosyasını aç. Türkçe sihirbaz kullanıcı hesabına kurar; Keyvotion ikonlu masaüstü ve Başlat menüsü kısayolları ekler. Taşınabilir ZIP alternatifi de vardır. Önce açık Keyvotion pencerelerini kapat. Güncelleme profil ve proje klasörlerini silmez.

## Yenilikler

- Aranabilen 12 konulu rehber: işlem adımları, beklenen sonuç, sorun giderme ve canlı ekranda gösterme turları.
- Genişletilmiş Votion: okunabilir Gönder düğmesi, çok satırlı yazı alanı, Çalışma / Bilgisayar / Keşfet kısayolları, sohbeti temizleme, Enter ile gönderme ve Escape ile kapatma.
- Yazılı/sesli istekleri gerçek masaüstü eylemlerine bağlayan eksik renderer köprüsü düzeltildi.
- Klasör açma, dosya adında arama, sistem bilgisi, sekmeye gitme, Windows ayar sayfaları ve web adresi açma eklendi. Dosya araması kök, derinlik ve adet sınırlarıyla çalışır; sembolik bağlantıları izlemez.
- Yerel seans motoru artık paket içinde. İlk açılışta ayrı OpenCode kurulumu, PATH ayarı veya sunucu parolası istemez. Kimlik doğrulama parolası yalnız bellekte tutulur; dinleyici yalnız bu bilgisayardan erişilebilir.
- Sunucu yöneticisindeki baseUrl/serverURL okuma hatası düzeltildi. Bağlantı gözcüsünün kalıcı deneme kesmesi kaldırıldı; hata halinde aralıklı yeniden dener. Kullanıcının Durdur tercihi korunur.
- Otomatik ekip kurma kadro kaydından sonra gerçek seansları hazırlar. Yeniden denemede mevcut seansları çoğaltmaz. Eski bağlantısı olmayan kadrolar yerel motor açılınca yeniden bağlanır.
- Ana alan geniş ekranda sağ panele kadar yayılır; lider masası tam ekranlık boşluk bırakmaz. Denetim filtreleri ve düğmeler daralıp harf harf bölünmez.
- Uygulama EXE’si, kurulum/kaldırma sihirbazı ve kısayollar Keyvotion ikonunu kullanır.
- Önceki sürümdeki 5 otomatik ve sessiz tanıtım filmi korunur.

## Sınırlar

Bu test sürümü imzasızdır; Windows yayıncı doğrulaması göstermez. Yerel Keyvotion motoru sohbet, model yanıtı ve seans yönetimi sağlar; OpenCode’un otonom kodlama/dosya/kabuk araçlarını uygulamaz. Tam harici OpenCode motoru için `KEYVOTION_OPENCODE_BIN` ile uygun çalıştırılabilir dosya seçilebilir. Farklı API sürümleri uyumlu olmayabilir. Uzak sunucu özel olarak seçildiyse erişilebilirliği o sunucuya bağlıdır.

Model yanıtları ve konuşma servisleri kullanıcının sağlayıcısını gerektirir. Ekran görüntüsü alma görsel içerik analizi değildir. Votion’ın bilgisayar işlemleri desteklenen komutlarla sınırlıdır. Durdur işlemi geç gelen model yanıtını kabul etmez; sağlayıcıda başlamış isteğin ücretlendirmesini geri alamaz.

Gerçek Windows kullanıcı oturumunda mikrofon, Windows ayarları ve kurulum sihirbazının elle kullanım testi yapılmamıştır. Linux üzerinde gerçek Electron açılışı, otomatik bağlantı, rehber, canlı tur ve Votion sistem bilgisi işlemi doğrulandı. Windows üzerinde derleme ve hedef testler GitHub Actions’ta çalıştırılır.

## Geri bildirim

Windows sürümü, uygulama sürümü, izlediğin adımlar, beklenen ve görülen sonucu yaz. Anahtar, parola ve özel sohbet paylaşma.
