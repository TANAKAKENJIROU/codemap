import React, { useEffect, useRef, useState } from 'react';
import FileManager from './components/FileManager';
import DiagramViewer from './components/DiagramViewer';
import CodePreviewPanel from './components/CodePreviewPanel';
import { useAnalysisStore } from './store/analysisStore';
import { summarizeCrossFileLinks } from './parser/crossFileLinker';
import { ResizeHandle, usePanelWidth } from './shared/hooks/useResizable';
import { useTheme } from './shared/hooks/useTheme';
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { QuickOpenPalette } from './features/quickOpen';
import { loadPercentFromBytes, nextDisplayedPercent } from './utils/smoothProgress';

const DETAILS_ZOOM_KEY = 'codemap-details-zoom';
const clampDetailsZoom = (value: number) => Math.min(2.5, Math.max(0.6, value));

const App: React.FC = () => {
  const { files, selectedFile, selectedData, selectedNode, crossFileDependencies, loadProgress, restoreSession, persistSession } = useAnalysisStore();
  const left = usePanelWidth('codemap-left-w', 280, 48);
  // Details starts hidden every launch; it opens on a node click, Ctrl+F, or the toggle.
  const right = usePanelWidth('codemap-right-w', 340, 48, true);
  const [openSearchSignal, setOpenSearchSignal] = useState(0);
  const [quickOpen, setQuickOpen] = useState(false);
  const [detailsZoom, setDetailsZoom] = useState(() => {
    const stored = Number(localStorage.getItem(DETAILS_ZOOM_KEY));
    return Number.isFinite(stored) && stored > 0 ? clampDetailsZoom(stored) : 1;
  });
  const [displayLoadPct, setDisplayLoadPct] = useState<number | null>(null);
  const displayLoadRef = useRef(0);
  const hideLoadTimer = useRef<number | null>(null);
  useTheme();

  const MIN_CENTER = 80;
  const HANDLE = 6;

  const resizeLeft = (delta: number) => {
    const maxLeft = window.innerWidth - (right.collapsed ? 32 : right.width) - HANDLE * 2 - MIN_CENTER - (left.collapsed ? 0 : 0);
    left.setWidth(Math.min(Math.max(left.min, left.width + delta), Math.max(left.min, maxLeft)));
  };
  const resizeRight = (delta: number) => {
    // Handle sits on the left edge of the right panel: drag right -> shrink
    const maxRight = window.innerWidth - (left.collapsed ? 32 : left.width) - HANDLE * 2 - MIN_CENTER;
    right.setWidth(Math.min(Math.max(right.min, right.width - delta), Math.max(right.min, maxRight)));
  };

  useEffect(() => {
    if (selectedNode) right.setCollapsed(false);
  }, [selectedNode]);

  useEffect(() => {
    if (selectedFile && !selectedFile.active && !right.collapsed) {
      right.setCollapsed(true);
    }
  }, [selectedFile?.active]);

  useEffect(() => {
    localStorage.setItem(DETAILS_ZOOM_KEY, String(detailsZoom));
  }, [detailsZoom]);

  useEffect(() => {
    void restoreSession();
  }, [restoreSession]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void persistSession();
    }, 400);
    return () => window.clearTimeout(timer);
  }, [files, selectedFile?.path, persistSession]);

  useEffect(() => {
    const persistNow = () => {
      void persistSession();
    };
    window.addEventListener('beforeunload', persistNow);
    return () => window.removeEventListener('beforeunload', persistNow);
  }, [persistSession]);

  useEffect(() => {
    const target =
      loadProgress && loadProgress.totalBytes > 0
        ? loadPercentFromBytes(loadProgress.completedBytes, loadProgress.totalBytes)
        : displayLoadRef.current > 0
          ? 100
          : null;
    if (target == null) {
      setDisplayLoadPct(null);
      displayLoadRef.current = 0;
      return;
    }
    if (loadProgress && loadProgress.completedBytes === 0 && loadProgress.done === 0) {
      displayLoadRef.current = 0;
      setDisplayLoadPct(0);
    }
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      const next = nextDisplayedPercent(displayLoadRef.current, target, dt);
      displayLoadRef.current = next;
      setDisplayLoadPct(next);
      if (next < 99.5) {
        frame = requestAnimationFrame(tick);
        return;
      }
      displayLoadRef.current = 100;
      setDisplayLoadPct(100);
      if (hideLoadTimer.current) window.clearTimeout(hideLoadTimer.current);
      hideLoadTimer.current = window.setTimeout(() => {
        displayLoadRef.current = 0;
        setDisplayLoadPct(null);
        useAnalysisStore.setState({ loadProgress: null });
      }, 240);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      if (hideLoadTimer.current) window.clearTimeout(hideLoadTimer.current);
    };
  }, [loadProgress]);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onMenuQuickOpen) return;
    api.onMenuQuickOpen(() => setQuickOpen(true));
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setQuickOpen(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        // Mind map has its own in-canvas find; do not steal the shortcut.
        if (useAnalysisStore.getState().selectedFile?.format === 'mindmap') return;
        // Anywhere, any time: open Details + Search and select the query for quick paste.
        e.preventDefault();
        e.stopPropagation();
        if (right.collapsed) right.setCollapsed(false);
        setOpenSearchSignal((n) => n + 1);
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || t?.isContentEditable) {
        return;
      }
      // Ctrl+Shift +/- zooms the Details panel; Ctrl +/- zooms the diagram (handled by DiagramViewer).
      if (e.shiftKey) {
        const zoomIn = e.key === '+' || e.key === '=' || e.code === 'NumpadAdd';
        const zoomOut = e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract';
        const zoomReset = e.key === '0' || e.code === 'Numpad0';
        if (zoomIn || zoomOut || zoomReset) {
          e.preventDefault();
          setDetailsZoom((z) => (zoomReset ? 1 : clampDetailsZoom(z * (zoomIn ? 1.1 : 1 / 1.1))));
          return;
        }
      }
      switch (e.key.toLowerCase()) {
        case 'n':
          e.preventDefault();
          (document.querySelector('[data-action="new-file"]') as HTMLElement)?.click();
          break;
        case 'o':
          e.preventDefault();
          (document.querySelector('[data-action="open-file"]') as HTMLElement)?.click();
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
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [left, right]);

  // When the last checked file is unchecked, wipe Details and tuck it into the toolbar.
  const hadActiveRef = useRef(false);
  useEffect(() => {
    const anyActive = files.some((f) => f.active);
    if (hadActiveRef.current && !anyActive) {
      right.setCollapsed(true);
      useAnalysisStore.getState().clearDetailsView();
    }
    hadActiveRef.current = anyActive;
  }, [files, right]);

  const active = files.filter((f) => f.active).length;
  const totalBytes = files.reduce((s, f) => s + f.content.length, 0);
  const linkSummary = summarizeCrossFileLinks(crossFileDependencies);
  const loadPct = displayLoadPct == null ? null : Math.min(100, Math.round(displayLoadPct));

  return (
    <div className="flex flex-col h-screen overflow-hidden relative" style={{ background: 'var(--cm-bg)', color: 'var(--cm-text)' }}>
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
            <ResizeHandle direction="horizontal" onDrag={resizeLeft} />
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
            <ResizeHandle direction="horizontal" onDrag={resizeRight} />
            <div className="shrink-0 overflow-hidden flex flex-col border-l border-gray-800" style={{ width: right.width }}>
              <div className="flex items-center justify-between px-2 py-1 border-b border-gray-800 bg-gray-900/80">
                <span className="text-[10px] text-gray-500">Details / Search</span>
                <div className="flex items-center gap-1">
                  {detailsZoom !== 1 && (
                    <span className="text-[10px] text-gray-500 tabular-nums" title="Ctrl+0 resets details zoom">
                      {Math.round(detailsZoom * 100)}%
                    </span>
                  )}
                  <button type="button" onClick={() => right.setCollapsed(true)} className="p-1 hover:bg-gray-800 rounded" title="Hide panel">
                    <PanelRightClose size={14} className="text-gray-400" />
                  </button>
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-hidden relative isolate" data-details-zoom={detailsZoom}>
                <div
                  className="h-full w-full"
                  style={
                    detailsZoom === 1
                      ? undefined
                      : {
                          width: `${100 / detailsZoom}%`,
                          height: `${100 / detailsZoom}%`,
                          transform: `scale(${detailsZoom})`,
                          transformOrigin: 'top left',
                        }
                  }
                >
                  <CodePreviewPanel openSearchSignal={openSearchSignal} />
                </div>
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
        {(linkSummary.resolved > 0 || linkSummary.missing > 0) && (
          <span>
            Links: <strong className="text-amber-400">{linkSummary.resolved}</strong>
            {linkSummary.missing > 0 && (
              <>
                {' | '}
                <strong className="text-rose-400">{linkSummary.missing} unresolved</strong>
              </>
            )}
          </span>
        )}
        {selectedFile && (
          <span className="truncate">
            {selectedFile.path.split(/[\\/]/).pop()} | {selectedData?.format?.toUpperCase()} | {selectedFile.encoding}
            {selectedFile.encoding === selectedFile.encodingDetected ? ' (Detected)' : ''}
          </span>
        )}
        <span className="ml-auto flex items-center gap-2 shrink-0">
          {loadPct != null && (
            <>
              <span
                className="text-blue-300 tabular-nums"
                title={`Loading ${loadPct}%`}
              >
                Loading {loadPct}%
              </span>
              <span className="w-28 h-1.5 rounded-full bg-gray-800 overflow-hidden border border-gray-700" aria-hidden>
                <span
                  className="block h-full bg-blue-500"
                  style={{ width: `${loadPct}%` }}
                />
              </span>
            </>
          )}
          <span>v3.2.68</span>
        </span>
      </footer>
      {quickOpen && <QuickOpenPalette onClose={() => setQuickOpen(false)} />}
    </div>
  );
};

export default App;
