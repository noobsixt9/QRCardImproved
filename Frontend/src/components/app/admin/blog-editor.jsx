import { ArrowLeft, CircleAlert } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { adminBlogApi } from "@/services/saasApi"
import { BlogEditorForm } from "./blog-editor-form"
import { useAdminResource } from "./use-admin-resource"

// A new post has nothing to load but the addresses images may come from (for the preview of restored text).
const fetchPost = (id) =>
  id === "new"
    ? adminBlogApi.list({ page: 1 }).then((data) => ({ post: null, image_prefixes: data?.image_prefixes || [] }), () => ({ post: null, image_prefixes: [] }))
    : adminBlogApi.get(id)

/** Loads the post (unless it is a new one) and shows the form. */
export function BlogEditor({ postId, onClose, onCreated }) {
  const isNew = postId === "new"
  const loaded = useAdminResource(fetchPost, postId)

  if (!loaded.data) {
    return (
      <div className="flex flex-col gap-6">
        <Button variant="ghost" className="-ml-2 w-fit" onClick={onClose}>
          <ArrowLeft data-icon="inline-start" />
          Back to Posts
        </Button>
        {loaded.error ? (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>Post Could Not Be Loaded</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-3">
              {loaded.error}
              <Button variant="outline" size="sm" onClick={loaded.reload}>Try Again</Button>
            </AlertDescription>
          </Alert>
        ) : (
          <div role="status" aria-label="Loading post" className="flex flex-col gap-4">
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="h-64 w-full rounded-2xl" />
            <Skeleton className="h-96 w-full rounded-2xl" />
          </div>
        )}
      </div>
    )
  }

  return <BlogEditorForm initialPost={isNew ? null : loaded.data.post} imagePrefixes={loaded.data.image_prefixes || []} onClose={onClose} onCreated={onCreated} />
}
