// Kalp simgesinin tek çizimi (components/Favorites.js Heart <use> ile kullanır). fill verilmez: düğmeden miras alınır (dolu / boş kalp).
export default function HeartSymbol() {
  return (
    <svg aria-hidden="true" width="0" height="0" style={{ display: 'none' }}>
      <path id="pk-heart" d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8.2 3.4 4.5 7 4.5c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.6 0 5.5 3.7 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2Z" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
    </svg>
  );
}
