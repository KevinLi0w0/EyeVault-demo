import { chromium } from 'playwright-core'

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const errors = []
page.on('pageerror', (error) => errors.push(`PAGEERROR: ${error.message}`))
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(`CONSOLE: ${message.text()}`)
})
await page.goto('http://127.0.0.1:5174/training/1', { waitUntil: 'networkidle' })
await page.waitForTimeout(500)
await page.getByRole('button', { name: /开启训练/ }).click()
await page.waitForTimeout(37000)
console.log('BODY_END:', (await page.locator('body').innerText()).slice(-500).replace(/\n/g, ' | '))
await page.screenshot({ path: '/tmp/eyevault-training-done.png', fullPage: true })
const response = await page.request.get('http://127.0.0.1:5174/api/training')
console.log('TRAINING_API:', (await response.text()).slice(0, 400))
console.log('ERRORS:', JSON.stringify(errors.slice(0, 8), null, 2))
await browser.close()