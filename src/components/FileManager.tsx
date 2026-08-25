import React, { useMemo, useState, useEffect, useLayoutEffect, useRef } from 'react';
import { useAnalysisStore } from '../store/analysisStore';
import { Plus, Folder, X, ChevronDown, ChevronRight, File as FileIcon } from 'lucide-react';
import { Encoding } from '../utils/encodingDetector';
import { DataFormat, FORMAT_OPTIONS } from '../parser/formatParser';
import { buildExplorerTree, flattenTree, revealFoldersForFile, findVisiblePathRowIndex } from '../utils/fileTree';
import appLogo from '../../assets/icon.png';

const APP_VERSION = '3.2.64';
const EXPANDED_FOLDERS_KEY = 'codemap-expanded-folders';
/** Compact VS Code-style rows: one line per folder/file. */
const FILE_ROW_HEIGHT = 24;
const FOLDER_ROW_HEIGHT = 24;
const INDENT_PX = 12;

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${Math.round((bytes / Math.pow(k, i)) * 100) / 100} ${sizes[i]}`;
}

function getBadge(format?: DataFormat): { label: string; color: string } {
  const map: Record<string, { label: string; color: string }> = {
    json: { label: 'JSON', color: 'bg-amber-600' },
    yaml: { label: 'YML', color: 'bg-rose-600' },
    xml: { label: 'XML', color: 'bg-cyan-600' },
    html: { label: 'HTML', color: 'bg-orange-600' },
    css: { label: 'CSS', color: 'bg-sky-600' },
    csv: { label: 'CSV', color: 'bg-lime-600' },
    mermaid: { label: 'MMD', color: 'bg-teal-600' },
    mindmap: { label: 'MIND', color: 'bg-fuchsia-600' },
    aspx: { label: 'ASPX', color: 'bg-violet-600' },
    cs: { label: 'C#', color: 'bg-violet-700' },
    java: { label: 'JAVA', color: 'bg-red-700' },
    js: { label: 'JS', color: 'bg-yellow-600' },
    ts: { label: 'TS', color: 'bg-blue-600' },
    py: { label: 'PY', color: 'bg-green-600' },
    code: { label: 'CODE', color: 'bg-indigo-600' },
    custom: { label: 'TXT', color: 'bg-gray-600' },
  };
  return map[format || ''] || { label: (format || '?').slice(0, 4).toUpperCase(), color: 'bg-gray-600' };
}

const FileManager: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(EXPANDED_FOLDERS_KEY);
      const parsed = raw ? (JSON.parse(raw) as string[]) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  });
  const listRef = useRef<HTMLDivElement>(null);
  const scrollAnchorRef = useRef<{ path: string; offsetInView: number } | null>(null);
  const lastScrolledPathRef = useRef<string | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [listHeight, setListHeight] = useState(480);
  const {
    files,
    selectedFile,
    addFile,
    addFileMetadataBatch,
    createUntitledFile,
    createUntitledMindMap,
    removeFile,
    toggleFileActive,
    setFolderActive,
    setSelectedFile,
    setFileEncoding,
    setFileFormat,
    rememberWorkspaceFolder,
    persistSession,
    clearAll,
    pendingRevealPath,
    clearPendingReveal,
  } = useAnalysisStore();

  const { roots } = useMemo(() => buildExplorerTree(files), [files]);

  const handleAddFile = async () => {
    if (loading) return;
    const api = window.electronAPI;
    if (!api) return;
    setLoading(true);
    try {
      const result = await api.openFileDialog();
      if (result?.success && result.filePaths?.length) {
        for (const filePath of result.filePaths) {
          const fileResult = await api.readFileEncoded(filePath);
          if (fileResult?.success && fileResult.content != null) {
            await addFile(filePath, fileResult.content, (fileResult.encoding as Encoding) || 'UTF-8');
          }
        }
        void persistSession();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAddFolder = async () => {
    if (loading) return;
    const api = window.electronAPI;
    if (!api) return;
    setLoading(true);
    try {
      const result = await api.openFolderDialog();
      if (result?.success && result.filePaths?.length) {
        const scan = await api.scanFolderMetadata(result.filePaths[0]);
        if (scan?.success && scan.files) {
          rememberWorkspaceFolder(result.filePaths[0]);
          await addFileMetadataBatch(scan.files);
          void persistSession();
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const handleNewFile = async () => {
    if (loading) return;
    setNewMenuOpen(false);
    setLoading(true);
    try {
      await createUntitledFile();
    } finally {
      setLoading(false);
    }
  };

  const handleNewMindMap = async () => {
    if (loading) return;
    setNewMenuOpen(false);
    setLoading(true);
    try {
      await createUntitledMindMap();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onMenuNewFile) return;
    api.onMenuNewFile(() => {
      void createUntitledFile();
    });
  }, [createUntitledFile]);

  useEffect(() => {
    localStorage.setItem(EXPANDED_FOLDERS_KEY, JSON.stringify([...expandedFolders]));
  }, [expandedFolders]);

  const handleEncodingChange = async (index: number, encoding: Encoding) => {
    const file = files[index];
    const api = window.electronAPI;
    if (!file) return;
    try {
      if (api?.readFileEncoded) {
        const result = await api.readFileEncoded(file.path, encoding);
        if (result?.success && result.content != null) {
          await setFileEncoding(index, encoding, result.content);
          return;
        }
      }
      if (api?.readFileBuffer) {
        const bufResult = await api.readFileBuffer(file.path);
        if (bufResult?.success && bufResult.buffer) {
          const bytes = new Uint8Array(bufResult.buffer);
          const { decodeBytes } = await import('../utils/encodingDetector');
          const content = decodeBytes(bytes, encoding);
          await setFileEncoding(index, encoding, content);
        }
      }
    } catch (err) {
      console.error('Encoding conversion failed:', err);
      alert(`Encoding conversion failed: ${err}`);
    }
  };
  void handleEncodingChange;

  const activeCount = files.filter((f) => f.active).length;

  const toggleFolderExpand = (dir: string) => {
    const el = listRef.current;
    if (el) {
      const rowIndex = rows.findIndex((row) => row.type === 'folder' && row.path === dir);
      if (rowIndex >= 0) {
        const rowTop = rowOffsets.offsets[rowIndex] ?? 0;
        scrollAnchorRef.current = { path: dir, offsetInView: rowTop - el.scrollTop };
      }
    }
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(dir)) next.delete(dir);
      else next.add(dir);
      return next;
    });
  };

  useEffect(() => {
    if (!pendingRevealPath) return;
    const folders = revealFoldersForFile(pendingRevealPath, roots);
    if (folders.length) {
      setExpandedFolders((prev) => {
        const next = new Set(prev);
        let changed = false;
        for (const folder of folders) {
          if (!next.has(folder)) {
            next.add(folder);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
    clearPendingReveal();
  }, [pendingRevealPath, roots, clearPendingReveal]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const sync = () => setListHeight(el.clientHeight);
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const rows = useMemo(
    () => flattenTree(roots, expandedFolders, files),
    [roots, files, expandedFolders],
  );

  const rowOffsets = useMemo(() => {
    const offsets: number[] = [];
    let offset = 0;
    for (const row of rows) {
      offsets.push(offset);
      offset += row.type === 'folder' ? FOLDER_ROW_HEIGHT : FILE_ROW_HEIGHT;
    }
    return { offsets, total: offset };
  }, [rows]);

  useLayoutEffect(() => {
    const anchor = scrollAnchorRef.current;
    const el = listRef.current;
    if (!anchor || !el) return;
    scrollAnchorRef.current = null;
    const rowIndex = rows.findIndex((row) => row.type === 'folder' && row.path === anchor.path);
    if (rowIndex < 0) return;
    const rowTop = rowOffsets.offsets[rowIndex] ?? 0;
    el.scrollTop = Math.max(0, rowTop - anchor.offsetInView);
  }, [rows, rowOffsets]);

  useEffect(() => {
    const el = listRef.current;
    const target = selectedFile?.path;
    if (!el || !target) return;
    if (lastScrolledPathRef.current === target) return;
    const index = findVisiblePathRowIndex(target, rows, files);
    if (index < 0) return;
    const top = rowOffsets.offsets[index] ?? 0;
    const rowH = rows[index]?.type === 'folder' ? FOLDER_ROW_HEIGHT : FILE_ROW_HEIGHT;
    if (top < el.scrollTop || top + rowH > el.scrollTop + el.clientHeight) {
      el.scrollTop = Math.max(0, top - Math.max(24, el.clientHeight / 3));
    }
    lastScrolledPathRef.current = target;
  }, [selectedFile?.path, rows, rowOffsets, files]);

  const firstVisible = useMemo(() => {
    const target = Math.max(0, scrollTop - FILE_ROW_HEIGHT * 8);
    let low = 0;
    let high = rowOffsets.offsets.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (rowOffsets.offsets[mid] < target) low = mid + 1;
      else high = mid;
    }
    return Math.max(0, low - 1);
  }, [scrollTop, rowOffsets]);

  const lastVisible = useMemo(() => {
    const target = scrollTop + listHeight + FILE_ROW_HEIGHT * 8;
    let index = firstVisible;
    while (index < rows.length && rowOffsets.offsets[index] < target) index += 1;
    return index;
  }, [scrollTop, listHeight, firstVisible, rowOffsets, rows.length]);

  const visibleRows = rows.slice(firstVisible, lastVisible);

  return (
    <div className="flex flex-col h-full bg-gray-900 overflow-hidden">
      <div className="px-4 py-4 border-b border-gray-700 space-y-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <img
            src={appLogo}
            alt="CodeMap"
            className="w-12 h-12 object-contain shrink-0 drop-shadow-md"
            draggable={false}
          />
          <div>
            <h1 className="text-[15px] font-bold text-white leading-tight">CodeMap</h1>
            <p className="text-[11px] text-gray-400">v{APP_VERSION} | Code Structure + Cross-file</p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="relative">
            <button
              onClick={() => setNewMenuOpen((o) => !o)}
              disabled={loading}
              data-action="new-file"
              className="w-full flex items-center justify-center gap-1 px-2 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium transition"
              title="New file or mind map (Ctrl+N)"
            >
              <Plus size={14} />
              New
            </button>
            {newMenuOpen && (
              <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-lg border border-gray-700 bg-gray-900 shadow-xl overflow-hidden">
                <button
                  type="button"
                  className="w-full text-left px-3 py-2 text-xs text-gray-200 hover:bg-gray-800"
                  onClick={() => void handleNewFile()}
                >
                  Code file
                </button>
                <button
                  type="button"
                  className="w-full text-left px-3 py-2 text-xs text-gray-200 hover:bg-gray-800"
                  onClick={() => void handleNewMindMap()}
                >
                  Mind map
                </button>
              </div>
            )}
          </div>
          <button
            onClick={handleAddFile}
            disabled={loading}
            data-action="open-file"
            className="flex items-center justify-center gap-1 px-2 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium transition"
          >
            <Plus size={14} />
            File
          </button>
          <button
            onClick={handleAddFolder}
            disabled={loading}
            className="flex items-center justify-center gap-1 px-2 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium transition"
          >
            <Folder size={14} />
            Folder
          </button>
        </div>
      </div>

      <div
        ref={listRef}
        className="flex-1 overflow-y-auto px-1 py-1"
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      >
        {files.length === 0 ? (
          <div className="text-center py-10 text-gray-500">
            <p className="text-sm">No files added</p>
          </div>
        ) : (
          <div className="relative" style={{ height: rowOffsets.total }}>
            {visibleRows.map((row, localIndex) => {
              const rowIndex = firstVisible + localIndex;
              const top = rowOffsets.offsets[rowIndex];
              const pad = 4 + row.depth * INDENT_PX;

              if (row.type === 'folder') {
                const expanded = expandedFolders.has(row.path);
                return (
                  <div
                    key={`folder:${row.path}`}
                    className="absolute left-0 right-0 flex items-center gap-1 pr-1 rounded hover:bg-gray-800/80"
                    style={{ top, height: FOLDER_ROW_HEIGHT, paddingLeft: pad }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleFolderExpand(row.path)}
                      className="p-0.5 text-gray-400 hover:text-white shrink-0"
                      title={expanded ? 'Collapse folder' : 'Expand folder'}
                    >
                      {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                    <input
                      type="checkbox"
                      checked={row.all}
                      ref={(el) => {
                        if (el) el.indeterminate = row.active > 0 && !row.all;
                      }}
                      onChange={() => setFolderActive(row.path, !row.all)}
                      className="w-3.5 h-3.5 accent-blue-500 cursor-pointer shrink-0"
                      title={`${row.active}/${row.indices.length} checked`}
                    />
                    <Folder size={13} className="text-amber-400/90 shrink-0" />
                    <button
                      type="button"
                      className="truncate text-[12px] text-gray-200 font-medium text-left min-w-0 flex-1"
                      title={row.path}
                      onClick={() => toggleFolderExpand(row.path)}
                    >
                      {row.name}
                    </button>
                    <span className="ml-auto text-[9px] text-gray-500 shrink-0 tabular-nums">
                      {row.active}/{row.indices.length}
                    </span>
                  </div>
                );
              }

              const file = files[row.index];
              if (!file) return null;
              const badge = getBadge(file.format);
              const selected = selectedFile?.path === file.path;
              return (
                <div
                  key={file.path}
                  className={`group absolute left-0 right-0 flex items-center gap-1 pr-1 rounded transition ${
                    selected ? 'bg-blue-600/30' : 'hover:bg-gray-800/80'
                  }`}
                  style={{ top, height: FILE_ROW_HEIGHT, paddingLeft: pad }}
                >
                  <span className="w-[18px] shrink-0" aria-hidden />
                  <input
                    type="checkbox"
                    checked={file.active}
                    onChange={() => toggleFileActive(row.index)}
                    className="w-3.5 h-3.5 accent-blue-500 cursor-pointer shrink-0"
                  />
                  <select
                    value={file.format}
                    onChange={(e) => void setFileFormat(row.index, e.target.value as DataFormat)}
                    className={`px-1 py-0 rounded text-[8px] font-bold text-white border-0 cursor-pointer shrink-0 max-w-[52px] leading-4 ${badge.color}`}
                    title="File format"
                  >
                    {FORMAT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value} className="bg-gray-900 text-white">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <FileIcon size={12} className="text-gray-500 shrink-0" />
                  <button
                    className="flex-1 min-w-0 truncate text-left text-[12px] font-mono text-[var(--cm-text)]"
                    onClick={() => void setSelectedFile(row.index)}
                    title={`${file.path}\n${file.loaded ? `${file.lineCount || 1} lines` : 'metadata only'} | ${formatBytes(file.size ?? file.content.length)}`}
                  >
                    {row.name}
                  </button>
                  <button
                    onClick={() => removeFile(row.index)}
                    className="opacity-0 group-hover:opacity-100 transition p-0.5 shrink-0"
                    title="Remove"
                  >
                    <X size={12} className="text-red-400 hover:text-red-300" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {files.length > 0 && (
        <div className="px-4 py-3 border-t border-gray-700 shrink-0">
          <button
            onClick={clearAll}
            className="w-full px-3 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-medium transition"
          >
            Clear All Files
          </button>
          <p className="text-[10px] text-gray-500 mt-2 text-center">
            {activeCount} / {files.length} active
          </p>
        </div>
      )}
    </div>
  );
};

export default FileManager;
