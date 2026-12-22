<script setup lang="ts">
definePageMeta({ layout: 'default' })

interface PushStatus {
  configured: boolean
  publicKey: string | null
  subscriptionCount: number
  databaseReady: boolean
}

interface PushTestResult {
  success: boolean
  configured: boolean
  total: number
  delivered: number
  failed: number
  removed: number
}

const { data: status, refresh: refreshStatus } = await useFetch<PushStatus>(
  '/api/admin/push/status',
  {
    default: () => ({
      configured: false,
      publicKey: null,
      subscriptionCount: 0,
      databaseReady: true,
    }),
  },
)

const {
  supported,
  standalone,
  isIos,
  permission,
  subscribed,
  loading,
  error,
  enable,
  disable,
} = usePushNotifications()

const message = ref('Hej från Matchmaker! Detta är ett testmeddelande.')
const sending = ref(false)
const testResult = ref<PushTestResult | null>(null)
const testError = ref<string | null>(null)

async function toggleNotifications(value: boolean) {
  if (value) {
    await enable()
  } else {
    await disable()
  }
  await refreshStatus()
}

async function sendTest() {
  sending.value = true
  testError.value = null
  testResult.value = null

  try {
    testResult.value = await $fetch<PushTestResult>('/api/admin/push/test', {
      method: 'POST',
      body: { message: message.value },
    })
  } catch (err: unknown) {
    const fetchError = err as { data?: { message?: string }; message?: string }
    testError.value =
      fetchError.data?.message || fetchError.message || 'Okänt fel'
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div class="p-6 max-w-3xl">
    <div class="mb-6">
      <h1 class="text-2xl font-bold">Notiser</h1>
      <p class="text-muted">
        Push-notiser till den här enheten via appen - ersätter Telegram.
      </p>
    </div>

    <UAlert
      v-if="!status?.configured"
      color="warning"
      variant="subtle"
      title="Push är inte konfigurerat"
      description="VAPID-nycklarna saknas i serverns miljö (NUXT_PUSH_VAPID_PUBLIC_KEY och NUXT_PUSH_VAPID_PRIVATE_KEY)."
      class="mb-4"
    />

    <UAlert
      v-if="status?.configured && !status.databaseReady"
      color="error"
      variant="subtle"
      title="Prenumerationerna kunde inte läsas"
      description="Tabellen push_subscriptions finns inte i databasen än - kör schemamigreringen."
      class="mb-4"
    />

    <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
      <UCard>
        <template #header>Den här enheten</template>

        <LoadingState v-if="loading" label="Kollar notisstatus..." />

        <div v-else class="space-y-4">
          <USwitch
            :model-value="subscribed"
            :disabled="
              !status?.configured ||
              !supported ||
              permission === 'denied' ||
              loading
            "
            label="Ta emot push-notiser"
            :description="
              supported
                ? 'Notiserna kommer till telefonen/datorn även när appen är stängd.'
                : 'Webbläsaren stöder inte push.'
            "
            @update:model-value="toggleNotifications"
          />

          <p v-if="permission === 'denied'" class="text-sm text-error">
            Notiser är blockerade för den här sajten i webbläsarens
            inställningar. Tillåt dem där och försök igen.
          </p>

          <p v-if="isIos && !standalone" class="text-sm text-muted">
            På iPhone måste appen ligga på hemskärmen för att ta emot notiser.
            Tryck på dela-knappen och välj "Lägg till på hemskärmen", öppna
            sedan appen därifrån.
          </p>

          <p v-if="error" class="text-sm text-error">{{ error }}</p>

          <div class="text-sm text-muted">
            Prenumererade enheter totalt:
            <span class="font-medium text-highlighted">{{
              status?.subscriptionCount ?? 0
            }}</span>
          </div>
        </div>

        <template #footer>
          <UButton variant="outline" @click="refreshStatus()">
            Uppdatera status
          </UButton>
        </template>
      </UCard>

      <UCard>
        <template #header>Skicka testnotis</template>

        <div class="space-y-4">
          <UFormField label="Meddelande">
            <UInput
              v-model="message"
              placeholder="Skriv ett testmeddelande..."
              :disabled="sending"
            />
          </UFormField>

          <UButton
            :loading="sending"
            :disabled="!status?.configured || sending"
            @click="sendTest"
          >
            Skicka testnotis
          </UButton>

          <UAlert
            v-if="testError"
            color="error"
            variant="subtle"
            :title="testError"
          />
          <UAlert
            v-else-if="testResult && testResult.delivered === 0"
            color="warning"
            variant="subtle"
            title="Ingen enhet är prenumererad"
            description="Slå på notiser på minst en enhet först."
          />
          <UAlert
            v-else-if="testResult"
            color="success"
            variant="subtle"
            :title="`Notis skickad till ${testResult.delivered} enhet(er)`"
            :description="
              testResult.failed > 0
                ? `${testResult.failed} misslyckades`
                : undefined
            "
          />
        </div>
      </UCard>
    </div>
  </div>
</template>
