// tools/export/browser_pull.mjs — tools/shot.mjs script used by `export.mjs --browser`.
// The page (export.html?auto=...) runs the export; this script waits for window.__result and copies the
// finished ZIP out of the page in base64 pieces into the file named by VANSIM_EXPORT_ZIP.
// Prints one line "EXPORT_RESULT <json>" for the caller.
import fs from 'node:fs';

const CHUNK = 3 * 1024 * 1024; // a multiple of 3 bytes: every base64 piece decodes on its own
const POLL_MS = 1000;

export default async (page, ctx) => {
  const out = process.env.VANSIM_EXPORT_ZIP;
  const deadline = Date.now() + (Number(process.env.VANSIM_EXPORT_TIMEOUT_MS) || 30 * 60 * 1000);
  while (!(await page.evaluate(() => window.__result !== undefined))) {
    if (Date.now() > deadline) throw new Error('export in the browser timed out');
    await ctx.sleep(POLL_MS);
  }
  const result = await page.evaluate(() => window.__result);
  if (result && result.ok && out) {
    const fd = fs.openSync(out, 'w');
    try {
      for (let o = 0; o < result.zipBytes; o += CHUNK) {
        const b64 = await page.evaluate((a, b) => window.__zipChunk(a, b), o, CHUNK);
        fs.writeSync(fd, Buffer.from(b64, 'base64'));
      }
    } finally {
      fs.closeSync(fd);
    }
  }
  console.log('EXPORT_RESULT ' + JSON.stringify(result));
};
