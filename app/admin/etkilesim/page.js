import { requireAdminPage, ADMIN_META } from '@/lib/admin-guard.js';
import AdminNav from '@/components/AdminNav.js';
import { AdminQuestions, AdminCoupons } from '@/components/AdminEngage.js';
import { adminQuestions, quoteCounts } from '@/lib/engage.js';
import { adminCoupons } from '@/lib/coupons.js';
import { AdminReviews } from '@/components/AdminReviews.js';
import { adminReviews } from '@/lib/reviews.js';

export const metadata = { title: 'Soru, yorum ve kupon · Yönetim', ...ADMIN_META };

export default async function AdminEngagePage() {
  const st = await requireAdminPage();
  const [questions, quotes, coupons, reviews] = await Promise.all([adminQuestions(), quoteCounts(), adminCoupons(), adminReviews()]);
  return (
    <div className="pk-wrap">
      <h1>Soru, yorum ve kupon</h1>
      <AdminNav active="etkilesim" admin={st.admin} />
      <h2>Ürün soruları ({questions.pending.length})</h2>
      <AdminQuestions {...JSON.parse(JSON.stringify(questions))} />
      <h2 id="yorumlar">Yorumlar ({reviews.pending.length} onay bekliyor)</h2>
      <AdminReviews {...JSON.parse(JSON.stringify(reviews))} />
      <h2>Teklif talepleri ({quotes.yeni} yeni)</h2>
      <p>Ürün fiyat teklifleri ve kurumsal talepler artık ayrı sayfada: <a href="/admin/teklifler">Teklif talepleri</a>.</p>
      <h2>Kuponlar</h2>
      <AdminCoupons coupons={JSON.parse(JSON.stringify(coupons))} />
    </div>
  );
}
