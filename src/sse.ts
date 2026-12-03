import { createParser } from 'eventsource-parser'
import type { Flow, Message } from './types'
import { messageContentType } from './content-views.ts'

export interface SSEMessage { index: number; event: string; id?: string; data: string }
export function isSSE(flow?: Flow): boolean {
  return !!flow?.response && messageContentType(flow.response).split(';')[0]!.trim().toLowerCase() === 'text/event-stream'
}
export function parseSSE(message: Message): { messages: SSEMessage[]; retry?: number } {
  const messages: SSEMessage[] = []
  let retry: number | undefined
  const parser = createParser({
    onEvent: event => messages.push({ index: messages.length, event: event.event || 'message', id: event.id, data: event.data }),
    onRetry: milliseconds => { retry = milliseconds },
  })
  // Decode as streaming UTF-8: a partial codepoint at the last received chunk must wait.
  const bytes = Uint8Array.from(atob(message.body), char => char.charCodeAt(0))
  const text = new TextDecoder().decode(bytes, { stream: message.timestampEnd === null })
  parser.feed(text)
  return { messages, retry }
}
export function sseDataLanguage(data: string): 'json' | 'text' {
  try { JSON.parse(data); return 'json' } catch { return 'text' }
}

export function sseRowData(data: string): string {
  // Keep all fields and numeric literals intact; only flatten actual line breaks for the table.
  return data.replace(/\r\n|\r|\n/g, ' ')
}
