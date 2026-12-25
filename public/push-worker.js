self.addEventListener("push", event => {
  const { title, body, tag } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, { body, tag, icon: "/rabbit-192.png" }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const agenda = windows.find(client => client.url === self.registration.scope);
    return agenda ? agenda.focus() : self.clients.openWindow(self.registration.scope);
  })());
});
