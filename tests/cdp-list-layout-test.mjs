import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const endpoint = process.argv[2];
const page = (await (await fetch(`${endpoint}/json`)).json()).find(page => page.type === 'page');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})});
let id=0;
const command=(method,params={})=>new Promise((resolve,reject)=>{
  const request=++id,listener=event=>{const message=JSON.parse(event.data);if(message.id!==request)return;
    clearTimeout(timer);
    socket.removeEventListener('message',listener);
    if(message.error||message.result?.exceptionDetails)reject(new Error(JSON.stringify(message.error||message.result.exceptionDetails)));
    else resolve(message.result)};
  const timer=setTimeout(()=>{socket.removeEventListener('message',listener);reject(new Error(`${method} timeout: ${String(params.expression ?? '').slice(0,180)}`))},15000);
  socket.addEventListener('message',listener);socket.send(JSON.stringify({id:request,method,params}));
});
const evaluate=async expression=>(await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})).result.value;
const fixtures=[
  '* **Compact parent**:\n  1. First child\n  2. Second child\n\n* **Other parent**:\n  1. Third child\n  2. Fourth child\n',
  '- **Loose parent**\n\n  1. First child\n\n  2. Second child\n\n- Other parent\n\n  1. Third child\n\n  2. Fourth child\n',
  '- [ ] Task parent\n\n  1. First child\n\n  2. Second child\n\n- [x] Other parent\n\n  1. Third child\n\n  2. Fourth child\n'
];
try {
  for(const markdown of fixtures){
    await evaluate(`(async()=>{document.querySelector('#newBtn').click();const s=document.querySelector('#sourceEditor'),b=document.querySelector('#sourceModeBtn');
      if(s.classList.contains('hidden'))b.click();s.value=${JSON.stringify(markdown)};s.dispatchEvent(new Event('input',{bubbles:true}));b.click();
      for(let i=0;i<150;i++){const c=document.querySelector('#wysiwyg [data-list-content]');if(c?.textContent.includes(${JSON.stringify(markdown.match(/(?:Compact|Loose|Task) parent/)[0])})){await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return}await new Promise(r=>setTimeout(r,20))}throw new Error('List layout projection timed out')})()`);
    const layout=await evaluate(`(()=>{const rows=[...document.querySelectorAll('#wysiwyg li > [data-list-content]')],rect=n=>{const r=document.createRange();r.selectNodeContents(n);return r.getBoundingClientRect()};
      const line=parseFloat(getComputedStyle(rows[0]).lineHeight),children=[...document.querySelectorAll('#wysiwyg ol > li > [data-list-content]')];
      return {line,heights:rows.map(n=>rect(n).height),itemGaps:[rect(children[1]).top-rect(children[0]).bottom,rect(children[3]).top-rect(children[2]).bottom],parentGap:rect(children[0]).top-rect(rows[0]).bottom,text:rows.map(n=>n.textContent)};
    })()`);
    assert.ok(layout.heights.every(h=>h<=layout.line*1.15),`Short list rows acquired phantom lines: ${JSON.stringify(layout)}`);
    assert.ok(layout.itemGaps.every(g=>g>=0&&g<layout.line*.75),`List item margins were amplified: ${JSON.stringify(layout)}`);
    assert.ok(layout.parentGap>=0&&layout.parentGap<layout.line,`Nested list margin was amplified: ${JSON.stringify(layout)}`);
    assert.ok(layout.text.every(t=>!t.endsWith('\n')), 'HTML formatting newlines must not enter editable content');
    if(markdown===fixtures.at(-1)){
      await mkdir(new URL('../.test-artifacts/',import.meta.url),{recursive:true});
      const mode=await evaluate("location.href.includes('app.asar')?'packaged':'source'");
      const capture=await command('Page.captureScreenshot',{format:'png'});
      await writeFile(new URL(`../.test-artifacts/list-layout-${mode}.png`,import.meta.url),Buffer.from(capture.data,'base64'));
    }
    await evaluate("document.querySelector('#sourceModeBtn').click()");
    assert.equal(await evaluate("document.querySelector('#sourceEditor').value"),markdown,'Projection must retain exact original source');
  }
  const preserved='- Parent\n\n  First **bold** and *italic* paragraph.\n\n  Second paragraph.\n\n  1. Nested item\n\n- line one  \n  line two\n\n> Quote first\n>\n> Quote second\n\n```text\n  keep  spaces\n\n    deep\tcode\n```\n';
  await evaluate(`(async()=>{const s=document.querySelector('#sourceEditor'),b=document.querySelector('#sourceModeBtn');if(s.classList.contains('hidden'))b.click();s.value=${JSON.stringify(preserved)};s.dispatchEvent(new Event('input',{bubbles:true}));b.click();for(let i=0;i<150&&!document.querySelector('#wysiwyg pre');i++)await new Promise(r=>setTimeout(r,20));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})()`);
  assert.equal(await evaluate("document.querySelector('#wysiwyg pre code').textContent"),'  keep  spaces\n\n    deep\tcode\n','Code whitespace must remain byte-exact');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('#wysiwyg > ul > li:first-child > p')].map(p=>p.textContent)"), ['First bold and italic paragraph.', 'Second paragraph.'], 'Intentional paragraphs must stay distinct');
  assert.ok(await evaluate("[...document.querySelectorAll('#wysiwyg [data-list-content]')].some(n=>n.textContent.includes('line one')&&n.querySelector('br'))"),'Explicit Markdown hard breaks must remain editable');
  const equivalent=await evaluate(`(async()=>{const {normalizeProjectionWhitespace}=await import('./core/projection-whitespace.js');const html=await window.inkdown.renderMarkdown(${JSON.stringify(fixtures[0])});const a=document.createElement('div'),b=document.createElement('div');a.innerHTML=html;b.innerHTML=html.replace(/\\n(?=<)/g,'');normalizeProjectionWhitespace(a);normalizeProjectionWhitespace(b);return a.innerHTML===b.innerHTML})()`);
  assert.equal(equivalent,true,'Pretty and compact HTML must have identical projection semantics');
  await evaluate("document.querySelector('#wysiwyg').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#sourceModeBtn').click()");
  assert.equal(await evaluate("document.querySelector('#sourceEditor').value"),preserved,'No-op normalization must preserve original source bytes');
  const ordered = '- Parent intro\n\n  - Child text\n\n  After child\n\n  > Quote block\n\n  ```text\n  Code block\n  ```\n';
  await evaluate(`(()=>{const s=document.querySelector('#sourceEditor');s.value=${JSON.stringify(ordered)};s.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#sourceModeBtn').click()})()`);
  await evaluate(`(async()=>{for(let i=0;i<150&&!document.querySelector('#wysiwyg li pre');i++)await new Promise(r=>setTimeout(r,20));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})()`);
  const blocks = await evaluate("[...document.querySelector('#wysiwyg > ul > li').children].map(n=>n.tagName)");
  assert.deepEqual(blocks, ['SPAN', 'UL', 'P', 'BLOCKQUOTE', 'PRE'], 'A list item must project every block in source order');
  await evaluate("(()=>{const e=document.querySelector('#wysiwyg'),n=e.querySelector('[data-list-content]');e.focus();getSelection().collapse(n,n.childNodes.length)})()");
  await command('Input.insertText', { text: '!' });
  await evaluate("document.querySelector('#sourceModeBtn').click()");
  assert.match(await evaluate("document.querySelector('#sourceEditor').value"), /Parent intro![\s\S]*Child text[\s\S]*After child[\s\S]*Quote block[\s\S]*Code block/, 'Editing a list must preserve all member blocks in order');
  const literal = '```text\nx == 1 && y == 2\n[^code]: KEEP_CODE_LINE\n```\n\nPlain paragraph\n';
  await evaluate(`(()=>{const s=document.querySelector('#sourceEditor');s.value=${JSON.stringify(literal)};s.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#sourceModeBtn').click()})()`);
  await evaluate(`(async()=>{const e=document.querySelector('#wysiwyg');for(let i=0;i<150&&!e.querySelector(':scope > p');i++)await new Promise(r=>setTimeout(r,20));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const p=e.querySelector(':scope > p');e.focus();getSelection().collapse(p,p.childNodes.length)})()`);
  await command('Input.insertText', { text: '!' });
  await evaluate("document.querySelector('#sourceModeBtn').click()");
  assert.equal(await evaluate("document.querySelector('#sourceEditor').value"), literal.replace('Plain paragraph', 'Plain paragraph!'), 'Editing another block must retain the exact fenced code source');
  console.log(JSON.stringify({compactAndLooseLists:true,taskLists:true,noPhantomLines:true,boundedSpacing:true,codeAndInlineWhitespace:true,intentionalBreaks:true,formattingIndependent:true,exactSource:true,orderedListBlocks:true,literalCodePreservedAfterEdit:true}));
}finally{socket.close()}
