import { useEffect, useState } from "react"
import { CircleAlert, ExternalLink, Newspaper, PenLine, Plus, Search } from "lucide-react"
import { SurfaceLink } from "@/components/surface/surface-link"
import { PageHeader, PANEL } from "@/components/app/page"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { adminBlogApi } from "@/services/saasApi"
import { formatWhen, STATUS_FILTERS } from "./blog-admin"
import { useAdminResource } from "./use-admin-resource"

const fetchPosts = (arg) => adminBlogApi.list(JSON.parse(arg))

export function BlogStatusBadge({ status }) {
  return status === "PUBLISHED" ? <Badge>Published</Badge> : <Badge variant="outline">Draft</Badge>
}

function PostRow({ post, onOpen }) {
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <BlogStatusBadge status={post.status} />
          {!post.has_nepali && <Badge variant="secondary">English Only</Badge>}
          {post.tags.slice(0, 3).map((tag) => <Badge key={tag} variant="ghost" className="text-muted-foreground capitalize">{tag}</Badge>)}
        </div>
        <button type="button" onClick={() => onOpen(post.id)} className="w-fit max-w-full truncate text-left font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:underline">
          {post.title}
        </button>
        <p className="truncate text-sm text-muted-foreground">
          /blog/{post.slug} · {post.words.toLocaleString("en-US")} words · {post.status === "PUBLISHED" ? `Published ${formatWhen(post.published_at)}` : `Edited ${formatWhen(post.updated_at)}`}
          {post.author ? ` · ${post.author.username}` : ""}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {post.status === "PUBLISHED" && (
          <Button variant="ghost" size="sm" asChild>
            <SurfaceLink surface="site" to={`/blog/${post.slug}`} target="_blank" rel="noopener noreferrer">
              <ExternalLink data-icon="inline-start" />
              View Post
            </SurfaceLink>
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => onOpen(post.id)}>
          <PenLine data-icon="inline-start" />
          Edit
        </Button>
      </div>
    </li>
  )
}

/** Every post, drafts included, with search and a status filter. `onOpen(id | "new")` opens the editor. */
export function BlogList({ onOpen }) {
  const [typed, setTyped] = useState("")
  const [q, setQ] = useState("")
  const [status, setStatus] = useState("")
  const [page, setPage] = useState(1)
  const list = useAdminResource(fetchPosts, JSON.stringify({ q, status, page }), { keepPrevious: true })

  // The list follows the search box a moment after typing stops.
  useEffect(() => {
    const id = setTimeout(() => { setQ(typed.trim()); setPage(1) }, 300)
    return () => clearTimeout(id)
  }, [typed])

  const data = list.data
  const posts = data?.posts || []
  const counts = data?.counts || { all: 0, published: 0, draft: 0 }
  const filtered = Boolean(q || status)

  return (
    <>
      <PageHeader eyebrow="Content" title="Blog" description="Write, publish, and manage articles on the public QRCard blog.">
        <Button className="h-10 rounded-full px-4" onClick={() => onOpen("new")}>
          <Plus data-icon="inline-start" />
          New Post
        </Button>
      </PageHeader>

      {list.error && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Posts Could Not Be Loaded</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-3">
            {list.error}
            <Button variant="outline" size="sm" onClick={list.reload}>Try Again</Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <ToggleGroup
          type="single"
          variant="outline"
          value={status || "ALL"}
          onValueChange={(value) => { if (value) { setStatus(value === "ALL" ? "" : value); setPage(1) } }}
          aria-label="Filter by status"
        >
          {STATUS_FILTERS.map((filter) => (
            <ToggleGroupItem key={filter.label} value={filter.value || "ALL"} className="px-3">
              {filter.label}
              <span className="text-xs text-muted-foreground tabular-nums">{counts[filter.count]}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <InputGroup className="sm:max-w-xs">
          <InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupInput type="search" value={typed} onChange={(event) => setTyped(event.target.value.slice(0, 80))} placeholder="Search title or slug" aria-label="Search posts" />
        </InputGroup>
      </div>

      {!data && list.loading ? (
        <div role="status" aria-label="Loading posts" className="flex flex-col gap-3">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20 w-full rounded-2xl" />)}
        </div>
      ) : !data ? null : posts.length === 0 ? (
        <Empty className="rounded-2xl border py-14">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Newspaper /></EmptyMedia>
            <EmptyTitle>{filtered ? "No Posts Match" : "No Posts Yet"}</EmptyTitle>
            {filtered && <EmptyDescription>Try another search or status.</EmptyDescription>}
          </EmptyHeader>
          {!filtered && (
            <EmptyContent>
              <Button onClick={() => onOpen("new")}>
                <Plus data-icon="inline-start" />
                New Post
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <Card className={PANEL}>
          <CardContent>
            <ul className="flex flex-col divide-y divide-border" aria-busy={list.loading || undefined}>
              {posts.map((post) => <PostRow key={post.id} post={post} onOpen={onOpen} />)}
            </ul>
          </CardContent>
        </Card>
      )}

      {data && (page > 1 || data.has_more) && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground tabular-nums">Page {page} · {data.total} {data.total === 1 ? "post" : "posts"}</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1 || list.loading} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</Button>
            <Button variant="outline" size="sm" disabled={!data.has_more || list.loading} onClick={() => setPage((value) => value + 1)}>Next</Button>
          </div>
        </div>
      )}
    </>
  )
}
