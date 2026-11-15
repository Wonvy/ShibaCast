import { test, expect } from '@playwright/test'

// 界面里所有文字不得小于 12px。逐个页面检查实际渲染出来的字号（而不是只看样式表），
// 这样以后新加的样式、继承下来的字号、行内样式都会被检查到。
const pages = [
  ['recording', '/tests/harness/screenshots.html?view=recording'],
  ['library', '/tests/harness/screenshots.html?view=library'],
  ['settings', '/tests/harness/screenshots.html?view=settings'],
  ['presets', '/tests/harness/screenshots.html?view=presets'],
  ['general', '/tests/harness/screenshots.html?view=general'],
  ['setup', '/tests/harness/screenshots.html?view=setup'],
  ['editor', '/tests/harness/screenshots.html?view=editor'],
  ['record bar', '/tests/harness/screenshots.html?view=bar'],
  ['region selector', '/region-selector.html'],
  ['countdown', '/countdown.html?n=3'],
]

for (const [name, url] of pages) {
  test(`no text is smaller than 12px: ${name}`, async ({ page }) => {
    await page.goto(url)
    await page.waitForTimeout(1500)
    const small = await page.evaluate(() => {
      const found = new Map()
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent.trim()) continue
        const element = node.parentElement
        if (!element || element.closest('script,style,svg')) continue
        const style = getComputedStyle(element)
        if (style.display === 'none' || style.visibility === 'hidden') continue
        const size = parseFloat(style.fontSize)
        if (size < 12) found.set(`${element.tagName.toLowerCase()}.${String(element.className).trim().split(/\s+/).join('.')}`, `${size}px “${node.textContent.trim().slice(0, 20)}”`)
      }
      return [...found].map(([selector, detail]) => `${selector}: ${detail}`)
    })
    expect(small).toEqual([])
  })
}
