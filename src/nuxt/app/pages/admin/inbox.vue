<script setup lang="ts">
definePageMeta({ layout: 'default' })

interface SuggestionPlayer {
  id: string
  first_name: string
  last_name: string | null
  phone: string
}

interface Suggestion {
  id: string
  player_id: string
  incoming_message: string
  ai_suggested_response: string
  ai_confidence: number
  approved: boolean | null
  created_at: string
  telegram_message_id: number | null
  player: SuggestionPlayer
}

const { data, pending, refresh } = await useFetch<{ suggestions: Suggestion[] }>(
  '/api/admin/suggestions',
  { default: () => ({ suggestions: [] }) },
)

const toast = useToast()
const drafts = reactive<Record<string, string>>({})
const savingId = ref<string | null>(null)
const activeTab = ref('pending')

const suggestions = computed(() => data.value?.suggestions ?? [])
const pendingSuggestions = computed(
  () => suggestions.value.filter((suggestion) => suggestion.approved === null),
)
const handledSuggestions = computed(
  () => suggestions.value.filter((suggestion) => suggestion.approved !== null),
)
const pendingCount = computed(() => pendingSuggestions.value.length)
const visibleSuggestions = computed(() =>
  activeTab.value === 'pending'
    ? pendingSuggestions.value
    : handledSuggestions.value,
)
const tabs = computed(() => [
  {
    label: 'Väntar',
    value: 'pending',
    badge: pendingSuggestions.value.length,
  },
  {
    label: 'Hanterade',
    value: 'handled',
    badge: handledSuggestions.value.length,
  },
])

watch(
  suggestions,
  (list) => {
    for (const suggestion of list) {
      if (drafts[suggestion.id] === undefined) {
        drafts[suggestion.id] = suggestion.ai_suggested_response
      }
    }
  },
  { immediate: true },
)

function playerName(player: SuggestionPlayer): string {
  return [player.first_name, player.last_name].filter(Boolean).join(' ')
}

function draftFor(suggestion: Suggestion): string {
  return drafts[suggestion.id] || suggestion.ai_suggested_response
}

function formatTime(value: string): string {
  return new Intl.DateTimeFormat('sv-SE', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value))
}

function confidencePercent(value: number): number {
  return Math.round(value * 100)
}

async function decide(suggestion: Suggestion, approved: boolean) {
  savingId.value = suggestion.id
  try {
    await $fetch('/api/telegram/approve-response', {
      method: 'POST',
      body: {
        suggestionId: suggestion.id,
        approved,
        customResponse: approved ? draftFor(suggestion) : undefined,
      },
    })
    toast.add({
      title: approved ? 'Svar skickat' : 'Förslag avvisat',
      color: 'success',
    })
    await refresh()
  } catch (error: unknown) {
    const err = error as { data?: { message?: string }; message?: string }
    toast.add({
      title: 'Kunde inte hantera förslaget',
      description: err.data?.message || err.message || 'Okänt fel',
      color: 'error',
    })
  } finally {
    savingId.value = null
  }
}
</script>

<template>
  <div class="p-6">
    <div class="mb-6 flex items-center justify-between">
      <div>
        <h1 class="text-2xl font-bold">Inkorgen</h1>
        <p class="text-muted">
          Inkommande SMS och AI-förslag
        </p>
      </div>
      <UBadge v-if="pendingCount > 0" color="warning" variant="subtle" size="md">
        {{ pendingCount }} väntar
      </UBadge>
    </div>

    <UTabs
      v-model="activeTab"
      :items="tabs"
      :content="false"
      class="mb-4"
    />

    <LoadingState v-if="pending" label="Laddar inkorgen..." />

    <UCard v-else-if="visibleSuggestions.length === 0">
      <div class="py-8 text-center text-muted">
        {{ activeTab === 'pending'
          ? 'Inga förslag väntar på beslut'
          : 'Inga hanterade förslag än' }}
      </div>
    </UCard>

    <div v-else class="space-y-4">
      <UCard v-for="suggestion in visibleSuggestions" :key="suggestion.id">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span class="font-medium">{{ playerName(suggestion.player) }}</span>
              <span class="ml-2 text-sm text-muted">{{ suggestion.player.phone }}</span>
            </div>
            <div class="flex items-center gap-2">
              <UBadge color="neutral" variant="subtle" size="sm">
                AI-konfidens {{ confidencePercent(suggestion.ai_confidence) }}%
              </UBadge>
              <UBadge
                v-if="suggestion.approved === true"
                color="success"
                variant="subtle"
                size="sm"
              >
                Godkänd
              </UBadge>
              <UBadge
                v-else-if="suggestion.approved === false"
                color="error"
                variant="subtle"
                size="sm"
              >
                Avvisad
              </UBadge>
              <UBadge v-else color="warning" variant="subtle" size="sm">
                Väntar
              </UBadge>
              <span class="text-xs text-muted">{{ formatTime(suggestion.created_at) }}</span>
            </div>
          </div>
        </template>

        <div class="space-y-4">
          <div>
            <div class="mb-1 text-xs uppercase tracking-wide text-muted">
              Inkommande SMS
            </div>
            <p class="whitespace-pre-wrap">{{ suggestion.incoming_message }}</p>
          </div>

          <div v-if="suggestion.approved === null">
            <div class="mb-1 text-xs uppercase tracking-wide text-muted">
              Föreslaget svar
            </div>
            <UTextarea v-model="drafts[suggestion.id]" :rows="3" class="w-full" />
            <div class="mt-3 flex gap-2">
              <UButton
                icon="i-lucide-send"
                label="Godkänn och skicka"
                :loading="savingId === suggestion.id"
                @click="decide(suggestion, true)"
              />
              <UButton
                variant="outline"
                color="error"
                icon="i-lucide-x"
                label="Avvisa"
                :loading="savingId === suggestion.id"
                @click="decide(suggestion, false)"
              />
            </div>
          </div>

          <div v-else>
            <div class="mb-1 text-xs uppercase tracking-wide text-muted">
              AI-förslag
            </div>
            <p class="text-muted">{{ suggestion.ai_suggested_response }}</p>
          </div>
        </div>
      </UCard>
    </div>
  </div>
</template>
