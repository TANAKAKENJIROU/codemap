import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { oneLight } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { useDebounce } from '../shared/hooks/useDebounce';

const CODE_FONT = 'var(--font-code)';
const HIGHLIGHT_DEBOUNCE_MS = 120;

function wordAt(text: string, index: number): { start: number; end: number; word: string } | null {
  if (index < 0 || index > text.length) return null;
  const isWord = (ch: string) => /[A-Za-z0-9_$]/.test(ch);
  let start = index;
  if (start > 0 && !isWord(text[start] || '') && isWord(text[start - 1] || '')) start -= 1;
  if (!isWord(text[start] || '')) return null;
  while (start > 0 && isWord(text[start - 1] || '')) start -= 1;
  let end = start;
  while (end < text.length && isWord(text[end] || '')) end += 1;
  const word = text.slice(start, end);
  return word ? { start, end, word } : null;
}

function TokenMarkPre({ text, token }: { text: string; token: string | null }) {
  const display = text.endsWith('\n') ? text : `${text}\n`;
  const style: React.CSSProperties = {
    margin: 0,
    padding: '10px 12px',
    fontSize: '13px',
    lineHeight: '1.55',
    fontFamily: CODE_FONT,
    color: 'transparent',
    tabSize: 2,
    whiteSpace: 'pre',
    background: 'transparent',
  };
  if (!token) return <pre style={style}>{display}</pre>;
  const esc = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = display.split(new RegExp(`(${esc})`, 'g'));
  return (
    <pre style={style}>
      {parts.map((p, i) =>
        p === token ? (
          <mark key={i} style={{ background: 'rgba(250, 204, 21, 0.42)', color: 'transparent', borderRadius: 2 }}>
            {p}
          </mark>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </pre>
  );
}

export interface CodeEditorSurfaceProps {
  value: string;
  language: string;
  startingLineNumber?: number;
  isLight?: boolean;
  minHeight?: number;
  onChange: (next: string) => void;
  onSave?: () => void;
}

/**
 * Editable surface with dedicated line gutter + Prism colors under a transparent textarea.
 * Line numbers / caret stay live; Prism highlight is debounced to avoid UI jank.
 */
export const CodeEditorSurface: React.FC<CodeEditorSurfaceProps> = ({
  value,
  language,
  startingLineNumber = 1,
  isLight = false,
  minHeight = 220,
  onChange,
  onSave,
}) => {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const hiRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const [sameToken, setSameToken] = useState<string | null>(null);
  const highlightValue = useDebounce(value, HIGHLIGHT_DEBOUNCE_MS);

  const lineCount = useMemo(() => Math.max(1, value.split(/\n/).length), [value]);
  const lineNumbers = useMemo(
    () => Array.from({ length: lineCount }, (_, i) => startingLineNumber + i),
    [lineCount, startingLineNumber],
  );

  const syncScroll = useCallback(() => {
    const ta = taRef.current;
    if (!ta) return;
    const top = ta.scrollTop;
    const left = ta.scrollLeft;
    if (hiRef.current) {
      hiRef.current.scrollTop = top;
      hiRef.current.scrollLeft = left;
    }
    if (markRef.current) {
      markRef.current.scrollTop = top;
      markRef.current.scrollLeft = left;
    }
    if (gutterRef.current) gutterRef.current.scrollTop = top;
  }, []);

  useEffect(() => {
    syncScroll();
  }, [value, highlightValue, sameToken, lineCount, syncScroll]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        const before = value.slice(0, lineStart);
        const after = value.slice(lineStart);
        if (after.startsWith('  ')) {
          onChange(before + after.slice(2));
          requestAnimationFrame(() => {
            ta.selectionStart = ta.selectionEnd = Math.max(lineStart, start - 2);
          });
        } else if (after.startsWith('\t')) {
          onChange(before + after.slice(1));
          requestAnimationFrame(() => {
            ta.selectionStart = ta.selectionEnd = Math.max(lineStart, start - 1);
          });
        }
        return;
      }
      onChange(value.slice(0, start) + '  ' + value.slice(end));
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = start + 2;
      });
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === '/') {
      e.preventDefault();
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const lineEnd = value.indexOf('\n', end);
      const endIdx = lineEnd < 0 ? value.length : lineEnd;
      const block = value.slice(lineStart, endIdx);
      const lines = block.split('\n');
      const allCommented = lines.every((l) => !l.trim() || l.trimStart().startsWith('//'));
      const nextLines = lines.map((l) => {
        if (!l.trim()) return l;
        if (allCommented) return l.replace(/^(\s*)\/\/\s?/, '$1');
        return l.replace(/^(\s*)/, '$1// ');
      });
      onChange(value.slice(0, lineStart) + nextLines.join('\n') + value.slice(endIdx));
      return;
    }
    if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      onSave?.();
    }
    if (e.key === 'Escape') setSameToken(null);
  };

  const onDoubleClick = () => {
    const ta = taRef.current;
    if (!ta) return;
    const hit = wordAt(value, ta.selectionStart);
    if (!hit) {
      setSameToken(null);
      return;
    }
    setSameToken(hit.word);
    ta.selectionStart = hit.start;
    ta.selectionEnd = hit.end;
  };

  const displayHighlight = highlightValue.endsWith('\n') ? highlightValue : `${highlightValue}\n`;

  return (
    <div className="relative w-full flex cm-code-editor" style={{ minHeight, background: 'var(--cm-code-bg)' }}>
      <div
        ref={gutterRef}
        aria-hidden
        className="shrink-0 overflow-hidden select-none cm-code-gutter"
        style={{
          width: '3.25rem',
          padding: '10px 6px 10px 0',
          fontSize: '13px',
          lineHeight: '1.55',
          fontFamily: CODE_FONT,
          textAlign: 'right',
          color: 'var(--cm-muted)',
          background: 'var(--cm-panel-2)',
          borderRight: '1px solid var(--cm-border)',
        }}
      >
        {lineNumbers.map((n) => (
          <div key={n}>{n}</div>
        ))}
      </div>

      <div className="relative flex-1 min-w-0" style={{ minHeight }}>
        <div
          ref={hiRef}
          className="absolute inset-0 overflow-auto pointer-events-none cm-prism-highlight"
          aria-hidden
        >
          <SyntaxHighlighter
            language={language}
            style={isLight ? oneLight : oneDark}
            showLineNumbers={false}
            customStyle={{
              margin: 0,
              padding: '10px 12px',
              fontSize: '13px',
              lineHeight: '1.55',
              fontFamily: CODE_FONT,
              backgroundColor: 'transparent',
              overflow: 'visible',
              minHeight,
            }}
            codeTagProps={{ style: { fontFamily: CODE_FONT } }}
          >
            {displayHighlight}
          </SyntaxHighlighter>
        </div>
        <div ref={markRef} className="absolute inset-0 overflow-auto pointer-events-none" style={{ zIndex: 1 }} aria-hidden>
          <TokenMarkPre text={highlightValue} token={sameToken} />
        </div>
        <textarea
          ref={taRef}
          value={value}
          onChange={(e) => {
            setSameToken(null);
            onChange(e.target.value);
          }}
          onScroll={syncScroll}
          onKeyDown={onKeyDown}
          onDoubleClick={onDoubleClick}
          spellCheck={false}
          className="absolute inset-0 w-full h-full resize-none focus:outline-none focus:ring-1 focus:ring-emerald-600 cm-code-editor-overlay"
          style={{
            zIndex: 2,
            minHeight,
            padding: '10px 12px',
            fontSize: '13px',
            lineHeight: '1.55',
            fontFamily: CODE_FONT,
            tabSize: 2,
            background: 'transparent',
            color: 'transparent',
            caretColor: isLight ? '#15202b' : '#eef3f9',
            WebkitTextFillColor: 'transparent',
            overflow: 'auto',
            whiteSpace: 'pre',
          }}
        />
        {sameToken && (
          <div className="absolute right-2 top-2 z-10 px-2 py-0.5 rounded text-[10px] bg-amber-500/90 text-black pointer-events-none">
            Same: {sameToken}
          </div>
        )}
      </div>
    </div>
  );
};

export default CodeEditorSurface;
