'use client';

// Sayfayı yazdırma düğmesi (ör. cayma formu). Satır içi betik yok: React olay işleyicisi kullanılır (CSP uyumlu).
export function PrintButton({ label = 'Yazdır' }) {
  return (
    <button type="button" className="pk-btn is-ghost pk-print-btn" onClick={() => window.print()}>{label}</button>
  );
}
