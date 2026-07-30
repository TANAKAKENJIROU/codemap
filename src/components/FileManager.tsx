import React, { useMemo, useState } from 'react';
import { useAnalysisStore } from '../store/analysisStore';
import EncodingSelector from './EncodingSelector';
import { Plus, Folder, X, Play, Download, ChevronDown, ChevronRight, CheckSquare, Square } from 'lucide-react';
import { Encoding } from '../utils/encodingDetector';

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${Math.round((bytes / Math.pow(k, i)) * 100) / 100} ${sizes[i]}`;
}

function parentDir(filePath: string): string {
  const norm = filePath.replace(/\\/g, '/');
  const idx = norm.lastIndexOf('/');
  if (idx <= 0) return norm.length ? '/' : '/';
  return norm.slice(0, idx);
}

function displayDir(dir: string): string {
  if (!dir || dir === '/') return '(root)';
  return dir.replace(/\//g, '\\');
}

function getBadge(fileName: string, format?: string): { label: string; color: string } {
  if (format === 'json') return { label: 'JSON', color: 'bg-amber-600' };
  if (format === 'yaml') return { label: 'YML', color: 'bg-rose-600' };
  if (format === 'xml') return { label: 'XML', color: 'bg-cyan-600' };
  if (format === 'csv') return { label: 'CSV', color: 'bg-lime-600' };
  if (format === 'mermaid') return { label: 'MMD', color: 'bg-teal-600' };
  if (/\.(cs|aspx)$/i.test(fileName)) return { label: 'C#', color: 'bg-violet-600' };
  if (/\.(js|jsx|mjs|cjs)$/i.test(fileName)) return { label: 'JS', color: 'bg-yellow-600' };
  if (/\.(ts|tsx)$/i.test(fileName)) return { label: 'TS', color: 'bg-blue-600' };
  if (/\.py$/i.test(fileName)) return { label: 'PY', color: 'bg-green-600' };
  return { label: (format || '?').slice(0, 4).toUpperCase(), color: 'bg-gray-600' };
}

const FileManager: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => new Set());
  const {
    files,
    selectedFile,
    addFile,
    removeFile,
    toggleFileActive,
    setAllActive,
    setFolderActive,
    setSelectedFile,
    setFileEncoding,
    analyzeActive,
    clearAll,
  } = useAnalysisStore();

  const groups = useMemo(() => {
    const map = new Map<string, number[]>();
    files.forEach((f, i) => {
      const dir = parentDir(f.path);
      const list = map.get(dir) || [];
      list.push(i);
      map.set(dir, list);
    });
    return Array.from(map.entries())
      .map(([dir, indices]) => ({ dir, indices }))
      .sort((a, b) => a.dir.localeCompare(b.dir));
  }, [files]);

  const handleAddFile = async () => {
    const api = window.electronAPI;
    if (!api) return;
    setLoading(true);
    try {
      const result = await api.openFileDialog();
      if (result?.success && result.filePaths?.length) {
        const path = result.filePaths[0];
        const fileResult = await api.readFileEncoded(path);
        if (fileResult?.success && fileResult.content != null) {
          await addFile(path, fileResult.content, (fileResult.encoding as Encoding) || 'UTF-8');
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAddFolder = async () => {
    const api = window.electronAPI;
    if (!api) return;
    setLoading(true);
    try {
      const result = await api.openFolderDialog();
      if (result?.success && result.filePaths?.length) {
        const scan = await api.scanFolder(result.filePaths[0]);
        if (scan?.success && scan.files) {
          for (const f of scan.files) {
            await addFile(f.path, f.content, (f.encoding as Encoding) || 'UTF-8');
          }
        }
      }
    } finally {
      setLoading(false);
    }
  };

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

  const handleExport = async () => {
    const svgEl = document.querySelector('svg.codemap-diagram');
    if (svgEl && window.electronAPI?.exportSvg) {
      await window.electronAPI.exportSvg(svgEl.outerHTML);
      return;
    }
    (document.querySelector('[data-action="export"]') as HTMLElement)?.click();
  };

  const activeCount = files.filter((f) => f.active).length;
  const allActive = files.length > 0 && activeCount === files.length;

  const toggleFolderCollapse = (dir: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(dir)) next.delete(dir);
      else next.add(dir);
      return next;
    });
  };

  return (
    <div className="flex flex-col h-full bg-gray-900 overflow-hidden">
      <div className="px-4 py-4 border-b border-gray-700 space-y-3 shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-emerald-500 rounded-lg flex items-center justify-center text-white font-bold text-xs">
            CM
          </div>
          <div>
            <h1 className="text-base font-bold text-white leading-tight">CodeMap</h1>
            <p className="text-[10px] text-gray-400">v3.2.5 | Code Structure + Cross-file</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={handleAddFile}
            disabled={loading}
            data-action="open-file"
            className="flex items-center justify-center gap-1 px-2 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium transition"
          >
            <Plus size={14} />
            Add File
          </button>
          <button
            onClick={handleAddFolder}
            disabled={loading}
            className="flex items-center justify-center gap-1 px-2 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium transition"
          >
            <Folder size={14} />
            Add Folder
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => void analyzeActive()}
            disabled={activeCount === 0}
            data-action="analyze"
            className="flex items-center justify-center gap-1 px-2 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium transition"
          >
            <Play size={14} />
            Analyze
          </button>
          <button
            onClick={handleExport}
            disabled={files.length === 0}
            className="flex items-center justify-center gap-1 px-2 py-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium transition"
          >
            <Download size={14} />
            Export
          </button>
        </div>

        {files.length > 0 && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setAllActive(true)}
              className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 bg-gray-800 hover:bg-gray-700 text-gray-200 rounded text-[10px]"
            >
              <CheckSquare size={12} /> Check all
            </button>
            <button
              type="button"
              onClick={() => setAllActive(false)}
              className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 bg-gray-800 hover:bg-gray-700 text-gray-200 rounded text-[10px]"
            >
              <Square size={12} /> Uncheck all
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-3">
        {files.length === 0 ? (
          <div className="text-center py-10 text-gray-500">
            <p className="text-sm">No files added</p>
            <p className="text-xs mt-1">JSON | YAML | XML | CSV | Code</p>
          </div>
        ) : (
          <div className="space-y-3">
            {groups.map(({ dir, indices }) => {
              const collapsed = collapsedFolders.has(dir);
              const folderActive = indices.filter((i) => files[i].active).length;
              const folderAll = folderActive === indices.length;
              return (
                <div key={dir} className="rounded-lg border border-gray-800 overflow-hidden">
                  <div className="flex items-start gap-1.5 px-2 py-1.5 bg-gray-850/80 bg-gray-800/60">
                    <button
                      type="button"
                      onClick={() => toggleFolderCollapse(dir)}
                      className="p-0.5 mt-0.5 text-gray-400 hover:text-white shrink-0"
                      title={collapsed ? 'Expand folder' : 'Collapse folder'}
                    >
                      {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                    </button>
                    <input
                      type="checkbox"
                      checked={folderAll}
                      ref={(el) => {
                        if (el) el.indeterminate = folderActive > 0 && !folderAll;
                      }}
                      onChange={() => setFolderActive(dir, !folderAll)}
                      className="w-3.5 h-3.5 accent-blue-500 cursor-pointer shrink-0 mt-1"
                      title={folderAll ? 'Uncheck folder' : 'Check folder'}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-semibold text-emerald-300/90 break-all leading-snug" title={displayDir(dir)}>
                        {displayDir(dir)}
                      </p>
                      <p className="text-[9px] text-gray-500">
                        {folderActive}/{indices.length} checked
                      </p>
                    </div>
                  </div>

                  {!collapsed && (
                    <div className="space-y-1 p-1.5">
                      {indices.map((idx) => {
                        const file = files[idx];
                        const fileName = file.path.split(/[\\/]/).pop() || file.path;
                        const badge = getBadge(fileName, file.format);
                        const selected = selectedFile?.path === file.path;
                        return (
                          <div
                            key={file.path}
                            className={`group px-2 py-1.5 rounded-md transition ${
                              selected
                                ? 'bg-blue-600/25 border border-blue-500/60'
                                : 'bg-gray-900/50 hover:bg-gray-800 border border-transparent'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={file.active}
                                onChange={() => toggleFileActive(idx)}
                                className="w-3.5 h-3.5 accent-blue-500 cursor-pointer shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              />
                              <span className={`px-1 py-0.5 rounded text-[9px] font-bold text-white ${badge.color}`}>
                                {badge.label}
                              </span>
                              <button
                                className="flex-1 truncate text-left text-xs font-mono text-gray-200"
                                onClick={() => void setSelectedFile(idx)}
                                title={file.path}
                              >
                                {fileName}
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeFile(idx);
                                }}
                                className="opacity-0 group-hover:opacity-100 transition p-0.5"
                              >
                                <X size={13} className="text-red-400 hover:text-red-300" />
                              </button>
                            </div>
                            <div className="text-[10px] text-gray-500 ml-6 mt-0.5 flex items-center gap-2 flex-wrap">
                              <span>
                                {file.content.split('\n').length} lines | {formatBytes(file.content.length)}
                              </span>
                              <span className="text-gray-600">|</span>
                              <span className="text-blue-400/80">
                                {file.encoding}
                                {file.encoding === file.encodingDetected ? ' (Detected)' : ''}
                              </span>
                            </div>
                            {selected && (
                              <div
                                className="ml-6 mt-2 p-2 bg-blue-900/20 border border-blue-800/40 rounded"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <p className="text-[10px] text-blue-300 mb-1 font-semibold">Encoding</p>
                                <EncodingSelector
                                  value={file.encoding}
                                  detected={file.encodingDetected}
                                  onChange={(enc) => void handleEncodingChange(idx, enc)}
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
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
            className="w-full px-3 py-2 bg-red-900/40 hover:bg-red-900/60 text-red-300 rounded-lg text-xs transition"
          >
            Clear All Files
          </button>
          <p className="text-[10px] text-gray-500 mt-2 text-center">
            {activeCount} / {files.length} active {allActive ? '(all)' : ''}
          </p>
        </div>
      )}
    </div>
  );
};

export default FileManager;
