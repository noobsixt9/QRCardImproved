import { useEffect } from "react"
import { Link, useParams } from "react-router-dom"
import { ArrowLeft, CircleAlert, FileQuestion, Languages, RefreshCw } from "lucide-react"
import { PostCover, PostMeta } from "@/components/blog/blog-card"
import { localizedPost } from "@/components/blog/blog-helpers"
import { BlogShell } from "@/components/blog/blog-shell"
import { MarkdownView } from "@/components/blog/markdown-view"
import { PostCta, PostNeighbours, ShareRow } from "@/components/blog/post-extras"
import { useBlogPost } from "@/components/blog/use-blog"
import { useDocumentMeta } from "@/components/blog/use-document-meta"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { surfaceUrl } from "@/config/surfaces"
import { useBlogText } from "@/i18n/use-blog-text"
import { useCommonText } from "@/i18n/use-common-text"
import { cn } from "@/lib/utils"

function BackLink() {
  const { t } = useBlogText()
  return (
    <Button variant="ghost" className="-ml-3 w-fit rounded-full text-muted-foreground" asChild>
      <Link to="/blog">
        <ArrowLeft data-icon="inline-start" />
        {t("post.back")}
      </Link>
    </Button>
  )
}

function PostSkeleton({ label }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-6">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-2/3" />
      <Skeleton className="h-5 w-56" />
      <Skeleton className="aspect-[16/9] w-full rounded-3xl" />
      {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className={cn("h-5", i % 3 === 2 ? "w-3/4" : "w-full")} />)}
    </div>
  )
}

/** One article. Public, on the site. Shown in Nepali when the visitor reads Nepali and the post has it. */
const BlogPost = () => {
  const { slug = "" } = useParams()
  const { t, isNepali } = useBlogText()
  const { t: tc } = useCommonText()
  const { status, data, retry } = useBlogPost(slug)

  const post = data?.post || null
  const shown = localizedPost(post, isNepali)
  useDocumentMeta(post ? t("post.docTitle", { title: shown.title }) : "", shown.excerpt)

  // A new article starts at its top (the previous / next links keep this page mounted).
  useEffect(() => { window.scrollTo(0, 0) }, [slug])

  const contentLang = shown.translated ? "ne" : "en"

  return (
    <BlogShell className="max-w-3xl">
      {status === "loading" && <PostSkeleton label={t("post.loading")} />}

      {status === "notFound" && (
        <Empty className="rounded-3xl border py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon"><FileQuestion /></EmptyMedia>
            <EmptyTitle>{t("post.notFound.title")}</EmptyTitle>
            <EmptyDescription>{t("post.notFound.body")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" className="rounded-full" asChild>
              <Link to="/blog">
                <ArrowLeft data-icon="inline-start" />
                {t("post.back")}
              </Link>
            </Button>
          </EmptyContent>
        </Empty>
      )}

      {status === "error" && (
        <div className="flex flex-col gap-6">
          <BackLink />
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>{t("post.error.title")}</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-3">
              {t("post.error.body")}
              <Button variant="outline" size="sm" onClick={retry}>
                <RefreshCw data-icon="inline-start" />
                {tc("action.retry")}
              </Button>
            </AlertDescription>
          </Alert>
        </div>
      )}

      {status === "ready" && post && (
        <article className="flex flex-col gap-8">
          <header className="flex flex-col gap-5">
            <BackLink />
            {isNepali && !shown.translated && (
              <Alert>
                <Languages />
                <AlertDescription>{t("post.englishOnly")}</AlertDescription>
              </Alert>
            )}
            <h1
              lang={contentLang}
              className={cn("font-sans text-4xl font-medium tracking-tighter text-balance sm:text-5xl", shown.translated && "py-1 leading-[1.4] tracking-normal")}
            >
              {shown.title}
            </h1>
            {shown.excerpt && <p lang={contentLang} className="text-xl text-pretty text-muted-foreground">{shown.excerpt}</p>}
            <PostMeta post={post} minutes={shown.minutes} />
          </header>

          {post.cover_url && <PostCover post={post} eager alt={t("post.coverAlt", { title: shown.title })} className="aspect-[16/9] w-full rounded-3xl ring-1 ring-foreground/8" />}

          <MarkdownView
            source={shown.body}
            imagePrefixes={data.image_prefixes}
            newTabLabel={t("content.externalLink")}
            lang={contentLang}
            // Devanagari needs more room between lines than Latin at the same size.
            className={cn(shown.translated && "leading-[1.9]")}
          />

          {post.tags?.length > 0 && (
            <section aria-labelledby="blog-post-topics" className="flex flex-col gap-3">
              <h2 id="blog-post-topics" className="font-sans text-sm font-medium tracking-normal text-foreground">{t("post.topics")}</h2>
              <div className="flex flex-wrap gap-2">
                {post.tags.map((tag) => (
                  <Badge key={tag} variant="secondary" className="capitalize" asChild>
                    <Link to={`/blog?tag=${encodeURIComponent(tag)}`}>{tag}</Link>
                  </Badge>
                ))}
              </div>
            </section>
          )}

          <ShareRow url={surfaceUrl("site", `/blog/${post.slug}`)} title={shown.title} />
          <Separator />
          <PostCta />
          <PostNeighbours newer={data.newer} older={data.older} />
          <BackLink />
        </article>
      )}
    </BlogShell>
  )
}

export default BlogPost
