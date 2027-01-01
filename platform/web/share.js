// The system's share sheet, for the orders SHARE and FILE of packages/flodd/host/embed_work.blood.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"

// `instead` answers what it did in a browser that has no share sheet, or none for this.
async function share(data, instead, done) {
  try {
    let did = ""
    // Before the first `await`, because browsers allow it only while they carry out a tap.
    if (navigator.canShare?.(data)) await navigator.share(data)
    else did = await instead()
    done(RESULT.done, new TextEncoder().encode(did))
  } catch (err) {
    done(err.name === "AbortError" ? RESULT.dismissed : RESULT.refused)
  }
}

DEVICE[ORDER.share] = ({ head }, done) => {
  const [title, link, ...lines] = head.split("\n"), text = lines.join("\n")
  const data = { ...title && { title }, ...text && { text }, ...link && { url: new URL(link, document.baseURI).href } }
  share(data, async () => {
    await navigator.clipboard.writeText([text, data.url].filter(Boolean).join("\n"))
    return "copied"
  }, done)
}

DEVICE[ORDER.file] = ({ name, head, body }, done) => {
  const file = new File([body], name, { type: head })
  share({ files: [file] }, async () => {
    const link = document.createElement("a")
    link.href = URL.createObjectURL(file)
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    return "saved"
  }, done)
}
