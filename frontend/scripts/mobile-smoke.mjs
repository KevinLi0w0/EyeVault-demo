import { chromium } from 'playwright-core'

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
const errors = []
page.on('pageerror', (error) => errors.push(`PAGEERROR: ${error.message}`))
const summary = await fetch('http://127.0.0.1:8000/api/records/summary').then((res) => res.json())
const reportId = summary.latestReport?.id || 1
for (const path of ['/dashboard', '/screening', `/analysis/${reportId}`]) {
  await page.goto(`http://127.0.0.1:5174${path}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyWidth: document.body.scrollWidth,
  }))
  console.log(path, metrics)
  await page.screenshot({ path: `/tmp/eyevault-mobile-${path.replaceAll('/', '-')}.png`, fullPage: true })
}
console.log('ERRORS:', JSON.stringify(errors.slice(0, 6), null, 2))
await browser.close()