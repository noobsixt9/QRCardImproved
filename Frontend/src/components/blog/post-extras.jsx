import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Link2 } from "lucide-react"
import { toast } from "sonner"
import { SurfaceLink } from "@/components/surface/surface-link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useBlogText } from "@/i18n/use-blog-text"
import { cn } from "@/lib/utils"
import { shareLinks } from "./blog-helpers"

/** Copy the article's address, or pass it to WhatsApp, Viber or Facebook. Plain links: nothing is loaded from those services. */
export function ShareRow({ url, title, className }) {
  const { t, toastOptions } = useBlogText()
  const [copied, setCopied] = useState(false)
  const links = shareLinks(url, title)

  useEffect(() => {
    if (!copied) return undefined
    const id = setTimeout(() => setCopied(false), 2500)
    return () => clearTimeout(id)
  }, [copied])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      toast.success(t("share.copied"), toastOptions)
    } catch {
      toast.error(t("share.copyFailed"), toastOptions)
    }
  }

  return (
    <section aria-labelledby="blog-share-title" className={cn("flex flex-col gap-3", className)}>
      <h2 id="blog-share-title" className="font-sans text-sm font-medium tracking-normal text-foreground">{t("share.title")}</h2>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" className="rounded-full" onClick={copy}>
          {copied ? <Check data-icon="inline-start" /> : <Link2 data-icon="inline-start" />}
          {copied ? t("share.copied") : t("share.copy")}
        </Button>
        {["whatsapp", "viber", "facebook"].map((name) => (
          <Button key={name} variant="outline" className="rounded-full" asChild>
            <a href={links[name]} target="_blank" rel="noopener noreferrer" aria-label={t("share.opensNewTab", { name: t(`share.${name}`) })}>
              {t(`share.${name}`)}
              <ArrowUpRight data-icon="inline-end" />
            </a>
          </Button>
        ))}
      </div>
    </section>
  )
}

/** The card under an article: sign up, on the app address. */
export function PostCta({ className }) {
  const { t } = useBlogText()
  return (
    <Card className={cn("relative overflow-hidden rounded-3xl py-8 ring-1 ring-foreground/8 [--card-spacing:--spacing(8)]", className)}>
      <div aria-hidden="true" className="light-pool absolute -top-24 -right-16 size-72 opacity-60" />
      <CardHeader className="relative">
        <CardTitle className="font-sans text-2xl font-medium tracking-tight text-balance sm:text-3xl">{t("cta.title")}</CardTitle>
        <CardDescription className="max-w-xl text-base text-pretty">{t("cta.body")}</CardDescription>
      </CardHeader>
      <CardContent className="relative">
        <Button size="lg" className="group/cta rounded-full px-6" asChild>
          <SurfaceLink surface="app" to="/register">
            {t("cta.button")}
            <ArrowRight data-icon="inline-end" className="transition-transform duration-300 group-hover/cta:translate-x-1" />
          </SurfaceLink>
        </Button>
      </CardContent>
    </Card>
  )
}

function Neighbour({ post, label, align }) {
  const { isNepali } = useBlogText()
  // The server sends a neighbour's Nepali title only when that article can be read in Nepali.
  const translated = Boolean(isNepali && post.title_ne)
  return (
    <Link
      to={`/blog/${post.slug}`}
      className={cn("group/near flex flex-col gap-1.5 rounded-2xl p-5 ring-1 ring-foreground/8 transition-[box-shadow] duration-300 hover:ring-foreground/20", align === "end" && "sm:items-end sm:text-right")}
    >
      <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
        {align !== "end" && <ArrowLeft aria-hidden="true" className="size-4 transition-transform duration-300 group-hover/near:-translate-x-0.5" />}
        {label}
        {align === "end" && <ArrowRight aria-hidden="true" className="size-4 transition-transform duration-300 group-hover/near:translate-x-0.5" />}
      </span>
      <span lang={translated ? "ne" : "en"} className="font-medium text-pretty text-foreground">{translated ? post.title_ne : post.title}</span>
    </Link>
  )
}

/** Links to the article published just before and just after this one. */
export function PostNeighbours({ newer, older, className }) {
  const { t } = useBlogText()
  if (!newer && !older) return null
  return (
    <nav aria-label={t("post.neighbours")} className={cn("grid gap-4 sm:grid-cols-2", className)}>
      {older ? <Neighbour post={older} label={t("post.older")} /> : <span className="hidden sm:block" />}
      {newer && <Neighbour post={newer} label={t("post.newer")} align="end" />}
    </nav>
  )
}
