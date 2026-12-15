<script setup lang="ts">
definePageMeta({ layout: 'default' })

import { h, resolveComponent, type Component } from 'vue'
import type { ColumnDef } from '@tanstack/vue-table'
import { playerFullName } from '~/utils'
import FriendsListModal from '~/components/players/FriendsListModal.vue'
import PlayersDeleteModal from '~/components/players/DeletePlayerModal.vue'
import MessagesModal from '~/components/players/MessagesModal.vue'
import PlayerSearchModal from '~/components/players/PlayerSearchModal.vue'

interface Player {
  id: string
  first_name: string
  last_name: string | null
  phone: string
  elo: number
  is_active: boolean
  total_matches_played: number
  profile_image_url?: string | null
  has_profile_image?: boolean
}

const players = ref<Player[]>([])
const isLoading = ref(false)
const search = ref('')
const sorting = ref<{ id: string; desc: boolean }[]>([])
const showAddModal = ref(false)
const showEditModal = ref(false)
const deleteModal = ref()
const deleteData = ref<{ id: string; name: string }>()
const messagesModalRef = ref()
const selectedPlayerForMessages = ref<Player | null>(null)
const friendsModal = ref()
const playerSearchModal = ref()
const friendsPlayer = ref<{ id: string; first_name: string; last_name: string | null; elo: number }>({ id: '', first_name: '', last_name: null, elo: 0 })
const newPlayer = ref<{ first_name: string; last_name: string; phone: string; elo: number; profile_image_url: string | null }>({ first_name: '', last_name: '', phone: '', elo: 1200, profile_image_url: null })
const editData = reactive({ id: '', first_name: '', last_name: '', phone: '', elo: 1200, is_active: true, profile_image_url: null as string | null, has_profile_image: false })

const columns: ColumnDef<Player>[] = [
  {
    accessorFn: (row: Player) => playerFullName(row),
    id: 'name',
    enableSorting: true,
    header: ({ column }) => h(resolveComponent('UButton'), {
      variant: 'ghost',
      onClick: () => { column.toggleSorting() },
      label: 'Namn',
      trailingIcon: column.getIsSorted() === 'asc'
        ? 'i-lucide-arrow-up'
        : column.getIsSorted() === 'desc'
          ? 'i-lucide-arrow-down'
          : 'i-lucide-arrow-up-down'
    }),
    cell: ({ row }) => h('div', { class: 'flex items-center gap-2' }, [
      h(resolveComponent('UAvatar') as Component, {
        src: row.original.has_profile_image ? `/api/admin/players/${row.original.id}/image` : undefined,
        alt: playerFullName(row.original),
        size: 'sm'
      }),
      h('span', playerFullName(row.original))
    ])
  },
  {
    accessorKey: 'phone',
    enableSorting: true,
    header: ({ column }) => h(resolveComponent('UButton'), {
      variant: 'ghost',
      onClick: () => column.toggleSorting(),
      label: 'Telefon',
      trailingIcon: column.getIsSorted() === 'asc'
        ? 'i-lucide-arrow-up'
        : column.getIsSorted() === 'desc'
          ? 'i-lucide-arrow-down'
          : 'i-lucide-arrow-up-down'
    })
  },
  {
    accessorKey: 'elo',
    enableSorting: true,
    header: ({ column }) => h(resolveComponent('UButton'), {
      variant: 'ghost',
      onClick: () => column.toggleSorting(),
      label: 'ELO',
      trailingIcon: column.getIsSorted() === 'asc'
        ? 'i-lucide-arrow-up'
        : column.getIsSorted() === 'desc'
          ? 'i-lucide-arrow-down'
          : 'i-lucide-arrow-up-down'
    })
  },
  {
    accessorKey: 'is_active',
    enableSorting: true,
    header: ({ column }) => h(resolveComponent('UButton'), {
      variant: 'ghost',
      onClick: () => column.toggleSorting(),
      label: 'Status',
      trailingIcon: column.getIsSorted() === 'asc'
        ? 'i-lucide-arrow-up'
        : column.getIsSorted() === 'desc'
          ? 'i-lucide-arrow-down'
          : 'i-lucide-arrow-up-down'
    }),
    cell: ({ row }) => h(resolveComponent('UBadge'), {
      color: row.original.is_active ? 'success' : 'error',
      variant: 'subtle',
      size: 'xs'
    }, () => row.original.is_active ? 'Aktiv' : 'Inaktiv')
  },
  {
    accessorKey: 'total_matches_played',
    enableSorting: true,
    header: ({ column }) => h(resolveComponent('UButton'), {
      variant: 'ghost',
      onClick: () => column.toggleSorting(),
      label: 'Matcher',
      trailingIcon: column.getIsSorted() === 'asc'
        ? 'i-lucide-arrow-up'
        : column.getIsSorted() === 'desc'
          ? 'i-lucide-arrow-down'
          : 'i-lucide-arrow-up-down'
    }),
    cell: ({ row }) => row.original.total_matches_played || 0
  },
  {
    accessorKey: 'actions',
    header: '',
    cell: ({ row }: any) => h('div', { class: 'flex gap-2' }, [
      h(resolveComponent('UButton') as Component, {
        icon: 'i-lucide-mail',
        variant: 'ghost',
        size: 'xs',
        title: 'Meddelanden',
        onClick: () => openMessagesModal(row)
      }),
      h(resolveComponent('UButton') as Component, {
        icon: 'i-lucide-users',
        variant: 'ghost',
        size: 'xs',
        onClick: () => openFriendsModal(row)
      }),
      h(resolveComponent('UButton') as Component, {
        label: 'Redigera',
        variant: 'outline',
        size: 'xs',
        onClick: () => openEditModal(row)
      }),
      h(resolveComponent('UButton') as Component, {
        icon: 'i-lucide-trash-2',
        variant: 'ghost',
        color: 'error',
        size: 'xs',
        onClick: () => openDeleteModal(row)
      })
    ])
  }
]

let searchTimeout: NodeJS.Timeout

async function loadPlayers() {
  isLoading.value = true
  const params = new URLSearchParams()
  if (search.value) params.set('search', search.value)
  if (sorting.value.length > 0) {
    const s = sorting.value[0]
    if (s) {
      const keyToColumn: Record<string, string> = {
        name: 'last_name',
        phone: 'phone',
        elo: 'elo',
        is_active: 'is_active',
        total_matches_played: 'total_matches_played'
      }
      params.set('sort', keyToColumn[s.id] ?? 'last_name')
      params.set('direction', s.desc ? 'desc' : 'asc')
    }
  }
  try {
    const result = await $fetch<{ players: Player[] }>(`/api/admin/players?${params.toString()}`)
    if (result?.players) {
      players.value = result.players
    }
  } finally {
    isLoading.value = false
  }
}

function debouncedSearch() {
  clearTimeout(searchTimeout)
  searchTimeout = setTimeout(loadPlayers, 300)
}

function onCourt22PlayerSelected(player: {
  displayName: string
  firstName: string
  lastName: string
  phoneNumber: string | null
  profileImage: string | null
} | null) {
  if (!player) return
  newPlayer.value.first_name = player.firstName || player.displayName || ''
  newPlayer.value.last_name = player.lastName || ''
  newPlayer.value.profile_image_url = player.profileImage || null
  if (player.phoneNumber) {
    const digits = player.phoneNumber.replace(/\D/g, '')
    newPlayer.value.phone = player.phoneNumber.startsWith('+')
      ? player.phoneNumber
      : digits.length >= 8
        ? `+${digits}`
        : player.phoneNumber
  }
}

async function addPlayer() {
  await $fetch('/api/admin/players', {
    method: 'POST',
    body: {
      first_name: newPlayer.value.first_name,
      last_name: newPlayer.value.last_name || null,
      phone: newPlayer.value.phone,
      elo: newPlayer.value.elo,
      profile_image_url: newPlayer.value.profile_image_url
    }
  })
  showAddModal.value = false
  newPlayer.value = { first_name: '', last_name: '', phone: '', elo: 1200, profile_image_url: null }
  loadPlayers()
}

function openDeleteModal(row: any) {
  const player = row.original || row
  deleteData.value = { id: player.id, name: playerFullName(player) }
  deleteModal.value?.openModal(deleteData.value)
}

function editPlayer(row: any) {
  const player = row.original || row
  editData.id = String(player.id)
  editData.first_name = String(player.first_name || '')
  editData.last_name = player.last_name != null ? String(player.last_name) : ''
  editData.phone = player.phone != null ? String(player.phone) : ''
  editData.elo = player.elo != null ? Number(player.elo) : 1200
  editData.is_active = Boolean(player.is_active)
  editData.profile_image_url = player.profile_image_url ?? null
  editData.has_profile_image = Boolean(player.has_profile_image)
  showEditModal.value = true
}

function openEditModal(row: any) {
  editPlayer(row)
}

function openAddPlayerModal() {
  showAddModal.value = true
}

function closeAddPlayerModal() {
  showAddModal.value = false
}

function closeEditModal() {
  showEditModal.value = false
}

function openFriendsModal(row: any) {
  const player = row.original || row
  friendsPlayer.value = {
    id: String(player.id),
    first_name: String(player.first_name || ''),
    last_name: player.last_name != null ? String(player.last_name) : null,
    elo: Number(player.elo) || 0
  }
  friendsModal.value?.openModal(friendsPlayer.value)
}

function openMessagesModal(row: any) {
  const player = row.original || row
  selectedPlayerForMessages.value = player
  messagesModalRef.value?.openModal(player)
}

async function saveEdit() {
  try {
    const payload: any = {
      first_name: editData.first_name,
      last_name: editData.last_name || null,
      phone: editData.phone || null,
      elo: editData.elo,
      is_active: editData.is_active,
      profile_image_url: editData.profile_image_url
    }
    await $fetch(`/api/admin/players/${editData.id}`, {
      method: 'PUT',
      body: payload
    })
    showEditModal.value = false
    loadPlayers()
  } catch (err: any) {
    const message = err?.data?.message || err?.message || 'Okänt fel'
    alert('Kunde inte spara: ' + message)
  }
}

onMounted(loadPlayers)

watch(sorting, () => {
  loadPlayers()
}, { deep: true })
</script>

<template>
  <div class="p-6">
    <div class="flex justify-between items-center mb-6">
      <div>
        <h1 class="text-2xl font-bold">Spelare</h1>
        <p class="text-muted">Hantera spelare i systemet</p>
      </div>
      <UButton label="Lägg till spelare" icon="i-lucide-plus" @click="openAddPlayerModal" />
    </div>

    <div class="mb-4">
      <UInput v-model="search" @update:model-value="debouncedSearch" placeholder="Sök på namn eller telefon..."
        icon="i-lucide-search">
        <template #trailing>
          <UButton v-if="search" icon="i-lucide-x" variant="ghost" size="xs" @click="search = ''; loadPlayers()" />
        </template>
      </UInput>
    </div>

    <UCard>
      <LoadingState v-if="isLoading" label="Laddar spelare..." />
      <UTable v-else v-model:sorting="sorting" :data="players" :columns="columns" :row-key="(row: any) => row.id">
        
      </UTable>
      <div v-if="!isLoading && players.length === 0" class="text-center py-8 text-muted">
        Inga spelare hittades
      </div>
    </UCard>

    <UModal v-model:open="showAddModal" title="Lägg till spelare">
      <template #body>
        <div class="space-y-4">
          <div class="flex items-center justify-between gap-2 rounded-md border border-default p-3">
            <div class="text-sm">
              <div class="font-medium">Hämta från Court22</div>
              <div class="text-xs text-muted">Sök på namn och fyll i förnamn, efternamn och telefon</div>
            </div>
            <UButton
              icon="i-lucide-search"
              label="Sök spelare"
              variant="outline"
              size="sm"
              @click="playerSearchModal?.openModal()"
            />
          </div>
          <div v-if="newPlayer.profile_image_url" class="flex items-center gap-3">
            <img
              :src="newPlayer.profile_image_url"
              alt="Profilbild från Court22"
              class="h-12 w-12 rounded-full object-cover"
            >
            <span class="text-xs text-muted">Profilbilden sparas med spelaren.</span>
          </div>
          <UFormField label="Förnamn">
            <UInput v-model="newPlayer.first_name" placeholder="Förnamn" />
          </UFormField>
          <UFormField label="Efternamn">
            <UInput v-model="newPlayer.last_name" placeholder="Efternamn (valfritt)" />
          </UFormField>
          <UFormField label="Telefon">
            <UInput v-model="newPlayer.phone" placeholder="+46701234567" />
          </UFormField>
          <UFormField label="ELO">
            <UInput v-model="newPlayer.elo" type="number" placeholder="1200" />
          </UFormField>
        </div>
      </template>

      <template #footer>
        <UButton label="Avbryt" variant="outline" @click="closeAddPlayerModal" />
        <UButton label="Lägg till" color="primary" @click="addPlayer" />
      </template>
    </UModal>

    <UModal v-model:open="showEditModal" title="Redigera spelare">
      <template #body>
        <div class="space-y-4">
          <div v-if="editData.has_profile_image" class="flex items-center gap-3">
            <img
              :src="`/api/admin/players/${editData.id}/image`"
              alt="Profilbild"
              class="h-12 w-12 rounded-full object-cover"
            >
            <span class="text-xs text-muted">Profilbild</span>
          </div>
          <UFormField label="Förnamn">
            <UInput v-model="editData.first_name" placeholder="Förnamn" />
          </UFormField>
          <UFormField label="Efternamn">
            <UInput v-model="editData.last_name" placeholder="Efternamn (valfritt)" />
          </UFormField>
          <UFormField label="Telefon">
            <UInput v-model="editData.phone" placeholder="+46701234567" />
          </UFormField>
          <UFormField label="ELO">
            <UInput v-model="editData.elo" type="number" placeholder="1200" />
          </UFormField>
          <UFormField label="Aktiv">
            <USwitch v-model="editData.is_active" @click.stop />
          </UFormField>
        </div>
      </template>

      <template #footer>
        <UButton label="Avbryt" variant="outline" type="button" @click="closeEditModal" />
        <UButton label="Spara" color="primary" type="button" @click="saveEdit" />
      </template>
    </UModal>

    <PlayersDeleteModal ref="deleteModal" :player="deleteData" @deleted="loadPlayers" />
    <FriendsListModal ref="friendsModal" :player="friendsPlayer" />
    <MessagesModal v-if="selectedPlayerForMessages" ref="messagesModalRef" />
    <PlayerSearchModal ref="playerSearchModal" @update:model-value="onCourt22PlayerSelected" />
  </div>
</template>
