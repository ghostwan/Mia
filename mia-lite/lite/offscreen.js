// Document invisible : un service worker n'a pas accès au presse-papiers, cette page copie pour lui.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.target !== 'lite-offscreen' || msg.type !== 'copy') return;
  const area = document.getElementById('t');
  area.value = msg.text;
  area.select();
  reply({ ok: document.execCommand('copy') });
});
