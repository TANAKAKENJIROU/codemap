export type HighlightPart = { text: string; hit: boolean };

export function searchTerms(query: string): string[] {
  return [...new Set(query.trim().split(/[\s/\\]+/).filter((term) => term.length > 0))];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Split text so each query term can be painted independently. */
export function splitHighlightParts(text: string, query: string): HighlightPart[] {
  const terms = searchTerms(query).sort((a, b) => b.length - a.length);
  if (!text || !terms.length) return [{ text, hit: false }];
  const re = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
  const parts: HighlightPart[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index), hit: false });
    parts.push({ text: match[0], hit: true });
    last = match.index + match[0].length;
    if (match[0] === '') re.lastIndex += 1;
  }
  if (last < text.length) parts.push({ text: text.slice(last), hit: false });
  return parts.length ? parts : [{ text, hit: false }];
}

/** Wrap matching text nodes inside a rendered source line. */
export function markKeywordInElement(root: HTMLElement, query: string): void {
  const terms = searchTerms(query);
  if (!terms.length) return;
  const re = new RegExp(terms.map(escapeRegExp).join('|'), 'gi');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    if (node.nodeValue && re.test(node.nodeValue)) nodes.push(node as Text);
    re.lastIndex = 0;
    node = walker.nextNode();
  }
  for (const textNode of nodes) {
    const value = textNode.nodeValue || '';
    const frag = document.createDocumentFragment();
    for (const part of splitHighlightParts(value, query)) {
      if (part.hit) {
        const mark = document.createElement('mark');
        mark.className = 'cm-search-keyword';
        mark.textContent = part.text;
        frag.appendChild(mark);
      } else {
        frag.appendChild(document.createTextNode(part.text));
      }
    }
    textNode.parentNode?.replaceChild(frag, textNode);
  }
}
