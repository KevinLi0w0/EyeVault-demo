import { chromium } from 'playwright-core'

const executablePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const errors = []
page.on('pageerror', (error) => errors.push(`PAGEERROR: ${error.message}`))
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(`CONSOLE: ${message.text()}`)
})

await page.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' })
await page.screenshot({ path: '/tmp/eyevault-onboarding.png', fullPage: true })
console.log('ONBOARDING:', (await page.locator('body').innerText()).slice(0, 160).replace(/\n/g, ' | '))

await page.getByRole('button', { name: /使用演示画像进入/ }).click()
await page.waitForURL('**/dashboard', { timeout: 10000 })
await page.waitForTimeout(1200)
await page.screenshot({ path: '/tmp/eyevault-dashboard.png', fullPage: true })
console.log('DASHBOARD_URL:', page.url())
console.log('DASHBOARD:', (await page.locator('body').innerText()).slice(0, 300).replace(/\n/g, ' | '))

await page.goto('http://127.0.0.1:5174/screening/logmar', { waitUntil: 'networkidle' })
await page.waitForTimeout(800)
await page.screenshot({ path: '/tmp/eyevault-screening-intro.png', fullPage: true })
console.log('SCREENING_INTRO:', (await page.locator('body').innerText()).slice(0, 260).replace(/\n/g, ' | '))

await page.getByRole('button', { name: /开始检测/ }).click()
await page.waitForTimeout(500)
for (let i = 0; i < 10; i++) {
  await page.keyboard.press('ArrowUp')
  await page.waitForTimeout(620)
}
await page.waitForTimeout(1200)
console.log('AFTER_RIGHT:', (await page.locator('body').innerText()).slice(0, 220).replace(/\n/g, ' | '))
await page.screenshot({ path: '/tmp/eyevault-screening-switch.png', fullPage: true })

const startLeft = page.getByRole('button', { name: /开始左眼检测/ })
if (await startLeft.count()) {
  await startLeft.click()
  await page.waitForTimeout(400)
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('ArrowUp')
    await page.waitForTimeout(620)
  }
  await page.waitForTimeout(1400)
}
console.log('AFTER_LEFT:', (await page.locator('body').innerText()).slice(0, 260).replace(/\n/g, ' | '))
await page.screenshot({ path: '/tmp/eyevault-screening-result.png', fullPage: true })

const reportButton = page.getByRole('button', { name: /生成 AI 报告/ })
if (await reportButton.count()) {
  await reportButton.click()
  await page.waitForURL('**/analysis/*', { timeout: 30000 })
  await page.waitForTimeout(1200)
  await page.screenshot({ path: '/tmp/eyevault-analysis.png', fullPage: true })
  console.log('ANALYSIS_URL:', page.url())
  console.log('ANALYSIS:', (await page.locator('body').innerText()).slice(0, 420).replace(/\n/g, ' | '))
}

await page.goto('http://127.0.0.1:5174/knowledge', { waitUntil: 'networkidle' })
await page.waitForTimeout(500)
await page.getByRole('button', { name: /检索/ }).click()
await page.waitForTimeout(800)
await page.screenshot({ path: '/tmp/eyevault-knowledge.png', fullPage: true })
console.log('KNOWLEDGE:', (await page.locator('body').innerText()).slice(0, 260).replace(/\n/g, ' | '))

console.log('ERRORS:', JSON.stringify(errors.slice(0, 12), null, 2))
await browser.close()