// Document offscreen : le service worker n'a pas accès au presse-papiers, il lui confie le texte à copier.
chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
  if (msg?.type !== 'mia:clip') return;
  const t = document.getElementById('t');
  t.value = msg.text;
  t.focus();
  t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* repli ci-dessous */ }
  if (ok) { respond({ ok }); return; }
  navigator.clipboard.writeText(msg.text).then(() => respond({ ok: true }), (e) => respond({ ok: false, error: String(e) }));
  return true;
});
