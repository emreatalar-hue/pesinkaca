// KVKK onay kutusunun tarayıcı uyarısı Türkçe (tarayıcının kendi dilindeki "Please check this box" yerine). Ürün fiyat teklifi formu
// (components/ProductForms.js) ve PEKA destek formu (components/PekaPanel.js) kullanır. Saf modül.
export const KVKK_REQUIRED_MSG = 'Devam etmek için KVKK onayını işaretleyin.';
/** onInvalid: işaretlenmemiş zorunlu kutuda Türkçe uyarı. */
export const kvkkInvalid = (e) => e.currentTarget.setCustomValidity(KVKK_REQUIRED_MSG);
/** onChange: özel uyarı temizlenir (yoksa kutu işaretlense de geçersiz kalır); kutu yeniden kaldırılırsa required yine devreye girer. */
export const kvkkChange = (e) => e.currentTarget.setCustomValidity('');

/** Zorunlu / biçimli alanların tarayıcı uyarısı Türkçe (PEKA destek formu: ad soyad, telefon, e-posta). */
export const FIELD_REQUIRED_MSG = 'Lütfen bu alanı doldurun.';
export const EMAIL_INVALID_MSG = 'Lütfen geçerli bir e-posta adresi yazın.';
export function fieldMessage(v, minLength = 0) {
  if (v.valueMissing) return FIELD_REQUIRED_MSG;
  if (v.typeMismatch) return EMAIL_INVALID_MSG;
  if (v.tooShort) return `Lütfen en az ${minLength} karakter yazın.`;
  return '';
}
/** onInvalid: Türkçe uyarı. */
export const fieldInvalid = (e) => e.currentTarget.setCustomValidity(fieldMessage(e.currentTarget.validity, e.currentTarget.minLength));
/** onInput: özel uyarı temizlenir (yoksa alan düzeltilse de geçersiz kalır). */
export const fieldInput = (e) => e.currentTarget.setCustomValidity('');
