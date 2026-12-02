export function splitRule(rule: string, fields: number): string[] | null {
  if (!rule || fields < 1) return null
  const parts = rule.slice(1).split(rule[0]!)
  // A missing flow filter means "all flows".
  if (parts.length === fields - 1) parts.unshift('.*')
  return parts.length === fields ? parts : null
}

export function joinRule(parts: string[]): string {
  const separator = ['|', '/', ':', ';', '%', '#', '§', '¤'].find(char => parts.every(part => !part.includes(char)))
  if (!separator) throw new Error('规则包含所有可用分隔符，请简化表达式。')
  return separator + parts.join(separator)
}
