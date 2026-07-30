import React, { useEffect } from 'react';
import FileManager from './components/FileManager';
import DiagramViewer from './components/DiagramViewer';
import CodePreviewPanel from './components/CodePreviewPanel';
import { useAnalysisStore } from './store/analysisStore';

const App: React.FC = () => {
  const { files, selectedFile, selectedData, crossFileDependencies } = useAnalysisStore();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+F handled by useSearchHotkey in CodePreviewPanel
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') return;
      if (!(e.ctrlKey || e.metaKey)) return;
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
        case 'q':
          e.preventDefault();
          window.close();
          break;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const active = files.filter((f) => f.active).length;
  const totalBytes = files.reduce((s, f) => s + f.content.length, 0);

  return (
    <div className="flex flex-col h-screen bg-gray-950 text-gray-100 overflow-hidden">
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div className="w-72 shrink-0 border-r border-gray-800 overflow-hidden">
          <FileManager />
        </div>
        <div className="flex-1 min-w-0 overflow-hidden flex flex-col">
          <DiagramViewer />
        </div>
        <div className="w-80 shrink-0 border-l border-gray-800 overflow-hidden">
          <CodePreviewPanel />
        </div>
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
            {selectedFile.path.split(/[\\/]/).pop()} ? {selectedData?.format?.toUpperCase()} ?{' '}
            {selectedFile.encoding}
            {selectedFile.encoding === selectedFile.encodingDetected ? ' (Detected)' : ''}
          </span>
        )}
        <span className="ml-auto">v3.2.2 ? Drag pan ? Wheel zoom ? Ctrl+F</span>
      </footer>
    </div>
  );
};

export default App;
