// Installs or updates the add-on: builds audio-flow-mix.exe, adds the shortcut and the page, starts it.
// Run again after editing widget.html or mix.cs. A page or widget that was moved or resized stays as it is.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findTool, stop } from './audio-flow.mjs';
import { change, isOurs } from './settings.mjs';

const here = dirname(fileURLToPath(import.meta.url));
findTool();
const exe = join(here, 'audio-flow-mix.exe'), source = join(here, 'mix.cs');
const build = !existsSync(exe) || statSync(exe).mtimeMs < statSync(source).mtimeMs;
if (build) {
  await stop(); // Windows keeps the file locked while it is copying audio
  execFileSync(join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    ['/nologo', '/optimize', '/target:winexe', '/platform:x64', '/out:' + exe, source], { stdio: 'inherit' });
}
const html = readFileSync(join(here, 'widget.html'), 'utf8'), vbs = join(here, 'audio-flow.vbs');
await change((c) => {
  const shortcut = { id: 'audio-flow', label: 'Fluxo de áudio', icon: '🔀', color: '#0d9488', cmd: 'wscript.exe',
    args: `"${vbs}" "${process.execPath}" {value}`, value: { min: 0, max: 80000000000, step: 0.001 } };
  const i = c.shortcuts.findIndex((x) => x.id === shortcut.id);
  if (i < 0) c.shortcuts.push(shortcut); else c.shortcuts[i] = shortcut;
  const placed = c.pages.flatMap((p) => p.widgets || []).filter(isOurs);
  for (const w of placed) w.options = { ...w.options, html };
  if (!placed.length) c.pages.push({ id: 'audio-flow', title: 'Fluxo de áudio', icon: '🔀', enabled: true, widgets: [
    { id: 'audio-flow', type: 'html', x: 0, y: 0, w: 12, h: 6, options: { html, swipe: true } }] });
});
await stop();
execFileSync('wscript.exe', [vbs, process.execPath, '0']);
console.log('Fluxo de áudio instalado.');
