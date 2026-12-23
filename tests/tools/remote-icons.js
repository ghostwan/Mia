// Écrit les icônes de l'application web « Mia à distance » (native/remote/icon-192.png et icon-512.png) :
// le logo de Mia avec la pastille verte de session à distance. À relancer si le logo change : node tools/remote-icons.js
const path = require('path');
const { chromium } = require('playwright');

const svg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48">
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#5b21d6"/></linearGradient>
<rect width="48" height="48" rx="11" fill="url(#g)"/>
<path transform="translate(4.8 5.6) scale(1.6)" fill="#fff" d="M12 3.5 13.8 9 19.5 11 13.8 13 12 18.5 10.2 13 4.5 11 10.2 9Z"/>
<circle cx="37" cy="37" r="9" fill="#fff"/><circle cx="37" cy="37" r="6.6" fill="#12b886"/></svg>`;

(async () => {
  const browser = await chromium.launch();
  for (const size of [192, 512]) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<body style="margin:0">${svg(size)}</body>`);
    await page.screenshot({ path: path.join(__dirname, `../../native/remote/icon-${size}.png`), omitBackground: true });
    await page.close();
  }
  await browser.close();
})();
