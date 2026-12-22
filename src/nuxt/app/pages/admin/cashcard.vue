<script setup lang="ts">
definePageMeta({ layout: 'default' })

interface GatewayDeviceStatus {
  name: string | null
  state: string | null
  lastSeen: string | null
  online: boolean
}

interface SmsGatewayStatus {
  hasConnection?: boolean
  connectionError?: string
  gatewayOnline?: boolean
  pendingMessages?: number
  device?: GatewayDeviceStatus | null
}

interface CashcardPackage {
  packageName: string | null
  minutesSms: string | null
  validUntil: string
  receivedAt: string
  daysRemaining: number
}

const config = ref<{
  phone_number: string
  check_command: string
  shortcode: string
} | null>(null)

const balance = ref<{
  balance: number
  currency: string
  checked_at: string
  raw_response: string | null
} | null>(null)

const isLoading = ref(true)
const isSaving = ref(false)
const isChecking = ref(false)
const isManualEntry = ref(false)
const saveMessage = ref('')
const checkMessage = ref('')
const manualBalance = ref('')
const manualCurrency = ref('SEK')
const topupCode = ref('')
const isToppingUp = ref(false)
const topupMessage = ref('')
const gatewayStatus = ref<SmsGatewayStatus | null>(null)
const packageInfo = ref<CashcardPackage | null>(null)
const isCheckingPackage = ref(false)
const packageMessage = ref('')

const tankaLycaPackages = [
  {
    label: 'Fast Pris 59 kr – fria samtal & SMS (30 dagar)',
    url: 'https://tankalyca.se/fastpris-nationell',
  },
  {
    label: 'Fast Pris 85 kr – 4 GB + fria samtal & SMS (30 dagar)',
    url: 'https://tankalyca.se/fastpris-smart-m',
  },
  {
    label: 'Saldo 50 kr – giltigt 365 dagar',
    url: 'https://tankalyca.se/standard-50',
  },
]
const ALL_PACKAGES_URL = 'https://tankalyca.se/paket'

const form = ref({
  phone_number: '',
  check_command: '',
  shortcode: ''
})

async function loadData() {
  isLoading.value = true
  try {
    const data: any = await $fetch('/api/admin/cashcard/balance')
    if (data?.config) {
      config.value = data.config
      form.value = {
        phone_number: data.config.phone_number || '',
        check_command: data.config.check_command || '',
        shortcode: data.config.shortcode || ''
      }
    }
    if (data?.balance) {
      balance.value = data.balance
    }
    packageInfo.value = data?.package ?? null
  } catch (e) {
    console.error('Failed to load cashcard data:', e)
  } finally {
    isLoading.value = false
  }
}

async function saveConfig() {
  isSaving.value = true
  saveMessage.value = ''
  try {
    await $fetch('/api/admin/cashcard/config', {
      method: 'PUT',
      body: form.value
    })
    saveMessage.value = 'Inställningar sparade!'
    await loadData()
  } catch (e: any) {
    saveMessage.value = `Fel: ${e.message || 'Kunde inte spara'}`
  } finally {
    isSaving.value = false
  }
}

async function checkBalance() {
  checkMessage.value = ''
  await loadSmsStatus()

  if (
    gatewayStatus.value?.hasConnection &&
    gatewayStatus.value?.gatewayOnline === false
  ) {
    checkMessage.value = offlineGatewayMessage()
    return
  }

  isChecking.value = true
  const previousCheckedAt = balance.value?.checked_at ?? null

  try {
    const data: any = await $fetch('/api/admin/cashcard/check', {
      method: 'POST',
    })
    checkMessage.value = data.message || 'Saldo-förfrågan skickad!'

    const updated = await pollForBalanceUpdate(previousCheckedAt)
    await loadSmsStatus()

    if (updated) {
      checkMessage.value = 'Saldo uppdaterat!'
    } else if (gatewayStatus.value?.gatewayOnline === false) {
      checkMessage.value = offlineGatewayMessage()
    } else {
      checkMessage.value = `${checkMessage.value} Inget svar från Lyca än – försök igen om en stund.`
    }
  } catch (e: any) {
    checkMessage.value = `Fel: ${e.message || 'Kunde inte skicka förfrågan'}`
  } finally {
    isChecking.value = false
  }
}

async function checkPackage() {
  packageMessage.value = ''
  await loadSmsStatus()

  if (
    gatewayStatus.value?.hasConnection &&
    gatewayStatus.value?.gatewayOnline === false
  ) {
    packageMessage.value = offlineGatewayMessage()
    return
  }

  isCheckingPackage.value = true
  const previousReceivedAt = packageInfo.value?.receivedAt ?? null

  try {
    const data: any = await $fetch('/api/admin/cashcard/package', {
      method: 'POST',
    })
    packageMessage.value = data.message || 'Paketstatus begärd...'

    const updated = await pollForPackageUpdate(previousReceivedAt)
    await loadSmsStatus()

    if (updated) {
      packageMessage.value = 'Paketstatus uppdaterad!'
    } else if (gatewayStatus.value?.gatewayOnline === false) {
      packageMessage.value = offlineGatewayMessage()
    } else {
      packageMessage.value = `${packageMessage.value} Inget paketsvar från Lyca än – försök igen om en stund.`
    }
  } catch (e: any) {
    packageMessage.value = `Fel: ${e.data?.message || e.message || 'Kunde inte hämta paketstatus'}`
  } finally {
    isCheckingPackage.value = false
  }
}

async function pollForPackageUpdate(
  previousReceivedAt: string | null,
  attempts = 16,
): Promise<boolean> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2500))
    try {
      const data: any = await $fetch('/api/admin/cashcard/balance')
      if (data?.package && data.package.receivedAt !== previousReceivedAt) {
        packageInfo.value = data.package
        return true
      }
    } catch (error) {
      console.error('Kunde inte hämta paketstatus:', error)
    }
  }
  return false
}

function formatPackageDate(value: string): string {
  const parsed = new Date(`${value}T12:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return value
  return new Intl.DateTimeFormat('sv-SE', {
    dateStyle: 'long',
    timeZone: 'Europe/Stockholm',
  }).format(parsed)
}

async function submitManualBalance() {
  if (!manualBalance.value) return
  isManualEntry.value = true
  try {
    await $fetch('/api/admin/cashcard/balance', {
      method: 'POST',
      body: {
        balance: parseFloat(manualBalance.value),
        currency: manualCurrency.value,
        raw_response: `Manuell inmatning: ${manualBalance.value} ${manualCurrency.value}`
      }
    })
    manualBalance.value = ''
    await loadData()
    checkMessage.value = 'Saldo sparat!'
  } catch (e: any) {
    checkMessage.value = `Fel: ${e.message || 'Kunde inte spara'}`
  } finally {
    isManualEntry.value = false
  }
}

onMounted(() => {
  void loadData()
  void loadSmsStatus()
})

async function loadSmsStatus() {
  try {
    gatewayStatus.value = await $fetch<SmsGatewayStatus>(
      '/api/admin/sms/status',
    )
  } catch (error) {
    console.error('Kunde inte hämta SMS-gateway-status:', error)
  }
}

function formatLastSeen(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return new Intl.DateTimeFormat('sv-SE', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(parsed)
}

function offlineGatewayMessage(): string {
  const device = gatewayStatus.value?.device
  const seen = device?.lastSeen ? formatLastSeen(device.lastSeen) : null
  const pending = gatewayStatus.value?.pendingMessages
  const pendingText = pending && pending > 0 ? ` ${pending} SMS väntar i kön.` : ''
  return `SMS-gateway-telefonen verkar offline${seen ? ` (senast sedd ${seen})` : ''}. Öppna SMS Gateway-appen på telefonen (SSE Only / Online) så skickas väntande SMS.${pendingText}`
}

function isErrorMessage(message: string): boolean {
  return (
    message.startsWith('Fel') ||
    message.startsWith('SMS-gateway') ||
    message.includes('Inget svar') ||
    message.includes('Inget paketsvar')
  )
}

function openExternal(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer')
}

async function pollForBalanceUpdate(
  previousCheckedAt: string | null,
  attempts = 6,
): Promise<boolean> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 3000))
    try {
      const data: any = await $fetch('/api/admin/cashcard/balance')
      if (data?.balance && data.balance.checked_at !== previousCheckedAt) {
        balance.value = data.balance
        return true
      }
    } catch (error) {
      console.error('Kunde inte hämta saldo:', error)
    }
  }
  return false
}

async function waitForBalanceUpdate(
  previousCheckedAt: string | null,
): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 4000))
  try {
    await $fetch('/api/admin/cashcard/check', { method: 'POST' })
  } catch (error) {
    console.error('Kunde inte begära saldokontroll:', error)
  }

  const updated = await pollForBalanceUpdate(previousCheckedAt)
  await loadSmsStatus()

  if (updated) {
    topupMessage.value = 'Klart! Saldot är uppdaterat.'
    void checkPackage()
  } else if (gatewayStatus.value?.gatewayOnline === false) {
    topupMessage.value = offlineGatewayMessage()
  } else {
    topupMessage.value =
      'Värdekoden är skickad, men saldot har inte uppdaterats automatiskt än – tryck "Kolla saldo" om en stund.'
  }
}

async function submitTopup() {
  if (!topupCode.value.trim()) {
    topupMessage.value = 'Klistra in värdekoden från TankaLyca-SMS:et först.'
    return
  }

  topupMessage.value = ''
  await loadSmsStatus()

  if (
    gatewayStatus.value?.hasConnection &&
    gatewayStatus.value?.gatewayOnline === false
  ) {
    topupMessage.value = offlineGatewayMessage()
    return
  }

  isToppingUp.value = true
  const previousCheckedAt = balance.value?.checked_at ?? null

  try {
    const data: any = await $fetch('/api/admin/cashcard/topup', {
      method: 'POST',
      body: { code: topupCode.value },
    })
    topupCode.value = ''
    topupMessage.value = data.message || 'Värdekoden skickad!'
    void waitForBalanceUpdate(previousCheckedAt)
  } catch (e: any) {
    topupMessage.value = `Fel: ${e.data?.message || e.message || 'Kunde inte lösa in värdekoden'}`
  } finally {
    isToppingUp.value = false
  }
}
</script>

<template>
  <div class="p-6">
    <div class="mb-8">
      <h1 class="text-2xl font-bold">Kontantkort</h1>
      <p class="text-muted">Hantera Lyca Mobile-inställningar och saldo</p>
    </div>

    <div
      v-if="gatewayStatus?.hasConnection && gatewayStatus.gatewayOnline === false"
      class="mb-6 rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-3 text-sm"
    >
      ⚠️ {{ offlineGatewayMessage() }}
    </div>
    <p
      v-else-if="gatewayStatus?.hasConnection && gatewayStatus.gatewayOnline"
      class="mb-6 text-sm text-green-600"
    >
      ✅ SMS-gateway online{{ gatewayStatus.device?.name ? ` (${gatewayStatus.device.name})` : '' }}<span v-if="gatewayStatus.pendingMessages"> – {{ gatewayStatus.pendingMessages }} väntande SMS</span>
    </p>

    <!-- Active package -->
    <UCard class="mb-6">
      <template #header>📦 Aktivt paket – fria SMS</template>
      <div v-if="packageInfo" class="space-y-2">
        <div class="flex flex-wrap items-baseline gap-3">
          <span
            class="text-3xl font-bold"
            :class="packageInfo.daysRemaining <= 3 ? 'text-red-500' : 'text-primary'"
          >
            {{ packageInfo.daysRemaining }} {{ packageInfo.daysRemaining === 1 ? 'dag' : 'dagar' }} kvar
          </span>
          <span class="text-sm text-muted">
            Giltigt t.o.m. {{ formatPackageDate(packageInfo.validUntil) }}
          </span>
        </div>
        <p v-if="packageInfo.packageName" class="text-sm">
          <strong>Paket:</strong> {{ packageInfo.packageName }}<span v-if="packageInfo.minutesSms"> – {{ packageInfo.minutesSms }}</span>
        </p>
        <p class="text-xs text-muted">
          Status hämtad: {{ formatLastSeen(packageInfo.receivedAt) }}
        </p>
      </div>
      <p v-else class="text-sm text-muted">
        Ingen paketstatus hämtad än – klicka på “Hämta paketstatus”.
      </p>
      <div class="mt-4 flex flex-wrap items-center gap-3">
        <UButton
          :loading="isCheckingPackage"
          icon="i-lucide-refresh-cw"
          label="Hämta paketstatus"
          @click="checkPackage"
        />
        <p
          v-if="packageMessage"
          class="text-sm"
          :class="isErrorMessage(packageMessage) ? 'text-red-500' : 'text-green-500'"
        >
          {{ packageMessage }}
        </p>
      </div>
    </UCard>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <!-- Settings Card -->
      <UCard>
        <template #header>Inställningar</template>
        <LoadingState v-if="isLoading" label="Laddar..." />
        <div v-else class="space-y-4">
          <UFormField label="Ditt Lyca-nummer" help="Telefonnumret som är kopplat till kontantkortet">
            <UInput v-model="form.phone_number" placeholder="+46 769 734 169" />
          </UFormField>
          
          <UFormField label="Kommando" help="SMS-kommandot för att kolla saldo (t.ex. SALDO)">
            <UInput v-model="form.check_command" placeholder="SALDO" />
          </UFormField>
          
          <UFormField label="Shortcode" help="Numret dit SMS:et skickas (t.ex. 1750)">
            <UInput v-model="form.shortcode" placeholder="1750" />
          </UFormField>
          
          <div class="flex flex-wrap items-center gap-4 pt-4">
            <UButton :loading="isSaving" @click="saveConfig">
              Spara inställningar
            </UButton>
            <UButton :loading="isChecking" variant="outline" @click="checkBalance">
              💳 Kolla saldo
            </UButton>
          </div>
          
          <p v-if="saveMessage" class="text-sm" :class="isErrorMessage(saveMessage) ? 'text-red-500' : 'text-green-500'">
            {{ saveMessage }}
          </p>
          <p v-if="checkMessage" class="text-sm" :class="isErrorMessage(checkMessage) ? 'text-red-500' : 'text-green-500'">
            {{ checkMessage }}
          </p>
        </div>
      </UCard>

      <!-- Current Balance Card -->
      <UCard>
        <template #header>Kontant saldo</template>
        <LoadingState v-if="isLoading" label="Laddar..." />
        <div v-else-if="balance">
          <div class="text-4xl font-bold text-primary mb-4">
            {{ balance.balance.toFixed(2) }} {{ balance.currency }}
          </div>
          <p class="text-sm text-muted mb-2">
            Kontrollerat: {{ new Date(balance.checked_at).toLocaleString('sv-SE') }}
          </p>
          <div v-if="balance.raw_response" class="mt-4 p-3 bg-muted rounded text-xs font-mono">
            <strong>Rådata:</strong> {{ balance.raw_response }}
          </div>
        </div>
        <div v-else class="text-muted">
          <p>Ingen saldodata ännu.</p>
          <p class="text-sm mt-1">Använd manuell inmatning nedan.</p>
        </div>

        <!-- Manual Balance Entry -->
        <div class="mt-6 pt-4 border-t">
          <h3 class="text-sm font-medium mb-2">Manuell inmatning</h3>
          <p class="text-xs text-muted mb-3">
            Kolla ditt saldo på Lyca-appen eller via *102# och mata in här.
          </p>
          <div class="flex gap-2">
            <UInput
              v-model="manualBalance"
              type="number"
              step="0.01"
              placeholder="Saldo (t.ex. 150.00)"
              class="w-40"
            />
            <USelect
              v-model="manualCurrency"
              :items="[{ label: 'SEK', value: 'SEK' }]"
              class="w-24"
            />
            <UButton :loading="isManualEntry" @click="submitManualBalance">
              Spara
            </UButton>
          </div>
        </div>
      </UCard>
    </div>

    <!-- Top up with TankaLyca -->
    <UCard class="mt-6">
      <template #header>💳 Fyll på med TankaLyca</template>
      <div class="space-y-5">
        <div>
          <h3 class="text-sm font-medium mb-2">1. Köp värdebevis med Swish</h3>
          <p class="text-sm text-muted mb-3">
            Öppna TankaLyca, ange ditt Swish-nummer och godkänn betalningen i Swish-appen.
            PIN-koden skickas via SMS till ditt Swish-nummer.
          </p>
          <div class="flex flex-wrap gap-2">
            <UButton
              v-for="pkg in tankaLycaPackages"
              :key="pkg.url"
              variant="outline"
              icon="i-lucide-external-link"
              :label="pkg.label"
              @click="openExternal(pkg.url)"
            />
            <UButton
              variant="ghost"
              icon="i-lucide-list"
              label="Alla paket"
              @click="openExternal(ALL_PACKAGES_URL)"
            />
          </div>
        </div>

        <div class="border-t pt-4">
          <h3 class="text-sm font-medium mb-2">2. Lös in PIN-koden</h3>
          <p class="text-sm text-muted mb-3">
            Klistra in PIN-koden från SMS:et. Appen skickar
            <code class="bg-muted px-1 rounded">TOPUP &lt;PIN&gt;</code>
            till {{ form.shortcode || '3535' }} via SMS-gatewayen och uppdaterar saldot.
          </p>
          <div class="flex flex-wrap gap-2">
            <UInput
              v-model="topupCode"
              placeholder="Värdekod / PIN"
              class="min-w-[220px]"
              :disabled="isToppingUp"
              @keyup.enter="submitTopup"
            />
            <UButton :loading="isToppingUp" icon="i-lucide-send" @click="submitTopup">
              Lös in värdekod
            </UButton>
          </div>
          <p
            v-if="topupMessage"
            class="text-sm mt-3"
            :class="isErrorMessage(topupMessage) ? 'text-red-500' : 'text-green-500'"
          >
            {{ topupMessage }}
          </p>
        </div>
      </div>
    </UCard>

    <!-- Webhook Info -->
    <UCard class="mt-6">
      <template #header>📡 Automatisk uppdatering</template>
      <p class="text-sm text-muted mb-2">
        För automatisk uppdatering behöver SMS Gateway-appen en webhook. 
        Detta kräver antingen ngrok eller en publik server.
      </p>
      <p class="text-xs text-muted">
        Webhook-URL: <code class="bg-muted px-1 rounded">https://din-server/api/webhook/sms</code>
      </p>
    </UCard>
  </div>
</template>
