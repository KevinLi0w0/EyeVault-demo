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

await page.goto('http://127.0.0.1:5174/dashboard', { waitUntil: 'networkidle' })
await page.goto('http://127.0.0.1:5174/training', { waitUntil: 'networkidle' })
await page.waitForTimeout(500)
await page.screenshot({ path: '/tmp/eyevault-training.png', fullPage: true })
console.log('TRAINING:', (await page.locator('body').innerText()).slice(-420).replace(/\n/g, ' | '))

await page.goto('http://127.0.0.1:5174/training/1', { waitUntil: 'networkidle' })
await page.waitForTimeout(800)
await page.screenshot({ path: '/tmp/eyevault-training-prep.png', fullPage: true })
await page.getByRole('button', { name: /开启训练/ }).click()
await page.waitForTimeout(2200)
await page.screenshot({ path: '/tmp/eyevault-training-run.png', fullPage: true })
console.log('TRAINING_RUN:', (await page.locator('body').innerText()).slice(-220).replace(/\n/g, ' | '))

await page.goto('http://127.0.0.1:5174/records', { waitUntil: 'networkidle' })
await page.waitForTimeout(600)
await page.screenshot({ path: '/tmp/eyevault-records.png', fullPage: true })
console.log('RECORDS:', (await page.locator('body').innerText()).slice(-360).replace(/\n/g, ' | '))

await page.goto('http://127.0.0.1:5174/settings', { waitUntil: 'networkidle' })
await page.waitForTimeout(600)
await page.screenshot({ path: '/tmp/eyevault-settings.png', fullPage: true })
console.log('SETTINGS:', (await page.locator('body').innerText()).slice(-320).replace(/\n/g, ' | '))

console.log('ERRORS:', JSON.stringify(errors.slice(0, 10), null, 2))
await browser.close()