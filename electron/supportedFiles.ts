/** Extensions CodeMap can inventory when adding files or scanning a folder. */
export const SUPPORTED_EXTENSIONS = [
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'java',
  'cs',
  'vb',
  'aspx',
  'ascx',
  'ashx',
  'asmx',
  'asax',
  'asp',
  'master',
  'cshtml',
  'html',
  'htm',
  'css',
  'scss',
  'less',
  'json',
  'jsonc',
  'yml',
  'yaml',
  'xml',
  'xsl',
  'xslt',
  'xsd',
  'dtd',
  'config',
  'resx',
  'sitemap',
  'wsdl',
  'csv',
  'tsv',
  'mmd',
  'mup',
  'mindmap',
  'md',
  'txt',
  'sql',
  'svg',
  'bat',
  'cmd',
  'ps1',
  'psm1',
  'sh',
  'bash',
  'zsh',
] as const;

const SUPPORTED_EXT_SET = new Set(SUPPORTED_EXTENSIONS.map((ext) => `.${ext}`));

export function isSupportedSourceFile(fileName: string): boolean {
  const lower = fileName.replace(/\\/g, '/').split('/').pop()?.toLowerCase() || '';
  const dot = lower.lastIndexOf('.');
  if (dot < 0) return false;
  return SUPPORTED_EXT_SET.has(lower.slice(dot));
}

export const FILE_DIALOG_FILTERS: Array<{ name: string; extensions: string[] }> = [
  { name: 'All Files', extensions: ['*'] },
  { name: 'All Supported', extensions: [...SUPPORTED_EXTENSIONS] },
  { name: 'XML / XSL', extensions: ['xml', 'xsl', 'xslt', 'xsd', 'dtd', 'config', 'resx', 'wsdl'] },
  {
    name: 'Code',
    extensions: ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'java', 'cs', 'vb', 'aspx', 'ascx', 'master', 'asp', 'bat', 'cmd', 'ps1', 'sh'],
  },
  { name: 'Web', extensions: ['html', 'htm', 'css', 'js', 'ts', 'xsl', 'xslt'] },
  { name: 'Data', extensions: ['json', 'yml', 'yaml', 'xml', 'csv'] },
];
