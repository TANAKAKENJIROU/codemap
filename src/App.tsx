import React, { useEffect, useState } from 'react';
import FileManager from './components/FileManager';
import DiagramViewer from './components/DiagramViewer';
import CodePreviewPanel from './components/CodePreviewPanel';
import { useAnalysisStore } from './store/analysisStore';
import { ResizeHandle, usePanelWidth } from './shared/hooks/useResizable';
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from 'lucide-react';

const App: React.FC = () => {
  const { files, selectedFile, selectedData, crossFileDependencies } = useAnalysisStore();
  const left = usePanelWidth('codemap-left-w', 280, 180, 520);
  const right = usePanelWidth('codemap-right-w', 340, 220, 640);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || t?.isContentEditable) {
        return; // allow Ctrl+A etc. inside search / editors
      }
      switch (e.key.toLowerCase()) {
        case 'o':
          e.preventDefault();
          (document.querySelector('[data-action="open-file"]') as HTMLElement)?.click();
          break;
        case 'a':
          e.preventDefault();
          (document.querySelector('[data-action="analyze"]') as HTMLElement)?.click();
          break;
        case 'e':
          e.preventDefault();
          (document.querySelector('[data-action="export"]') as HTMLElement)?.click();
          break;
        case 'b':
          e.preventDefault();
          left.setCollapsed(!left.collapsed);
          break;
        case 'q':
          e.preventDefault();
          window.close();
          break;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [left]);

  const active = files.filter((f) => f.active).length;
  const totalBytes = files.reduce((s, f) => s + f.content.length, 0);

  return (
    <div className="flex flex-col h-screen bg-gray-950 text-gray-100 overflow-hidden">
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left panel */}
        {left.collapsed ? (
          <button
            type="button"
            onClick={() => left.setCollapsed(false)}
            className="w-8 shrink-0 border-r border-gray-800 bg-gray-900 hover:bg-gray-800 flex items-start justify-center pt-3"
            title="Show files (Ctrl+B)"
          >
            <PanelLeftOpen size={16} className="text-gray-400" />
          </button>
        ) : (
          <>
            <div className="shrink-0 overflow-hidden flex flex-col border-r border-gray-800" style={{ width: left.width }}>
              <div className="flex items-center justify-between px-2 py-1 border-b border-gray-800 bg-gray-900/80">
                <span className="text-[10px] text-gray-500">Files</span>
                <button type="button" onClick={() => left.setCollapsed(true)} className="p-1 hover:bg-gray-800 rounded" title="Hide panel">
                  <PanelLeftClose size={14} className="text-gray-400" />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-hidden">
                <FileManager />
              </div>
            </div>
            <ResizeHandle direction="horizontal" onDrag={(d) => left.setWidth(left.width + d)} />
          </>
        )}

        {/* Center diagram */}
        <div className="flex-1 min-w-0 overflow-hidden flex flex-col">
          <DiagramViewer />
        </div>

        {/* Right panel */}
        {right.collapsed ? (
          <button
            type="button"
            onClick={() => right.setCollapsed(false)}
            className="w-8 shrink-0 border-l border-gray-800 bg-gray-900 hover:bg-gray-800 flex items-start justify-center pt-3"
            title="Show details"
          >
            <PanelRightOpen size={16} className="text-gray-400" />
          </button>
        ) : (
          <>
            <ResizeHandle direction="horizontal" onDrag={(d) => right.setWidth(right.width - d)} />
            <div className="shrink-0 overflow-hidden flex flex-col border-l border-gray-800" style={{ width: right.width }}>
              <div className="flex items-center justify-between px-2 py-1 border-b border-gray-800 bg-gray-900/80">
                <span className="text-[10px] text-gray-500">Details / Search</span>
                <button type="button" onClick={() => right.setCollapsed(true)} className="p-1 hover:bg-gray-800 rounded" title="Hide panel">
                  <PanelRightClose size={14} className="text-gray-400" />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-hidden">
                <CodePreviewPanel />
              </div>
            </div>
          </>
        )}
      </div>

      <footer className="shrink-0 h-7 px-3 border-t border-gray-800 bg-gray-900 flex items-center gap-4 text-[10px] text-gray-500">
        <span>
          Files: <strong className="text-gray-300">{active}/{files.length}</strong>
        </span>
        <span>
          Size: <strong className="text-gray-300">{(totalBytes / 1024).toFixed(1)} KB</strong>
        </span>
        {crossFileDependencies.length > 0 && (
          <span>
            Links: <strong className="text-amber-400">{crossFileDependencies.length}</strong>
          </span>
        )}
        {selectedFile && (
          <span className="truncate">
            {selectedFile.path.split(/[\\/]/).pop()} | {selectedData?.format?.toUpperCase()} | {selectedFile.encoding}
            {selectedFile.encoding === selectedFile.encodingDetected ? ' (Detected)' : ''}
          </span>
        )}
        <span className="ml-auto">v3.2.6 | Drag edges to resize | Ctrl+B hide left</span>
      </footer>
    </div>
  );
};

export default App;
