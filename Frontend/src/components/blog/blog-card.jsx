import { Link } from "react-router-dom"
import { ArrowRight } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { useBlogText } from "@/i18n/use-blog-text"
import { cn } from "@/lib/utils"
import { coverPattern, localizedPost, postDate } from "./blog-helpers"

/**
 * What a post shows where its cover would be. With a cover: the picture, cropped to the
 * frame. Without one: a quiet pattern of rounded cells that is always the same for the same
 * post, so the grid still reads as a set of distinct articles.
 */
export function PostCover({ post, alt = "", className, eager = false }) {
  if (post.cover_url) {
    return (
      <div className={cn("overflow-hidden bg-muted", className)}>
        <img
          src={post.cover_url}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          referrerPolicy="no-referrer"
          className="size-full object-cover transition-transform duration-700 group-hover/post:scale-[1.03]"
        />
      </div>
    )
  }
  const cells = coverPattern(post.slug)
  return (
    <div aria-hidden="true" className={cn("relative overflow-hidden bg-muted", className)}>
      <div className="light-pool absolute -top-1/3 -right-1/4 size-[85%] opacity-60" />
      <svg viewBox="0 0 9 9" preserveAspectRatio="xMaxYMid slice" className="absolute inset-0 size-full text-foreground/10 transition-transform duration-700 group-hover/post:scale-[1.04]">
        {cells.map((row, y) => row.map((on, x) => (on ? <rect key={`${x}-${y}`} x={x + 0.12} y={y + 0.12} width="0.76" height="0.76" rx="0.2" fill="currentColor" /> : null)))}
        {/* One finder-style corner, in the brand colour. */}
        <rect x="6.2" y="0.5" width="2.3" height="2.3" rx="0.55" className="fill-background" />
        <rect x="6.5" y="0.8" width="1.7" height="1.7" rx="0.4" fill="none" strokeWidth="0.28" className="stroke-signal" />
        <rect x="7" y="1.3" width="0.7" height="0.7" rx="0.2" className="fill-signal" />
      </svg>
      <div className="absolute inset-0 bg-linear-to-r from-muted via-muted/70 to-transparent" />
    </div>
  )
}

/** The date and reading time under a title. */
export function PostMeta({ post, minutes, className }) {
  const { t, lang } = useBlogText()
  const date = postDate(post.published_at, lang)
  return (
    <p className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground", className)}>
      {date && <time dateTime={post.published_at}>{date}</time>}
      {date && minutes > 0 && <span aria-hidden="true" className="size-1 rounded-full bg-border" />}
      {minutes > 0 && <span>{t("meta.readingTime", { minutes })}</span>}
    </p>
  )
}

/** One article in the grid. The whole card is the link. */
export function PostCard({ post }) {
  const { t, isNepali } = useBlogText()
  const shown = localizedPost(post, isNepali)
  return (
    <article className="group/post relative flex h-full flex-col overflow-hidden rounded-3xl bg-card ring-1 ring-foreground/8 transition-[box-shadow] duration-500 hover:ring-foreground/20">
      <PostCover post={post} className="aspect-[16/9] w-full" />
      <div className="flex flex-1 flex-col gap-3 p-6">
        {post.tags?.[0] && <Badge variant="secondary" className="w-fit capitalize">{post.tags[0]}</Badge>}
        <h3 lang={shown.translated ? "ne" : "en"} className={cn("font-sans text-xl font-medium tracking-tight text-balance", shown.translated && "leading-normal tracking-normal")}>
          <Link to={`/blog/${post.slug}`} className="outline-none after:absolute after:inset-0 after:rounded-3xl focus-visible:after:ring-2 focus-visible:after:ring-ring">
            {shown.title}
          </Link>
        </h3>
        {shown.excerpt && <p lang={shown.translated ? "ne" : "en"} className="line-clamp-3 text-pretty text-muted-foreground">{shown.excerpt}</p>}
        <div className="mt-auto flex items-center justify-between gap-3 pt-3">
          <PostMeta post={post} minutes={shown.minutes} />
          <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-foreground">
            <span className="sr-only">{t("card.read")}</span>
            <ArrowRight aria-hidden="true" className="size-4 transition-transform duration-300 group-hover/post:translate-x-1" />
          </span>
        </div>
      </div>
    </article>
  )
}

/** The newest article, shown large at the top of the index. */
export function FeaturedPost({ post }) {
  const { t, isNepali } = useBlogText()
  const shown = localizedPost(post, isNepali)
  return (
    <article className="group/post relative grid overflow-hidden rounded-3xl bg-card ring-1 ring-foreground/8 transition-[box-shadow] duration-500 hover:ring-foreground/20 md:grid-cols-2">
      <PostCover post={post} eager className="aspect-[16/9] w-full md:aspect-auto md:min-h-80" />
      <div className="flex flex-col justify-center gap-4 p-6 sm:p-10">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{t("index.latest")}</Badge>
          {post.tags?.[0] && <Badge variant="secondary" className="capitalize">{post.tags[0]}</Badge>}
        </div>
        <h2 lang={shown.translated ? "ne" : "en"} className={cn("font-sans text-3xl font-medium tracking-tight text-balance sm:text-4xl", shown.translated && "leading-snug tracking-normal")}>
          <Link to={`/blog/${post.slug}`} className="outline-none after:absolute after:inset-0 after:rounded-3xl focus-visible:after:ring-2 focus-visible:after:ring-ring">
            {shown.title}
          </Link>
        </h2>
        {shown.excerpt && <p lang={shown.translated ? "ne" : "en"} className="line-clamp-4 text-lg text-pretty text-muted-foreground">{shown.excerpt}</p>}
        <PostMeta post={post} minutes={shown.minutes} />
        <span className="flex items-center gap-2 text-sm font-medium text-foreground">
          {t("card.read")}
          <ArrowRight aria-hidden="true" className="size-4 transition-transform duration-300 group-hover/post:translate-x-1" />
        </span>
      </div>
    </article>
  )
}
