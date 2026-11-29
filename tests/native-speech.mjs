import { chromium, devices, webkit } from '@playwright/test'

const url = process.argv[2] ?? 'http://127.0.0.1:4180/personal-reading-library/'
const profiles = [
  { name: 'desktop Chromium', engine: chromium, options: { viewport: { width: 1440, height: 900 } } },
  { name: 'phone Chromium', engine: chromium, options: devices['Pixel 7'] },
  { name: 'phone WebKit', engine: webkit, options: devices['iPhone 14'] },
]

for (const { name, engine, options } of profiles) {
  let browser
  try {
    browser = await engine.launch({ headless: false, ...(engine === chromium ? { args: ['--mute-audio'] } : {}) })
    const page = await browser.newPage(options)
    await page.addInitScript(() => {
      const synth = window.speechSynthesis
      window.librarySpeechEvents = []
      if (!synth) return
      const nativeSpeak = synth.speak.bind(synth)
      synth.speak = (utterance) => {
        for (const type of ['start', 'end', 'error']) {
          utterance.addEventListener(type, (event) => {
            window.librarySpeechEvents.push({
              type, language: utterance.lang, voice: utterance.voice?.name, error: event.error,
            })
          })
        }
        nativeSpeak(utterance)
      }
    })
    await page.goto(new URL('#/read/subsea-networks/light-underwater', url).href)
    await page.locator('#message [data-passage] p').first().waitFor()
    await page.waitForFunction(() => window.speechSynthesis?.getVoices().length, undefined, { timeout: 2000 }).catch(() => {})
    const voices = await page.evaluate(() => window.speechSynthesis?.getVoices().filter((voice) =>
      voice.localService && ['ja', 'zh'].includes(voice.lang.toLowerCase().slice(0, 2))).length ?? 0)
    await page.getByRole('button', { name: '语音朗读', exact: true }).click()
    for (const language of ['zh', 'ja']) {
      await page.getByLabel('朗读语言').selectOption(language)
      await page.evaluate(() => { window.librarySpeechEvents = [] })
      await page.getByRole('button', { name: '从当前段落开始', exact: true }).click()
      await page.waitForFunction(() => window.librarySpeechEvents.some((entry) => entry.type === 'end') ||
        document.querySelector('.audio-error'), undefined, { timeout: 9000 }).catch(() => {})
      const result = await page.evaluate(() => ({
        events: window.librarySpeechEvents.filter((entry) => entry.type !== 'error' || entry.error !== 'interrupted'),
        state: document.querySelector('.audio-player')?.getAttribute('data-speech-state'),
        engineSpeaking: window.speechSynthesis?.speaking ?? false,
        error: document.querySelector('.audio-error')?.textContent ?? null,
      }))
      if (result.state === 'playing') {
        await page.getByRole('button', { name: '暂停朗读' }).click()
        result.paused = await page.locator('.audio-player').getAttribute('data-speech-state')
        await page.getByRole('button', { name: '继续朗读' }).click()
        await page.waitForFunction(() => document.querySelector('.audio-player')?.getAttribute('data-speech-state') === 'playing' ||
          document.querySelector('.audio-error'), undefined, { timeout: 6500 }).catch(() => {})
        result.resumed = await page.locator('.audio-player').getAttribute('data-speech-state')
      }
      await page.getByRole('button', { name: '停止朗读' }).click()
      console.log(JSON.stringify({ name, version: browser.version(), language, voices, ...result }))
    }
  } catch (error) {
    console.log(JSON.stringify({ name, error: error instanceof Error ? error.message.split('\n')[0] : String(error) }))
  } finally {
    await browser?.close()
  }
}
