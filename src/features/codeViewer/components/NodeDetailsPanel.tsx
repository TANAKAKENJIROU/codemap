import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { CodeBlock } from '../../../utils/codeExtractor';
import type { DiagramNode } from '../../../utils/diagramGenerator';
import { displayFilePath } from '../../../utils/fileTree';

interface NodeDetailsPanelProps {
  node: CodeBlock | DiagramNode | null;
  onSelectChild?: (child: CodeBlock | DiagramNode) => void;
}

function isCodeBlock(node: unknown): node is CodeBlock {
  return !!node && typeof node === 'object' && 'startLine' in (node as object);
}

function summarizeValue(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return value.length > 60 ? `"${value.slice(0, 57)}..."` : `"${value}"`;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return `Array [${value.length} items]`;
  if (typeof value === 'object') return `Object {${Object.keys(value as object).length} keys}`;
  return String(value);
}

function valueColor(value: unknown): string {
  if (value === null || value === undefined) return 'text-gray-400';
  if (typeof value === 'string') return 'text-emerald-400';
  if (typeof value === 'number') return 'text-amber-400';
  if (typeof value === 'boolean') return 'text-rose-400';
  if (Array.isArray(value)) return 'text-violet-300';
  if (typeof value === 'object') return 'text-blue-300';
  return 'text-gray-300';
}

/** Todiagram-style expandable details for code + JSON/data nodes */
export const NodeDetailsPanel: React.FC<NodeDetailsPanelProps> = ({ node, onSelectChild }) => {
  const [sections, setSections] = useState<Set<string>>(() => new Set(['info', 'body', 'fields']));

  if (!node) {
    return (
      <div className="flex-1 flex items-center justify-center text-gray-500 text-sm p-6 text-center">
        Click a node to view details
      </div>
    );
  }

  const toggle = (key: string) => {
    setSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (isCodeBlock(node)) {
    const lineCount = Math.max(1, node.endLine - node.startLine + 1);
    const nodePath = displayFilePath(String(node.file || ''));
    return (
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2 min-h-0">
        <div className="bg-blue-950/40 border border-blue-800/60 rounded-lg p-3 space-y-1">
          <p className="text-[10px] font-bold text-blue-300 uppercase tracking-wide">{node.type}</p>
          <p className="text-sm font-mono text-white break-all">{node.name}</p>
          <p className="text-[10px] text-gray-400">
            Lines {node.startLine}-{node.endLine} | {lineCount} lines
          </p>
          {!!nodePath && (
            <p className="text-[10px] text-gray-300 font-mono break-all" title={nodePath}>
              {nodePath}
            </p>
          )}
        </div>

        {node.signature && (
          <div className="bg-emerald-950/30 border border-emerald-800/50 rounded-lg p-3">
            <p className="text-[10px] font-bold text-emerald-300 mb-1">SIGNATURE</p>
            <code className="text-[11px] text-emerald-200 font-mono break-all">{node.signature}</code>
          </div>
        )}

        {node.comment && (
          <div className="bg-emerald-950/30 border border-emerald-800/50 rounded-lg p-3">
            <p className="text-[10px] font-bold text-emerald-300 mb-1">COMMENT</p>
            <p className="text-[11px] text-emerald-100/90 leading-relaxed whitespace-pre-wrap">{node.comment}</p>
          </div>
        )}

        {node.body && (
          <Section
            title="CODE PREVIEW"
            open={sections.has('body')}
            onToggle={() => toggle('body')}
          >
            <pre className="px-3 py-2 bg-gray-950 text-[11px] text-gray-300 font-mono overflow-x-auto max-h-48 whitespace-pre-wrap">
              {node.body.length > 800 ? `${node.body.slice(0, 800)}
...` : node.body}
            </pre>
          </Section>
        )}

        {node.calls && node.calls.length > 0 && (
          <Section
            title={`CALLS (${node.calls.length})`}
            open={sections.has('calls')}
            onToggle={() => toggle('calls')}
          >
            <div className="px-3 py-2 bg-gray-950 space-y-1">
              {node.calls.map((call, i) => (
                <p key={i} className="text-[11px] text-orange-300 font-mono">
                  ? {call}()
                </p>
              ))}
            </div>
          </Section>
        )}

        {node.children && node.children.length > 0 && (
          <Section
            title={`NESTED (${node.children.length})`}
            open={sections.has('children')}
            onToggle={() => toggle('children')}
          >
            <div className="px-2 py-2 bg-gray-950 space-y-1">
              {node.children.map((child) => (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => onSelectChild?.(child)}
                  className="block w-full text-left px-2 py-1.5 text-[11px] hover:bg-gray-800 rounded"
                >
                  <span className="font-mono text-blue-300">{child.name}</span>
                  <span className="text-gray-500 ml-2">[{child.type}]</span>
                </button>
              ))}
            </div>
          </Section>
        )}
      </div>
    );
  }

  // Data / JSON DiagramNode
  const d = node as DiagramNode;
  const kids = d.children || [];
  const primitive =
    d.value !== undefined && (typeof d.value !== 'object' || d.value === null);

  return (
    <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2 min-h-0">
      <div className="bg-indigo-950/40 border border-indigo-800/50 rounded-lg p-3 space-y-1">
        <p className="text-[10px] font-bold text-indigo-300 uppercase">{d.type}</p>
        <p className="text-sm font-mono text-white break-all">{d.label}</p>
        <p className={`text-[11px] font-mono ${valueColor(d.value)}`}>{summarizeValue(d.value)}</p>
      </div>

      {primitive && (
        <div className="border border-gray-700 rounded-lg p-3">
          <p className="text-[10px] font-bold text-gray-400 mb-1">VALUE</p>
          <pre className={`text-[11px] font-mono whitespace-pre-wrap break-all ${valueColor(d.value)}`}>
            {typeof d.value === 'string' ? d.value : JSON.stringify(d.value, null, 2)}
          </pre>
        </div>
      )}

      {!primitive && d.value != null && typeof d.value === 'object' && (
        <Section
          title={
            Array.isArray(d.value)
              ? `ARRAY [${(d.value as unknown[]).length} items]`
              : `OBJECT {${Object.keys(d.value as object).length} keys}`
          }
          open={sections.has('fields')}
          onToggle={() => toggle('fields')}
        >
          <div className="px-2 py-2 bg-gray-950 space-y-0.5 max-h-72 overflow-y-auto">
            {Array.isArray(d.value)
              ? (d.value as unknown[]).slice(0, 50).map((item, i) => (
                  <div key={i} className="flex gap-2 text-[11px] font-mono px-2 py-1 hover:bg-gray-800/80 rounded">
                    <span className="text-gray-500 shrink-0">[{i}]</span>
                    <span className={valueColor(item)}>{summarizeValue(item)}</span>
                  </div>
                ))
              : Object.entries(d.value as Record<string, unknown>)
                  .slice(0, 60)
                  .map(([k, v]) => (
                    <div key={k} className="flex gap-2 text-[11px] font-mono px-2 py-1 hover:bg-gray-800/80 rounded">
                      <span className="text-sky-300 shrink-0">{k}:</span>
                      <span className={`${valueColor(v)} break-all`}>{summarizeValue(v)}</span>
                    </div>
                  ))}
          </div>
        </Section>
      )}

      {kids.length > 0 && (
        <Section
          title={`CHILDREN (${kids.length})`}
          open={sections.has('children')}
          onToggle={() => toggle('children')}
        >
          <div className="px-2 py-2 bg-gray-950 space-y-1">
            {kids.map((child) => (
              <button
                key={child.id}
                type="button"
                onClick={() => onSelectChild?.(child)}
                className="block w-full text-left px-2 py-1.5 text-[11px] hover:bg-gray-800 rounded"
              >
                <span className="font-mono text-blue-300">{child.label}</span>
                <span className="text-gray-500 ml-2">[{child.type}]</span>
              </button>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
};

const Section: React.FC<{
  title: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}> = ({ title, open, onToggle, children }) => (
  <div className="border border-gray-700 rounded-lg overflow-hidden">
    <button
      type="button"
      onClick={onToggle}
      className="w-full px-3 py-2 bg-gray-800 hover:bg-gray-700 flex items-center gap-2 text-[10px] font-bold text-white"
    >
      {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      {title}
    </button>
    {open && children}
  </div>
);

export default NodeDetailsPanel;
