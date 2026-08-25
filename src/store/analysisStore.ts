import { create } from 'zustand';
import { FileAnalysis } from '../types';
import { parseCode } from '../parser';
import { codeToDiagramData, detectFormat, parseData, DataFormat, ParsedData, isCodeDataFormat } from '../parser/formatParser';
import { DiagramNode } from '../utils/diagramGenerator';
import { Encoding } from '../utils/encodingDetector';
import { CodeBlock, extractCodeStructure, getCommentAboveStartLine } from '../utils/codeExtractor';
import { prettyPrintContent } from '../utils/prettyPrint';
import {
  FileDependency,
  analyzeCrossFileDependencies,
  annotateExternalCalls,
} from '../parser/crossFileLinker';
import { buildWorkspaceSnapshot, parseWorkspaceSnapshot, WORKSPACE_SESSION_KEY } from '../utils/workspaceSession';
import { useSearchStore } from './searchStore';
import { createEmptyMindMap, serializeMindMap } from '../features/mindmap/mindmapModel';

type WorkerAnalysisResult = {
  format: DataFormat;
  content: string;
  analysis?: FileAnalysis;
  codeStructure?: CodeBlock[];
  parsed: unknown;
};

let analysisWorker: Worker | null = null;
let nextAnalysisJob = 1;
const MAX_CONCURRENT_ANALYSIS = 2;
let runningAnalysisJobs = 0;
const queuedAnalysisJobs: Array<{
  id: number;
  payload: { path: string; content: string; encoding: Encoding; format?: DataFormat };
  resolve: (result: WorkerAnalysisResult) => void;
  reject: (error: Error) => void;
}> = [];
const analysisJobs = new Map<
  number,
  { resolve: (result: WorkerAnalysisResult) => void; reject: (error: Error) => void }
>();

function dispatchAnalysisJobs() {
  if (!analysisWorker) return;
  while (runningAnalysisJobs < MAX_CONCURRENT_ANALYSIS && queuedAnalysisJobs.length) {
    const job = queuedAnalysisJobs.shift()!;
    runningAnalysisJobs += 1;
    analysisJobs.set(job.id, job);
    analysisWorker.postMessage({ id: job.id, ...job.payload });
  }
}

function getAnalysisWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (analysisWorker) return analysisWorker;
  try {
    analysisWorker = new Worker(new URL('../workers/analysisWorker.ts', import.meta.url));
    analysisWorker.onmessage = ({ data }) => {
      const job = analysisJobs.get(data.id);
      if (!job) return;
      analysisJobs.delete(data.id);
      runningAnalysisJobs = Math.max(0, runningAnalysisJobs - 1);
      if (data.ok) job.resolve(data.result as WorkerAnalysisResult);
      else job.reject(new Error(data.error || 'Analysis worker failed'));
      dispatchAnalysisJobs();
    };
    analysisWorker.onerror = () => {
      for (const job of analysisJobs.values()) job.reject(new Error('Analysis worker failed'));
      for (const job of queuedAnalysisJobs.splice(0)) job.reject(new Error('Analysis worker failed'));
      analysisJobs.clear();
      runningAnalysisJobs = 0;
      analysisWorker?.terminate();
      analysisWorker = null;
    };
    return analysisWorker;
  } catch {
    return null;
  }
}

const WORKER_JOB_TIMEOUT_MS = 8000;
const HYDRATE_BATCH = 4;
const ANNOTATE_ALL_THRESHOLD = 250;
const REBUILD_LINKS_DEBOUNCE_MS = 150;

function hydrateBatchSize(count: number): number {
  if (count <= 20) return HYDRATE_BATCH;
  if (count <= 200) return 12;
  if (count <= 2000) return 24;
  return 32;
}

let rebuildLinksTimer: ReturnType<typeof setTimeout> | null = null;
let restoringSession = false;

function analyzeInWorker(
  path: string,
  content: string,
  encoding: Encoding,
  format?: DataFormat,
): Promise<WorkerAnalysisResult> | null {
  const worker = getAnalysisWorker();
  if (!worker) return null;
  const id = nextAnalysisJob++;
  return new Promise<WorkerAnalysisResult>((resolve, reject) => {
    const timer = setTimeout(() => {
      const running = analysisJobs.get(id);
      if (running) {
        analysisJobs.delete(id);
        runningAnalysisJobs = Math.max(0, runningAnalysisJobs - 1);
        running.reject(new Error('Analysis worker timeout'));
        dispatchAnalysisJobs();
        return;
      }
      const queuedIndex = queuedAnalysisJobs.findIndex((job) => job.id === id);
      if (queuedIndex >= 0) {
        const [queued] = queuedAnalysisJobs.splice(queuedIndex, 1);
        queued.reject(new Error('Analysis worker timeout'));
      }
    }, WORKER_JOB_TIMEOUT_MS);

    queuedAnalysisJobs.push({
      id,
      payload: { path, content, encoding, format },
      resolve: (result) => {
        clearTimeout(timer);
        resolve(result);
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
    });
    dispatchAnalysisJobs();
  });
}

export interface CodeFile {
  path: string;
  content: string;
  active: boolean;
  /** Metadata-first folder imports begin unloaded; content is fetched on selection/scope activation. */
  loaded?: boolean;
  /**
   * Format was guessed from the path alone during a metadata scan. Extensions outside the
   * known map (.txt, .asp, ...) guess "custom", which would suppress code-structure
   * extraction, so the format must be re-detected against real content on first load.
   */
  formatProvisional?: boolean;
  size?: number;
  modified?: number;
  lineCount?: number;
  encoding: Encoding;
  encodingDetected: Encoding;
  format: DataFormat;
  analysis?: FileAnalysis;
  codeStructure?: CodeBlock[];
}

export type SelectedNode = CodeBlock | DiagramNode;

function stripSelectedNodeId(filePath: string, nodeId: string): string {
  if (!nodeId) return '';
  if (filePath && nodeId.startsWith(`${filePath}::`)) return nodeId.slice(filePath.length + 2);
  if (!nodeId.includes('::')) return nodeId;
  const parts = nodeId.split('::');
  return parts.slice(1).join('::') || nodeId;
}

function visitCodeBlocks(blocks: CodeBlock[], pred: (block: CodeBlock) => boolean): CodeBlock | null {
  for (const block of blocks) {
    if (pred(block)) return block;
    const childHit = block.children?.length ? visitCodeBlocks(block.children, pred) : null;
    if (childHit) return childHit;
  }
  return null;
}

function findSelectedCodeBlock(blocks: CodeBlock[], nodeId: string, rawId: string): CodeBlock | null {
  return (
    visitCodeBlocks(blocks, (block) => block.id === nodeId) ||
    (rawId ? visitCodeBlocks(blocks, (block) => block.id === rawId) : null) ||
    visitCodeBlocks(blocks, (block) => !!block.id && nodeId.endsWith(`::${block.id}`))
  );
}

function normalizeSelectedNode(
  node: SelectedNode,
  files: CodeFile[],
  selectedFile: CodeFile | null,
): { node: SelectedNode; file?: CodeFile } {
  const extra = node as CodeBlock & { filePath?: string };
  const rawPath = extra.filePath || extra.file || '';
  const path = rawPath.includes('::') ? rawPath.split('::')[0] : rawPath;
  const file = path ? files.find((f) => f.path === path) : undefined;
  const looksLikeCodeBlock =
    typeof (node as CodeBlock).startLine === 'number' &&
    typeof (node as CodeBlock).endLine === 'number' &&
    typeof (node as CodeBlock).id === 'string';

  if (!file || !looksLikeCodeBlock || !file.codeStructure?.length) {
    return { node, file: file || selectedFile || undefined };
  }

  const incomingId = String((node as CodeBlock).id || '');
  const rawId = stripSelectedNodeId(file.path, incomingId);
  const canonical = findSelectedCodeBlock(file.codeStructure, incomingId, rawId);
  if (!canonical) return { node, file };

  const normalized: CodeBlock = {
    ...canonical,
    id: `${file.path}::${canonical.id}`,
    file: file.path,
  };
  return { node: normalized, file };
}

export interface SelectedData extends ParsedData {}

export interface FileMetadata {
  path: string;
  size: number;
  modified: number;
}

interface AnalysisState {
  files: CodeFile[];
  selectedFile: CodeFile | null;
  selectedNode: SelectedNode | null;
  selectedData: SelectedData | null;
  codeStructure: CodeBlock[];
  crossFileDependencies: FileDependency[];
  /** Sidebar expands these ancestors then clears the path. */
  pendingRevealPath: string | null;
  /** Actual completed source bytes/files for the status bar (null when idle). */
  loadProgress: { done: number; total: number; completedBytes: number; totalBytes: number } | null;
  /** Folders the user opened; restored on the next launch like a VS Code workspace. */
  workspaceFolders: string[];

  addFile: (path: string, content: string, encoding?: Encoding) => Promise<void>;
  addFileMetadataBatch: (files: FileMetadata[]) => Promise<void>;
  rememberWorkspaceFolder: (dirPath: string) => void;
  persistSession: () => Promise<void>;
  restoreSession: () => Promise<void>;
  createUntitledFile: () => Promise<void>;
  createUntitledMindMap: () => Promise<void>;
  replaceFileContent: (path: string, content: string, redetectFormat?: boolean) => Promise<void>;
  removeFile: (index: number) => void;
  toggleFileActive: (index: number) => void;
  setAllActive: (active: boolean) => void;
  setFolderActive: (folderPath: string, active: boolean) => void;
  hydrateFiles: (indices: number[], activate?: boolean) => Promise<void>;
  setSelectedFile: (index: number) => Promise<void>;
  openFile: (path: string) => Promise<void>;
  clearPendingReveal: () => void;
  setSelectedNode: (node: SelectedNode | null) => void;
  setSelectedData: (data: SelectedData | null) => void;
  reparseSelected: (format?: DataFormat) => Promise<void>;
  setFileFormat: (index: number, format: DataFormat) => Promise<void>;
  setFileEncoding: (index: number, encoding: Encoding, content: string) => Promise<void>;
  updateNodeBody: (filePath: string, nodeId: string, newBody: string) => Promise<boolean>;
  analyzeActive: () => Promise<void>;
  rebuildCrossFileLinks: () => void;
  clearDetailsView: () => void;
  clearAll: () => void;
}

function isCodeFormat(fmt: DataFormat, _path: string): boolean {
  return isCodeDataFormat(fmt);
}

async function buildSelectedData(
  path: string,
  content: string,
  encoding: Encoding,
  format?: DataFormat,
): Promise<{
  data: SelectedData;
  analysis?: FileAnalysis;
  format: DataFormat;
  codeStructure?: CodeBlock[];
  content: string;
}> {
  const workerJob = analyzeInWorker(path, content, encoding, format);
  if (workerJob) {
    try {
      const result = await workerJob;
      return {
        format: result.format,
        analysis: result.analysis,
        codeStructure: result.codeStructure,
        content: result.content,
        data: { format: result.format, data: result.parsed, raw: result.content, encoding },
      };
    } catch {
      // Fall through to the synchronous implementation when the browser worker is unavailable.
    }
  }
  let fmt = format || detectFormat(content, path);
  let nextContent = content;
  const pretty = prettyPrintContent(nextContent, fmt);
  if (pretty) nextContent = pretty;

  const analysis = isCodeFormat(fmt, path) ? parseCode(nextContent, path) : undefined;
  const parsed = analysis
    ? codeToDiagramData(nextContent, path, analysis)
    : await parseData(nextContent, fmt, path);
  const codeStructure = isCodeFormat(fmt, path) ? extractCodeStructure(nextContent, path, fmt) : undefined;
  return {
    format: fmt,
    analysis,
    codeStructure,
    content: nextContent,
    data: { format: fmt, data: parsed, raw: nextContent, encoding },
  };
}

function rebuildDeps(files: CodeFile[]): FileDependency[] {
  // Metadata-only files still participate as resolver paths, but are not parsed until loaded.
  const active = files.filter((f) => f.active && f.loaded);
  if (!active.length) return [];
  const inactive = files.filter((f) => !f.active || !f.loaded);
  return analyzeCrossFileDependencies(
    active.map((f) => ({ path: f.path, content: f.content })),
    { inactiveFiles: inactive.map((f) => ({ path: f.path, content: f.content })) },
  );
}

/** After save/reparse, keep the same node: exact id, then unique translated range, then unique name. */
export function resolveNodeAfterReparse(
  blocks: CodeBlock[],
  rawId: string,
  opts: { startLine?: number; endLine?: number; name?: string } = {},
): CodeBlock | null {
  const all: CodeBlock[] = [];
  const walk = (list: CodeBlock[]) => {
    for (const b of list) {
      all.push(b);
      if (b.children?.length) walk(b.children);
    }
  };
  walk(blocks);

  const idHit = all.find((b) => b.id === rawId);
  if (idHit) return idHit;

  if (opts.startLine && opts.endLine) {
    const rangeHits = all.filter((b) => b.startLine === opts.startLine && b.endLine === opts.endLine);
    if (rangeHits.length === 1) return rangeHits[0];
  }
  if (opts.startLine) {
    const startHits = all.filter((b) => b.startLine === opts.startLine);
    if (startHits.length === 1) return startHits[0];
  }
  if (opts.name) {
    const nameHits = all.filter((b) => b.name === opts.name);
    if (nameHits.length === 1) return nameHits[0];
  }
  return null;
}

export const useAnalysisStore = create<AnalysisState>((set, get) => ({
  files: [],
  selectedFile: null,
  selectedNode: null,
  selectedData: null,
  codeStructure: [],
  crossFileDependencies: [],
  pendingRevealPath: null,
  loadProgress: null,
  workspaceFolders: [],

  addFile: async (path, content, encoding = 'UTF-8') => {
    const state = get();
    if (state.files.some((f) => f.path === path)) {
      const idx = state.files.findIndex((f) => f.path === path);
      await get().setSelectedFile(idx);
      return;
    }
    const { data, analysis, format, codeStructure, content: nextContent } = await buildSelectedData(
      path,
      content,
      encoding,
    );
    const newFile: CodeFile = {
      path,
      content: nextContent,
      active: true,
      loaded: true,
      size: nextContent.length,
      lineCount: Math.max(1, nextContent.split(/\r?\n/).length),
      encoding,
      encodingDetected: encoding,
      format,
      analysis,
      codeStructure,
    };
    // Persist pretty-printed content when it changed (skip untitled buffers)
    if (nextContent !== content && !path.startsWith('untitled://') && window.electronAPI?.writeFile) {
      try {
        await window.electronAPI.writeFile(path, nextContent, encoding);
      } catch {
        /* ignore disk write on add */
      }
    }
    const files = [...state.files, newFile];
    const deps = rebuildDeps(files);
    const annotated = codeStructure
      ? annotateExternalCalls(codeStructure, deps, path)
      : undefined;
    set({
      files: files.map((f) =>
        f.path === path ? { ...f, codeStructure: annotated || f.codeStructure } : f,
      ),
      selectedFile: { ...newFile, codeStructure: annotated },
      selectedData: data,
      selectedNode: null,
      codeStructure: annotated || [],
      crossFileDependencies: deps,
    });
  },

  addFileMetadataBatch: async (metadata) => {
    if (!metadata.length) return;
    const state = get();
    const known = new Set(state.files.map((f) => f.path));
    const incoming = metadata
      .filter((f) => !known.has(f.path))
      .map<CodeFile>((f) => ({
        path: f.path,
        content: '',
        active: false,
        loaded: false,
        size: f.size,
        modified: f.modified,
        lineCount: 0,
        encoding: 'UTF-8',
        encodingDetected: 'UTF-8',
        format: detectFormat('', f.path),
        formatProvisional: true,
      }));
    if (!incoming.length) return;

    // Import stays metadata-only: nothing is opened or checked until the user picks a file.
    set({ files: [...state.files, ...incoming] });
  },

  rememberWorkspaceFolder: (dirPath) => {
    const folder = dirPath.replace(/\\/g, '/').replace(/\/$/, '');
    if (!folder) return;
    set((state) => ({
      workspaceFolders: state.workspaceFolders.includes(folder)
        ? state.workspaceFolders
        : [...state.workspaceFolders, folder],
    }));
  },

  persistSession: async () => {
    if (restoringSession) return;
    const snapshot = buildWorkspaceSnapshot({
      folders: get().workspaceFolders,
      files: get().files,
      selectedPath: get().selectedFile?.path || null,
    });
    const raw = JSON.stringify(snapshot);
    const api = window.electronAPI;
    if (api?.saveWorkspaceSession) {
      await api.saveWorkspaceSession(raw);
      return;
    }
    try {
      localStorage.setItem(WORKSPACE_SESSION_KEY, raw);
    } catch {
      /* quota */
    }
  },

  restoreSession: async () => {
    if (get().files.length) return;
    const api = window.electronAPI;
    let raw: string | null = null;
    if (api?.loadWorkspaceSession) {
      const loaded = await api.loadWorkspaceSession();
      raw = loaded?.success ? loaded.content || null : null;
    } else {
      raw = localStorage.getItem(WORKSPACE_SESSION_KEY);
    }
    const snapshot = parseWorkspaceSnapshot(raw);
    if (!snapshot) return;
    restoringSession = true;
    try {
      set({ workspaceFolders: snapshot.folders });
      for (const folder of snapshot.folders) {
        const exists = api?.pathExists ? await api.pathExists(folder) : { success: true, exists: true };
        if (!exists?.exists) continue;
        const scan = await api?.scanFolderMetadata?.(folder);
        if (scan?.success && scan.files?.length) await get().addFileMetadataBatch(scan.files);
      }
      const extra: FileMetadata[] = [];
      for (const file of snapshot.extraFiles) {
        const exists = api?.pathExists ? await api.pathExists(file.path) : { success: true, exists: true };
        if (exists?.exists) extra.push(file);
      }
      if (extra.length) await get().addFileMetadataBatch(extra);
      for (const untitled of snapshot.untitled) {
        await get().addFile(untitled.path, untitled.content, (untitled.encoding as Encoding) || 'UTF-8');
      }
      const active = new Set(snapshot.activePaths);
      if (active.size) {
        set((state) => ({
          files: state.files.map((file) => (active.has(file.path) ? { ...file, active: true } : file)),
        }));
        const indices = get()
          .files.map((file, index) => (active.has(file.path) && !file.loaded ? index : -1))
          .filter((index) => index >= 0);
        if (indices.length) await get().hydrateFiles(indices, true);
      }
      if (snapshot.selectedPath) {
        const index = get().files.findIndex((file) => file.path === snapshot.selectedPath);
        if (index >= 0) {
          set({ pendingRevealPath: snapshot.selectedPath });
          await get().setSelectedFile(index);
        }
      }
    } finally {
      restoringSession = false;
    }
  },

  createUntitledFile: async () => {
    const state = get();
    const n =
      state.files.filter((f) => f.path.startsWith('untitled://')).length + 1;
    const path = `untitled://${n}`;
    await get().addFile(path, '', 'UTF-8');
  },

  createUntitledMindMap: async () => {
    const state = get();
    const n =
      state.files.filter((f) => f.path.startsWith('untitled://') && f.path.includes('.mup')).length + 1;
    const path = `untitled://mindmap-${n}.mup`;
    const doc = createEmptyMindMap('Central Idea');
    const content = serializeMindMap(doc);
    const encoding: Encoding = 'UTF-8';
    const newFile: CodeFile = {
      path,
      content,
      active: true,
      loaded: true,
      size: content.length,
      lineCount: Math.max(1, content.split(/\r?\n/).length),
      encoding,
      encodingDetected: encoding,
      format: 'mindmap',
      formatProvisional: false,
    };
    const files = [...state.files, newFile];
    set({
      files,
      selectedFile: newFile,
      selectedData: { format: 'mindmap', data: doc, raw: content, encoding },
      selectedNode: null,
      codeStructure: [],
      pendingRevealPath: path,
    });
  },

  replaceFileContent: async (path, content, redetectFormat = true) => {
    const state = get();
    const index = state.files.findIndex((f) => f.path === path);
    if (index < 0) return;
    const file = state.files[index];
    const formatHint = redetectFormat ? undefined : file.format;
    const { data, analysis, format, codeStructure, content: nextContent } = await buildSelectedData(
      path,
      content,
      file.encoding,
      formatHint,
    );
    // If content sniff found a better format for untitled, rename path with extension
    let nextPath = path;
    if (path.startsWith('untitled://') && redetectFormat && format !== 'custom') {
      const extMap: Partial<Record<DataFormat, string>> = {
        json: 'json',
        yaml: 'yaml',
        xml: 'xml',
        html: 'html',
        css: 'css',
        csv: 'csv',
        js: 'js',
        ts: 'ts',
        py: 'py',
        java: 'java',
        cs: 'cs',
        aspx: 'aspx',
        mermaid: 'mmd',
        mindmap: 'mup',
        code: 'txt',
      };
      const ext = extMap[format];
      if (ext) {
        const id = path.replace(/^untitled:\/\//, '');
        nextPath = `untitled://${id}.${ext}`;
      }
    }
    const updated: CodeFile = {
      ...file,
      path: nextPath,
      content: nextContent,
      format,
      analysis,
      codeStructure,
    };
    const files = state.files.map((f, i) => (i === index ? updated : f));
    const deps = rebuildDeps(files);
    const annotated = codeStructure
      ? annotateExternalCalls(codeStructure, deps, nextPath)
      : undefined;
    const withAnnot = annotated ? { ...updated, codeStructure: annotated } : updated;
    set({
      files: files.map((f, i) => (i === index ? withAnnot : f)),
      selectedFile: state.selectedFile?.path === path || state.selectedFile?.path === nextPath ? withAnnot : state.selectedFile,
      selectedData: data,
      // Keep a new untitled buffer in editor mode while its content is being detected.
      // Selecting the generated file root after the first keystroke unmounts the editor.
      selectedNode: path.startsWith('untitled://') ? null : annotated?.[0] || null,
      codeStructure: annotated || [],
      crossFileDependencies: deps,
    });
  },

  removeFile: (index) => {
    const state = get();
    const files = state.files.filter((_, i) => i !== index);
    const next = files[0] ?? null;
    set({
      files,
      selectedFile: next,
      selectedNode: null,
      selectedData: null,
      codeStructure: next?.codeStructure || [],
      crossFileDependencies: rebuildDeps(files),
    });
    if (next) {
      const idx = files.findIndex((f) => f.path === next.path);
      void get().setSelectedFile(idx);
    }
  },

  toggleFileActive: (index) => {
    const current = get().files[index];
    if (!current) return;
    const nextActive = !current.active;
    set((state) => {
      const files = state.files.map((f, i) => (i === index ? { ...f, active: nextActive } : f));
      const selectedFile =
        state.selectedFile && state.selectedFile.path === current.path
          ? { ...state.selectedFile, active: nextActive }
          : state.selectedFile;
      const anyActive = files.some((f) => f.active);
      if (!anyActive) {
        return {
          files,
          selectedFile: null,
          selectedNode: null,
          selectedData: null,
          codeStructure: [],
        };
      }
      if (!nextActive && selectedFile?.path === current.path) {
        return { files, selectedFile, selectedNode: null };
      }
      return { files, selectedFile };
    });
    if (!nextActive) {
      get().rebuildCrossFileLinks();
      return;
    }
    // Check = one full load pass (content + structure + selection). Avoid chaining
    // hydrate -> setSelectedFile which could hang on a stuck worker and double-parse.
    void (async () => {
      try {
        await get().hydrateFiles([index], true);
        const file = get().files[index];
        if (!file?.loaded) return;
        await get().setSelectedFile(index);
      } catch (error) {
        console.error('Failed to load checked file:', current.path, error);
      }
    })();
  },

  setAllActive: (active) => {
    set((state) => {
      const files = state.files.map((f) => ({ ...f, active }));
      if (!active) {
        return {
          files,
          selectedFile: null,
          selectedNode: null,
          selectedData: null,
          codeStructure: [],
        };
      }
      const selectedFile = state.selectedFile ? { ...state.selectedFile, active: true } : state.selectedFile;
      return { files, selectedFile };
    });
    if (active) void get().hydrateFiles(get().files.map((_, index) => index), true);
    else get().rebuildCrossFileLinks();
  },

  setFolderActive: (folderPath, active) => {
    const norm = folderPath.replace(/\\/g, '/').replace(/\/+$/, '');
    const matchesFolder = (filePath: string) => {
      const p = filePath.replace(/\\/g, '/');
      if (norm === '(untitled)') return p.startsWith('untitled://');
      if (!norm || norm === '(files)') return true;
      return p === norm || p.startsWith(`${norm}/`);
    };
    const indices: number[] = [];
    set((state) => {
      const next = state.files.slice();
      let changed = false;
      for (let i = 0; i < next.length; i++) {
        const file = next[i];
        if (!matchesFolder(file.path)) continue;
        indices.push(i);
        if (file.active === active) continue;
        next[i] = { ...file, active };
        changed = true;
      }
      if (!changed && active) {
        // Still hydrate if folder already marked active but unloaded.
      } else if (!changed && !active) {
        return {};
      }
      const anyActive = next.some((f) => f.active);
      if (!anyActive) {
        return {
          files: next,
          selectedFile: null,
          selectedNode: null,
          selectedData: null,
          codeStructure: [],
        };
      }
      const selectedFile = state.selectedFile
        ? (() => {
            const match = next.find((f) => f.path === state.selectedFile!.path);
            return match ? { ...state.selectedFile, active: match.active } : state.selectedFile;
          })()
        : null;
      return {
        files: next,
        selectedFile,
        selectedNode: selectedFile && !selectedFile.active ? null : state.selectedNode,
      };
    });
    if (active) void get().hydrateFiles(indices, true);
    else get().rebuildCrossFileLinks();
  },

  hydrateFiles: async (indices, activate = false) => {
    const api = window.electronAPI;
    if (!api?.readFile) {
      get().rebuildCrossFileLinks();
      return;
    }
    if (activate) {
      const requested = new Set(indices);
      set((state) => ({
        files: state.files.map((file, index) => (requested.has(index) ? { ...file, active: true } : file)),
      }));
    }
    const targetIndices = [...new Set(indices)].filter((index) => {
      const file = get().files[index];
      return !!file && !file.loaded && !file.path.startsWith('untitled://');
    });
    if (!targetIndices.length) {
      get().rebuildCrossFileLinks();
      return;
    }

    const total = targetIndices.length;
    const totalBytes = targetIndices.reduce((sum, index) => Math.max(1, get().files[index]?.size || 0) + sum, 0);
    let done = 0;
    const fileProgress = new Map<number, number>();
    let progressRaf = 0;
    const reportProgress = () => {
      if (progressRaf) return;
      progressRaf = requestAnimationFrame(() => {
        progressRaf = 0;
        const completedBytes = targetIndices.reduce(
          (sum, index) => sum + Math.max(1, get().files[index]?.size || 0) * (fileProgress.get(index) || 0),
          0,
        );
        set({ loadProgress: { done, total, completedBytes, totalBytes } });
      });
    };
    const updateFileProgress = (index: number, progress: number) => {
      fileProgress.set(index, Math.max(fileProgress.get(index) || 0, Math.min(1, progress)));
      reportProgress();
    };
    reportProgress();
    const batchSize = hydrateBatchSize(targetIndices.length);
    try {
      for (let start = 0; start < targetIndices.length; start += batchSize) {
        const batch = targetIndices.slice(start, start + batchSize);
        const prepared = await Promise.all(
          batch.map(async (index) => {
            let file: CodeFile | undefined;
            try {
              file = get().files[index];
              if (!file) return null;
              updateFileProgress(index, 0.02);
              const result = api.readFileWithProgress
                ? await api.readFileWithProgress(file.path, (readBytes, readTotal) => {
                    updateFileProgress(index, (readBytes / Math.max(1, readTotal)) * 0.85);
                  })
                : await api.readFile(file.path);
              if (!result.success || result.content == null) {
                console.error('Failed to read checked file:', file.path, result.error);
                return null;
              }
              updateFileProgress(index, 0.85);
              const encoding = (result.encoding as Encoding) || file.encoding;
              // A provisional (path-only) format must not suppress content-based detection.
              const formatHint = file.formatProvisional ? undefined : file.format;
              const parsed = await buildSelectedData(file.path, result.content, encoding, formatHint);
              updateFileProgress(index, 1);
              return { index, file, encoding, parsed };
            } catch (error) {
              console.error('Failed to hydrate checked file at index', index, error);
              return null;
            } finally {
              if (file) {
                done += 1;
                updateFileProgress(index, 1);
              }
            }
          }),
        );
        const byIndex = new Map(prepared.filter(Boolean).map((item) => [item!.index, item!]));
        if (byIndex.size) {
          set((state) => {
            const next = state.files.slice();
            for (const [index, item] of byIndex) {
              next[index] = {
                ...next[index],
                content: item.parsed.content,
                loaded: true,
                active: activate ? true : next[index].active,
                encoding: item.encoding,
                encodingDetected: item.encoding,
                size: next[index].size ?? item.parsed.content.length,
                lineCount: Math.max(1, item.parsed.content.split(/\r?\n/).length),
                analysis: item.parsed.analysis,
                format: item.parsed.format,
                formatProvisional: false,
                codeStructure: item.parsed.codeStructure,
              };
            }
            const completedBytes = targetIndices.reduce(
              (sum, index) => sum + Math.max(1, get().files[index]?.size || 0) * (fileProgress.get(index) || 0),
              0,
            );
            return {
              loadProgress: { done, total, completedBytes, totalBytes },
              files: next,
            };
          });
        }
      }
    } finally {
      if (progressRaf) cancelAnimationFrame(progressRaf);
      set({
        loadProgress: { done: total, total, completedBytes: totalBytes, totalBytes },
      });
    }
    get().rebuildCrossFileLinks();
  },

  setSelectedFile: async (index) => {
    let file = get().files[index];
    if (!file) {
      set({ selectedFile: null, selectedNode: null, selectedData: null, codeStructure: [] });
      return;
    }
    if (!file.loaded && !file.path.startsWith('untitled://')) {
      const totalBytes = Math.max(1, file.size || 0);
      set({ loadProgress: { done: 0, total: 1, completedBytes: 0, totalBytes } });
      let loadedOk = false;
      try {
        const result = window.electronAPI?.readFileWithProgress
          ? await window.electronAPI.readFileWithProgress(file.path, (readBytes, readTotal) => {
              set({
                loadProgress: {
                  done: 0,
                  total: 1,
                  completedBytes: Math.min(totalBytes * 0.85, (readBytes / Math.max(1, readTotal)) * totalBytes * 0.85),
                  totalBytes,
                },
              });
            })
          : await window.electronAPI?.readFile(file.path);
        if (!result?.success || result.content == null) return;
        loadedOk = true;
        file = {
          ...file,
          content: result.content,
          loaded: true,
          size: file.size ?? result.content.length,
          lineCount: Math.max(1, result.content.split(/\r?\n/).length),
          encoding: (result.encoding as Encoding) || file.encoding,
          encodingDetected: (result.encoding as Encoding) || file.encodingDetected,
        };
        set((state) => ({
          loadProgress: { done: 1, total: 1, completedBytes: totalBytes, totalBytes },
          files: state.files.map((f, i) => (i === index ? file! : f)),
        }));
      } finally {
        set({
          loadProgress: loadedOk
            ? { done: 1, total: 1, completedBytes: totalBytes, totalBytes }
            : null,
        });
      }
    }

    // Fast path after checkbox hydrate: reuse parsed structure instead of parsing twice.
    if (file.loaded && !file.formatProvisional && file.codeStructure?.length) {
      const filesWithSelected = get().files.map((f, i) =>
        i === index ? { ...file!, active: true, loaded: true } : f,
      );
      const deps = rebuildDeps(filesWithSelected);
      const annotated = annotateExternalCalls(file.codeStructure, deps, file.path);
      const updated = { ...file, active: true, loaded: true, codeStructure: annotated };
      set((state) => ({
        files: state.files.map((f, i) => (i === index ? updated : f)),
        selectedFile: updated,
        selectedData: {
          format: file.format,
          data: file.analysis
            ? codeToDiagramData(file.content, file.path, file.analysis)
            : { type: 'CustomText', lines: file.lineCount || 1, preview: file.content.slice(0, 500) },
          raw: file.content,
          encoding: file.encoding,
        },
        selectedNode: null,
        codeStructure: annotated,
        crossFileDependencies: deps,
      }));
      return;
    }

    const { data, analysis, format, codeStructure, content: nextContent } = await buildSelectedData(
      file.path,
      file.content,
      file.encoding,
      file.formatProvisional ? undefined : file.format,
    );
    const filesWithSelected = get().files.map((f, i) =>
      i === index ? { ...file!, active: true, loaded: true } : f,
    );
    const deps = rebuildDeps(filesWithSelected);
    const annotated = codeStructure
      ? annotateExternalCalls(codeStructure, deps, file.path)
      : [];
    const updated = {
      ...file,
      content: nextContent,
      active: true,
      loaded: true,
      size: file.size ?? nextContent.length,
      lineCount: Math.max(1, nextContent.split(/\r?\n/).length),
      analysis,
      format,
      formatProvisional: false,
      codeStructure: annotated,
    };
    set((state) => ({
      files: state.files.map((f, i) => (i === index ? updated : f)),
      selectedFile: updated,
      selectedData: data,
      selectedNode: null,
      codeStructure: annotated,
      crossFileDependencies: deps,
    }));
  },

  openFile: async (path) => {
    const norm = path.replace(/\\/g, '/');
    const index = get().files.findIndex((f) => f.path.replace(/\\/g, '/') === norm);
    if (index < 0) return;
    const file = get().files[index];
    set({ pendingRevealPath: file.path });
    if (!file.active) {
      set((state) => ({
        files: state.files.map((f, i) => (i === index ? { ...f, active: true } : f)),
      }));
    }
    try {
      if (!file.loaded) await get().hydrateFiles([index], true);
      await get().setSelectedFile(index);
    } catch (error) {
      console.error('Failed to open file:', path, error);
    }
  },

  clearPendingReveal: () => set({ pendingRevealPath: null }),

  setSelectedNode: (node) => {
    if (!node) {
      set({ selectedNode: null });
      return;
    }
    const state = get();
    const normalized = normalizeSelectedNode(node, state.files, state.selectedFile);
    const file = normalized.file;
    if (file && state.selectedFile?.path !== file.path) {
      set({
        selectedNode: normalized.node,
        selectedFile: file,
        codeStructure: file.codeStructure || [],
      });
      return;
    }
    set({ selectedNode: normalized.node });
  },

  setSelectedData: (data) => set({ selectedData: data }),

  reparseSelected: async (format) => {
    const file = get().selectedFile;
    if (!file) return;
    const fmt = format || file.format;
    const { data, analysis, codeStructure, content: nextContent } = await buildSelectedData(
      file.path,
      file.content,
      file.encoding,
      fmt,
    );
    const deps = rebuildDeps(get().files);
    const annotated = codeStructure
      ? annotateExternalCalls(codeStructure, deps, file.path)
      : [];
    const updated = { ...file, content: nextContent, format: fmt, analysis, codeStructure: annotated };
    if (nextContent !== file.content && window.electronAPI?.writeFile) {
      try {
        await window.electronAPI.writeFile(file.path, nextContent, file.encoding);
      } catch {
        /* ignore */
      }
    }
    set((state) => ({
      files: state.files.map((f) => (f.path === file.path ? updated : f)),
      selectedFile: updated,
      selectedData: data,
      selectedNode: null,
      codeStructure: annotated,
      crossFileDependencies: deps,
    }));
  },

  setFileFormat: async (index, format) => {
    const file = get().files[index];
    if (!file) return;
    const { data, analysis, codeStructure, content: nextContent } = await buildSelectedData(
      file.path,
      file.content,
      file.encoding,
      format,
    );
    const deps = rebuildDeps(get().files);
    const annotated = codeStructure
      ? annotateExternalCalls(codeStructure, deps, file.path)
      : undefined;
    const updated: CodeFile = {
      ...file,
      content: nextContent,
      format,
      formatProvisional: false,
      analysis,
      codeStructure: annotated,
    };
    if (nextContent !== file.content && window.electronAPI?.writeFile) {
      try {
        await window.electronAPI.writeFile(file.path, nextContent, file.encoding);
      } catch {
        /* ignore */
      }
    }
    set((state) => ({
      files: state.files.map((f, i) => (i === index ? updated : f)),
      selectedFile: state.selectedFile?.path === file.path ? updated : state.selectedFile,
      selectedData: state.selectedFile?.path === file.path ? data : state.selectedData,
      codeStructure: state.selectedFile?.path === file.path ? annotated || [] : state.codeStructure,
      selectedNode: state.selectedFile?.path === file.path ? null : state.selectedNode,
      crossFileDependencies: deps,
    }));
  },

  updateNodeBody: async (filePath, nodeId, newBody) => {
    const state = get();
    const pathOnly = filePath.includes('::') ? filePath.split('::')[0] : filePath;
    const index = state.files.findIndex((f) => f.path === pathOnly || f.path === filePath);
    if (index < 0) {
      console.error('updateNodeBody: file not found', filePath);
      return false;
    }
    const file = state.files[index];

    const stripPrefix = (id: string) => {
      if (!id.includes('::')) return id;
      // Prefer match against known file path prefix
      if (id.startsWith(file.path + '::')) return id.slice(file.path.length + 2);
      const parts = id.split('::');
      return parts.slice(1).join('::') || id;
    };
    const rawId = stripPrefix(nodeId);

    const findBlock = (blocks: CodeBlock[]): CodeBlock | null => {
      for (const b of blocks) {
        if (
          b.id === rawId ||
          b.id === nodeId ||
          `${file.path}::${b.id}` === nodeId ||
          nodeId.endsWith('::' + b.id)
        ) {
          return b;
        }
        if (b.children) {
          const hit = findBlock(b.children);
          if (hit) return hit;
        }
      }
      return null;
    };

    const structure =
      file.codeStructure && file.codeStructure.length
        ? file.codeStructure
        : isCodeDataFormat(file.format)
          ? extractCodeStructure(file.content, file.path, file.format)
          : [];
    const block = structure.length ? findBlock(structure) : null;

    const selected = state.selectedNode as CodeBlock | null;
    const selectedMatches =
      !!selected &&
      typeof (selected as CodeBlock).startLine === 'number' &&
      (selected.id === nodeId ||
        selected.id === rawId ||
        selected.id === `${file.path}::${rawId}` ||
        selected.id.endsWith(`::${rawId}`) ||
        stripPrefix(selected.id) === rawId);

    const isFileRoot =
      (selectedMatches && selected?.type === 'file') ||
      block?.type === 'file' ||
      rawId.startsWith('file-');

    let nextContent = file.content;
    let treatedAsFullFile = false;
    const isDataFmt = file.format === 'json' || file.format === 'yaml';

    if (isDataFmt) {
      const trimmed = newBody.trim();
      let looksFull = isFileRoot;
      if (file.format === 'json') {
        try {
          if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            JSON.parse(trimmed);
            looksFull = true;
          }
        } catch {
          /* leaf */
        }
      }
      if (looksFull) {
        nextContent = newBody.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        treatedAsFullFile = true;
      }
    }

    let startLine = 0;
    let endLine = 0;
    let blockName = '';
    let newLines: string[] = [];
    let start = 0;
    let end = 0;

    if (!treatedAsFullFile) {
      startLine = (selectedMatches ? selected!.startLine : 0) || block?.startLine || 0;
      endLine = (selectedMatches ? selected!.endLine : 0) || block?.endLine || 0;
      blockName = (selectedMatches ? selected!.name : '') || block?.name || '';
      const oldBody = (selectedMatches ? selected?.body : undefined) ?? block?.body;

      if (isDataFmt) {
        // JSON/YAML leaf nodes use fake line ranges ? never line-splice; only unique body replace or full doc
        if (oldBody != null && String(oldBody).length > 0 && file.content.includes(String(oldBody))) {
          const needle = String(oldBody);
          const idx = file.content.indexOf(needle);
          const last = file.content.lastIndexOf(needle);
          if (idx >= 0 && idx === last) {
            nextContent =
              file.content.slice(0, idx) +
              newBody.replace(/\r\n/g, '\n').replace(/\r/g, '\n') +
              file.content.slice(idx + needle.length);
          } else {
            console.error('updateNodeBody: ambiguous JSON/YAML body match', { filePath, nodeId });
            return false;
          }
        } else {
          console.error('updateNodeBody: JSON/YAML leaf needs unique body or full document', {
            filePath,
            nodeId,
          });
          return false;
        }
      } else if (startLine && endLine && endLine >= startLine) {
        const lines = file.content.split(/\r?\n/);
        // Include comment block immediately above the node (same as Details SOURCE)
        const rangeStart = getCommentAboveStartLine(lines, startLine);
        start = Math.max(0, rangeStart - 1);
        end = Math.min(lines.length, endLine);
        newLines = newBody.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

        // Preserve peer "} else" / "} catch" on a shared boundary line
        const lastOrig = lines[end - 1] || '';
        const elseTail = lastOrig.match(/^(\s*\})(\s+)((?:else|catch)\b.*)$/);
        if (elseTail) {
          const lastNew = newLines[newLines.length - 1] || '';
          if (/^\s*\}$/.test(lastNew) && !/\b(else|catch)\b/.test(lastNew)) {
            newLines[newLines.length - 1] = `${lastNew}${elseTail[2]}${elseTail[3]}`;
          }
        }
        const firstOrig = lines[start] || '';
        const leadBrace = firstOrig.match(/^(\s*\})\s+((?:else|catch)\b.*)$/);
        if (leadBrace) {
          const firstNew = newLines[0] || '';
          if (/^\s*(else|catch)\b/.test(firstNew) && !/^\s*\}/.test(firstNew)) {
            newLines[0] = `${leadBrace[1]} ${firstNew.trimStart()}`;
          }
        }

        nextContent = [...lines.slice(0, start), ...newLines, ...lines.slice(end)].join('\n');
      } else if (oldBody && file.content.includes(oldBody)) {
        const idx = file.content.indexOf(oldBody);
        const last = file.content.lastIndexOf(oldBody);
        if (idx >= 0 && idx === last) {
          nextContent =
            file.content.slice(0, idx) +
            newBody.replace(/\r\n/g, '\n').replace(/\r/g, '\n') +
            file.content.slice(idx + oldBody.length);
        } else {
          console.error('updateNodeBody: ambiguous body / missing lines', { filePath, nodeId });
          return false;
        }
      } else {
        console.error('updateNodeBody: could not resolve block lines', {
          filePath,
          nodeId,
          rawId,
          startLine,
          endLine,
          selectedId: selected?.id,
        });
        return false;
      }
    }

    const diskContent = file.content.includes('\r\n')
      ? nextContent.replace(/\n/g, '\r\n')
      : nextContent;

    let writeOk = true;
    let nextPath = file.path;
    if (file.path.startsWith('untitled://')) {
      // Untitled buffers stay in memory until Save As
      if (window.electronAPI?.saveFileDialog) {
        const suggested =
          file.path.replace(/^untitled:\/\//, 'untitled-') || 'untitled.txt';
        const save = await window.electronAPI.saveFileDialog(suggested);
        if (save?.success && save.filePath) {
          nextPath = save.filePath;
          try {
            const result = await window.electronAPI.writeFile(
              nextPath,
              diskContent,
              file.encoding || 'UTF-8',
            );
            writeOk = !!result?.success;
          } catch (err) {
            console.error('writeFile error:', err);
            writeOk = false;
          }
        }
      }
    } else if (window.electronAPI?.writeFile) {
      try {
        const result = await window.electronAPI.writeFile(
          file.path,
          diskContent,
          file.encoding || 'UTF-8',
        );
        writeOk = !!result?.success;
        if (!writeOk) console.error('writeFile failed:', result?.error);
      } catch (err) {
        console.error('writeFile error:', err);
        writeOk = false;
      }
    }

    const { data, analysis, codeStructure } = await buildSelectedData(
      nextPath,
      nextContent,
      file.encoding,
      file.format,
    );

    let finalContent = nextContent;
    if (isDataFmt && data?.raw && typeof data.raw === 'string') {
      finalContent = data.raw;
      if (finalContent !== nextContent && !nextPath.startsWith('untitled://') && window.electronAPI?.writeFile) {
        try {
          const again = file.content.includes('\r\n')
            ? finalContent.replace(/\n/g, '\r\n')
            : finalContent;
          const r2 = await window.electronAPI.writeFile(nextPath, again, file.encoding || 'UTF-8');
          writeOk = writeOk && !!r2?.success;
        } catch {
          /* ignore */
        }
      }
    } else if (isCodeDataFormat(file.format)) {
      finalContent = nextContent;
    } else if (data?.raw && typeof data.raw === 'string') {
      finalContent = data.raw;
    }

    const deps = rebuildDeps(
      state.files.map((f, i) => (i === index ? { ...f, path: nextPath, content: finalContent } : f)),
    );
    const annotated = codeStructure
      ? annotateExternalCalls(codeStructure, deps, nextPath)
      : [];

    const lineDelta = treatedAsFullFile ? 0 : newLines.length - (end - start);
    const translatedEnd = endLine ? endLine + lineDelta : undefined;
    const updatedNode = annotated.length
      ? resolveNodeAfterReparse(annotated, rawId, {
          startLine,
          endLine: translatedEnd,
          name: blockName,
        })
      : null;
    const updated: CodeFile = {
      ...file,
      path: nextPath,
      content: finalContent,
      analysis,
      codeStructure: annotated,
    };

    const fallbackSelected: CodeBlock | null =
      selectedMatches && selected
        ? {
            ...selected,
            body: newBody,
            endLine: (endLine || selected.endLine) + lineDelta,
            startLine: startLine || selected.startLine,
            file: nextPath,
          }
        : null;

    set({
      files: state.files.map((f, i) => (i === index ? updated : f)),
      selectedFile:
        state.selectedFile?.path === file.path || state.selectedFile?.path === nextPath
          ? updated
          : state.selectedFile,
      selectedData:
        state.selectedFile?.path === file.path || state.selectedFile?.path === nextPath
          ? { ...data, raw: finalContent }
          : state.selectedData,
      codeStructure:
        state.selectedFile?.path === file.path || state.selectedFile?.path === nextPath
          ? annotated
          : state.codeStructure,
      selectedNode: updatedNode
        ? {
            ...updatedNode,
            id: `${nextPath}::${updatedNode.id}`,
            file: nextPath,
          }
        : fallbackSelected,
      crossFileDependencies: deps,
    });

    return writeOk;
  },

  setFileEncoding: async (index, encoding, content) => {
    const file = get().files[index];
    if (!file) return;
    const { data, analysis, format, codeStructure } = await buildSelectedData(
      file.path,
      content,
      encoding,
    );
    const deps = rebuildDeps(
      get().files.map((f, i) => (i === index ? { ...f, content, encoding } : f)),
    );
    const annotated = codeStructure
      ? annotateExternalCalls(codeStructure, deps, file.path)
      : [];
    const updated: CodeFile = {
      ...file,
      content,
      encoding,
      format,
      analysis,
      codeStructure: annotated,
    };
    set((state) => ({
      files: state.files.map((f, i) => (i === index ? updated : f)),
      selectedFile: state.selectedFile?.path === file.path ? updated : state.selectedFile,
      selectedData: state.selectedFile?.path === file.path ? data : state.selectedData,
      codeStructure: state.selectedFile?.path === file.path ? annotated : state.codeStructure,
      selectedNode: null,
      crossFileDependencies: deps,
    }));
  },

  analyzeActive: async () => {
    const files = get().files;
    const updated: CodeFile[] = [];
    for (const f of files) {
      if (!f.active) {
        updated.push(f);
        continue;
      }
      const { analysis, format, codeStructure } = await buildSelectedData(
        f.path,
        f.content,
        f.encoding,
        f.format,
      );
      updated.push({ ...f, analysis, format, codeStructure });
    }
    const deps = rebuildDeps(updated);
    const withAnnot = updated.map((f) => ({
      ...f,
      codeStructure: f.codeStructure
        ? annotateExternalCalls(f.codeStructure, deps, f.path)
        : f.codeStructure,
    }));
    const selected = get().selectedFile;
    const sel = selected ? withAnnot.find((f) => f.path === selected.path) : null;
    if (sel) {
      const { data } = await buildSelectedData(sel.path, sel.content, sel.encoding, sel.format);
      set({
        files: withAnnot,
        selectedFile: sel,
        selectedData: data,
        codeStructure: sel.codeStructure || [],
        crossFileDependencies: deps,
      });
    } else {
      set({ files: withAnnot, crossFileDependencies: deps });
    }
  },

  rebuildCrossFileLinks: () => {
    if (rebuildLinksTimer) clearTimeout(rebuildLinksTimer);
    rebuildLinksTimer = setTimeout(() => {
      rebuildLinksTimer = null;
      const files = get().files;
      const deps = rebuildDeps(files);
      const selected = get().selectedFile;
      const activeLoadedCount = files.filter((f) => f.active && f.loaded).length;

      if (activeLoadedCount > ANNOTATE_ALL_THRESHOLD) {
        set({
          crossFileDependencies: deps,
          codeStructure:
            selected?.codeStructure
              ? annotateExternalCalls(selected.codeStructure, deps, selected.path)
              : get().codeStructure,
        });
        return;
      }

      set({
        crossFileDependencies: deps,
        files: files.map((f) => ({
          ...f,
          codeStructure: f.codeStructure
            ? annotateExternalCalls(f.codeStructure, deps, f.path)
            : f.codeStructure,
        })),
        codeStructure:
          selected?.codeStructure
            ? annotateExternalCalls(selected.codeStructure, deps, selected.path)
            : get().codeStructure,
      });
    }, REBUILD_LINKS_DEBOUNCE_MS);
  },

  clearDetailsView: () => {
    set({
      selectedNode: null,
      selectedData: null,
      selectedFile: null,
      codeStructure: [],
    });
    useSearchStore.getState().clear();
  },

  clearAll: () => {
    set({
      files: [],
      selectedFile: null,
      selectedNode: null,
      selectedData: null,
      codeStructure: [],
      crossFileDependencies: [],
      pendingRevealPath: null,
      loadProgress: null,
      workspaceFolders: [],
    });
    void get().persistSession();
  },
}));
