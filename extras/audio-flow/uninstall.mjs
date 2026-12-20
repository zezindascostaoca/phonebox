// Removes the add-on from PhoneBox and undoes what would otherwise stay: muted applications and cables, and
// applications that record from a virtual cable only because of it. The folder itself can be deleted afterwards.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findTool, nothing, stop } from './audio-flow.mjs';
import { change, isOurs } from './settings.mjs';

const file = join(dirname(fileURLToPath(import.meta.url)), 'state.json');
await change((c) => {
  c.shortcuts = c.shortcuts.filter((x) => x.id !== 'audio-flow');
  c.pages = c.pages.filter((p) => {
    const others = (p.widgets || []).filter((w) => !isOurs(w));
    if (others.length === (p.widgets || []).length) return true;
    p.widgets = others;
    return p.id !== 'audio-flow' || others.length > 0;
  });
});
await stop();
if (existsSync(file)) {
  const saved = { ...nothing(), ...JSON.parse(readFileSync(file, 'utf8')) }, tool = findTool();
  const onCable = new Set(Object.keys(saved.bus));
  for (const x of saved.off) {
    const [app, device] = x.split('|');
    if (device.startsWith('{0.0.1.')) { onCable.add(app); execFileSync(tool, ['/Unmute', device]); } else execFileSync(tool, ['/Unmute', app]);
  }
  for (const app of onCable) execFileSync(tool, ['/SetAppDefault', 'DefaultCaptureDevice', 'all', app]);
  rmSync(file);
}
console.log('Fluxo de áudio removido.');
