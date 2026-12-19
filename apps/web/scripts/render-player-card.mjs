import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const directory = new URL('../web/public/share-cards/', import.meta.url);
const browser = await chromium.launch({executablePath:process.env.VIRELO_TEST_CHROMIUM});
try {
  const page = await browser.newPage({viewport:{width:1200,height:630}, deviceScaleFactor:1});
  await page.route(/^https?:/, route=>route.abort());
  await page.goto(new URL('player-card.html',import.meta.url).href);
  await page.evaluate(async()=>{
    await document.fonts.ready;
    await document.querySelector('img').decode();
    if (!document.fonts.check('760 97px Inter')) throw Error('Missing bundled Inter');
  });
  await mkdir(directory,{recursive:true});
  const path = fileURLToPath(new URL('virelo-web-v1.png',directory));
  const png = await page.screenshot({path});
  assert.equal(png.readUInt32BE(16),1200);
  assert.equal(png.readUInt32BE(20),630);
  assert.ok(png.length < 1024*1024);
  console.log('Rendered Web player preview:',png.length,'bytes');
} finally {
  await browser.close();
}
