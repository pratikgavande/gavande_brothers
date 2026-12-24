export async function sharePDFFile({ blob, filename, title, text }) {
  if (typeof File !== 'function') return { status: 'unsupported' }
  if (
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  ) {
    return { status: 'unsupported' }
  }

  try {
    const file = new File([blob], filename, { type: 'application/pdf' })
    if (!navigator.canShare({ files: [file] })) return { status: 'unsupported' }
    await navigator.share({ files: [file], title, text })
    return { status: 'shared' }
  } catch (error) {
    if (error?.name === 'AbortError') return { status: 'cancelled' }
    return { status: 'failed' }
  }
}

export function downloadPDFFile(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function getWhatsAppShareUrl(message) {
  return `https://wa.me/?text=${encodeURIComponent(message)}`
}
