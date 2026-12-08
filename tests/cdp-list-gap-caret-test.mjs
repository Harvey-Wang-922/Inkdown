import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const endpoint = process.argv[2];
const page = (await (await fetch(`${endpoint}/json`)).json()).find(item => item.type === 'page');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
let id = 0;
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
const evaluate = async expression => (await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
const markdown = '- **Parent heading**\n\n  1. First child with `inline_identifier`\n\n  2. Second child with **emphasis**. ' +
  'Continuation text stays in the same item. '.repeat(6) + '\n\n  3. Third child remains at the same nesting level.\n\nOutside paragraph.\n';
try {
  await evaluate(`(async()=>{
    document.querySelector('#newBtn').click();
    const source=document.querySelector('#sourceEditor'),button=document.querySelector('#sourceModeBtn');
    if(source.classList.contains('hidden'))button.click();
    source.value=${JSON.stringify(markdown)};source.dispatchEvent(new Event('input',{bubbles:true}));button.click();
    for(let i=0;i<100&&!document.querySelector('#wysiwyg ol li > [data-list-content]');i++)await new Promise(r=>setTimeout(r,20));
    const style=document.createElement('style');style.textContent='#wysiwyg ol > li { margin-block:1.5em; }';document.head.append(style);
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  })()`);
  const points = await evaluate(`(()=>{
    const editor=document.querySelector('#wysiwyg'),children=[...editor.querySelectorAll('ol > li > [data-list-content]')];
    const rect=node=>{const r=document.createRange();r.selectNodeContents(node);return r.getBoundingClientRect()};
    return children.slice(0,-1).flatMap((content,index)=>{
      const a=rect(content),b=rect(children[index+1]),gap=b.top-a.bottom;
      if(gap<20)throw new Error('Loose-list fixture needs a real vertical gap: '+gap);
      return [.3,.7].flatMap(fraction=>[a.left-12,editor.getBoundingClientRect().right-50].map(x=>({x,y:a.bottom+gap*fraction})))
    });
  })()`);
  for (let pass = 0; pass < 5; pass++) for (const point of points) {
    await command('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    const selected = await evaluate(`(()=>{
      const s=getSelection(),slot=document.querySelector('[data-caret-gap]'),r=slot?.getBoundingClientRect();
      return {inGap:Boolean(slot?.contains(s.anchorNode)),top:r?.top,bottom:r?.bottom};
    })()`);
    assert.equal(selected.inGap, true, `Gap click must have an editable landing point: ${JSON.stringify({point,selected})}`);
    assert.ok(selected.top <= point.y && selected.bottom >= point.y, `Caret line must contain the clicked Y: ${JSON.stringify({point,selected})}`);
  }
  const wrapped = await evaluate(`(()=>{const c=document.querySelectorAll('#wysiwyg ol > li > [data-list-content]')[1],r=document.createRange();r.selectNodeContents(c);const lines=[...r.getClientRects()].filter(r=>r.width>0),last=lines.at(-1);return {x:lines[0].left-12,y:(last.top+last.bottom)/2}})()`);
  for (const type of ['mousePressed','mouseReleased']) await command('Input.dispatchMouseEvent',{type,...wrapped,button:'left',clickCount:1});
  assert.ok(await evaluate(`(()=>{const c=document.querySelectorAll('#wysiwyg ol > li > [data-list-content]')[1],s=getSelection(),r=document.createRange();r.selectNodeContents(c);r.setEnd(s.anchorNode,s.anchorOffset);return c.contains(s.anchorNode)&&r.toString().length>50})()`), 'Marker-side clicks on a wrapped row must retain that row');
  const dragEnd = await evaluate(`(()=>{const c=document.querySelectorAll('#wysiwyg ol > li > [data-list-content]')[2],r=c.getBoundingClientRect();return {x:r.left+35,y:(r.top+r.bottom)/2}})()`);
  await command('Input.dispatchMouseEvent',{type:'mousePressed',x:points[0].x,y:points[0].y,button:'left',clickCount:1});
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',...dragEnd,buttons:1});
  await command('Input.dispatchMouseEvent',{type:'mouseReleased',...dragEnd,button:'left',clickCount:1});
  assert.equal(await evaluate('!getSelection().isCollapsed'),true,'Dragging from an empty landing point must select text');
  const outside = await evaluate(`(()=>{const p=document.querySelector('#wysiwyg > p:last-child'),r=p.getBoundingClientRect();return {x:r.left+20,y:(r.top+r.bottom)/2}})()`);
  for (const type of ['mousePressed', 'mouseReleased']) await command('Input.dispatchMouseEvent', { type, ...outside, button: 'left', clickCount: 1 });
  assert.equal(await evaluate("Boolean(getSelection().anchorNode?.parentElement?.closest('#wysiwyg > p'))"), true, 'Ordinary paragraph clicks must remain native');
  await evaluate("document.querySelector('#sourceModeBtn').click()");
  assert.equal(await evaluate("document.querySelector('#sourceEditor').value"), markdown, 'Pointer placement must not change source');
  const fixtures = [
    { source: '# Heading\n\nFirst paragraph.\n\nSecond paragraph.\n', selector: '#wysiwyg > p:last-child' },
    { source: '- Parent heading\n\n  1. First child\n\n  2. Second child\n', selector: '#wysiwyg ol > li:first-child > [data-list-content]' },
    { source: '- Parent heading\n\n  1. First child\n\n  2. Second child\n', selector: '#wysiwyg ol > li:nth-child(2) > [data-list-content]', before: 'Second child' },
    { source: '> First quote paragraph.\n>\n> Second quote paragraph.\n', selector: '#wysiwyg blockquote > p:last-child' }
  ];
  for (const fixture of fixtures) {
    const point = await evaluate(`(async()=>{
      const source=document.querySelector('#sourceEditor'),button=document.querySelector('#sourceModeBtn');
      if(source.classList.contains('hidden'))button.click();
      source.value=${JSON.stringify(fixture.source)};source.dispatchEvent(new Event('input',{bubbles:true}));button.click();
      for(let i=0;i<100&&!document.querySelector(${JSON.stringify(fixture.selector)});i++)await new Promise(r=>setTimeout(r,20));
      let style=document.querySelector('#gap-test-style');if(!style){style=document.createElement('style');style.id='gap-test-style';document.head.append(style)}
      style.textContent='#wysiwyg p,#wysiwyg ol {margin-block:3em}';
      await new Promise(r=>setTimeout(r,320)); // End the fixture's source typing history group.
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const next=document.querySelector(${JSON.stringify(fixture.selector)}),r=next.getBoundingClientRect();
      const bottoms=[...document.querySelectorAll('#wysiwyg [data-list-content],#wysiwyg > p,#wysiwyg h1,#wysiwyg blockquote > p')].filter(n=>n!==next).map(n=>{const a=document.createRange();a.selectNodeContents(n);return a.getBoundingClientRect().bottom}).filter(y=>y<=r.top);
      // The layout is configurable: target the actual gap centre, not a fixed
      // offset that can land in typographic leading after spacing changes.
      return {x:r.left+8,y:(Math.max(...bottoms)+r.top)/2,nextTop:r.top};
    })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await command('Input.dispatchMouseEvent', { type, x:point.x,y:point.y, button: 'left', clickCount: 1 });
    const landing = await evaluate(`(()=>{const s=getSelection(),p=document.querySelector('[data-caret-gap]'),r=p?.getBoundingClientRect();return {inside:Boolean(p?.contains(s.anchorNode)),top:r?.top,bottom:r?.bottom}})()`);
    assert.ok(landing.inside && landing.top <= point.y && landing.bottom >= point.y, `Generic gap landing: ${JSON.stringify({fixture,point,landing})}`);
    const nextTop = await evaluate(`document.querySelector(${JSON.stringify(fixture.selector)}).getBoundingClientRect().top`);
    assert.ok(Math.abs(nextTop-point.nextTop)<1, `Positioning a caret must not move existing text: ${JSON.stringify({point,nextTop})}`);
    if (fixture.before === 'Second child') {
      await mkdir(new URL('../.test-artifacts/', import.meta.url), {recursive:true});
      const capture = await command('Page.captureScreenshot', {format:'png'});
      await writeFile(new URL('../.test-artifacts/caret-gap-landing.png',import.meta.url),Buffer.from(capture.data,'base64'));
    }
    if (fixture.source.startsWith('#')) await command('Input.imeSetComposition', {text:'INSERTED_AT_GAP',selectionStart:15,selectionEnd:15});
    await command('Input.insertText', { text: 'INSERTED_AT_GAP' });
    assert.equal(await evaluate("Boolean(document.querySelector('[data-caret-gap]'))"), false, 'Typing promotes the temporary landing point');
    assert.equal(await evaluate("getSelection().anchorNode?.textContent.includes('INSERTED_AT_GAP')"), true, 'Typing stays in the landing paragraph');
    const inputRect = await evaluate(`(()=>{const s=getSelection(),r=document.createRange();r.selectNodeContents(s.anchorNode);const b=r.getBoundingClientRect();return {top:b.top,bottom:b.bottom}})()`);
    assert.ok(inputRect.top <= point.y && inputRect.bottom >= point.y, `Typing must remain on the clicked line: ${JSON.stringify({fixture,point,landing,inputRect})}`);
    if (fixture.before === 'Second child') {
      const atEnd = await evaluate("(()=>{const s=getSelection(),p=s.anchorNode?.nodeType===1?s.anchorNode:s.anchorNode.parentElement,r=document.createRange();r.selectNodeContents(p);r.setStart(s.anchorNode,s.anchorOffset);return r.toString()===''})()");
      assert.equal(atEnd,true,'Native input caret must end after inserted text');
      for (const type of ['keyDown','keyUp']) await command('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
      await command('Input.insertText',{text:'CONTINUATION'});
    }
    await evaluate("document.querySelector('#sourceModeBtn').click()");
    const edited = await evaluate("document.querySelector('#sourceEditor').value");
    assert.equal(edited.replaceAll('\\_', '_').split('INSERTED_AT_GAP').length, 2, `Input is committed exactly once: ${edited}`);
    assert.ok(edited.replaceAll('\\_', '_').indexOf('INSERTED_AT_GAP') < edited.indexOf(fixture.before || (fixture.source.includes('First child') ? 'First child' : 'Second')), 'Input must retain source order at the clicked gap');
    if (fixture.before) assert.ok(edited.indexOf('CONTINUATION') > edited.replaceAll('\\_', '_').indexOf('INSERTED_AT_GAP') && edited.indexOf('CONTINUATION') < edited.indexOf('Second child'), 'Enter in a continuation must preserve list source order');
    await evaluate("document.querySelector('#sourceEditor').focus()");
    await command('Input.dispatchKeyEvent', {type:'keyDown',key:'z',code:'KeyZ',windowsVirtualKeyCode:90,modifiers:2});
    await command('Input.dispatchKeyEvent', {type:'keyUp',key:'z',code:'KeyZ',windowsVirtualKeyCode:90,modifiers:2});
    await evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
    assert.equal(await evaluate("document.querySelector('#sourceEditor').value"), fixture.source, 'Undo restores exact original source');
  }
  console.log(JSON.stringify({ nestedListGap: true, markerSide: true, farWhitespace: true, nativeClicks: points.length * 5, genericGapInput: fixtures.length, outsideParagraph: true, sourceUnchanged: true }));
} finally { socket.close(); }
