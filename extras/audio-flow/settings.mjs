// PhoneBox's settings, as an add-on may change them (docs/COMMUNITY-ADDONS.md).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export async function change(edit) {
  const port = JSON.parse(readFileSync(join(process.env.APPDATA, 'PhoneBox', 'config.json'), 'utf8').replace(/^\uFEFF/, '')).port || 8765;
  const url = `http://127.0.0.1:${port}/api/settings`;
  const r = await fetch(url).catch(() => { throw new Error('O PhoneBox não está aberto'); });
  if (!r.ok) throw new Error('PhoneBox: HTTP ' + r.status);
  const c = await r.json();
  edit(c);
  const w = await fetch(url, { method: 'PUT', body: JSON.stringify(c),
    headers: { 'Content-Type': 'application/json', 'X-Config-Version': r.headers.get('X-Config-Version') } });
  if (!w.ok) throw new Error(`PhoneBox: HTTP ${w.status} ${(await w.text()).slice(0, 300)}`);
}

export const isOurs = (w) => w.id === 'audio-flow' && w.type === 'html';
