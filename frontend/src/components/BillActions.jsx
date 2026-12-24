import { useEffect, useState } from 'react'
import {
  downloadBillPDF,
  getBillErrorMessage,
} from '../services/billService.js'
import {
  downloadPDFFile,
  getWhatsAppShareUrl,
  sharePDFFile,
} from '../services/pdfSharing.js'

function BillActions({ bill, compact = false, showShare = true, showPDFLabel = false }) {
  const [isOpeningPDF, setIsOpeningPDF] = useState(false)
  const [isSharing, setIsSharing] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [shareFallback, setShareFallback] = useState(null)
  const [preview, setPreview] = useState(null)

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

  async function handleOpenPDF() {
    setIsOpeningPDF(true)
    setFeedback(null)
    setShareFallback(null)
    try {
      const { blob, filename } = await downloadBillPDF(bill.bill_id, bill.bill_no)
      const safeFilename = filename.replace(/[\\/:*?"<>|]/g, '-')
      setPreview({
        url: URL.createObjectURL(blob),
        filename: safeFilename,
      })
    } catch (error) {
      setFeedback({ type: 'danger', message: getBillErrorMessage(error) })
    } finally {
      setIsOpeningPDF(false)
    }
  }

  async function handleShare() {
    setIsSharing(true)
    setFeedback(null)
    setShareFallback(null)
    try {
      const { blob, filename } = await downloadBillPDF(bill.bill_id, bill.bill_no)
      const safeFilename = filename.replace(/[\\/:*?"<>|]/g, '-')
      const message = `Bill #${bill.bill_no} from Gavande Bros.`
      const result = await sharePDFFile({
        blob,
        filename: safeFilename,
        title: `Bill #${bill.bill_no}`,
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
    } catch (error) {
      setFeedback({ type: 'danger', message: getBillErrorMessage(error) })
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
        title: `Bill #${bill.bill_no}`,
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
    <div className="bill-action-group">
      <div className="d-flex flex-wrap gap-2">
        <button
          aria-label={`Open bill ${bill.bill_no} PDF preview`}
          className={`btn bill-action-button pdf${compact ? ' compact' : ''}`}
          disabled={isOpeningPDF || isSharing}
          onClick={handleOpenPDF}
          title="Open PDF preview"
          type="button"
        >
          {isOpeningPDF ? (
            <span className="spinner-border spinner-border-sm" aria-hidden="true" />
          ) : (
            <i className="bi bi-file-earmark-pdf" aria-hidden="true" />
          )}
          {(!compact || showPDFLabel) && (
            <span className={compact ? 'ms-1' : 'ms-2'}>{compact ? 'PDF' : 'View PDF'}</span>
          )}
        </button>
        {showShare && (
          <button
            aria-label={`Share bill ${bill.bill_no} PDF`}
            className={`btn bill-action-button share${compact ? ' compact' : ''}`}
            disabled={isOpeningPDF || isSharing}
            onClick={handleShare}
            title="Share bill PDF"
            type="button"
          >
            {isSharing ? (
              <span className="spinner-border spinner-border-sm" aria-hidden="true" />
            ) : (
              <i className="bi bi-share" aria-hidden="true" />
            )}
            <span className={compact ? 'ms-1' : 'ms-2'}>Share</span>
          </button>
        )}
      </div>
      {shareFallback && (
        <div className="bill-share-fallback" role="status">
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
      {feedback && (
        <div
          className={`bill-action-feedback text-${feedback.type}`}
          role={feedback.type === 'danger' ? 'alert' : 'status'}
        >
          {feedback.message}
        </div>
      )}
      {preview && (
        <div
          className="bill-pdf-backdrop"
          onClick={() => setPreview(null)}
          role="presentation"
        >
          <section
            aria-label={`Bill ${bill.bill_no} PDF preview`}
            aria-modal="true"
            className="bill-pdf-dialog"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <header className="bill-pdf-toolbar">
              <div className="min-w-0">
                <h2 className="bill-pdf-title mb-0">Bill #{bill.bill_no}</h2>
                <span className="bill-pdf-filename">{preview.filename}</span>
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
                  className="btn btn-outline-secondary bill-pdf-close"
                  onClick={() => setPreview(null)}
                  type="button"
                >
                  <i className="bi bi-x-lg" aria-hidden="true" />
                </button>
              </div>
            </header>
            <iframe
              className="bill-pdf-frame"
              src={preview.url}
              title={`Bill ${bill.bill_no} PDF`}
            />
          </section>
        </div>
      )}
    </div>
  )
}

export default BillActions
