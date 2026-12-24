export function idempotencyKeyFor(ref, payload) {
  const signature = JSON.stringify(payload)
  if (ref.current?.signature !== signature) {
    if (typeof globalThis.crypto?.randomUUID !== 'function') {
      throw new Error('This browser cannot securely create an idempotency key.')
    }
    ref.current = { signature, key: globalThis.crypto.randomUUID() }
  }
  return ref.current.key
}
