<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { Loader2, Undo2, X } from 'lucide-vue-next'
import { tr } from '../lib/preferences'
import CleaningChanges from './CleaningChanges.vue'

defineProps({
  title: { type: String, required: true },
  entries: { type: Array, required: true },
  confirmLabel: String,
  busy: Boolean,
  canUndo: Boolean,
  error: String,
})

const emit = defineEmits(['confirm', 'close', 'undo'])
const dialog = ref(null)
onMounted(() => dialog.value.showModal())
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <dialog
    ref="dialog"
    aria-labelledby="change-title"
    class="m-auto w-[calc(100%-1.5rem)] max-w-4xl overflow-hidden rounded-2xl bg-white p-0 text-slate-800 shadow-xl backdrop:bg-slate-950/50"
    @cancel.prevent="!busy && emit('close')"
    @click.self="!busy && emit('close')"
  >
    <div class="flex max-h-[min(90dvh,calc(100dvh-2.5rem))] flex-col">
      <header class="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-6">
        <h2 id="change-title" class="text-lg font-bold sm:text-xl">{{ title }}</h2>
        <button
          type="button" class="cursor-pointer rounded-lg p-2 text-slate-600 hover:bg-slate-100"
          :disabled="busy" :aria-label="tr('ปิดหน้าต่าง', 'Close dialog')" @click="emit('close')"
        >
          <X class="size-5" />
        </button>
      </header>

      <div class="min-h-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
        <slot />
        <CleaningChanges v-if="entries.length" :entries="entries" :confirm-all="Boolean(confirmLabel)" />
      </div>

      <footer class="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 sm:px-6">
        <p v-if="error" role="alert" class="max-h-24 w-full overflow-auto text-sm text-red-700">{{ error }}</p>
        <button v-if="canUndo" type="button" class="btn-ghost mr-auto" @click="emit('undo')">
          <Undo2 class="size-4" />{{ tr('ย้อนกลับล่าสุด', 'Undo latest') }}
        </button>
        <button type="button" class="btn-ghost" :disabled="busy" @click="emit('close')">
          {{ confirmLabel ? tr('ยกเลิก', 'Cancel') : tr('ปิด', 'Close') }}
        </button>
        <button v-if="confirmLabel" type="button" class="btn" :disabled="busy" @click="emit('confirm')">
          <Loader2 v-if="busy" class="size-4 animate-spin" />
          {{ confirmLabel }}
        </button>
      </footer>
    </div>
  </dialog>
</template>
