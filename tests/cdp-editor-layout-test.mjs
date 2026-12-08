import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const endpoint = process.argv[2];
const page = (await (await fetch(`${endpoint}/json`)).json()).find(item => item.type === 'page');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});
let id = 0;
const command = (method, params = {}) => new Promise((resolve, reject) => {
  const request = ++id;
  const timer = setTimeout(() => { socket.removeEventListener('message', listener); reject(new Error(`${method} timed out`)); }, 15000);
  const listener = event => {
    const message = JSON.parse(event.data);
    if (message.id !== request) return;
    clearTimeout(timer); socket.removeEventListener('message', listener);
    if (message.error || message.result?.exceptionDetails) reject(new Error(JSON.stringify(message.error || message.result.exceptionDetails)));
    else resolve(message.result);
  };
  socket.addEventListener('message', listener);
  socket.send(JSON.stringify({ id: request, method, params }));
});
const evaluate = async expression => (await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
const frame = () => evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
const fixture = '# Interface planning\n\nWide document with **unchanged Markdown**.\n\n| API | Parameter | Purpose |\n| --- | --- | --- |\n| `queryDeviceCapability()` | `DEVICE_ATTRIBUTE_FABRIC_SUPPORTED_AND_VIRTUAL_MEMORY_CAPABILITY` | Description text that wraps inside the editor viewport. |\n';
const geometry = () => evaluate(`(()=>{
  const pane=document.querySelector('#editorPane'),editor=document.querySelector('#wysiwyg'),source=document.querySelector('#sourceEditor');
  const p=pane.getBoundingClientRect(),e=editor.getBoundingClientRect(),s=source.getBoundingClientRect(),h=editor.querySelector('h1')?.getBoundingClientRect(),t=editor.querySelector('table')?.getBoundingClientRect();
  return {paneWidth:pane.clientWidth,editorWidth:e.width,left:h?.left-p.left,right:p.left+pane.clientWidth-t?.right,tableWidth:t?.width,sourceWidth:s.width,sourceLeft:s.left-p.left,scrollWidth:pane.scrollWidth};
})()`);
try {
  await evaluate(`(async()=>{
    document.querySelector('#newBtn').click();
    const source=document.querySelector('#sourceEditor'),mode=document.querySelector('#sourceModeBtn');
    if(source.classList.contains('hidden'))mode.click();
    source.value=${JSON.stringify(fixture)};source.dispatchEvent(new Event('input',{bubbles:true}));mode.click();
    for(let i=0;i<150;i++){if(document.querySelector('#wysiwyg table'))return;await new Promise(r=>setTimeout(r,20))}
    throw new Error('Layout fixture projection timed out');
  })()`);
  const sizes = [];
  for (const width of [1800, 1100, 720]) {
    await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await frame();
    const result = await geometry();
    assert.ok(result.left >= 16 && result.left <= 34, `Excessive editor whitespace at ${width}px: ${JSON.stringify(result)}`);
    assert.ok(Math.abs(result.editorWidth - result.paneWidth) <= 1, `Fluid editor did not fill its pane: ${JSON.stringify(result)}`);
    assert.ok(result.right >= 16 && result.tableWidth <= result.editorWidth, `Long table tokens escaped the editor: ${JSON.stringify(result)}`);
    assert.ok(result.scrollWidth <= result.paneWidth + 1, `Table forced whole-document horizontal scrolling: ${JSON.stringify(result)}`);
    sizes.push({ viewport: width, gutter: Math.round(result.left) });
  }
  await command('Emulation.setDeviceMetricsOverride', { width: 1800, height: 900, deviceScaleFactor: 1, mobile: false });
  await frame();
  await mkdir(new URL('../.test-artifacts/', import.meta.url), { recursive: true });
  const mode = await evaluate("window.inkdown.getVersion().then(()=>location.href.includes('app.asar')?'packaged':'source')");
  const screenshot = await command('Page.captureScreenshot', { format: 'png' });
  await writeFile(new URL(`../.test-artifacts/editor-layout-${mode}.png`, import.meta.url), Buffer.from(screenshot.data, 'base64'));
  await evaluate(`(()=>{
    document.querySelector('[data-action="settings"]').click();
    const select=document.querySelector('#settingContentLayout');select.value='fixed';select.dispatchEvent(new Event('input',{bubbles:true}));
    const width=document.querySelector('#settingContentWidth');width.value='820';width.dispatchEvent(new Event('input',{bubbles:true}));
    document.querySelector('#settingsDone').click();
  })()`);
  await frame();
  const fixed = await geometry();
  assert.ok(Math.abs(fixed.editorWidth - 820) <= 1 && fixed.left > 100, `Explicit fixed width was ignored: ${JSON.stringify(fixed)}`);
  await evaluate(`document.querySelector('#sourceModeBtn').click()`);
  await frame();
  assert.equal(await evaluate("document.querySelector('#sourceEditor').value"), fixture, 'Layout changes altered Markdown');
  await evaluate(`(()=>{
    document.querySelector('[data-action="settings"]').click();
    const select=document.querySelector('#settingContentLayout');select.value='fluid';select.dispatchEvent(new Event('input',{bubbles:true}));
    document.querySelector('#settingsDone').click();
  })()`);
  await frame();
  const source = await geometry();
  assert.ok(Math.abs(source.sourceWidth - source.paneWidth) <= 1 && Math.abs(source.sourceLeft) <= 1, `Source mode retained oversized margins: ${JSON.stringify(source)}`);
  assert.equal(await evaluate("document.querySelector('#sourceEditor').value"), fixture);
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('inkdown.settings')).contentLayout"), 'fluid');
  console.log(JSON.stringify({ fluidEditor: true, sizes, boundedTable: true, fixedWidthOption: true, fluidSource: true, sourcePreserved: true }));
} finally {
  await command('Emulation.clearDeviceMetricsOverride').catch(() => {});
  socket.close();
}
