// Secrets of packages/flodd/extras/device/safe.blood. The key to them can encrypt and decrypt, but no script can read it out of the browser.
import { DEVICE } from "./jobs.js"
import { ORDER, RESULT } from "./numbers.js"
import { storage } from "./keep.js"

const secrets = storage("flodd-secrets"), KEY_AT = "\0key"
let key
const the_key = () => key ??= (async () => {
  const known = () => secrets("readonly", s => s.get(KEY_AT))
  const old = await known()
  if (old) return old
  // Another tab may be faster, and then its key counts.
  const made = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
  await secrets("readwrite", s => s.add(made, KEY_AT)).catch(() => {})
  return known()
})().catch(err => { key = undefined; throw err })

const encrypted = async body => {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  return { iv, data: await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await the_key(), body) }
}

// One after the other, so that a secret is read as it was kept before.
let last_secret = Promise.resolve()
DEVICE[ORDER.secret] = ({ ms: what, name, body }, done) => {
  if (!crypto.subtle) return done(RESULT.refused) // a page over http
  last_secret = last_secret.then(async () => {
    const at = "=" + name
    if (what === 2) await secrets("readwrite", s => s.delete(at))
    if (what === 1) {
      const kept = await encrypted(body)
      await secrets("readwrite", s => s.put(kept, at))
    }
    if (what) return done(RESULT.done)
    const kept = await secrets("readonly", s => s.get(at))
    if (!kept) return done(RESULT.missing)
    done(RESULT.done, new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: kept.iv }, await the_key(), kept.data)))
  }).catch(err => {
    console.warn("the secret is not here:", err.message)
    done(what ? RESULT.storage : RESULT.missing)
  })
}
