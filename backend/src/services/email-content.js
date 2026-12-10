const allowedTags = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li', 'blockquote', 'h1', 'h2', 'h3', 'div', 'span', 'hr']);
const voidTags = new Set(['br', 'hr']);
const blockedTags = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template']);
const safeFonts = new Map([
  ['arial, sans-serif', 'Arial, sans-serif'],
  ['georgia, serif', 'Georgia, serif'],
  ['verdana, sans-serif', 'Verdana, sans-serif'],
  ['tahoma, sans-serif', 'Tahoma, sans-serif'],
  ['times new roman, serif', 'Times New Roman, serif'],
  ['courier new, monospace', 'Courier New, monospace']
]);
const safeSizes = new Set([10, 12, 14, 16, 18, 20, 24, 28, 32]);

function escapeText(value) {
  return value.replace(/&(?!(?:amp|lt|gt|quot|#39|#\d+|#x[\da-f]+);)/gi, '&amp;').replace(/</g, '&lt;');
}

function safeInlineStyle(rawStyle) {
  const output = [];
  for (const declaration of rawStyle.split(';')) {
    const separator = declaration.indexOf(':');
    if (separator < 0) continue;
    const key = declaration.slice(0, separator).trim().toLowerCase();
    const value = declaration.slice(separator + 1).trim();
    if (key === 'font-family' && safeFonts.has(value.toLowerCase())) output.push(`font-family:${safeFonts.get(value.toLowerCase())}`);
    if (key === 'font-size') {
      const size = Number.parseInt(value, 10);
      if (safeSizes.has(size) && `${size}px` === value.toLowerCase()) output.push(`font-size:${size}px`);
    }
    if (key === 'color' && /^#[\da-f]{6}$/i.test(value)) output.push(`color:${value.toLowerCase()}`);
    if (key === 'text-align' && ['left', 'center', 'right'].includes(value.toLowerCase())) output.push(`text-align:${value.toLowerCase()}`);
  }
  return output.join(';');
}

export function sanitizeEmailHtml(input) {
  const source = String(input || '').slice(0, 20000);
  const tokens = source.match(/<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>|[^<]+|</g) || [];
  const output = [];
  const stack = [];
  let blockedDepth = 0;
  let blockedTag = '';
  for (const token of tokens) {
    if (token.startsWith('<!--')) continue;
    const match = token.match(/^<\s*(\/?)\s*([a-zA-Z][\w-]*)\b([^>]*)>$/s);
    if (!match) {
      if (!blockedDepth) output.push(escapeText(token));
      continue;
    }
    const closing = Boolean(match[1]);
    const tag = match[2].toLowerCase();
    const attributes = match[3] || '';
    if (blockedTags.has(tag)) {
      if (closing && blockedDepth && tag === blockedTag) blockedDepth -= 1;
      else if (!closing && !blockedDepth) { blockedTag = tag; blockedDepth = 1; }
      continue;
    }
    if (blockedDepth || !allowedTags.has(tag)) continue;
    if (closing) {
      const stackIndex = stack.lastIndexOf(tag);
      if (stackIndex === -1) continue;
      for (let index = stack.length - 1; index >= stackIndex; index -= 1) output.push(`</${stack.pop()}>`);
      continue;
    }
    let style = '';
    if (['span', 'p', 'div', 'h1', 'h2', 'h3', 'blockquote'].includes(tag)) {
      const styleMatch = attributes.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      if (styleMatch) style = safeInlineStyle(styleMatch[1] ?? styleMatch[2]);
    }
    output.push(`<${tag}${style ? ` style="${style.replaceAll('"', '&quot;')}"` : ''}>`);
    if (!voidTags.has(tag) && !/\/\s*>$/.test(token)) stack.push(tag);
  }
  while (stack.length) output.push(`</${stack.pop()}>`);
  return output.join('').trim();
}

export function emailHtmlToText(html) {
  return String(html || '')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/(?:p|div|h[1-3]|li|blockquote)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 10000);
}
