import React, { useState } from 'react';
import { useAnalysisStore } from '../store/analysisStore';
import { ChevronDown, ChevronRight, Copy, Link2 } from 'lucide-react';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { CodeBlock, getBlockColor } from '../utils/codeExtractor';
import { DiagramNode } from '../utils/diagramGenerator';
import { SearchBox } from '../features/search';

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
  const { selectedNode, selectedFile, selectedData, crossFileDependencies } = useAnalysisStore();
  const [expanded, setExpanded] = useState(true);

  const block = isCodeBlock(selectedNode) ? selectedNode : null;
  const diagramNode = !block && selectedNode ? (selectedNode as DiagramNode) : null;

  const relatedDeps = block
    ? crossFileDependencies.filter(
        (d) =>
          (d.from === selectedFile?.path || d.to === selectedFile?.path) &&
          (block.calls || []).includes(d.functionName),
      )
    : [];

  return (
    <div className="flex flex-col h-full bg-gray-900 overflow-hidden">
      <div className="px-4 py-2.5 border-b border-gray-700 shrink-0">
        <h2 className="text-sm font-semibold text-white">Code Preview</h2>
        <p className="text-[10px] text-gray-500 mt-0.5">Search & inspect selected nodes</p>
      </div>

      <SearchBox />

      {!selectedNode && (
        <div className="flex-1 flex items-center justify-center text-gray-500 text-sm p-6 text-center">
          Select a function, class, or control-flow block in the diagram
        </div>
      )}

      {diagramNode && !block && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          <div className="bg-gray-800/80 rounded-lg p-3 space-y-2 text-xs">
            <p>
              <span className="text-gray-500">Name: </span>
              <span className="font-mono text-white">{diagramNode.label}</span>
            </p>
            <p>
              <span className="text-gray-500">Type: </span>
              <span className="text-blue-300">{diagramNode.type}</span>
            </p>
          </div>
          {diagramNode.value !== undefined && (
            <pre className="bg-gray-800/80 rounded-lg p-3 text-[11px] text-gray-300 overflow-auto max-h-80 font-mono whitespace-pre-wrap">
              {typeof diagramNode.value === 'object'
                ? JSON.stringify(diagramNode.value, null, 2)
                : String(diagramNode.value)}
            </pre>
          )}
        </div>
      )}

      {block && (
        <>
          <div className="px-4 py-2.5 border-b border-gray-700 bg-gray-900/50 space-y-2 shrink-0">
            <div className="flex items-center justify-between">
              <span className="text-xs text-gray-400">Selected node</span>
              <button onClick={() => setExpanded(!expanded)} className="p-1 hover:bg-gray-800 rounded">
                {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              </button>
            </div>

            {expanded && (
              <div className="text-[11px] text-gray-400 space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ background: getBlockColor(block.type) }}
                  />
                  <span className="text-blue-300 uppercase text-[10px] font-bold">{block.type}</span>
                  <span className="font-mono text-white truncate">{block.name}</span>
                </div>
                <p>
                  Lines:{' '}
                  <span className="text-gray-200">
                    {block.startLine}-{block.endLine}
                  </span>
                </p>
                {block.signature && (
                  <p className="font-mono text-emerald-400/90 text-[10px] break-all">{block.signature}</p>
                )}
                {block.comment && (
                  <p className="text-gray-500 italic whitespace-pre-wrap">{block.comment}</p>
                )}
                {block.calls && block.calls.length > 0 && (
                  <p>
                    Calls:{' '}
                    <span className="text-purple-300 font-mono text-[10px]">{block.calls.join(', ')}</span>
                  </p>
                )}
                {relatedDeps.length > 0 && (
                  <div className="pt-1 space-y-1">
                    <p className="flex items-center gap-1 text-amber-400">
                      <Link2 size={12} /> Cross-file
                    </p>
                    {relatedDeps.map((d, i) => (
                      <p key={i} className="text-[10px] text-gray-400 font-mono pl-3">
                        {d.functionName}(): L{d.lineNumber} Å® {d.to.split(/[\\/]/).pop()}
                        {d.definedLine ? ` L${d.definedLine}` : ''}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {expanded && block.body && (
            <div className="flex-1 overflow-auto min-h-0">
              <SyntaxHighlighter
                language={detectLanguage(selectedFile?.path || block.file || '')}
                style={oneDark}
                showLineNumbers
                startingLineNumber={block.startLine}
                customStyle={{
                  margin: 0,
                  padding: '12px 0',
                  fontSize: '11px',
                  lineHeight: '1.5',
                  fontFamily: 'Consolas, "Fira Code", monospace',
                  backgroundColor: '#0b1220',
                  minHeight: '100%',
                }}
              >
                {block.body}
              </SyntaxHighlighter>
            </div>
          )}

          {expanded && (
            <div className="px-3 py-2 border-t border-gray-700 shrink-0">
              <button
                onClick={async () => {
                  if (block.body) await navigator.clipboard.writeText(block.body);
                }}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs transition"
              >
                <Copy size={13} /> Copy Code
              </button>
            </div>
          )}
        </>
      )}

      {!block && selectedData && (
        <div className="px-3 py-2 border-t border-gray-800 text-[10px] text-gray-500 mt-auto">
          {selectedData.format.toUpperCase()} ? {selectedData.encoding || 'UTF-8'}
        </div>
      )}
    </div>
  );
};

export default CodePreviewPanel;
