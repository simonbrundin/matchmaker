// Service worker för push-notiser från Matchmaker.
//
// Workeren gör två saker: visar en notis när ett push-meddelande kommer och
// öppnar rätt sida när notisen klickas. Den fångar inga anrop - appen laddas
// som vanligt.
//
// På iPhone krävs att appen ligger på hemskärmen (iOS 16.4+), annars ger
// Safari ingen push alls.

self.addEventListener("push", (event) => {
  let data = {};

  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }

  const title = data.title || "Matchmaker";
  const body = data.body || "";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/favicon.ico",
      badge: "/favicon.ico",
      data: { url: data.url || "/admin" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const url = event.notification.data?.url || "/admin";

  if (/^https?:\/\//.test(url)) {
    event.waitUntil(self.clients.openWindow(url));
    return;
  }

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if ("focus" in client) {
            if ("navigate" in client) client.navigate(url);
            return client.focus();
          }
        }

        return self.clients.openWindow(url);
      }),
  );
});
