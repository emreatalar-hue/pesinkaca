import { toolPath } from '@/lib/araclar/tools.js';

/** Araç kartları (dizin ve araç sayfasının altındaki "Diğer hesaplama araçları"). */
export default function ToolCards({ tools, heading: H = 'h2' }) {
  return (
    <ul className="pk-tool-list">
      {tools.map((t) => (
        <li key={t.key}>
          <img src={t.icon} alt="" width="96" height="96" loading="lazy" decoding="async" />
          <div>
            <H><a href={toolPath(t)}>{t.name}</a></H>
            <p>{t.short}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
