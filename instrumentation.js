// Next.js sunucu açılışında bir kez çalışır: tarayıcı sayılarını (lib/crawlers.js) dakikada bir veritabanına yazan zamanlayıcı.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  try {
    const { startCrawlFlush } = await import('./lib/crawler-store.js');
    startCrawlFlush();
  } catch (err) {
    console.error(`[tarayıcı] başlatılamadı: ${err.message}`);
  }
}
