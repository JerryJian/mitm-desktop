<script setup lang="ts">
import CodeViewer from './CodeViewer.vue'
defineProps<{ text: string; wrap?: boolean }>()
</script>
<template>
  <CodeViewer :text="text" :wrap="wrap" language="xml" label="XML 预览" class="xml-code" />
</template>
