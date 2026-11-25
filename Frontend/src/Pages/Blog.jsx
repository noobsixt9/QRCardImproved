import { useSearchParams } from "react-router-dom"
import { CircleAlert, Newspaper, RefreshCw } from "lucide-react"
import { FeaturedPost, PostCard } from "@/components/blog/blog-card"
import { BlogShell } from "@/components/blog/blog-shell"
import { useBlogIndex, useBlogTags } from "@/components/blog/use-blog"
import { useDocumentMeta } from "@/components/blog/use-document-meta"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useBlogText } from "@/i18n/use-blog-text"
import { useCommonText } from "@/i18n/use-common-text"
import { cn } from "@/lib/utils"

const cleanTag = (value) => String(value || "").trim().toLowerCase().slice(0, 24)

function IndexSkeleton({ label }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-10">
      <Skeleton className="h-80 w-full rounded-3xl" />
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-96 rounded-3xl" />)}
      </div>
    </div>
  )
}

/** The blog's index: the newest article large, the rest in a grid, filtered by topic. Public, on the site. */
const Blog = () => {
  const { t, isNepali } = useBlogText()
  const { t: tc } = useCommonText()
  const [params, setParams] = useSearchParams()
  const tag = cleanTag(params.get("tag"))
  const index = useBlogIndex(tag)
  const tags = useBlogTags()

  useDocumentMeta(t("index.docTitle"), t("index.metaDescription"))

  const chooseTag = (next) => setParams(next ? { tag: next } : {}, { preventScrollReset: true })
  const [featured, ...rest] = index.posts
  // The large card is for the unfiltered first view only; under a topic every post is a grid card.
  const grid = tag ? index.posts : rest
  const chips = tags.length > 0 || tag

  return (
    <BlogShell>
      <header className="flex max-w-3xl flex-col gap-5">
        <p className="text-sm font-medium text-signal">{t("index.eyebrow")}</p>
        <h1 className={cn("text-fade font-sans text-4xl font-medium tracking-tighter text-balance sm:text-6xl", isNepali && "py-1 leading-[1.4] tracking-normal")}>{t("index.title")}</h1>
        <p className="max-w-xl text-lg text-pretty text-muted-foreground">{t("index.lede")}</p>
      </header>

      {chips && (
        <nav aria-label={t("index.topics")} className="mt-10 flex flex-wrap gap-2">
          <Button variant={tag ? "outline" : "default"} size="sm" className="rounded-full px-4" aria-pressed={!tag} onClick={() => chooseTag("")}>
            {t("index.allTopics")}
          </Button>
          {tags.map((entry) => (
            <Button
              key={entry.tag}
              variant={tag === entry.tag ? "default" : "outline"}
              size="sm"
              className="rounded-full px-4 capitalize"
              aria-pressed={tag === entry.tag}
              onClick={() => chooseTag(tag === entry.tag ? "" : entry.tag)}
            >
              {entry.tag}
              <span className="text-xs tabular-nums opacity-60">{entry.count}</span>
            </Button>
          ))}
          {tag && !tags.some((entry) => entry.tag === tag) && (
            <Button variant="default" size="sm" className="rounded-full px-4 capitalize" aria-pressed="true" onClick={() => chooseTag("")}>{tag}</Button>
          )}
        </nav>
      )}

      <div className="mt-10 flex flex-col gap-10">
        {index.loading ? (
          <IndexSkeleton label={t("index.loading")} />
        ) : index.error ? (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>{t("index.error.title")}</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-3">
              {t("index.error.body")}
              <Button variant="outline" size="sm" onClick={index.retry}>
                <RefreshCw data-icon="inline-start" />
                {tc("action.retry")}
              </Button>
            </AlertDescription>
          </Alert>
        ) : index.posts.length === 0 ? (
          <Empty className="rounded-3xl border py-16">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Newspaper /></EmptyMedia>
              <EmptyTitle>{tag ? t("index.emptyTopic.title") : t("index.empty.title")}</EmptyTitle>
              <EmptyDescription>{tag ? t("index.emptyTopic.body", { topic: tag }) : t("index.empty.body")}</EmptyDescription>
            </EmptyHeader>
            {tag && (
              <EmptyContent>
                <Button variant="outline" className="rounded-full" onClick={() => chooseTag("")}>{t("index.showAll")}</Button>
              </EmptyContent>
            )}
          </Empty>
        ) : (
          <>
            {!tag && featured && <FeaturedPost post={featured} />}
            {grid.length > 0 && (
              <section aria-label={t("index.more")} className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {grid.map((post) => <PostCard key={post.slug} post={post} />)}
              </section>
            )}
            {index.moreError && (
              <Alert variant="destructive">
                <CircleAlert />
                <AlertDescription>{t("index.moreError")}</AlertDescription>
              </Alert>
            )}
            {index.hasMore && (
              <div className="flex justify-center">
                <Button variant="outline" size="lg" className="rounded-full px-8" disabled={index.loadingMore} onClick={index.loadMore}>
                  {index.loadingMore && <Spinner data-icon="inline-start" />}
                  {index.loadingMore ? t("index.loadingMore") : t("index.loadMore")}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </BlogShell>
  )
}

export default Blog
