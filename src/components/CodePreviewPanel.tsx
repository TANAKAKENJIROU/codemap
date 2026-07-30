import React, { useState, useCallback } from 'react';
import { Search } from 'lucide-react';
import { useAnalysisStore } from '../store/analysisStore';
import { CodeBlock } from '../utils/codeExtractor';
import { DiagramNode } from '../utils/diagramGenerator';
import { SearchBox } from '../features/search';
import { useSearchHotkey } from '../features/search/hooks/useSearchHotkey';
import { NodeDetailsPanel } from '../features/codeViewer/components/NodeDetailsPanel';
import { useSearchStore } from '../store/searchStore';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { Copy } from 'lucide-react';

function isCodeBlock(node: unknown): node is CodeBlock {
  return !!node && typeof node === 'object' && 'startLine' in (node as object) && 'body' in (node as object);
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
  const { selectedNode, selectedFile, selectedData, setSelectedNode } = useAnalysisStore();
  const { clear } = useSearchStore();
  const [searchOpen, setSearchOpen] = useState(false);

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

  return (
    <div className="flex flex-col h-full bg-gray-900 overflow-hidden">
      <div className="px-4 py-2.5 border-b border-gray-700 shrink-0 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white">Details</h2>
          <p className="text-[10px] text-gray-500 mt-0.5">Ctrl+F search ? node summary</p>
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

      <SearchBox isOpen={searchOpen} onClose={closeSearch} />

      <NodeDetailsPanel
        node={selectedNode}
        onSelectChild={(child) => setSelectedNode(child)}
      />

      {block?.body && (
        <div className="border-t border-gray-800 shrink-0 max-h-[40%] overflow-auto">
          <div className="px-3 py-1.5 text-[10px] text-gray-500 flex items-center justify-between bg-gray-900">
            <span>Full source</span>
            <button
              type="button"
              onClick={async () => {
                if (block.body) await navigator.clipboard.writeText(block.body);
              }}
              className="flex items-center gap-1 text-blue-400 hover:text-blue-300"
            >
              <Copy size={12} /> Copy
            </button>
          </div>
          <SyntaxHighlighter
            language={detectLanguage(selectedFile?.path || block.file || '')}
            style={oneDark}
            showLineNumbers
            startingLineNumber={block.startLine}
            customStyle={{
              margin: 0,
              padding: '8px 0',
              fontSize: '10px',
              lineHeight: '1.45',
              fontFamily: 'Consolas, monospace',
              backgroundColor: '#0b1220',
            }}
          >
            {block.body}
          </SyntaxHighlighter>
        </div>
      )}

      {!block && selectedData && (
        <div className="px-3 py-2 border-t border-gray-800 text-[10px] text-gray-500 shrink-0">
          {selectedData.format.toUpperCase()} ? {selectedData.encoding || 'UTF-8'}
        </div>
      )}

      {!selectedNode && !diagramNode && null}
    </div>
  );
};

export default CodePreviewPanel;
