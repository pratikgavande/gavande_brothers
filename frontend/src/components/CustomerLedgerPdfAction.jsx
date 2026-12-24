import { useEffect, useState } from 'react'
import {
  downloadCustomerLedgerPDF,
} from '../services/customerLedgerService.js'
import { getCustomerErrorMessage } from '../services/customerService.js'
import {
  downloadPDFFile,
  getWhatsAppShareUrl,
  sharePDFFile,
} from '../services/pdfSharing.js'

function CustomerLedgerPdfAction({ customerId, customerName, dateRange }) {
  const [isLoading, setIsLoading] = useState(false)
  const [isSharing, setIsSharing] = useState(false)
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')
  const [shareFallback, setShareFallback] = useState(null)

  useEffect(() => {
    if (!preview) return undefined

    function closeOnEscape(event) {
      if (event.key === 'Escape') setPreview(null)
    }

    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('keydown', closeOnEscape)
      URL.revokeObjectURL(preview.url)
    }
  }, [preview])

  async function openPreview() {
    setError('')
    setShareFallback(null)
    setIsLoading(true)
    try {
      const { blob, filename } = await downloadCustomerLedgerPDF(customerId, dateRange)
      setPreview({
        url: URL.createObjectURL(blob),
        filename: filename.replace(/[\\/:*?"<>|]/g, '-'),
      })
    } catch (requestError) {
      setError(getCustomerErrorMessage(requestError))
    } finally {
      setIsLoading(false)
    }
  }

  async function shareLedger() {
    setError('')
    setShareFallback(null)
    setIsSharing(true)
    try {
      const { blob, filename } = await downloadCustomerLedgerPDF(customerId, dateRange)
      const safeFilename = filename.replace(/[\\/:*?"<>|]/g, '-')
      const message = `Customer ledger for ${customerName} from Gavande Bros.`
      const result = await sharePDFFile({
        blob,
        filename: safeFilename,
        title: `Customer ledger — ${customerName}`,
        text: message,
      })
      if (result.status === 'unsupported' || result.status === 'failed') {
        setShareFallback({
          blob,
          filename: safeFilename,
          message,
          notice:
            result.status === 'failed'
              ? 'The share menu could not be opened. Try again, or download the PDF and attach it in WhatsApp.'
              : 'File sharing is not available in this browser. Download the PDF, then attach it in WhatsApp.',
          canRetry: result.status === 'failed',
        })
      }
    } catch (requestError) {
      setError(getCustomerErrorMessage(requestError))
    } finally {
      setIsSharing(false)
    }
  }

  async function retryShare() {
    if (!shareFallback) return
    setIsSharing(true)
    try {
      const result = await sharePDFFile({
        blob: shareFallback.blob,
        filename: shareFallback.filename,
        title: `Customer ledger — ${customerName}`,
        text: shareFallback.message,
      })
      if (result.status === 'shared') {
        setShareFallback(null)
      } else if (result.status === 'unsupported') {
        setShareFallback({
          ...shareFallback,
          canRetry: false,
          notice: 'File sharing is not available in this browser. Download the PDF, then attach it in WhatsApp.',
        })
      }
    } finally {
      setIsSharing(false)
    }
  }

  return (
    <>
      <div className="ledger-pdf-action">
        <button
          aria-label={`Preview ledger PDF for ${customerName}`}
          className="btn ledger-action-pdf"
          disabled={isLoading || isSharing}
          onClick={openPreview}
          title="Preview PDF"
          type="button"
        >
          {isLoading
            ? <span className="spinner-border spinner-border-sm" aria-hidden="true" />
            : <i className="bi bi-file-earmark-pdf" aria-hidden="true" />}
          <span>PDF</span>
        </button>
        <button
          aria-label={`Share ledger PDF for ${customerName}`}
          className="btn ledger-action-share"
          disabled={isLoading || isSharing}
          onClick={shareLedger}
          title="Share ledger PDF"
          type="button"
        >
          {isSharing
            ? <span className="spinner-border spinner-border-sm" aria-hidden="true" />
            : <i className="bi bi-share" aria-hidden="true" />}
          <span>Share</span>
        </button>
        {error && <span className="ledger-pdf-error" role="alert">{error}</span>}
      </div>
      {shareFallback && (
        <div className="ledger-share-fallback" role="status">
          <span>{shareFallback.notice}</span>
          {shareFallback.canRetry && (
            <button
              className="btn btn-sm btn-outline-secondary"
              disabled={isSharing}
              onClick={retryShare}
              type="button"
            >
              {isSharing
                ? <span className="spinner-border spinner-border-sm" aria-hidden="true" />
                : <i className="bi bi-share me-1" aria-hidden="true" />}
              Try Share Menu
            </button>
          )}
          <button
            className="btn btn-sm btn-outline-secondary"
            disabled={isSharing}
            onClick={() => downloadPDFFile(shareFallback.blob, shareFallback.filename)}
            type="button"
          >
            <i className="bi bi-download me-1" aria-hidden="true" />
            Download PDF
          </button>
          <a
            className="btn btn-sm btn-success"
            href={getWhatsAppShareUrl(shareFallback.message)}
            rel="noopener noreferrer"
            target="_blank"
          >
            <i className="bi bi-whatsapp me-1" aria-hidden="true" />
            Open WhatsApp
          </a>
        </div>
      )}
      {preview && (
        <div
          className="customer-ledger-pdf-backdrop"
          onClick={() => setPreview(null)}
          role="presentation"
        >
          <section
            aria-label={`${customerName} ledger PDF preview`}
            aria-modal="true"
            className="customer-ledger-pdf-dialog"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <header className="customer-ledger-pdf-toolbar">
              <div className="min-w-0">
                <h2 className="customer-ledger-pdf-title mb-0">Ledger — {customerName}</h2>
                <span className="customer-section-caption">{preview.filename}</span>
              </div>
              <div className="d-flex align-items-center gap-2">
                <a
                  className="btn customer-primary-button btn-sm"
                  download={preview.filename}
                  href={preview.url}
                >
                  <i className="bi bi-download me-2" aria-hidden="true" />
                  Download PDF
                </a>
                <button
                  aria-label="Close PDF preview"
                  className="btn btn-outline-secondary"
                  onClick={() => setPreview(null)}
                  type="button"
                >
                  <i className="bi bi-x-lg" aria-hidden="true" />
                </button>
              </div>
            </header>
            <iframe
              className="customer-ledger-pdf-frame"
              src={`${preview.url}#zoom=page-width`}
              title={`${customerName} ledger PDF`}
            />
          </section>
        </div>
      )}
    </>
  )
}

export default CustomerLedgerPdfAction
