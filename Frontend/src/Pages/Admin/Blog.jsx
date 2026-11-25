import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { AppShell } from "@/components/app/app-shell";
import { currentAccountId, purgeForeignDrafts } from "@/components/app/admin/blog-admin";
import { BlogEditor } from "@/components/app/admin/blog-editor";
import { BlogList } from "@/components/app/admin/blog-list";
import { PageBody } from "@/components/app/page";

const POST_ID = /^(?:new|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/* The admin panel's Blog page: the list of posts, or with ?post=<id | new> the editor for one. English only. */
const AdminBlog = () => {
  const [params, setParams] = useSearchParams();
  const wanted = params.get("post") || "";
  const postId = POST_ID.test(wanted) ? wanted.toLowerCase() : "";

  // Unsaved text another admin left in this browser is removed before anything is shown.
  useEffect(() => {
    try { purgeForeignDrafts(localStorage, currentAccountId(localStorage)); } catch { /* storage blocked */ }
  }, []);

  const open = (id, options) => setParams(id ? { post: id } : {}, options);

  return (
    <AppShell admin title="Blog">
      <PageBody>
        {postId ? (
          <BlogEditor key={postId} postId={postId} onClose={() => open("")} onCreated={(id) => open(id, { replace: true })} />
        ) : (
          <BlogList onOpen={(id) => open(id)} />
        )}
      </PageBody>
    </AppShell>
  );
};

export default AdminBlog;
