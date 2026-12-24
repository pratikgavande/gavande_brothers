import assert from 'node:assert/strict'
import test from 'node:test'
import { getWhatsAppShareUrl, sharePDFFile } from './pdfSharing.js'

async function withNavigator(value, callback) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value,
  })
  try {
    await callback()
  } finally {
    if (original) {
      Object.defineProperty(globalThis, 'navigator', original)
    } else {
      delete globalThis.navigator
    }
  }
}

test('builds a WhatsApp URL with an encoded message', () => {
  assert.equal(
    getWhatsAppShareUrl('Bill #26/08'),
    'https://wa.me/?text=Bill%20%2326%2F08',
  )
})

test('uses file sharing when supported by the browser', async () => {
  let sharedData
  await withNavigator({
    canShare: ({ files }) => files[0].type === 'application/pdf',
    share: async (data) => {
      sharedData = data
    },
  }, async () => {
    const result = await sharePDFFile({
      blob: new Blob(['bill']),
      filename: 'bill.pdf',
      title: 'Bill 26/08',
      text: 'Bill #26/08',
    })
    assert.equal(result.status, 'shared')
  })
  assert.equal(sharedData.files[0].name, 'bill.pdf')
  assert.equal(sharedData.files[0].type, 'application/pdf')
  assert.equal(sharedData.title, 'Bill 26/08')
})

test('reports unsupported file sharing for fallback handling', async () => {
  await withNavigator({
    canShare: () => false,
    share: async () => assert.fail('share should not be called'),
  }, async () => {
    const result = await sharePDFFile({
      blob: new Blob(['ledger']),
      filename: 'ledger.pdf',
      title: 'Customer ledger',
      text: 'Customer ledger',
    })
    assert.equal(result.status, 'unsupported')
  })
})

test('treats a dismissed native share sheet as cancellation', async () => {
  await withNavigator({
    canShare: () => true,
    share: async () => {
      throw new DOMException('Share cancelled', 'AbortError')
    },
  }, async () => {
    const result = await sharePDFFile({
      blob: new Blob(['bill']),
      filename: 'bill.pdf',
      title: 'Bill',
      text: 'Bill',
    })
    assert.equal(result.status, 'cancelled')
  })
})

test('reports share errors so the UI can offer a retry and manual fallback', async () => {
  await withNavigator({
    canShare: () => true,
    share: async () => {
      throw new DOMException('User activation expired', 'NotAllowedError')
    },
  }, async () => {
    const result = await sharePDFFile({
      blob: new Blob(['bill']),
      filename: 'bill.pdf',
      title: 'Bill',
      text: 'Bill',
    })
    assert.equal(result.status, 'failed')
  })
})
