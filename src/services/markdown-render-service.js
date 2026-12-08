const { Parser } = require('marked');
const { parseMarkdownDocument, parser } = require('./markdown-document');
const sanitizeHtml = require('sanitize-html');

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

parser.use({ extensions: [
  { name: 'frontmatter', renderer: token => `<pre class="frontmatter"><code>${escapeHtml(token.text)}</code></pre>\n` },
  { name: 'mathBlock', renderer: token => `<pre class="math-block"><code>${escapeHtml(token.text)}</code></pre>\n` },
  { name: 'footnoteDefinition', renderer: () => '' },
  { name: 'footnoteReference', renderer(token) {
    return `<sup class="footnote-ref" data-label="${escapeHtml(token.label)}"><a href="#footnote-${encodeURIComponent(token.label)}">${token.number}</a></sup>`;
  } },
  { name: 'highlight', renderer(token) { return `<mark>${this.parser.parseInline(token.tokens)}</mark>`; } },
  { name: 'editableTab', renderer: () => '<span data-md-tab="true">\t</span>' }
] });

function renderMarkdownDocument(tokens) {
  const footnotes = [], numbers = new Map();
  parser.walkTokens(tokens, token => {
    if (token.type === 'footnoteDefinition') footnotes.push(token);
    if (token.type !== 'footnoteReference') return;
    if (!numbers.has(token.label)) numbers.set(token.label, numbers.size + 1);
    token.number = numbers.get(token.label);
  });
  let html = parser.parser(tokens);
  const headings = [];
  html = html.replace(/<h([1-6])>([\s\S]*?)<\/h\1>/g, (_, level, inner) => {
    const label = inner.replace(/<[^>]+>/g, '').trim();
    const id = `heading-${headings.length + 1}`;
    headings.push({ level: Number(level), label, id });
    return `<h${level} id="${id}">${inner}</h${level}>`;
  });
  const toc = `<nav class="document-toc">${headings.map(item => `<a class="toc-level-${item.level}" href="#${item.id}">${escapeHtml(item.label || '未命名标题')}</a>`).join('')}</nav>`;
  html = html.replace(/<p>\s*\[toc\]\s*<\/p>/gi, toc);
  html = html.replace(/<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/gi, (_, type) => `<blockquote class="callout callout-${type.toLowerCase()}"><p><strong>${type}</strong><br>`);
  if (footnotes.length) html += `<section class="footnotes"><hr><ol>${footnotes.map(item => `<li id="footnote-${encodeURIComponent(item.label)}" data-label="${escapeHtml(item.label)}">${Parser.parseInline(item.tokens, parser.defaults)}</li>`).join('')}</ol></section>`;
  return html;
}

function sanitizeRenderedHtml(html, options = {}) {
  return sanitizeHtml(html, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat(['img', 'h1', 'h2', 'details', 'summary', 'input', 'u', 'mark', 'nav', 'sup', 'sub', 'section']),
    allowedAttributes: {
      ...sanitizeHtml.defaults.allowedAttributes,
      '*': ['class', 'id', 'title', 'data-label', 'data-language', 'data-md-tab'],
      a: ['href', 'name', 'target', 'class'],
      img: ['src', 'alt', 'title', 'data-markdown-src'],
      input: ['type', 'checked', 'disabled'],
      th: ['align'], td: ['align']
    },
    allowedSchemes: ['http', 'https', 'data', 'file'],
    ...options
  });
}

function renderMarkdown(source) { return sanitizeRenderedHtml(renderMarkdownDocument(parseMarkdownDocument(source).tokens)); }
function sanitizeClipboardHtml(html) {
  return sanitizeRenderedHtml(String(html || ''), {
    nonTextTags: ['script', 'style', 'textarea', 'option', 'button', 'select', 'svg', 'iframe', 'noscript']
  });
}

function renderProjection(value) {
  const { source, normalized, tokens } = parseMarkdownDocument(value);
  const html = sanitizeRenderedHtml(renderMarkdownDocument(tokens));
  const offsets = [0];
  for (let index = 0; index < source.length; index++) {
    if (source[index] === '\r' && source[index + 1] === '\n') index++;
    offsets.push(index + 1);
  }
  // Definitions/raw HTML and custom block transforms require the compatibility path.
  if (tokens.map(token => token.raw).join('') !== normalized) return { html, spans: null };
  let cursor = 0;
  const spans = [];
  for (const token of tokens) {
    const start = cursor; cursor += token.raw.length;
    if (token.type === 'space') continue;
    const tag = { paragraph: 'P', heading: `H${token.depth}`, list: token.ordered ? 'OL' : 'UL',
      code: 'PRE', mathBlock: 'PRE', table: 'TABLE', blockquote: 'BLOCKQUOTE', hr: 'HR' }[token.type];
    if (!tag) return { html, spans: null };
    const end = start + token.raw.trimEnd().length;
    spans.push({ start: offsets[start], end: offsets[end], tag });
  }
  return { html, spans };
}

module.exports = { renderMarkdown, renderProjection, sanitizeClipboardHtml };
