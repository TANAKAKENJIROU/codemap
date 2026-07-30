export interface ParsedFunction {
  name: string;
  type: 'function' | 'method' | 'class' | 'arrow' | 'import';
  line: number;
  file: string;
  calls: string[];
  imports: string[];
  comment?: string;
  codeType?: 'csharp' | 'aspx' | 'javascript' | 'typescript' | 'python';
}

export interface FileAnalysis {
  filePath: string;
  language: string;
  functions: ParsedFunction[];
  imports: ImportInfo[];
}

export interface ImportInfo {
  source: string;
  specifiers: string[];
  line: number;
}

export interface DependencyGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface GraphNode {
  id: string;
  label: string;
  type: 'file' | 'function' | 'class' | 'method';
  file?: string;
  line?: number;
}

export interface GraphEdge {
  source: string;
  target: string;
  type: 'calls' | 'imports' | 'extends';
  label?: string;
}
