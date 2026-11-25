import { useRef, useState } from "react"
import { Download, FileCheck, FileWarning, Upload } from "lucide-react"
import { toast } from "sonner"
import { downloadOrderPrintFile } from "@/components/app/designer/print-file"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { uploadProblemEnglish } from "@/i18n/use-upload-text"
import { checkFile, FILE_RULES } from "@/lib/file-check"
import { adminOrderDeskApi } from "@/services/saasApi"
import { ARTWORK_MAX_BYTES, canChangeArtwork } from "./orders-desk"

const ARTWORK_FILE = { rule: FILE_RULES.pdf, maxBytes: ARTWORK_MAX_BYTES }

/**
 * The print-ready PDF of a team order: whether one is attached, its download, and the
 * upload that attaches or replaces it. One file for each order; the server checks it again.
 */
export function TeamArtwork({ order, onSaved }) {
  const [file, setFile] = useState(null)
  const [problem, setProblem] = useState("")
  const [uploading, setUploading] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const input = useRef(null)
  // Counts the picks, so a slow check of an earlier file cannot speak for a later one.
  const picks = useRef(0)

  const attached = Boolean(order.has_print_file)
  const open = canChangeArtwork(order)

  const choose = async (event) => {
    const picked = event.target.files?.[0] || null
    picks.current += 1
    const pick = picks.current
    setFile(picked)
    setProblem("")
    if (!picked) return
    const checked = await checkFile(picked, ARTWORK_FILE)
    if (pick === picks.current && !checked.ok) setProblem(uploadProblemEnglish(checked))
  }

  const send = async () => {
    if (!file) { setProblem("Choose the print-ready PDF first."); return }
    const checked = await checkFile(file, ARTWORK_FILE)
    if (!checked.ok) { setProblem(uploadProblemEnglish(checked)); return }
    setUploading(true)
    try {
      const result = await adminOrderDeskApi.uploadArtwork(order.id, file)
      toast.success(result.message || "Artwork attached.")
      setFile(null)
      if (input.current) input.current.value = ""
      onSaved?.(result.data)
    } catch (err) {
      setProblem(err.message)
    } finally {
      setUploading(false)
    }
  }

  const download = async () => {
    if (downloading) return
    setDownloading(true)
    try {
      await downloadOrderPrintFile(order.id, { admin: true })
      toast.success("Artwork downloaded.")
    } catch (err) {
      toast.error(err.message)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl bg-muted/50 p-4" aria-label="Print-ready artwork">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {attached ? <FileCheck className="size-4 text-signal" aria-hidden="true" /> : <FileWarning className="size-4 text-muted-foreground" aria-hidden="true" />}
          <span className="text-sm font-medium">Print-Ready Artwork</span>
          <Badge variant={attached ? "secondary" : "outline"}>{attached ? "Artwork Attached" : "No Artwork Yet"}</Badge>
        </div>
        {attached && (
          <Button type="button" size="sm" variant="outline" className="rounded-full" disabled={downloading} onClick={download}>
            <Download data-icon="inline-start" />
            {downloading ? "Downloading…" : "Download Artwork"}
          </Button>
        )}
      </div>

      {!attached && (
        <p className="text-xs text-pretty text-muted-foreground">
          Upload one PDF with every card.
        </p>
      )}

      {open ? (
        <Field data-invalid={Boolean(problem) || undefined}>
          <FieldLabel htmlFor={`artwork-${order.id}`}>{attached ? "Replace Artwork" : "Upload Artwork"}</FieldLabel>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              ref={input}
              id={`artwork-${order.id}`}
              type="file"
              accept={FILE_RULES.pdf.accept}
              aria-invalid={Boolean(problem) || undefined}
              disabled={uploading}
              onChange={choose}
            />
            <Button type="button" className="shrink-0" disabled={uploading || !file || Boolean(problem)} onClick={send}>
              {uploading ? <Spinner data-icon="inline-start" /> : <Upload data-icon="inline-start" />}
              {uploading ? "Uploading…" : attached ? "Replace" : "Upload"}
            </Button>
          </div>
          {problem
            ? <FieldError>{problem}</FieldError>
            : <FieldDescription>PDF, up to 20 MB.{attached ? " Resend to the vendor after replacing." : ""}</FieldDescription>}
        </Field>
      ) : (
        <p className="text-xs text-muted-foreground">Order closed. Artwork is locked.</p>
      )}
    </section>
  )
}
