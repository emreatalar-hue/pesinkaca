import { thresholdText } from '@/lib/shipping.js';

// Web uygulaması bildirimi: telefona "Ana ekrana ekle" yapıldığında ad, simge ve renkler.
export default function manifest() {
  return {
    name: 'peşin kaça? · KDV dahil peşin fiyatlar',
    short_name: 'peşin kaça?',
    description: `Gördüğünüz fiyat KDV dahil peşin fiyattır; ${thresholdText()} ve üzeri ürünlerde kargo da dahildir.`,
    start_url: '/',
    display: 'standalone',
    background_color: '#F4F5F1',
    theme_color: '#14181A',
    lang: 'tr',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
