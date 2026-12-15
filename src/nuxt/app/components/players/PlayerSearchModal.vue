<script setup lang="ts">
import { ref, watch } from 'vue'
import { $fetch } from 'ofetch'

interface Court22Player {
  id: string
  displayName: string
  firstName: string
  lastName: string
  profileImage: string | null
  city: string | null
  country: string | null
  phoneNumber: string | null
  emailAddress: string | null
}

const emit = defineEmits<{
  (e: 'update:modelValue', value: Court22Player | null): void
}>()

const open = ref(false)
const query = ref('')
const results = ref<Court22Player[]>([])
const loading = ref(false)
const error = ref<string | null>(null)

watch(open, async (val) => {
  if (val) {
    query.value = ''
    results.value = []
    error.value = null
  }
})

async function doSearch() {
  if (loading.value) return
  if (query.value.trim().length < 2) {
    error.value = 'Skriv minst två tecken'
    results.value = []
    return
  }
  loading.value = true
  error.value = null
  try {
    const data = await $fetch<{ results: Court22Player[] }>(
      `/api/admin/players/search-court22?q=${encodeURIComponent(query.value)}`
    )
    results.value = data.results
    if (results.value.length === 0) {
      error.value = 'Inga spelare hittades'
    }
  } catch (err: any) {
    error.value = err?.data?.message || 'Sökningen misslyckades'
    results.value = []
  } finally {
    loading.value = false
  }
}

function selectPlayer(player: Court22Player) {
  emit('update:modelValue', player)
  open.value = false
}

function initials(player: Court22Player): string {
  return `${player.firstName?.[0] ?? ''}${player.lastName?.[0] ?? ''}`.toUpperCase() || '?'
}

function openModal() {
  open.value = true
}

defineExpose({ openModal, doSearch, selectPlayer, initials })
</script>

<template>
  <UModal v-model:open="open" title="Sök spelare i Court22" class="max-w-lg">
    <template #body>
      <div class="space-y-3">
        <div class="flex gap-2">
          <UInput
            v-model="query"
            placeholder="Sök namn eller e-post..."
            class="flex-1"
            autocomplete="off"
            @keydown.enter.prevent="doSearch"
          />
          <UButton icon="i-lucide-search" :loading="loading" @click="doSearch" />
        </div>

        <div v-if="error" class="text-sm text-muted text-center py-2">
          {{ error }}
        </div>

        <div v-else-if="results.length > 0" class="space-y-1 max-h-80 overflow-y-auto">
          <button
            v-for="player in results"
            :key="player.id"
            type="button"
            class="w-full text-left px-3 py-2 rounded hover:bg-primary/10 transition-colors flex items-center gap-3"
            @click="selectPlayer(player)"
          >
            <div class="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-elevated flex items-center justify-center">
              <img
                v-if="player.profileImage"
                :src="player.profileImage"
                :alt="player.displayName"
                class="h-full w-full object-cover"
                loading="lazy"
              >
              <span v-else class="text-xs font-medium text-muted">{{ initials(player) }}</span>
            </div>
            <div class="min-w-0">
              <div class="font-medium text-sm truncate">
                {{ player.displayName || `${player.firstName} ${player.lastName}`.trim() }}
              </div>
              <div v-if="player.city || player.country" class="text-xs text-muted">
                {{ [player.city, player.country].filter(Boolean).join(', ') }}
              </div>
            </div>
          </button>
        </div>

        <div v-else-if="loading" class="py-6 text-center text-muted text-sm">
          Söker...
        </div>

        <div v-else class="py-6 text-center text-muted text-sm">
          Tryck Enter eller klicka på ikonen för att söka
        </div>
      </div>
    </template>
  </UModal>
</template>
