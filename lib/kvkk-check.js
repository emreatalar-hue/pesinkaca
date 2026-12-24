// KVKK onay kutusunun tarayıcı uyarısı Türkçe (tarayıcının kendi dilindeki "Please check this box" yerine). Ürün fiyat teklifi formu
// (components/ProductForms.js) ve PEKA destek formu (components/PekaPanel.js) kullanır. Saf modül.
export const KVKK_REQUIRED_MSG = 'Devam etmek için KVKK onayını işaretleyin.';
/** onInvalid: işaretlenmemiş zorunlu kutuda Türkçe uyarı. */
export const kvkkInvalid = (e) => e.currentTarget.setCustomValidity(KVKK_REQUIRED_MSG);
/** onChange: özel uyarı temizlenir (yoksa kutu işaretlense de geçersiz kalır); kutu yeniden kaldırılırsa required yine devreye girer. */
export const kvkkChange = (e) => e.currentTarget.setCustomValidity('');
