import type { Page } from '@playwright/test'

export async function scrollReader(page: Page, pixels: number, mobileWebKit: boolean) {
  if (mobileWebKit) {
    // Playwright's mobile WebKit cannot send mouse-wheel input. Exercise the
    // touch-scroll input contract and let the browser perform the actual scroll.
    await page.evaluate((top) => {
      document.dispatchEvent(new Event('touchmove', { bubbles: true }))
      window.scrollBy({ top, behavior: 'instant' })
    }, pixels)
  } else {
    await page.mouse.wheel(0, pixels)
  }
}
