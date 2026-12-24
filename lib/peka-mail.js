// PEKA e-posta metinleri (saf). Satıcı bildirim kuralı: müşterinin kişisel verisi (ad, telefon, e-posta, not) ve yazışma metni e-postada
// YOKTUR; yalnız talep no, görüşme no, tarih, sayılar ve yönetim paneli bağlantısı.
import { usdText } from './peka-config.js';

const site = () => (process.env.APP_URL || 'https://pesinkaca.com').replace(/\/$/, '');
const when = (d) => new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' });

/** Yeni destek talebi (sohbet içi form). r: { id, conv_ref, conversation_id, created_at } */
export function supportMail(r, base = site()) {
  return {
    subject: `PEKA: yeni destek talebi #${r.id}`,
    text: [
      `Talep no: ${r.id}`,
      r.conv_ref ? `Görüşme no: ${r.conv_ref}` : null,
      `Tarih: ${when(r.created_at)}`,
      '',
      'Müşteri, PEKA yapay zekâ asistanıyla görüşürken dönüş yapılmasını istedi.',
      'Müşterinin iletişim bilgileri ve yazışma güvenlik gereği e-postada yer almaz.',
      `Talebi ve yazışmayı görmek için: ${base}/admin/peka?destek=${r.id}`,
    ]
      .filter((x) => x !== null)
      .join('\n'),
  };
}

/** Günlük özet (09:00). s: lib/peka-store.js daySummary; month: { usd }; limit: günlük tavan. */
export function dailySummaryMail(s, { month, limit, retention }, base = site()) {
  const [y, m, d] = s.day.split('-');
  return {
    subject: `PEKA günlük özet · ${d}.${m}.${y}: ${s.conversations} konuşma, ${s.support} destek talebi`,
    text: [
      `PEKA yapay zekâ asistanı — ${d}.${m}.${y} özeti`,
      '',
      `Yeni konuşma: ${s.conversations}`,
      `Mesajlaşılan konuşma: ${s.active}`,
      `Yeni konuşmalardaki mesaj: ${s.messages}`,
      `Destek talebi (form): ${s.support}${s.openSupport ? ` · bekleyen toplam: ${s.openSupport}` : ''}`,
      `Temsilci (WhatsApp/telefon) istenen konuşma: ${s.handoffs}`,
      `Günlük bütçe dolduğu için yanıtlanamayan mesaj: ${s.budgetHits}`,
      `Web araması: ${s.searches}`,
      `Harcama: ${usdText(s.cost)} (günlük tavan ${usdText(limit)}) · bu ay: ${usdText(month.usd)}`,
      '',
      `Yazışmalar yalnız yönetim panelinde görünür: ${base}/admin/peka`,
      s.support ? `Destek talepleri: ${base}/admin/peka?bolum=destek` : null,
      `Yazışmalar ${retention} gün sonra kendiliğinden silinir.`,
    ]
      .filter((x) => x !== null)
      .join('\n'),
  };
}
