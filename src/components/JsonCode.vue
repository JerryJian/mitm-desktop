<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ text: string }>()
const lines = computed(() => props.text.split('\n').map(line => ({
  parts: line.split(/("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|\b\d+(?:\.\d+)?\b)/g).map(part => ({
    text: part, style: /^"/.test(part) ? line.trimStart().startsWith(part + ':') ? 'syntax-key' : 'syntax-string' : /^(true|false|null|\d)/.test(part) ? 'syntax-number' : '',
  })),
})))
</script>
<template><div class="code-lines"><div v-for="(line, i) in lines" :key="i" class="code-line"><span class="line-number">{{ i + 1 }}</span><code><span v-for="(part, j) in line.parts" :key="j" :class="part.style">{{ part.text }}</span></code></div></div></template>
