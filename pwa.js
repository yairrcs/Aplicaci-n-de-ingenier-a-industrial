// Instalación, modo sin internet y almacenamiento persistente.
{
  const b = document.getElementById('inst'); let ev = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ev = e; b.hidden = false; });
  addEventListener('appinstalled', () => { b.hidden = true; });
  b.addEventListener('click', async () => { if (!ev) return; ev.prompt(); await ev.userChoice; ev = null; b.hidden = true; });
  navigator.serviceWorker?.register('sw.js').catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
}
