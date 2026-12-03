import { languages } from '@codemirror/language-data'
import type { LanguageSupport } from '@codemirror/language'

export type CodeFormat = `code:${string}`
const dedicated = new Set(['JSON', 'XML', 'HTML'])
const networkLanguages = new Set([
  'JavaScript', 'TypeScript', 'JSX', 'TSX',
  'CSS', 'SCSS', 'Sass', 'LESS', 'Markdown', 'YAML', 'TOML',
  'HTTP', 'ProtoBuf',
])
export const codeFormats = languages.filter(language => !dedicated.has(language.name))
  .filter(language => networkLanguages.has(language.name))
  .map(language => ({ value: `code:${language.name}` as CodeFormat, label: language.name }))
  .sort((a, b) => a.label.localeCompare(b.label))
const pending = new Map<string, Promise<LanguageSupport>>()
export function loadCodeLanguage(name: string) {
  const description = languages.find(language => language.name === name)
  if (!description) return Promise.reject(new Error(`未知语法：${name}`))
  let result = pending.get(name)
  if (!result) {
    result = description.load().catch(error => { pending.delete(name); throw error })
    pending.set(name, result)
  }
  return result
}

export function codeFormatForMime(contentType: string): CodeFormat | undefined {
  const mime = contentType.toLowerCase().split(';')[0]!.trim()
  const names: Record<string, string> = {
    'application/javascript': 'JavaScript', 'text/javascript': 'JavaScript',
    'application/x-javascript': 'JavaScript', 'application/ecmascript': 'JavaScript', 'text/ecmascript': 'JavaScript',
    'application/typescript': 'TypeScript', 'text/typescript': 'TypeScript',
    'text/css': 'CSS', 'text/x-scss': 'SCSS', 'text/x-sass': 'Sass', 'text/x-less': 'LESS',
    'text/markdown': 'Markdown', 'text/x-markdown': 'Markdown',
    'application/yaml': 'YAML', 'application/x-yaml': 'YAML', 'text/yaml': 'YAML', 'text/x-yaml': 'YAML',
    'application/toml': 'TOML', 'text/x-toml': 'TOML',
    'application/sql': 'SQL', 'text/x-sql': 'SQL',
    'text/x-python': 'Python', 'application/x-python-code': 'Python',
    'application/x-sh': 'Shell', 'text/x-sh': 'Shell',
    'text/x-java-source': 'Java', 'text/x-c': 'C', 'text/x-c++src': 'C++',
    'text/x-go': 'Go', 'text/x-rustsrc': 'Rust', 'application/x-httpd-php': 'PHP',
    'message/http': 'HTTP', 'application/http': 'HTTP', 'text/x-diff': 'diff',
    'text/x-protobuf': 'ProtoBuf',
  }
  return names[mime] ? `code:${names[mime]}` : undefined
}
