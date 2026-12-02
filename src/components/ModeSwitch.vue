<script setup lang="ts">
defineProps<{ label: string; checked: boolean; disabled?: boolean }>()
defineEmits<{ change: [] }>()
</script>
<template>
  <button class="capture-mode-switch" role="switch" :aria-label="label" :aria-checked="checked" :disabled="disabled" @click="$emit('change')">
    <span class="switch-track" :class="{ checked }"><i /></span>{{ label }}
  </button>
</template>
