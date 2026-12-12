// Havale hesap kartları (sunucu bileşeni): banka logosu ya da ad rozeti, alıcı, 4'erli IBAN, kopyalama düğmeleri ve IBAN QR kodu.
// Logo yalnız public/banka/<slug>.svg|png|webp dosyası varsa gösterilir (lib/bank-logos.js); logo çizilmez.
import { CopyButton } from '@/components/CopyButton.js';
import { bankLogo } from '@/lib/bank-logos.js';
import { ibanQr } from '@/lib/iban-qr.js';
import { groupIban, compactIban } from '@/lib/pay-rules.js';

function Qr({ iban, id }) {
  const qr = ibanQr(iban);
  if (!qr) return null;
  return (
    <figure className="pk-qr">
      <svg viewBox={`0 0 ${qr.size} ${qr.size}`} width="148" height="148" role="img" aria-labelledby={`${id}-qr`} shapeRendering="crispEdges">
        <title id={`${id}-qr`}>{`IBAN QR kodu: ${groupIban(iban)}`}</title>
        <rect width={qr.size} height={qr.size} fill="#fff" />
        <path d={qr.d} fill="#000" />
      </svg>
      <figcaption>Mobil bankacılıkta QR ile IBAN&apos;ı okutun</figcaption>
    </figure>
  );
}

export default function BankAccounts({ accounts }) {
  return (
    <ul className="pk-bankcards" aria-label="Havale yapılacak banka hesapları">
      {accounts.map((b, i) => {
        const logo = bankLogo(b.bank);
        const id = `pk-bank-${i}`;
        return (
          <li key={b.iban} className="pk-bankcard">
            <div className="pk-bankcard-info">
              <div className="pk-bankcard-head">
                {logo ? <img src={logo} alt="" height="32" className="pk-bank-logo" decoding="async" /> : <span className="pk-bank-badge" aria-hidden="true">{b.bank}</span>}
                <h3 id={`${id}-name`} className={logo ? 'pk-bank-name' : 'pk-sr'}>{b.bank}</h3>
              </div>
              <dl className="pk-bankcard-fields">
                <div>
                  <dt>Alıcı (hesap sahibi)</dt>
                  <dd>
                    <span className="pk-holder">{b.holder}</span>
                    <CopyButton text={b.holder} label="Alıcı adını kopyala" />
                  </dd>
                </div>
                <div>
                  <dt>IBAN</dt>
                  <dd>
                    <span className="pk-iban" translate="no">{groupIban(b.iban)}</span>
                    <CopyButton text={compactIban(b.iban)} label="IBAN'ı kopyala" done="IBAN kopyalandı" />
                  </dd>
                </div>
              </dl>
            </div>
            <Qr iban={b.iban} id={id} />
          </li>
        );
      })}
    </ul>
  );
}
