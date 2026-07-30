import { dump as yamlDump, load as yamlLoad } from 'js-yaml';
import { DataFormat } from '../parser/formatParser';

/** Normalize line endings and detect if JSON needs pretty formatting */
export function prettyPrintJson(content: string): string | null {
  try {
    const parsed = JSON.parse(content);
    const pretty = JSON.stringify(parsed, null, 2) + '\n';
    const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (normalized.trim() === pretty.trim()) return null;
    return pretty;
  } catch {
    return null;
  }
}

export function prettyPrintYaml(content: string): string | null {
  try {
    const parsed = yamlLoad(content);
    if (parsed === undefined || parsed === null) return null;
    const pretty = yamlDump(parsed, { indent: 2, lineWidth: 120, noRefs: true });
    const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trimEnd();
    if (normalized === pretty.trimEnd()) return null;
    return pretty.endsWith('\n') ? pretty : pretty + '\n';
  } catch {
    return null;
  }
}

/** Pretty-print content for formats that benefit from indentation before fishbone. */
export function prettyPrintContent(content: string, format: DataFormat): string | null {
  if (format === 'json') return prettyPrintJson(content);
  if (format === 'yaml') return prettyPrintYaml(content);
  return null;
}
