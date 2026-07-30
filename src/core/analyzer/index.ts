/** Core analyzer re-exports - keep feature modules thin */
export { extractCodeStructure } from '../../utils/codeExtractor';
export {
  analyzeCrossFileDependencies,
  annotateExternalCalls,
} from '../../parser/crossFileLinker';
export {
  detectEncoding,
  decodeBytes,
  getEncodingLabel,
  type Encoding,
} from '../../shared/utils/encoding';
