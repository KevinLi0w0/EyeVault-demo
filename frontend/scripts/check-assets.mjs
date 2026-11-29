import { chromium } from 'playwright-core'

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.on('response', (response) => {
  if (response.status() >= 400) {
    console.log('BAD', response.status(), response.url())
  }
})
page.on('pageerror', (error) => console.log('PAGEERROR', error.message))
await page.goto('http://127.0.0.1:5174/screening/logmar', { waitUntil: 'networkidle' })
await page.waitForTimeout(4000)
console.log('STATUS', await page.locator('body').innerText().then((text) => text.slice(-200)))
await browser.close()