/** Re-export canonical encoding helpers from shared module */
export {
  type Encoding,
  detectEncoding,
  decodeBytes,
  decodeBuffer,
  getEncodingLabel,
} from '../shared/utils/encoding';
