'use client';
import { useState } from 'react';

export function CopyButton({ text, label }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="pk-copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          /* pano izni yoksa kullanıcı metni elle seçer */
        }
      }}
    >
      {done ? 'Kopyalandı' : label}
    </button>
  );
}
