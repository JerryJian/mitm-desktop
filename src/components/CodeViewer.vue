<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLineGutter } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { foldGutter, foldKeymap, HighlightStyle, syntaxHighlighting, bracketMatching } from '@codemirror/language'
import { search, searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import { json } from '@codemirror/lang-json'
import { xml } from '@codemirror/lang-xml'
import { html } from '@codemirror/lang-html'
import { tags } from '@lezer/highlight'
import { loadCodeLanguage } from '../code-languages'
import type { CodeFormat } from '../code-languages'

const props = withDefaults(defineProps<{
  text: string
  language?: 'json' | 'xml' | 'html' | 'text' | CodeFormat
  readonly?: boolean
  label?: string
  maxHeight?: string
  minHeight?: string
  wrap?: boolean
}>(), { language: 'text', readonly: true, label: '代码查看器', maxHeight: '60vh', minHeight: '32px' })
const emit = defineEmits<{ 'update:text': [text: string] }>()
const host = ref<HTMLDivElement>()
const language = new Compartment(), behavior = new Compartment()
let view: EditorView | undefined
let languageGeneration = 0
const languageError = ref('')
const highlight = HighlightStyle.define([
  { tag: [tags.propertyName, tags.tagName], color: '#236b9b' },
  { tag: tags.attributeName, color: '#895b25' },
  { tag: [tags.string, tags.attributeValue], color: '#2d7a50' },
  { tag: [tags.number, tags.bool, tags.null], color: '#a05b35' },
  { tag: tags.comment, color: '#778573', fontStyle: 'italic' },
  { tag: [tags.meta, tags.processingInstruction], color: '#7753a1' },
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword], color: '#8956a3' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: '#276aa1' },
  { tag: [tags.typeName, tags.className], color: '#9a652a' },
  { tag: [tags.operator, tags.punctuation], color: '#687d8f' },
])
function lang() { return props.language === 'json' ? json() : props.language === 'xml' ? xml() : props.language === 'html' ? html() : [] }
async function configureLanguage() {
  const generation = ++languageGeneration
  languageError.value = ''
  view?.dispatch({ effects: language.reconfigure(lang()) })
  if (!props.language.startsWith('code:')) return
  try {
    const support = await loadCodeLanguage(props.language.slice(5))
    if (generation === languageGeneration) view?.dispatch({ effects: language.reconfigure(support) })
  } catch {
    if (generation === languageGeneration) languageError.value = '语法加载失败，当前按文本显示。切换格式可重试。'
  }
}
function options() {
  return [
    EditorState.readOnly.of(props.readonly),
    ...(props.wrap ? [EditorView.lineWrapping] : []),
    EditorView.editable.of(!props.readonly),
    EditorView.contentAttributes.of({ 'aria-label': props.label, role: 'textbox', 'aria-multiline': 'true', 'aria-readonly': String(props.readonly), spellcheck: 'false', tabindex: '0' }),
    EditorView.theme({ '&': { maxHeight: props.maxHeight, minHeight: props.minHeight }, '.cm-scroller': { overflow: 'auto' } }),
  ]
}
onMounted(() => {
  view = new EditorView({
    parent: host.value,
    state: EditorState.create({ doc: props.text, extensions: [
      lineNumbers(), highlightActiveLineGutter(), foldGutter(), bracketMatching(),
      history(), search({ top: true }), highlightSelectionMatches(),
      keymap.of([...searchKeymap, ...foldKeymap, ...defaultKeymap, ...historyKeymap]),
      syntaxHighlighting(highlight), language.of(lang()), behavior.of(options()),
      EditorView.theme({
        '&': { fontSize: '12px', color: '#34495e', backgroundColor: '#fff' },
        '.cm-scroller': { fontFamily: '"Cascadia Code", Consolas, monospace', lineHeight: '1.7' },
        '.cm-gutters': { backgroundColor: '#f6f8fa', color: '#8a99ab', borderRight: '1px solid #e3e8ef' },
        '.cm-content': { padding: '6px 0' },
        '&.cm-focused': { outline: '1px solid #65ac99' },
        '.cm-searchMatch': { backgroundColor: '#ffdb704d' },
      }),
      EditorView.updateListener.of(update => {
        if (update.docChanged && !props.readonly) emit('update:text', update.state.doc.toString())
      }),
    ] }),
  })
  void configureLanguage()
})
watch(() => props.text, text => {
  if (view && text !== view.state.doc.toString()) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
})
watch(() => props.language, configureLanguage)
watch([() => props.readonly, () => props.label, () => props.maxHeight, () => props.minHeight, () => props.wrap], () => view?.dispatch({ effects: behavior.reconfigure(options()) }))
onBeforeUnmount(() => { languageGeneration++; view?.destroy(); view = undefined })
</script>
<template><div class="code-viewer-wrapper"><p v-if="languageError" class="notice">{{ languageError }}</p><div ref="host" class="code-viewer" :class="`language-${props.language}`" /></div></template>
