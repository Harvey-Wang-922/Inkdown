import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, readFile, rename, unlink, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const endpoint = process.argv[2];
const page = (await (await fetch(`${endpoint}/json`)).json()).find(item => item.type === 'page');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
let id = 0, acceptDialog = false;
const dialogs = [];
const command = (method, params = {}) => new Promise((resolve, reject) => {
  const request = ++id;
  const listener = event => {
    const message = JSON.parse(event.data);
    if (message.id !== request) return;
    socket.removeEventListener('message', listener);
    if (message.error || message.result?.exceptionDetails) reject(new Error(JSON.stringify(message.error || message.result.exceptionDetails)));
    else resolve(message.result);
  };
  socket.addEventListener('message', listener);
  socket.send(JSON.stringify({ id: request, method, params }));
});
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.method === 'Page.javascriptDialogOpening') {
    dialogs.push(message.params.message);
    void command('Page.handleJavaScriptDialog', { accept: acceptDialog });
  }
});
const evaluate = async expression => (await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
async function waitFor(check, label) {
  const deadline = Date.now() + 8000;
  while (!await check()) {
    if (Date.now() > deadline) throw new Error(`External change timeout: ${label}`);
    await new Promise(resolve => setTimeout(resolve, 30));
  }
}
const dom = expression => () => evaluate(expression);
const shortcut = async key => {
  for (const type of ['keyDown', 'keyUp']) await command('Input.dispatchKeyEvent', { type, key, code: 'Key' + key.toUpperCase(), modifiers: 2, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) });
};
const root = fileURLToPath(new URL('../.test-profiles/', import.meta.url));
await mkdir(root, { recursive: true });
const folder = await mkdtemp(path.join(root, 'external-changes-'));
const file = path.join(folder, 'active.md'), background = path.join(folder, 'background.md');
try {
  await command('Page.enable');
  await writeFile(file, '# External original\n\noriginal body\n');
  await writeFile(background, '# Background original\n');
  await evaluate(`(async()=>{await new (await import('./core/session-recovery-storage.mjs')).SessionRecoveryStorage().write({paths:${JSON.stringify([file, background])},activePath:${JSON.stringify(file)},drafts:[],dirtyFiles:[]});})()`);
  await command('Page.reload');
  await waitFor(dom("document.querySelector('#wysiwyg h1')?.textContent==='External original' && document.querySelectorAll('.tab').length===2"), 'restore fixture');
  await writeFile(file, '# External updated\n\nchanged by another process\n');
  await waitFor(dom("document.querySelector('#wysiwyg h1')?.textContent==='External updated'"), 'live visual reload');
  await writeFile(background, '# Background updated\n');
  await evaluate("[...document.querySelectorAll('.tab')].find(t=>t.textContent.includes('background.md')).click()");
  await waitFor(dom("document.querySelector('#wysiwyg h1')?.textContent==='Background updated'"), 'background refresh');
  await evaluate("[...document.querySelectorAll('.tab')].find(t=>t.textContent.includes('active.md')).click()");
  const swap = path.join(folder, 'replacement.md');
  await writeFile(swap, '# Atomic replacement\n');
  await rename(swap, file);
  await waitFor(dom("document.querySelector('#wysiwyg h1')?.textContent==='Atomic replacement'"), 'atomic replacement');
  await evaluate("document.querySelector('#sourceModeBtn').click()");
  await evaluate(`(()=>{const s=document.querySelector('#sourceEditor');s.value='# Local unsaved\\n';s.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await writeFile(file, '# Disk conflict\n');
  await waitFor(dom("!document.querySelector('#externalChangeBanner').classList.contains('hidden')"), 'conflict banner');
  assert.equal(await evaluate("document.querySelector('#sourceEditor').value"), '# Local unsaved\n');
  const beforeDialogs = dialogs.length;
  await shortcut('s');
  await waitFor(async () => dialogs.length > beforeDialogs, 'save overwrite confirmation');
  assert.equal(await readFile(file, 'utf8'), '# Disk conflict\n', 'Declining overwrite must preserve the external file');
  acceptDialog = true;
  await evaluate("document.querySelector('#externalReloadBtn').click()");
  await waitFor(dom("document.querySelector('#sourceEditor').value==='# Disk conflict\\n'"), 'explicit conflict reload');
  const ownSaveDialogs = dialogs.length;
  await evaluate(`(()=>{const s=document.querySelector('#sourceEditor');s.focus();s.value='# Own saved version\\n';s.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await shortcut('s');
  await waitFor(async () => await readFile(file, 'utf8') === '# Own saved version\n', 'manual save');
  await waitFor(dom("document.querySelector('#saveState').textContent==='已保存'"), 'save acknowledgement');
  assert.equal(await evaluate("document.querySelector('#externalChangeBanner').classList.contains('hidden')"), true, 'Own save must not create a conflict');
  await shortcut('z');
  await waitFor(dom("document.querySelector('#sourceEditor').value==='# Disk conflict\\n'"), 'own save retains undo');
  await shortcut('y');
  await waitFor(dom("document.querySelector('#sourceEditor').value==='# Own saved version\\n'"), 'own save retains redo');
  await shortcut('s');
  await waitFor(dom("document.querySelector('#saveState').textContent==='已保存'"), 'save restored history');
  assert.equal(dialogs.length, ownSaveDialogs, 'Own saves must not prompt as external conflicts');
  await unlink(file);
  await waitFor(dom("document.querySelector('#externalChangeMessage').textContent.includes('删除')"), 'missing file feedback');
  assert.equal(await evaluate("document.querySelector('#sourceEditor').value"), '# Own saved version\n');
  await waitFor(dom(`(async()=>{const s=await new (await import('./core/session-recovery-storage.mjs')).SessionRecoveryStorage().load();return s?.dirtyFiles?.some(f=>f.path===${JSON.stringify(file)}&&f.content==='# Own saved version\\n')})()`), 'missing file private recovery');
  await writeFile(file, '# Recreated file\n');
  await waitFor(dom("document.querySelector('#sourceEditor').value==='# Recreated file\\n'"), 'recreated file refresh');
  assert.equal(await evaluate("document.querySelector('#externalChangeBanner').classList.contains('hidden')"), true);
  const longSource = '# Scroll original\n\n' + Array.from({ length: 120 }, (_, i) => `Paragraph ${i} stays in place.`).join('\n\n');
  await writeFile(file, longSource);
  await waitFor(dom(`document.querySelector('#sourceEditor').value===${JSON.stringify(longSource)}`), 'long source refresh');
  await evaluate("document.querySelector('#sourceModeBtn').click()");
  await waitFor(dom("document.querySelectorAll('#wysiwyg > p').length===120"), 'long visual projection');
  await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const before = await evaluate(`(()=>{const e=document.querySelector('#wysiwyg'),p=e.querySelectorAll('p')[60],r=document.createRange();e.focus({preventScroll:true});r.selectNodeContents(p);r.collapse(false);getSelection().removeAllRanges();getSelection().addRange(r);const pane=document.querySelector('#editorPane');pane.scrollTo({top:p.offsetTop-pane.clientHeight/2,behavior:'instant'});return pane.scrollTop})()`);
  await writeFile(file, longSource.replace('Scroll original', 'Scroll updated'));
  await waitFor(dom("document.querySelector('#wysiwyg h1')?.textContent==='Scroll updated'"), 'scroll-preserving refresh');
  await waitFor(dom("getSelection().anchorNode?.parentElement?.closest('p')?.textContent==='Paragraph 60 stays in place.'"), 'caret-preserving refresh');
  await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const after = await evaluate("document.querySelector('#editorPane').scrollTop");
  assert.ok(Math.abs(after - before) <= 4, `External reload moved the viewport: ${JSON.stringify({before,after})}`);
  await shortcut('f');
  await waitFor(dom("document.activeElement?.id==='findInput'"), 'find focus');
  await writeFile(file, longSource.replace('Scroll original', 'Scroll refreshed'));
  await waitFor(dom("document.querySelector('#wysiwyg h1')?.textContent==='Scroll refreshed'"), 'non-editor focus refresh');
  assert.equal(await evaluate("document.activeElement.id"), 'findInput', 'External reload stole find input focus');
  console.log(JSON.stringify({ liveVisual: true, background: true, atomicReplace: true, dirtyPreserved: true, overwriteConfirmation: true, explicitReload: true, ownSaveHistory: true, deletionRecovery: true, liveSource: true, caretViewportPreserved: true, noFocusSteal: true }));
} finally {
  socket.close();
  assert.ok(path.resolve(folder).startsWith(path.resolve(root) + path.sep));
  await rm(folder, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
}
