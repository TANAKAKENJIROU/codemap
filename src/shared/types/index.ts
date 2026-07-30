export type { Encoding } from '../utils/encoding';
export type { CodeBlock, CodeBlockType } from '../../utils/codeExtractor';
export type { FileDependency as FileReference } from '../../parser/crossFileLinker';

export interface SearchMatch {
  fileId: string;
  filePath: string;
  nodeId: string;
  lineNumber: number;
  column: number;
  text: string;
  name: string;
}
