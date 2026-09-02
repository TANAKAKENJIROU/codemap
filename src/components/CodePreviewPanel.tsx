import React, { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { Search, Copy, Save, Pencil } from 'lucide-react';
import { useAnalysisStore } from '../store/analysisStore';
import { CodeBlock, getBlockColor, resolveNodeFullSource } from '../utils/codeExtractor';
import { DiagramNode } from '../utils/diagramGenerator';
import { SearchBox } from '../features/search';
import { useSearchHotkey } from '../features/search/hooks/useSearchHotkey';
import { useSearchStore } from '../store/searchStore';
import { ResizeHandle } from '../shared/hooks/useResizable';
import { getStoredTheme } from '../shared/hooks/useTheme';
import { CodeEditorSurface } from './CodeEditorSurface';
import { LazySyntaxHighlighter } from './LazySyntaxHighlighter';
import { missingReasonLabel, summarizeCrossFileLinks } from '../parser/crossFileLinker';
import { displayFilePath } from '../utils/fileTree';

const FONT = 'var(--font-ui)';

function isCodeBlock(node: unknown): node is CodeBlock {
  return !!node && typeof node === 'object' && 'startLine' in (node as object);
}

/** SSI / ASP include is live code, not a comment ? keep it bright in SOURCE. */
function isActiveIncludeLine(line: string): boolean {
  if (/<%--/.test(line)) return false;
  return /#\s*INCLUDE\b/i.test(line);
}

function isIncludeNode(block: { name?: string }): boolean {
  return /^#INCLUDE\b/i.test(block.name || '');
}

function detectLanguage(filePath: string, format?: string, blockLang?: string): string {
  if (blockLang === 'csharp') return 'csharp';
  if (blockLang === 'javascript' || blockLang === 'typescript') return blockLang;
  if (format === 'ts') return 'typescript';
  if (format === 'js') return 'javascript';
  if (format === 'py') return 'python';
  if (format === 'cs') return 'csharp';
  if (format === 'aspx') return 'markup';
  if (format === 'java') return 'java';
  if (format === 'vb') return 'vb';
  if (format === 'shell') {
    const path = (filePath || '').toLowerCase();
    if (path.endsWith('.ps1') || path.endsWith('.psm1')) return 'powershell';
    if (path.endsWith('.sh') || path.endsWith('.bash') || path.endsWith('.zsh')) return 'bash';
    if (path.endsWith('.bat') || path.endsWith('.cmd')) return 'batch';
    return 'shell';
  }
  if (format === 'html') return 'markup';
  if (format === 'css') return 'css';
  if (format === 'json') return 'json';
  if (format === 'xml') return 'markup';
  if (format === 'yaml') return 'yaml';
  const path = (filePath || '').toLowerCase().replace(/^untitled:\/\//i, '');
  if (path.endsWith('.ts') || path.endsWith('.tsx')) return 'typescript';
  if (path.endsWith('.js') || path.endsWith('.jsx') || path.endsWith('.mjs')) return 'javascript';
  if (path.endsWith('.py')) return 'python';
  if (path.endsWith('.cs')) return 'csharp';
  if (path.endsWith('.aspx') || path.endsWith('.ascx') || path.endsWith('.master')) return 'markup';
  if (path.endsWith('.java')) return 'java';
  if (path.endsWith('.html') || path.endsWith('.htm')) return 'markup';
  if (path.endsWith('.css')) return 'css';
  if (path.endsWith('.json')) return 'json';
  if (
    path.endsWith('.xml') ||
    path.endsWith('.xsl') ||
    path.endsWith('.xslt') ||
    path.endsWith('.xsd') ||
    path.endsWith('.config') ||
    path.endsWith('.resx') ||
    path.endsWith('.wsdl')
  ) {
    return 'markup';
  }
  if (path.endsWith('.yaml') || path.endsWith('.yml')) return 'yaml';
  if (path.endsWith('.vb')) return 'vb';
  if (path.endsWith('.ps1') || path.endsWith('.psm1')) return 'powershell';
  if (path.endsWith('.sh') || path.endsWith('.bash') || path.endsWith('.zsh')) return 'bash';
  if (path.endsWith('.bat') || path.endsWith('.cmd')) return 'batch';
  return 'text';
}

function resolveFilePath(blockFile: string | undefined, selectedPath: string | undefined): string {
  if (selectedPath) return selectedPath;
  if (!blockFile) return '';
  return blockFile.includes('::') ? blockFile.split('::')[0] : blockFile;
}

function nodeFilePath(block: CodeBlock): string {
  const extra = block as CodeBlock & { filePath?: string };
  const raw = extra.filePath || extra.file || '';
  if (!raw) return '';
  return raw.includes('::') ? raw.split('::')[0] : raw;
}

function nodeMatchesSearch(block: CodeBlock, nodeId: string, filePath: string): boolean {
  if (!nodeId) return false;
  const raw = nodeId.includes('::') ? nodeId.split('::').slice(1).join('::') : nodeId;
  const blockFile = resolveFilePath(block.file, filePath);
  if (block.id === nodeId || block.id === raw || block.id.endsWith(`::${raw}`)) return true;
  if (nodeId === `${blockFile}::${block.id}` || nodeId.endsWith(`::${block.id}`)) return true;
  return false;
}

interface CodePreviewPanelProps {
  /** Bumped by the shell when Ctrl+F arrives while this panel is collapsed. */
  openSearchSignal?: number;
}

const CodePreviewPanel: React.FC<CodePreviewPanelProps> = ({ openSearchSignal = 0 }) => {
  const {
    selectedNode,
    selectedFile,
    selectedData,
    files,
    setSelectedNode,
    crossFileDependencies,
    updateNodeBody,
    replaceFileContent,
  } = useAnalysisStore();
  const { clear, query, matches, currentMatchIndex } = useSearchStore();
  const [searchOpen, setSearchOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [untitledDraft, setUntitledDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const sourceScrollRef = useRef<HTMLDivElement>(null);
  const panelScrollRef = useRef<HTMLDivElement>(null);
  const pendingScrollRestore = useRef<{ panel: number; source: number } | null>(null);
  const [searchH, setSearchH] = useState(() => {
    try {
      return Math.min(480, Math.max(120, Number(localStorage.getItem('codemap-search-h')) || 200));
    } catch {
      return 200;
    }
  });

  const [searchFocusTick, setSearchFocusTick] = useState(0);

  const summonSearch = useCallback(() => {
    setSearchOpen(true);
    // Bump so SearchBox focuses + selects even when already open (repeat Ctrl+F).
    setSearchFocusTick((n) => n + 1);
  }, []);

  const toggleSearch = useCallback(() => {
    setSearchOpen((prev) => {
      if (prev) {
        clear();
        return false;
      }
      setSearchFocusTick((n) => n + 1);
      return true;
    });
  }, [clear]);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    clear();
  }, [clear]);

  useEffect(() => {
    if (openSearchSignal > 0) summonSearch();
  }, [openSearchSignal, summonSearch]);

  useSearchHotkey({
    onToggleSearch: summonSearch,
    onCloseSearch: closeSearch,
    // Ctrl+F is owned by App (capture) so it works while Details is collapsed; Escape still closes search.
    enabled: true,
  });

  const block = isCodeBlock(selectedNode) ? selectedNode : null;
  const diagramNode = !block && selectedNode ? (selectedNode as DiagramNode) : null;
  const isMindMap = selectedFile?.format === 'mindmap';
  const isUntitledEditor = !selectedNode && !!selectedFile?.path.startsWith('untitled://') && !isMindMap;

  useEffect(() => {
    setUntitledDraft(isUntitledEditor ? selectedFile?.content || '' : '');
  }, [isUntitledEditor, selectedFile?.path]);

  const sourceFile = useMemo(() => {
    if (!block) return selectedFile;
    const p = nodeFilePath(block) || selectedFile?.path || '';
    return files.find((f) => f.path === p) || selectedFile;
  }, [block, files, selectedFile]);

  const sourceInfo = useMemo(() => {
    if (!block) return { text: '', startLine: 1, endLine: 1 };
    return resolveNodeFullSource(block, sourceFile?.content);
  }, [block, sourceFile?.content]);
  const fullSource = sourceInfo.text;
  const sourceStartLine = sourceInfo.startLine;
  const sourceLines = useMemo(() => fullSource.split(/\r?\n/), [fullSource]);

  const prismLang = useMemo(
    () =>
      detectLanguage(
        sourceFile?.path || selectedFile?.path || String(block?.file || ''),
        sourceFile?.format || selectedFile?.format,
        block?.language,
      ),
    [sourceFile?.path, sourceFile?.format, selectedFile?.path, selectedFile?.format, block?.file, block?.language],
  );

  const currentMatch = matches[currentMatchIndex] || null;
  const searchHit = useMemo(() => {
    if (!block || !currentMatch || !query.trim()) return null;
    const filePath = sourceFile?.path || selectedFile?.path || '';
    if (currentMatch.filePath && filePath && currentMatch.filePath !== filePath) {
      if (nodeFilePath(block) !== currentMatch.filePath) return null;
    }
    const inNode = nodeMatchesSearch(block, currentMatch.nodeId, filePath);
    if (!inNode) return null;
    return {
      lineNumber: currentMatch.lineNumber,
      column: currentMatch.column || 0,
      query: query.trim(),
      exactNode: true,
    };
  }, [block, currentMatch, query, sourceFile?.path, selectedFile?.path]);

  useEffect(() => {
    setEditing(false);
    setDraft(fullSource);
  }, [block?.id, fullSource, sourceStartLine, block?.endLine]);

  // Scroll Details SOURCE to the search-hit line without using scrollIntoView,
  // which can jump ancestor layout (diagram/details) out of the viewport.
  useEffect(() => {
    if (!searchHit?.exactNode || editing) return;
    const root = sourceScrollRef.current;
    if (!root) return;
    const t = window.setTimeout(() => {
      const el =
        root.querySelector<HTMLElement>('[data-search-hit="1"]') ||
        root.querySelector<HTMLElement>('.cm-search-hit');
      if (!el) return;
      const rootRect = root.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      root.scrollTop += elRect.top - rootRect.top - Math.max(24, root.clientHeight / 3);
    }, 60);
    return () => window.clearTimeout(t);
  }, [searchHit?.lineNumber, searchHit?.query, searchHit?.exactNode, block?.id, editing, currentMatchIndex]);

  const relatedDeps = block
    ? crossFileDependencies.filter((d) => {
        const filePath = nodeFilePath(block) || sourceFile?.path || selectedFile?.path;
        const sameFile = d.from === filePath || d.to === filePath;
        if (!sameFile) return false;
        const idHit =
          d.fromNodeId === block.id ||
          d.toNodeId === block.id ||
          block.id.endsWith(`::${d.fromNodeId || ''}`) ||
          block.id.endsWith(`::${d.toNodeId || ''}`);
        if (idHit) return true;
        if (d.type === 'call') {
          return (
            d.fromFunction === block.name ||
            d.functionName === block.name ||
            (block.calls || []).includes(d.functionName) ||
            (block.calls || []).some((c) => d.functionName.endsWith(c) || c === d.functionName.split('.').pop())
          );
        }
        const coversLine =
          d.lineNumber >= block.startLine &&
          d.lineNumber <= block.endLine &&
          (d.from === filePath || d.to === filePath);
        return (
          coversLine ||
          (block.calls || []).includes(d.functionName) ||
          d.functionName === block.name ||
          fullSource.includes(d.functionName)
        );
      })
    : [];
  const fileLinkPath = (block ? nodeFilePath(block) : '') || sourceFile?.path || selectedFile?.path || '';
  const detailsFilePath = displayFilePath(fileLinkPath);
  const fileLinkSummary = useMemo(
    () =>
      summarizeCrossFileLinks(
        fileLinkPath
          ? crossFileDependencies.filter((d) => d.from === fileLinkPath || d.to === fileLinkPath)
          : [],
      ),
    [crossFileDependencies, fileLinkPath],
  );

  const onSearchResize = (delta: number) => {
    setSearchH((h) => {
      const next = Math.min(520, Math.max(120, h - delta));
      try {
        localStorage.setItem('codemap-search-h', String(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const canEdit = !!block && !!sourceFile;
  const [isLight, setIsLight] = useState(() => getStoredTheme() === 'light');

  useEffect(() => {
    const sync = () => setIsLight(document.documentElement.dataset.theme === 'light');
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => obs.disconnect();
  }, []);

  const [saveError, setSaveError] = useState<string | null>(null);

  const saveEdit = async () => {
    if (!block || !sourceFile) return;
    setSaving(true);
    setSaveError(null);
    const panelTop = panelScrollRef.current?.scrollTop ?? 0;
    const sourceTop = sourceScrollRef.current?.scrollTop ?? 0;
    pendingScrollRestore.current = { panel: panelTop, source: sourceTop };
    try {
      const path = nodeFilePath(block) || sourceFile.path;
      const id = block.id || '';
      const isDataFmt = sourceFile.format === 'json' || sourceFile.format === 'yaml';
      if (!isDataFmt && (!block.startLine || !block.endLine)) {
        setSaveError('Cannot save: missing line range on node');
        pendingScrollRestore.current = null;
        return;
      }
      const ok = await updateNodeBody(path, id, draft);
      if (!ok) {
        setSaveError('Save failed - check file permissions / console');
        pendingScrollRestore.current = null;
        return;
      }
      setEditing(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Save failed');
      pendingScrollRestore.current = null;
    } finally {
      setSaving(false);
    }
  };

  // Keep Details scrolled at the edited SOURCE area after save (wait for new DOM)
  useEffect(() => {
    const pending = pendingScrollRestore.current;
    if (!pending || editing) return;
    let frames = 0;
    let cancelled = false;
    const apply = () => {
      if (cancelled) return;
      if (panelScrollRef.current) panelScrollRef.current.scrollTop = pending.panel;
      if (sourceScrollRef.current) sourceScrollRef.current.scrollTop = pending.source;
      frames += 1;
      if (frames < 4) {
        requestAnimationFrame(apply);
        return;
      }
      pendingScrollRestore.current = null;
    };
    const t = window.setTimeout(() => requestAnimationFrame(apply), 0);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [editing, block?.id, block?.startLine, block?.endLine, fullSource]);

  const prettyJsonText =
    selectedFile?.format === 'json'
      ? selectedFile.content || selectedData?.raw || ''
      : selectedFile?.format === 'yaml'
        ? selectedFile.content || selectedData?.raw || ''
        : '';

  const copyPrettyData = async () => {
    if (!prettyJsonText) return;
    try {
      await navigator.clipboard.writeText(prettyJsonText);
    } catch (err) {
      console.error('clipboard copy failed', err);
    }
  };

  return (
    <div className="flex flex-col h-full bg-gray-900 overflow-hidden" style={{ fontFamily: FONT }}>
      <div className="px-3 py-1.5 border-b border-gray-700 shrink-0 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
        {block ? (
          <>
            <span
              className="text-[10px] font-bold uppercase shrink-0"
              style={{ color: isIncludeNode(block) ? '#38bdf8' : getBlockColor(block.type) }}
            >
              {isIncludeNode(block) ? 'include' : block.type}
            </span>
            <span className="text-[12px] font-semibold text-white truncate min-w-0">{block.name}</span>
            <span className="text-[10px] text-gray-500 shrink-0">
              L{sourceStartLine}-{block.endLine}
              {fullSource ? ` / ${fullSource.split(/\r?\n/).length}` : ''}
            </span>
          </>
        ) : (
          <h2 className="text-sm font-semibold text-white min-w-0 truncate">Function detail</h2>
        )}
        <div className="ml-auto flex items-center gap-2 shrink-0">
          {block && canEdit && !editing && (
            <button
              type="button"
              onClick={() => {
                setDraft(fullSource);
                setEditing(true);
              }}
              className="flex items-center gap-1 text-[10px] font-semibold text-emerald-600"
            >
              <Pencil size={12} /> Edit
            </button>
          )}
          {block && editing && (
            <>
              <button
                type="button"
                disabled={saving || draft === fullSource}
                onClick={() => void saveEdit()}
                className="flex items-center gap-1 text-[10px] font-semibold text-amber-600 disabled:opacity-40"
              >
                <Save size={12} /> {saving ? 'Saving...' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setDraft(fullSource);
                  setSaveError(null);
                }}
                className="text-[10px] font-semibold text-gray-600"
              >
                Cancel
              </button>
            </>
          )}
          {block && saveError && (
            <span className="text-[10px] text-red-500 max-w-[120px] truncate" title={saveError}>
              {saveError}
            </span>
          )}
          {block && (
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(editing ? draft : fullSource);
              }}
              className="flex items-center gap-1 text-[10px] font-semibold text-blue-600"
            >
              <Copy size={12} /> Copy
            </button>
          )}
          {!!prettyJsonText && (
            <button
              type="button"
              onClick={() => void copyPrettyData()}
              className="flex items-center gap-1 px-2 py-1.5 rounded text-[10px] text-emerald-300 hover:bg-gray-800"
              title="Copy entire pretty-printed file"
            >
              <Copy size={12} /> Copy {selectedFile?.format === 'yaml' ? 'YAML' : 'JSON'}
            </button>
          )}
          <button
            type="button"
            onClick={toggleSearch}
            className={`p-2 rounded transition ${searchOpen ? 'bg-blue-700 text-white' : 'hover:bg-gray-800 text-gray-400'}`}
            title="Search (Ctrl+F)"
          >
            <Search size={16} />
          </button>
        </div>
        </div>
        {!!detailsFilePath && (
          <p className="mt-1 text-[10px] text-gray-400 font-mono truncate" title={detailsFilePath} data-file-path="1">
            {detailsFilePath}
          </p>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto" ref={panelScrollRef}>
        {!selectedNode && !selectedFile && (
          <div className="flex items-center justify-center text-gray-500 text-sm p-6 text-center h-full">
            Click a function on the fishbone
          </div>
        )}

        {isMindMap && selectedFile && (
          <div className="p-4 text-xs text-gray-300 space-y-2">
            <p className="text-fuchsia-300 font-semibold">Mind map</p>
            <p>Edit the map in the center panel (MindMup-style shortcuts).</p>
            <p className="text-gray-500">Tab = child ? Enter = sibling ? Space = edit ? Ctrl+Scroll = zoom</p>
          </div>
        )}

        {isUntitledEditor && selectedFile && (
          <div className="p-3 space-y-2">
            <p className="text-xs text-emerald-300 font-semibold">New file</p>
            <textarea
              autoFocus
              value={untitledDraft}
              placeholder="Paste code here..."
              className="w-full min-h-[240px] px-3 py-2 text-[13px] font-mono leading-relaxed resize-y rounded border border-emerald-700/50 focus:outline-none focus:ring-1 focus:ring-emerald-600 cm-code-surface"
              style={{ fontFamily: FONT, tabSize: 2, background: 'var(--cm-code-bg)', color: 'var(--cm-text)' }}
              onPaste={(e) => {
                const text = e.clipboardData.getData('text');
                if (!text.trim() || !selectedFile) return;
                e.preventDefault();
                setUntitledDraft(text);
                void replaceFileContent(selectedFile.path, text, true);
              }}
              onChange={(e) => {
                const text = e.target.value;
                setUntitledDraft(text);
                if (!selectedFile) return;
                void replaceFileContent(selectedFile.path, text, true);
              }}
            />
          </div>
        )}

        {!selectedNode && selectedFile && !selectedFile.active && selectedFile.content.trim() && (
          <div className="p-3 text-xs text-amber-200/90">
            Preview mode: check the file to show it on the diagram. Full content is in the center panel.
          </div>
        )}

        {diagramNode && !block && (
          <div className="p-3 space-y-2 text-xs">
            <p className="font-mono text-white break-all">{diagramNode.label}</p>
          </div>
        )}

        {block && (
          <div className="flex flex-col">
            <div className="p-3 space-y-3">
              <div
                className="rounded-lg p-3 space-y-1 border"
                style={{
                  background: `${isIncludeNode(block) ? '#38bdf8' : getBlockColor(block.type)}22`,
                  borderColor: `${isIncludeNode(block) ? '#38bdf8' : getBlockColor(block.type)}66`,
                }}
              >
                <p
                  className="text-[10px] font-bold uppercase"
                  style={{ color: isIncludeNode(block) ? '#38bdf8' : getBlockColor(block.type) }}
                >
                  {isIncludeNode(block) ? 'include' : block.type}
                </p>
                <p className="text-sm font-semibold text-white break-all">{block.name}</p>
                <p className="text-[10px] text-gray-400">
                  L{block.startLine}-{block.endLine}
                </p>
                {!!detailsFilePath && (
                  <p className="text-[10px] text-gray-300 font-mono break-all" title={detailsFilePath}>
                    {detailsFilePath}
                  </p>
                )}
                {block.signature && (
                  <p className="text-[11px] text-emerald-300 break-all mt-1">{block.signature}</p>
                )}
              </div>

              {block.comment && (
                <div className="rounded-lg border border-emerald-700/50 bg-emerald-950/40 p-3">
                  <p className="text-[10px] font-bold text-emerald-300 mb-1">COMMENT</p>
                  <p className="text-[12px] text-emerald-50 whitespace-pre-wrap leading-relaxed">{block.comment}</p>
                </div>
              )}

              {(relatedDeps.length > 0 || fileLinkSummary.resolved > 0 || fileLinkSummary.missing > 0) && (
                <div className="rounded-lg border border-amber-700/40 bg-amber-950/20 p-3 space-y-1">
                  <p className="text-[10px] font-bold text-amber-300">CROSS-FILE</p>
                  <p className="text-[10px] text-gray-400">
                    {fileLinkSummary.resolved} connected
                    {fileLinkSummary.missing > 0 ? ` / ${fileLinkSummary.missing} unresolved` : ''}
                  </p>
                  {fileLinkSummary.missing > 0 && (
                    <p className="text-[10px] text-amber-400/90">Enable both files / check the path</p>
                  )}
                  {relatedDeps.map((d, i) => {
                    const fromName = d.from.split(/[\\/]/).pop();
                    const toName = d.to.split(/[\\/]/).pop();
                    const missing = d.status === 'missing';
                    const title = missing
                      ? `${fromName} L${d.lineNumber} ${d.functionName} -> ${missingReasonLabel(d.reason)}`
                      : d.type === 'call'
                        ? `${fromName} L${d.lineNumber} ${d.fromFunction || ''} -> ${d.functionName}() at ${toName} L${d.definedLine || '?'}`
                        : `${fromName} L${d.lineNumber} ${d.type} ${d.functionName} -> ${toName}`;
                    return (
                    <p key={i} className={`text-[10px] ${missing ? 'text-rose-300' : 'text-gray-300'}`} title={title}>
                      {d.type === 'call'
                        ? `${d.fromFunction || 'call'} -> ${d.functionName}()`
                        : d.functionName.split(/[\\/]/).pop()}{' '}
                      | {fromName} L{d.lineNumber} {'->'} {toName}
                      {d.definedLine ? ` L${d.definedLine}` : ''}
                      <span className="text-gray-500"> ({d.type}{missing ? ` ? ${missingReasonLabel(d.reason)}` : ''})</span>
                    </p>
                    );
                  })}
                </div>
              )}

              {block.children && block.children.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] text-gray-500 font-semibold">NESTED</p>
                  {block.children.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedNode(c)}
                      className={`block w-full text-left px-2 py-1 text-[11px] rounded hover:bg-gray-800 ${
                        isIncludeNode(c) ? 'text-sky-200 font-medium' : 'text-blue-300'
                      }`}
                    >
                      {c.name}{' '}
                      <span className="text-gray-500">
                        L{c.startLine}-{c.endLine}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {(fullSource !== '' || editing || (block.startLine > 0 && block.endLine > 0)) && (
              editing ? (
                <div className="px-3 pb-3" ref={sourceScrollRef}>
                  <CodeEditorSurface
                    value={draft}
                    onChange={setDraft}
                    onSave={() => void saveEdit()}
                    language={prismLang}
                    startingLineNumber={sourceStartLine}
                    isLight={isLight}
                    minHeight={220}
                  />
                </div>
              ) : (
                <div className="px-3 pb-3">
                  <div
                    className="rounded-lg border border-gray-700 overflow-x-auto cm-source-full"
                    ref={sourceScrollRef}
                    style={{ background: 'var(--cm-code-bg)' }}
                  >
                    <LazySyntaxHighlighter
                      key={`${block.id}:${sourceStartLine}:${block.endLine}`}
                      language={prismLang}
                      isLight={isLight}
                      showLineNumbers
                      startingLineNumber={sourceStartLine}
                      wrapLines={sourceLines.length <= 2000}
                      lineProps={(lineNumber: number) => {
                        const isHit = !!searchHit && lineNumber === searchHit.lineNumber;
                        const lineText = sourceLines[lineNumber - sourceStartLine] || '';
                        const include = isActiveIncludeLine(lineText);
                        return {
                          'data-search-hit': isHit ? '1' : undefined,
                          'data-ssi-include': include ? '1' : undefined,
                          className: include ? 'cm-ssi-include' : undefined,
                          style: {
                            display: 'block',
                            width: 'max-content',
                            minWidth: '100%',
                            backgroundColor: isHit ? 'rgba(250, 204, 21, 0.28)' : 'transparent',
                            boxShadow: isHit ? 'inset 3px 0 0 #fbbf24' : undefined,
                          },
                        };
                      }}
                      customStyle={{
                        margin: 0,
                        padding: '10px 0',
                        fontSize: '13px',
                        lineHeight: '1.55',
                        fontFamily: FONT,
                        backgroundColor: 'var(--cm-code-bg)',
                        overflow: 'visible',
                      }}
                      codeTagProps={{ style: { fontFamily: 'var(--font-code)', background: 'transparent' } }}
                    >
                      {fullSource || ' '}
                    </LazySyntaxHighlighter>
                  </div>
                </div>
              )
            )}
          </div>
        )}

        {!block && selectedData && (
          <div className="px-3 py-2 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-gray-500">
                {selectedData.format.toUpperCase()} | {selectedData.encoding || 'UTF-8'}
              </span>
              {!!prettyJsonText && (
                <button
                  type="button"
                  onClick={() => void copyPrettyData()}
                  className="flex items-center gap-1 text-[10px] text-emerald-400"
                >
                  <Copy size={12} /> Copy pretty {selectedFile?.format === 'yaml' ? 'YAML' : 'JSON'}
                </button>
              )}
            </div>
            {!!prettyJsonText && (
              <pre
                className="text-[10px] text-gray-300 whitespace-pre-wrap break-all max-h-48 overflow-auto rounded border border-gray-700 p-2"
                style={{ fontFamily: FONT, background: 'var(--cm-code-bg)' }}
              >
                {prettyJsonText.slice(0, 4000)}
                {prettyJsonText.length > 4000 ? '\n...' : ''}
              </pre>
            )}
          </div>
        )}
      </div>

      {searchOpen && (
        <>
          <ResizeHandle direction="vertical" onDrag={onSearchResize} />
          <div style={{ height: searchH }} className="shrink-0 overflow-hidden flex flex-col">
            <SearchBox isOpen={searchOpen} onClose={closeSearch} focusSelectSignal={searchFocusTick} />
          </div>
        </>
      )}
    </div>
  );
};

export default CodePreviewPanel;
