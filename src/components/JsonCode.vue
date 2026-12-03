<script setup lang="ts">
import CodeViewer from './CodeViewer.vue'
defineProps<{ text: string; wrap?: boolean }>()
</script>
<template><CodeViewer :text="text" :wrap="wrap" language="json" label="JSON 预览" /></template>
