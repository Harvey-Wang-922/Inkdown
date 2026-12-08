const { Marked } = require('marked');

const parser = new Marked({ gfm: true, breaks: true });
const mathFence = /^ {0,3}\$\$[ \t]*\n([\s\S]*?)\n {0,3}\$\$[ \t]*(?:\n|$)/;
const definition = /^ {0,3}\[\^([^\]\n]+)\]:[ \t]*([^\n]+)(?:\n|$)/;
const startAtLine = (source, pattern) => {
  const match = pattern.exec(source);
  return match ? match.index + (match[0].startsWith('\n') ? 1 : 0) : undefined;
};

parser.use({ extensions: [
  {
    name: 'mathBlock', level: 'block',
    start: source => startAtLine(source, /(?:^|\n) {0,3}\$\$[ \t]*\n/),
    tokenizer(source) {
      const match = mathFence.exec(source);
      if (match) return { type: 'mathBlock', raw: match[0], text: match[1] };
    }
  },
  {
    name: 'footnoteDefinition', level: 'block',
    start: source => startAtLine(source, /(?:^|\n) {0,3}\[\^[^\]\n]+\]:/),
    tokenizer(source) {
      const match = definition.exec(source);
      if (match) return { type: 'footnoteDefinition', raw: match[0], label: match[1], tokens: this.lexer.inline(match[2].trim()) };
    }
  },
  {
    name: 'footnoteReference', level: 'inline',
    start: source => source.indexOf('[^'),
    tokenizer(source) {
      const match = /^\[\^([^\]\n]+)\]/.exec(source);
      if (match) return { type: 'footnoteReference', raw: match[0], label: match[1] };
    }
  },
  {
    name: 'highlight', level: 'inline',
    start: source => source.indexOf('=='),
    tokenizer(source) {
      const match = /^==([^=\n]+)==/.exec(source);
      if (match) return { type: 'highlight', raw: match[0], tokens: this.lexer.inlineTokens(match[1]) };
    }
  },
  {
    name: 'editableTab', level: 'inline',
    start: source => source.indexOf('\t'),
    tokenizer(source) {
      if (source.startsWith('\t')) return { type: 'editableTab', raw: '\t', text: '\t' };
    }
  }
] });

function parseMarkdownDocument(value) {
  const source = String(value ?? '');
  const normalized = source.replace(/\r\n?/g, '\n');
  const frontmatter = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized);
  const tokens = parser.lexer(frontmatter ? normalized.slice(frontmatter[0].length) : normalized);
  if (frontmatter) tokens.unshift({ type: 'frontmatter', raw: frontmatter[0], text: frontmatter[1] });
  return { source, normalized, tokens };
}

module.exports = { parseMarkdownDocument, parser };
