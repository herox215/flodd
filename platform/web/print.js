// Prints the app as a text over as many pages as it takes. On the screen it is one picture as high as the window, so
// for the printer the app opens itself in a very high window and the elements of reader.js become a plain page.
// Buttons are left out, unless they are rows of a list. Pictures are, too: the elements know only their names.
const HIGH = 16000 // logical pixels, as in platform/first/text.mjs

const PAPER = `@media print {
html, body { height: auto !important; overflow: visible !important }
body > :not(.flodd-reader), .flodd-reader :is(.printed, [aria-hidden], [title], button:not([role=checkbox], [role=list] *), [type=range], [role=progressbar]) { display: none !important }
.flodd-reader, .flodd-reader * { position: static !important; width: auto !important; height: auto !important; overflow: visible !important;
  color: #000 !important; white-space: pre-wrap !important; border-radius: 0 }
.flodd-reader :is(.words, a, button) { display: block; padding: 0; margin: 0 0 .6em; line-height: 1.5; break-inside: auto; orphans: 2; widows: 2 }
.flodd-reader .words * { display: inline !important; font-size: inherit !important; letter-spacing: 0 !important; margin: 0 !important }
.flodd-reader .words *::after { content: none !important }
.flodd-reader [role=heading] { font-weight: bold; margin-top: 1em; break-after: avoid }
.flodd-reader [aria-checked=false]::before { content: "☐ " }
.flodd-reader [aria-checked=true]::before { content: "☑ " }
}`

// `resize` gives the app a window of that height, or its own one again. `voice` is the answer of reader.js.
export function printing({ resize, voice }) {
  const style = document.createElement("style")
  style.textContent = PAPER
  document.head.append(style)
  let places = null
  addEventListener("beforeprint", () => {
    places ??= voice.places()
    voice.places(places.map(([id]) => [id, 0]))
    resize(HIGH)
    voice.update()
    // The links in a paragraph are in its text already.
    let text = null
    for (const el of voice.root.querySelectorAll(".words, a")) {
      if (el.localName !== "a") text = el
      else el.classList.toggle("printed", !!text?.textContent.includes(el.textContent) && el.offsetTop < text.offsetTop + text.offsetHeight)
    }
  })
  addEventListener("afterprint", () => {
    resize()
    voice.update()
    const back = places ?? []
    places = null
    // The lists of the page tell only now that they were at their start.
    requestAnimationFrame(() => voice.places(back))
  })
}
