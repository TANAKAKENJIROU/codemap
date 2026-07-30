import React, { useState, useCallback } from 'react';
import { Search, Copy } from 'lucide-react';
import { useAnalysisStore } from '../store/analysisStore';
import { CodeBlock, getBlockColor } from '../utils/codeExtractor';
import { DiagramNode } from '../utils/diagramGenerator';
import { SearchBox } from '../features/search';
import { useSearchHotkey } from '../features/search/hooks/useSearchHotkey';
import { useSearchStore } from '../store/searchStore';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';

const FONT =
  '"Yu Gothic UI", "Meiryo UI", Meiryo, "MS Gothic", "Segoe UI", "Cascadia Code", Consolas, monospace';

function isCodeBlock(node: unknown): node is CodeBlock {
  return !!node && typeof node === 'object' && 'startLine' in (node as object);
}

function detectLanguage(filePath: string): string {
  const path = filePath.toLowerCase();
  if (path.endsWith('.ts') || path.endsWith('.tsx')) return 'typescript';
  if (path.endsWith('.js') || path.endsWith('.jsx')) return 'javascript';
  if (path.endsWith('.py')) return 'python';
  if (path.endsWith('.cs') || path.endsWith('.aspx')) return 'csharp';
  return 'text';
}

const CodePreviewPanel: React.FC = () => {
  const { selectedNode, selectedFile, selectedData, setSelectedNode, crossFileDependencies } =
    useAnalysisStore();
  const { clear } = useSearchStore();
  const [searchOpen, setSearchOpen] = useState(true);

  const toggleSearch = useCallback(() => {
    setSearchOpen((prev) => {
      if (prev) clear();
      return !prev;
    });
  }, [clear]);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    clear();
  }, [clear]);

  useSearchHotkey({
    onToggleSearch: toggleSearch,
    onCloseSearch: closeSearch,
    enabled: true,
  });

  const block = isCodeBlock(selectedNode) ? selectedNode : null;
  const diagramNode = !block && selectedNode ? (selectedNode as DiagramNode) : null;

  const relatedDeps = block
    ? crossFileDependencies.filter(
        (d) =>
          (d.from === (block.file || selectedFile?.path) || d.to === (block.file || selectedFile?.path)) &&
          ((block.calls || []).includes(d.functionName) || d.functionName === block.name),
      )
    : [];

  return (
    <div className="flex flex-col h-full bg-gray-900 overflow-hidden" style={{ fontFamily: FONT }}>
      <div className="px-4 py-2.5 border-b border-gray-700 shrink-0 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white">Function detail</h2>
          <p className="text-[10px] text-gray-500 mt-0.5">Click a node ? comment + source</p>
        </div>
        <button
          type="button"
          onClick={toggleSearch}
          className={`p-2 rounded transition ${searchOpen ? 'bg-blue-700 text-white' : 'hover:bg-gray-800 text-gray-400'}`}
          title="Search (Ctrl+F)"
        >
          <Search size={16} />
        </button>
      </div>

      {/* Main detail area */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {!selectedNode && (
          <div className="flex items-center justify-center text-gray-500 text-sm p-6 text-center h-full">
            Click a function / branch on the fishbone to view its comment and code
          </div>
        )}

        {diagramNode && !block && (
          <div className="p-3 space-y-2 text-xs">
            <p className="text-gray-400">Name</p>
            <p className="font-mono text-white break-all">{diagramNode.label}</p>
            {diagramNode.value !== undefined && (
              <pre className="bg-gray-950 p-2 rounded text-[11px] overflow-auto max-h-60 whitespace-pre-wrap" style={{ fontFamily: FONT }}>
                {typeof diagramNode.value === 'object'
                  ? JSON.stringify(diagramNode.value, null, 2)
                  : String(diagramNode.value)}
              </pre>
            )}
          </div>
        )}

        {block && (
          <div className="p-3 space-y-3">
            <div
              className="rounded-lg p-3 space-y-1 border"
              style={{
                background: `${getBlockColor(block.type)}22`,
                borderColor: `${getBlockColor(block.type)}66`,
              }}
            >
              <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: getBlockColor(block.type) }}>
                {block.type}
              </p>
              <p className="text-sm font-semibold text-white break-all" style={{ fontFamily: FONT }}>
                {block.name}
              </p>
              <p className="text-[10px] text-gray-400">
                Lines {block.startLine}-{block.endLine}
                {block.file ? ` ? ${block.file.split(/[\\/]/).pop()}` : ''}
              </p>
              {block.signature && (
                <p className="text-[11px] text-emerald-300 break-all mt-1" style={{ fontFamily: FONT }}>
                  {block.signature}
                </p>
              )}
            </div>

            {block.comment && (
              <div className="rounded-lg border border-violet-700/50 bg-violet-950/40 p-3">
                <p className="text-[10px] font-bold text-violet-300 mb-1">COMMENT (above in source)</p>
                <p
                  className="text-[12px] text-violet-50 whitespace-pre-wrap leading-relaxed"
                  style={{ fontFamily: FONT }}
                >
                  {block.comment}
                </p>
              </div>
            )}

            {relatedDeps.length > 0 && (
              <div className="rounded-lg border border-amber-700/40 bg-amber-950/20 p-3 space-y-1">
                <p className="text-[10px] font-bold text-amber-300">CROSS-FILE</p>
                {relatedDeps.map((d, i) => (
                  <p key={i} className="text-[10px] text-gray-300" style={{ fontFamily: FONT }}>
                    {d.functionName}() ? {d.from.split(/[\\/]/).pop()} Å® {d.to.split(/[\\/]/).pop()}
                  </p>
                ))}
              </div>
            )}

            {block.children && block.children.length > 0 && (
              <div className="space-y-1">
                <p className="text-[10px] text-gray-500 font-semibold">NESTED BRANCHES</p>
                {block.children.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedNode(c)}
                    className="block w-full text-left px-2 py-1 text-[11px] rounded hover:bg-gray-800 text-blue-300"
                    style={{ fontFamily: FONT }}
                  >
                    {c.name} <span className="text-gray-500">L{c.startLine}-{c.endLine}</span>
                  </button>
                ))}
              </div>
            )}

            {block.body && (
              <div className="rounded-lg border border-gray-700 overflow-hidden">
                <div className="px-3 py-1.5 bg-gray-800 flex items-center justify-between">
                  <span className="text-[10px] text-gray-300 font-semibold">SOURCE CODE</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(
                        [block.comment ? `// ${block.comment.split('\n').join('\n// ')}` : '', block.body]
                          .filter(Boolean)
                          .join('\n'),
                      );
                    }}
                    className="flex items-center gap-1 text-[10px] text-blue-400 hover:text-blue-300"
                  >
                    <Copy size={12} /> Copy
                  </button>
                </div>
                {block.comment && (
                  <pre
                    className="px-3 py-2 bg-violet-950/30 text-[11px] text-violet-200 whitespace-pre-wrap border-b border-gray-800"
                    style={{ fontFamily: FONT }}
                  >
                    {block.comment
                      .split('\n')
                      .map((l) => `// ${l}`)
                      .join('\n')}
                  </pre>
                )}
                <SyntaxHighlighter
                  language={detectLanguage(selectedFile?.path || block.file || '')}
                  style={oneDark}
                  showLineNumbers
                  startingLineNumber={block.startLine}
                  customStyle={{
                    margin: 0,
                    padding: '10px 0',
                    fontSize: '11px',
                    lineHeight: '1.5',
                    fontFamily: FONT,
                    backgroundColor: '#0b1220',
                  }}
                  codeTagProps={{ style: { fontFamily: FONT } }}
                >
                  {block.body}
                </SyntaxHighlighter>
              </div>
            )}
          </div>
        )}

        {!block && selectedData && (
          <div className="px-3 py-2 text-[10px] text-gray-500">
            {selectedData.format.toUpperCase()} ? {selectedData.encoding || 'UTF-8'}
          </div>
        )}
      </div>

      {/* Search docked at bottom-right */}
      <SearchBox isOpen={searchOpen} onClose={closeSearch} />
    </div>
  );
};

export default CodePreviewPanel;
