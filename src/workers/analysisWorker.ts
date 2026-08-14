import { parseCode } from '../parser';
import { codeToDiagramData, detectFormat, parseData, DataFormat, isCodeDataFormat } from '../parser/formatParser';
import { extractCodeStructure } from '../utils/codeExtractor';
import { prettyPrintContent } from '../utils/prettyPrint';
import { Encoding } from '../utils/encodingDetector';

type AnalyzeRequest = {
  id: number;
  path: string;
  content: string;
  encoding: Encoding;
  format?: DataFormat;
};

self.onmessage = async ({ data }: MessageEvent<AnalyzeRequest>) => {
  try {
    const format = data.format || detectFormat(data.content, data.path);
    const content = prettyPrintContent(data.content, format) || data.content;
    const analysis = isCodeDataFormat(format) ? parseCode(content, data.path) : undefined;
    const parsed = isCodeDataFormat(format)
      ? codeToDiagramData(content, data.path, analysis)
      : await parseData(content, format, data.path);
    const codeStructure = isCodeDataFormat(format)
      ? extractCodeStructure(content, data.path, format)
      : undefined;
    self.postMessage({ id: data.id, ok: true, result: { format, content, analysis, codeStructure, parsed } });
  } catch (error) {
    self.postMessage({ id: data.id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};
