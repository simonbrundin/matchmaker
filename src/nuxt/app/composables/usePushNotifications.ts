import { $fetch } from "ofetch";
import { computed, onMounted, ref } from "vue";

/**
 * Push-notiser i webbläsaren (Web Push).
 *
 * På iPhone fungerar push bara om appen ligger på hemskärmen (iOS 16.4+).
 * Därför finns `isIos`/`standalone` - inställningssidan förklarar kravet.
 */
export function usePushNotifications() {
  const permission = ref<NotificationPermission>("default");
  const subscribed = ref(false);
  const loading = ref(true);
  const error = ref<string | null>(null);

  /** Sant om webbläsaren kan ta emot push alls. */
  const supported = computed(
    () =>
      import.meta.client &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window,
  );

  /** Sant om appen ligger på hemskärmen (på iPhone krävs det för push). */
  const standalone = computed(
    () =>
      import.meta.client &&
      window.matchMedia("(display-mode: standalone)").matches,
  );

  /** Sant på iPhone och iPad. */
  const isIos = computed(
    () =>
      import.meta.client &&
      (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        // iPadOS 13+ säger att den är en Mac.
        (navigator.platform === "MacIntel" &&
          navigator.maxTouchPoints > 1)),
  );

  /** Registrerar service workern som tar emot push-meddelanden. */
  async function register(): Promise<ServiceWorkerRegistration | null> {
    if (!supported.value) return null;

    try {
      return await navigator.serviceWorker.register("/sw.js");
    } catch (err) {
      error.value = `Kunde inte registrera service workern: ${err}`;
      return null;
    }
  }

  /** Gör om en base64url-nyckel till bytes - formatet applicationServerKey vill ha. */
  function keyToBytes(key: string): ArrayBuffer {
    const padding = "=".repeat((4 - (key.length % 4)) % 4);
    const base64 = (key + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(base64);
    const bytes = new Uint8Array(raw.length);

    for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);

    return bytes.buffer as ArrayBuffer;
  }

  /** Läser ut aktuell status - tillstånd och om enheten är prenumererad. */
  async function refresh(): Promise<void> {
    loading.value = true;

    try {
      if (!supported.value) return;

      permission.value = Notification.permission;

      const registration = await register();
      if (!registration) return;

      subscribed.value = Boolean(
        await registration.pushManager.getSubscription(),
      );
    } catch {
      subscribed.value = false;
    } finally {
      loading.value = false;
    }
  }

  /** Slår på notiser - frågar om tillstånd och sparar prenumerationen. */
  async function enable(): Promise<boolean> {
    if (!supported.value) {
      error.value = "Webbläsaren stöder inte push.";
      return false;
    }

    error.value = null;

    try {
      const result = await Notification.requestPermission();
      permission.value = result;

      if (result !== "granted") {
        error.value = "Du måste tillåta notiser i webbläsaren.";
        return false;
      }

      const registration = await register();
      if (!registration) return false;

      const status = await $fetch<{ publicKey: string | null }>(
        "/api/admin/push/status",
      );
      if (!status.publicKey) {
        error.value = "Push är inte konfigurerat (VAPID-nycklar saknas).";
        return false;
      }

      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyToBytes(status.publicKey),
        });
      }

      await $fetch("/api/admin/push/subscribe", {
        method: "POST",
        body: subscription.toJSON(),
      });

      subscribed.value = true;
      return true;
    } catch (err) {
      error.value = `Kunde inte slå på notiser: ${err}`;
      return false;
    }
  }

  /** Slår av notiser - tar bort prenumerationen här och på servern. */
  async function disable(): Promise<void> {
    error.value = null;

    try {
      const registration = await register();
      const subscription = registration
        ? await registration.pushManager.getSubscription()
        : null;

      if (subscription) {
        await $fetch("/api/admin/push/unsubscribe", {
          method: "DELETE",
          body: { endpoint: subscription.endpoint },
        });
        await subscription.unsubscribe();
      }

      subscribed.value = false;
    } catch (err) {
      error.value = `Kunde inte slå av notiser: ${err}`;
    }
  }

  onMounted(refresh);

  return {
    supported,
    standalone,
    isIos,
    permission,
    subscribed,
    loading,
    error,
    refresh,
    enable,
    disable,
  };
}
