import React, { useMemo, useState, useEffect } from 'react';
import { useAnalysisStore } from '../store/analysisStore';
import { Plus, Folder, X, ChevronDown, ChevronRight } from 'lucide-react';
import { Encoding } from '../utils/encodingDetector';
import { DataFormat, FORMAT_OPTIONS } from '../parser/formatParser';
import appLogo from '../../assets/icon.png';

const APP_VERSION = '3.2.39';

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${Math.round((bytes / Math.pow(k, i)) * 100) / 100} ${sizes[i]}`;
}

function parentDir(filePath: string): string {
  const norm = filePath.replace(/\\/g, '/');
  if (norm.startsWith('untitled://')) return '(untitled)';
  const idx = norm.lastIndexOf('/');
  if (idx <= 0) return '/';
  return norm.slice(0, idx);
}

function displayDir(dir: string): string {
  if (!dir || dir === '/') return '(root)';
  if (dir === '(untitled)') return '(untitled)';
  return dir.replace(/\//g, '\\');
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
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => new Set());
  const {
    files,
    selectedFile,
    addFile,
    createUntitledFile,
    removeFile,
    toggleFileActive,
    setFolderActive,
    setSelectedFile,
    setFileEncoding,
    setFileFormat,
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
    if (loading) return;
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
    if (loading) return;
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

  const handleNewFile = async () => {
    if (loading) return;
    setLoading(true);
    try {
      await createUntitledFile();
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

  const activeCount = files.filter((f) => f.active).length;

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
          <button
            onClick={() => void handleNewFile()}
            disabled={loading}
            data-action="new-file"
            className="flex items-center justify-center gap-1 px-2 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium transition"
            title="New file (Ctrl+N)"
          >
            <Plus size={14} />
            New
          </button>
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

      <div className="flex-1 overflow-y-auto px-2 py-3">
        {files.length === 0 ? (
          <div className="text-center py-10 text-gray-500">
            <p className="text-sm">No files added</p>
          </div>
        ) : (
          <div className="space-y-3">
            {groups.map(({ dir, indices }) => {
              const collapsed = collapsedFolders.has(dir);
              const folderActive = indices.filter((i) => files[i].active).length;
              const folderAll = folderActive === indices.length;
              return (
                <div key={dir} className="rounded-lg border border-gray-800 overflow-hidden">
                  <div className="flex items-start gap-1.5 px-2 py-1.5 bg-gray-800/60">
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
                        const badge = getBadge(file.format);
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
                            <div className="flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={file.active}
                                onChange={() => toggleFileActive(idx)}
                                className="w-3.5 h-3.5 accent-blue-500 cursor-pointer shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              />
                              <select
                                value={file.format}
                                onChange={(e) => void setFileFormat(idx, e.target.value as DataFormat)}
                                onClick={(e) => e.stopPropagation()}
                                className={`px-1 py-0.5 rounded text-[9px] font-bold text-white border-0 cursor-pointer shrink-0 max-w-[64px] ${badge.color}`}
                                title="File format"
                              >
                                {FORMAT_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value} className="bg-gray-900 text-white">
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={file.encoding}
                                onChange={(e) => void handleEncodingChange(idx, e.target.value as Encoding)}
                                onClick={(e) => e.stopPropagation()}
                                className="px-1 py-0.5 rounded text-[9px] font-semibold bg-slate-700 text-slate-100 border-0 cursor-pointer shrink-0 max-w-[88px]"
                                title="Encoding (click to change)"
                              >
                                {(['UTF-8', 'CP932', 'Shift_JIS', 'UTF-16'] as Encoding[]).map((enc) => (
                                  <option key={enc} value={enc} className="bg-gray-900 text-white">
                                    {enc}
                                    {file.encodingDetected === enc ? ' *' : ''}
                                  </option>
                                ))}
                              </select>
                              <button
                                className="flex-1 truncate text-left text-xs font-mono text-[var(--cm-text)]"
                                onClick={() => void setSelectedFile(idx)}
                                title={`${file.path}${file.active ? '' : ' (preview)'}`}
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
                            <div className="text-[10px] text-[var(--cm-muted)] ml-6 mt-0.5 flex items-center gap-2 flex-wrap">
                              <span>
                                {file.content.split('\n').length} lines | {formatBytes(file.content.length)}
                              </span>
                              {!file.active && selected && (
                                <span className="text-amber-400">preview</span>
                              )}
                            </div>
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
