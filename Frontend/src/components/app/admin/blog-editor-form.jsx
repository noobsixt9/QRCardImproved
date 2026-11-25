import { useEffect, useRef, useState } from "react"
import {
  ArrowLeft, Bold, ExternalLink, Eye, Heading2, History, ImagePlus, Italic, Link2, List, PenLine, Quote, Save, Send, Trash2, Undo2, X,
} from "lucide-react"
import { toast } from "sonner"
import { MarkdownView } from "@/components/blog/markdown-view"
import { PANEL } from "@/components/app/page"
import { SurfaceLink } from "@/components/surface/surface-link"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { surfaceUrl } from "@/config/surfaces"
import { uploadProblemEnglish } from "@/i18n/use-upload-text"
import { checkFile, FILE_RULES } from "@/lib/file-check"
import { countWords, readingMinutes } from "@/lib/markdown"
import { cn } from "@/lib/utils"
import { adminBlogApi } from "@/services/saasApi"
import {
  addTags, altFromFileName, applyFormat, BODY_MAX, clearDraft, currentAccountId, EXCERPT_MAX, formatWhen, formOf, formProblems, IMAGE_MAX_BYTES,
  MAX_TAGS, nepaliState, payloadOf, readDraft, sameForm, slugify, SLUG_MAX, tidySlugInput, TITLE_MAX, writeDraft,
} from "./blog-admin"
import { BlogStatusBadge } from "./blog-list"

const storage = () => { try { return window.localStorage } catch { return null } }

const TOOLS = [
  { kind: "bold", label: "Bold", icon: Bold },
  { kind: "italic", label: "Italic", icon: Italic },
  { kind: "heading", label: "Heading", icon: Heading2 },
  { kind: "list", label: "List", icon: List },
  { kind: "quote", label: "Quote", icon: Quote },
  { kind: "link", label: "Link", icon: Link2 },
]

const CONFIRMS = {
  publish: { title: "Publish This Post?", description: "The post becomes public immediately.", action: "Publish" },
  unpublish: { title: "Unpublish This Post?", description: "Its link stops working until republished.", action: "Unpublish" },
  delete: { title: "Delete This Post?", description: "Both language versions are deleted permanently.", action: "Delete Post", destructive: true },
  leave: { title: "Leave Without Saving?", description: "Unsaved text is kept in this browser.", action: "Leave", cancel: "Keep Editing" },
}

function ConfirmDialog({ kind, onCancel, onConfirm }) {
  const spec = CONFIRMS[kind]
  return (
    <AlertDialog open={Boolean(spec)} onOpenChange={(open) => { if (!open) onCancel() }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="font-sans text-lg font-medium tracking-tight">{spec?.title}</AlertDialogTitle>
          <AlertDialogDescription>{spec?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{spec?.cancel || "Cancel"}</AlertDialogCancel>
          <AlertDialogAction variant={spec?.destructive ? "destructive" : "default"} onClick={onConfirm}>{spec?.action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

const NEPALI_BADGE = {
  complete: { label: "Nepali Ready", variant: "secondary" },
  partial: { label: "Nepali Incomplete", variant: "destructive" },
  missing: { label: "Nepali Missing", variant: "outline" },
}

/**
 * The editor itself. `initialPost` is the saved post (null for a new one); `imagePrefixes` are the
 * addresses the preview may show pictures from.
 */
export function BlogEditorForm({ initialPost, imagePrefixes, onClose, onCreated }) {
  const [post, setPost] = useState(initialPost)
  const isNew = !post
  const draftId = post?.id || "new"
  const [accountId] = useState(() => { const store = storage(); return store ? currentAccountId(store) : "" })
  const [saved, setSaved] = useState(() => formOf(initialPost))
  // Text typed earlier and never saved (this account, this post, this browser) is put back.
  const [restored, setRestored] = useState(() => {
    const store = storage()
    const draft = store ? readDraft(store, accountId, draftId) : null
    return draft && !sameForm(draft.form, formOf(initialPost)) ? draft : null
  })
  const [form, setForm] = useState(() => restored?.form || formOf(initialPost))
  const [lang, setLang] = useState("en")
  const [pane, setPane] = useState("write")
  const [tagInput, setTagInput] = useState("")
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState("")
  const [confirm, setConfirm] = useState("")
  // Image addresses learned from uploads made here, on top of the ones the server reported.
  const [prefixes, setPrefixes] = useState(imagePrefixes)
  const bodyRef = useRef(null)
  const coverInput = useRef(null)
  const imageInput = useRef(null)

  const dirty = !sameForm(form, saved)
  const published = post?.status === "PUBLISHED"
  const nepali = lang === "ne"
  const field = (name) => (nepali ? `${name}_ne` : name)
  const body = form[field("body")]
  const words = countWords(body)
  const minutes = readingMinutes(body)
  const nepaliBadge = NEPALI_BADGE[nepaliState(form)]

  // Unsaved text is copied to this browser shortly after typing stops, and removed once the form matches what is saved.
  useEffect(() => {
    const store = storage()
    if (!store) return undefined
    if (!dirty) { clearDraft(store, accountId, draftId); return undefined }
    const id = setTimeout(() => writeDraft(store, accountId, draftId, form, post?.updated_at || ""), 600)
    return () => clearTimeout(id)
  }, [form, dirty, accountId, draftId, post?.updated_at])

  // Closing the tab or reloading with unsaved text asks first.
  useEffect(() => {
    if (!dirty) return undefined
    const warn = (event) => { event.preventDefault(); event.returnValue = "" }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  const set = (name) => (event) => {
    const value = event.target.value
    setForm((current) => ({ ...current, [name]: value }))
  }
  const invalid = (name) => (errors[name] ? true : undefined)

  const adoptPrefix = (url) => {
    const cut = url.lastIndexOf("/")
    const prefix = cut === -1 ? "" : url.slice(0, cut + 1)
    if (prefix) setPrefixes((current) => (current.includes(prefix) ? current : [...current, prefix]))
  }

  /* ── Saving ─────────────────────────────────────────────────────────────────────────────── */

  // Sends the form. Resolves the saved post, or null when it was refused (the reason is shown).
  const persist = async () => {
    const problems = formProblems(form)
    setErrors(problems)
    if (Object.keys(problems).length) {
      // Show the language the first problem is in.
      const first = Object.keys(problems)[0]
      if (first.endsWith("_ne")) setLang("ne")
      else if (["title", "excerpt", "body"].includes(first)) setLang("en")
      toast.error(Object.values(problems)[0])
      return null
    }
    try {
      const result = isNew ? await adminBlogApi.create(payloadOf(form, { isNew: true })) : await adminBlogApi.update(post.id, payloadOf(form, { isNew: false }))
      const store = storage()
      if (store) clearDraft(store, accountId, draftId)
      return result
    } catch (err) {
      if (err.status === 409 || /slug/i.test(err.message || "")) setErrors({ slug: err.message })
      toast.error(err.message || "The post could not be saved.")
      return null
    }
  }

  const adopt = (result) => {
    const next = formOf(result)
    setPost(result)
    setSaved(next)
    setForm(next)
    setRestored(null)
    setErrors({})
  }

  const save = async () => {
    if (busy) return
    setBusy("save")
    const result = await persist()
    setBusy("")
    if (!result) return
    toast.success(result.status === "PUBLISHED" ? "Changes saved. The live post is updated." : "Draft saved.")
    if (isNew) onCreated(result.id)
    else adopt(result)
  }

  const changeStatus = async (action) => {
    if (busy) return
    setBusy(action)
    try {
      let current = post
      if (isNew || dirty) {
        current = await persist()
        if (!current) return
        if (!isNew) adopt(current)
      }
      try {
        const result = action === "publish" ? await adminBlogApi.publish(current.id) : await adminBlogApi.unpublish(current.id)
        toast.success(action === "publish" ? "Post published." : "Post unpublished. It is a draft again.")
        if (isNew) onCreated(result.id)
        else adopt(result)
      } catch (err) {
        toast.error(err.message || "The post could not be updated.")
        // A new post was saved as a draft before publishing failed: carry on editing that draft.
        if (isNew) onCreated(current.id)
      }
    } finally {
      setBusy("")
    }
  }

  const remove = async () => {
    if (busy || isNew) return
    setBusy("delete")
    try {
      await adminBlogApi.remove(post.id)
      const store = storage()
      if (store) clearDraft(store, accountId, draftId)
      toast.success("Post deleted.")
      onClose()
    } catch (err) {
      toast.error(err.message || "The post could not be deleted.")
      setBusy("")
    }
  }

  const leave = () => {
    // Whatever was typed in the last moment is stored before the editor closes.
    const store = storage()
    if (store && dirty) writeDraft(store, accountId, draftId, form, post?.updated_at || "")
    onClose()
  }

  const onConfirm = () => {
    const kind = confirm
    setConfirm("")
    if (kind === "publish" || kind === "unpublish") changeStatus(kind)
    else if (kind === "delete") remove()
    else if (kind === "leave") leave()
  }

  const discardRestored = () => {
    const store = storage()
    if (store) clearDraft(store, accountId, draftId)
    setForm(saved)
    setRestored(null)
    setErrors({})
  }

  /* ── Tags, cover and the toolbar ────────────────────────────────────────────────────────── */

  const commitTags = () => {
    if (!tagInput.trim()) return
    const result = addTags(form.tags, tagInput)
    setForm((current) => ({ ...current, tags: result.tags }))
    setTagInput("")
    setErrors((current) => ({ ...current, tags: result.error || undefined }))
  }
  const removeTag = (tag) => setForm((current) => ({ ...current, tags: current.tags.filter((item) => item !== tag) }))

  // Checks the file here first (name, type, first bytes, size), then stores it. Resolves its address or "".
  const uploadImage = async (file, action) => {
    const checked = await checkFile(file, { rule: FILE_RULES.image, maxBytes: IMAGE_MAX_BYTES })
    if (!checked.ok) { toast.error(uploadProblemEnglish(checked) || "That file cannot be used."); return "" }
    setBusy(action)
    try {
      const data = await adminBlogApi.uploadImage(file)
      if (!data?.url) { toast.error("The upload did not return an address. Please try again."); return "" }
      adoptPrefix(data.url)
      return data.url
    } catch (err) {
      toast.error(err.message || "The image could not be uploaded.")
      return ""
    } finally {
      setBusy("")
    }
  }

  const pickCover = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file || busy) return
    const url = await uploadImage(file, "cover")
    if (url) setForm((current) => ({ ...current, cover_url: url }))
  }

  const format = (kind, extra) => {
    const element = bodyRef.current
    const name = field("body")
    const result = applyFormat(form[name], element?.selectionStart, element?.selectionEnd, kind, extra)
    setForm((current) => ({ ...current, [name]: result.value }))
    // After React has written the new text, put the selection where the next keystroke belongs.
    requestAnimationFrame(() => {
      if (!element) return
      element.focus()
      element.setSelectionRange(result.start, result.end)
    })
  }

  const pickImage = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file || busy) return
    const url = await uploadImage(file, "image")
    if (url) format("image", { url, alt: altFromFileName(file.name) })
  }

  const autoSlug = slugify(form.title)
  const shownSlug = form.slug || (isNew ? autoSlug || "post-…" : "")
  const publicUrl = surfaceUrl("site", `/blog/${shownSlug}`)
  const working = Boolean(busy)

  return (
    <div className="flex flex-col gap-6">
      {/* ── Header: where you are, and every action ── */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <Button variant="ghost" size="sm" className="-ml-2 w-fit text-muted-foreground" onClick={() => (dirty ? setConfirm("leave") : onClose())}>
            <ArrowLeft data-icon="inline-start" />
            Back to Posts
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-sans text-2xl font-semibold tracking-tight">{isNew ? "New Post" : "Edit Post"}</h2>
            <BlogStatusBadge status={post?.status || "DRAFT"} />
            {dirty && <Badge variant="secondary">Unsaved Changes</Badge>}
          </div>
          {post && (
            <p className="text-sm text-muted-foreground">
              {published ? `Published ${formatWhen(post.published_at)}` : post.published_at ? `First published ${formatWhen(post.published_at)}` : "Never published"} · Last saved {formatWhen(post.updated_at)}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {published && (
            <Button variant="ghost" asChild>
              <SurfaceLink surface="site" to={`/blog/${post.slug}`} target="_blank" rel="noopener noreferrer">
                <ExternalLink data-icon="inline-start" />
                View Post
              </SurfaceLink>
            </Button>
          )}
          {!isNew && (
            <Button variant="ghost" className="text-destructive hover:text-destructive" disabled={working} onClick={() => setConfirm("delete")}>
              <Trash2 data-icon="inline-start" />
              Delete
            </Button>
          )}
          <Button variant="outline" disabled={working || (!dirty && !isNew)} onClick={save}>
            {busy === "save" ? <Spinner data-icon="inline-start" /> : <Save data-icon="inline-start" />}
            {published ? "Save Changes" : "Save Draft"}
          </Button>
          {published ? (
            <Button variant="outline" disabled={working} onClick={() => setConfirm("unpublish")}>
              {busy === "unpublish" ? <Spinner data-icon="inline-start" /> : <Undo2 data-icon="inline-start" />}
              Unpublish
            </Button>
          ) : (
            <Button disabled={working} onClick={() => setConfirm("publish")}>
              {busy === "publish" ? <Spinner data-icon="inline-start" /> : <Send data-icon="inline-start" />}
              Publish
            </Button>
          )}
        </div>
      </div>

      {restored && (
        <Alert>
          <History />
          <AlertTitle>Unsaved Changes Restored</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-3">
            <span>
              {restored.savedAt ? `Unsaved text from ${formatWhen(restored.savedAt)} was restored.` : "Unsaved text was restored."}
              {post && restored.base && restored.base !== post.updated_at ? " The post has been saved from somewhere else since then: saving now replaces that version." : ""}
            </span>
            <Button variant="outline" size="sm" onClick={discardRestored}>Discard Them</Button>
          </AlertDescription>
        </Alert>
      )}

      {/* ── Details shared by both languages ── */}
      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="text-xl tracking-tight">Post Details</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup className="grid gap-5 lg:grid-cols-2">
            <Field data-invalid={invalid("slug")}>
              <FieldLabel htmlFor="blog-slug">Slug</FieldLabel>
              <Input
                id="blog-slug"
                value={form.slug}
                onChange={(event) => setForm((current) => ({ ...current, slug: tidySlugInput(event.target.value) }))}
                placeholder={isNew ? autoSlug || "made-from-the-title" : ""}
                maxLength={SLUG_MAX}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={invalid("slug")}
              />
              <FieldDescription className="break-all">
                {publicUrl}
                {isNew && !form.slug ? " — generated from the title" : ""}
                {published && form.slug !== saved.slug ? " — changing the slug of a published post breaks links already shared." : ""}
              </FieldDescription>
              {errors.slug && <FieldError>{errors.slug}</FieldError>}
            </Field>

            <Field data-invalid={invalid("tags")}>
              <FieldLabel htmlFor="blog-tags">Tags</FieldLabel>
              <Input
                id="blog-tags"
                value={tagInput}
                onChange={(event) => setTagInput(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter" || event.key === ",") { event.preventDefault(); commitTags() } }}
                onBlur={commitTags}
                placeholder={form.tags.length >= MAX_TAGS ? "Tag limit reached" : "Type a tag and press Enter"}
                disabled={form.tags.length >= MAX_TAGS}
                autoComplete="off"
              />
              {form.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {form.tags.map((tag) => (
                    <Badge key={tag} variant="secondary" className="gap-1 pr-1 capitalize">
                      {tag}
                      <button type="button" onClick={() => removeTag(tag)} aria-label={`Remove tag ${tag}`} className="rounded-full p-0.5 outline-none hover:bg-foreground/10 focus-visible:bg-foreground/10">
                        <X className="size-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
              <FieldDescription>Up to {MAX_TAGS} tags. The first shows on the card.</FieldDescription>
              {errors.tags && <FieldError>{errors.tags}</FieldError>}
            </Field>

            <Field className="lg:col-span-2">
              <FieldLabel htmlFor="blog-cover">Cover Image</FieldLabel>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                {form.cover_url ? (
                  <img src={form.cover_url} alt="" className="aspect-[16/9] w-full rounded-xl bg-muted object-cover ring-1 ring-foreground/8 sm:w-56" />
                ) : (
                  <div className="flex aspect-[16/9] w-full items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground sm:w-56">No cover</div>
                )}
                <div className="flex flex-wrap gap-2">
                  <input id="blog-cover" ref={coverInput} type="file" accept={FILE_RULES.image.accept} className="sr-only" onChange={pickCover} tabIndex={-1} />
                  <Button type="button" variant="outline" disabled={working} onClick={() => coverInput.current?.click()}>
                    {busy === "cover" ? <Spinner data-icon="inline-start" /> : <ImagePlus data-icon="inline-start" />}
                    {form.cover_url ? "Replace Cover" : "Upload Cover"}
                  </Button>
                  {form.cover_url && (
                    <Button type="button" variant="ghost" disabled={working} onClick={() => setForm((current) => ({ ...current, cover_url: "" }))}>Remove Cover</Button>
                  )}
                </div>
              </div>
              <FieldDescription>JPEG, PNG or WebP · up to 3 MB · 16:9</FieldDescription>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      {/* ── The article, one language at a time ── */}
      <Card className={PANEL}>
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-1.5">
              <CardTitle className="text-xl tracking-tight">Article</CardTitle>
              <CardDescription>English is required. Nepali is optional.</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={nepaliBadge.variant}>{nepaliBadge.label}</Badge>
              <ToggleGroup type="single" variant="outline" value={lang} onValueChange={(value) => { if (value) setLang(value) }} aria-label="Language being edited">
                <ToggleGroupItem value="en" className="px-3">English</ToggleGroupItem>
                <ToggleGroupItem value="ne" className="px-3">Nepali</ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <FieldGroup className="grid gap-5 lg:grid-cols-2">
            <Field data-invalid={invalid(field("title"))}>
              <FieldLabel htmlFor="blog-title">{nepali ? "Title (Nepali)" : "Title"}</FieldLabel>
              <Input id="blog-title" lang={lang} value={form[field("title")]} onChange={set(field("title"))} maxLength={TITLE_MAX} aria-invalid={invalid(field("title"))} placeholder={nepali ? form.title : ""} />
              <FieldDescription className="tabular-nums">{form[field("title")].length} / {TITLE_MAX}</FieldDescription>
              {errors[field("title")] && <FieldError>{errors[field("title")]}</FieldError>}
            </Field>
            <Field data-invalid={invalid(field("excerpt"))}>
              <FieldLabel htmlFor="blog-excerpt">{nepali ? "Excerpt (Nepali)" : "Excerpt"}</FieldLabel>
              <Textarea id="blog-excerpt" lang={lang} rows={2} value={form[field("excerpt")]} onChange={set(field("excerpt"))} maxLength={EXCERPT_MAX} aria-invalid={invalid(field("excerpt"))} />
              <FieldDescription className="tabular-nums">{form[field("excerpt")].length} / {EXCERPT_MAX}</FieldDescription>
              {errors[field("excerpt")] && <FieldError>{errors[field("excerpt")]}</FieldError>}
            </Field>
          </FieldGroup>

          {/* On a phone the two panes are tabs; from lg up they sit side by side. */}
          <ToggleGroup type="single" variant="outline" value={pane} onValueChange={(value) => { if (value) setPane(value) }} aria-label="Write or preview" className="lg:hidden">
            <ToggleGroupItem value="write" className="px-3"><PenLine data-icon="inline-start" />Write</ToggleGroupItem>
            <ToggleGroupItem value="preview" className="px-3"><Eye data-icon="inline-start" />Preview</ToggleGroupItem>
          </ToggleGroup>

          <div className="grid gap-5 lg:grid-cols-2">
            <Field data-invalid={invalid(field("body"))} className={cn(pane !== "write" && "hidden lg:flex")}>
              <FieldLabel htmlFor="blog-body">{nepali ? "Body (Nepali)" : "Body"}</FieldLabel>
              <div className="flex flex-wrap items-center gap-1 rounded-lg border p-1" role="toolbar" aria-label="Formatting">
                {TOOLS.map((tool) => (
                  <Button key={tool.kind} type="button" variant="ghost" size="icon-sm" aria-label={tool.label} title={tool.label} onClick={() => format(tool.kind)}>
                    <tool.icon />
                  </Button>
                ))}
                <input ref={imageInput} type="file" accept={FILE_RULES.image.accept} className="sr-only" onChange={pickImage} tabIndex={-1} aria-label="Image file" />
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Upload Image" title="Upload Image" disabled={working} onClick={() => imageInput.current?.click()}>
                  {busy === "image" ? <Spinner /> : <ImagePlus />}
                </Button>
              </div>
              <Textarea
                id="blog-body"
                ref={bodyRef}
                lang={lang}
                value={body}
                onChange={set(field("body"))}
                maxLength={BODY_MAX}
                aria-invalid={invalid(field("body"))}
                spellCheck
                className="min-h-[28rem] font-mono text-sm leading-relaxed"
                placeholder={"## A Heading\n\nWrite the article here. **Bold**, *italic*, lists and [links](https://example.com) work.\n\n- One point\n- Another point"}
              />
              <FieldDescription className="tabular-nums">
                {words.toLocaleString("en-US")} {words === 1 ? "word" : "words"} · {minutes} min read · {body.length.toLocaleString("en-US")} / {BODY_MAX.toLocaleString("en-US")} characters
              </FieldDescription>
              {errors[field("body")] && <FieldError>{errors[field("body")]}</FieldError>}
            </Field>

            <div className={cn("flex min-w-0 flex-col gap-3", pane !== "preview" && "hidden lg:flex")}>
              <p className="text-sm font-medium">Preview</p>
              <div className="min-h-[28rem] flex-1 overflow-hidden rounded-lg border p-5" lang={lang}>
                {form[field("title")] && <p className="mb-4 font-sans text-2xl font-medium tracking-tight text-balance text-foreground">{form[field("title")]}</p>}
                {body.trim() ? (
                  <MarkdownView source={body} imagePrefixes={prefixes} className={cn("text-base", nepali && "leading-[1.9]")} />
                ) : (
                  <p className="text-sm text-muted-foreground">{nepali ? "No Nepali version. English is shown." : "Nothing to preview yet."}</p>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <ConfirmDialog kind={confirm} onCancel={() => setConfirm("")} onConfirm={onConfirm} />
    </div>
  )
}
