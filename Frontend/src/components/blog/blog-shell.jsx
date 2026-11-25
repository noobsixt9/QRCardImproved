import { MotionConfig } from "motion/react"
import { SiteFooter } from "@/components/landing/site-footer"
import { SiteHeader } from "@/components/landing/site-header"
import { cn } from "@/lib/utils"

/** The frame of a blog page: the landing page's header and footer around the content. */
export function BlogShell({ className, children }) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-svh flex-col bg-background font-sans text-foreground antialiased selection:bg-signal selection:text-signal-foreground">
        <SiteHeader />
        <main className={cn("mx-auto flex w-full max-w-6xl flex-1 flex-col px-5 pt-28 pb-20 sm:px-6 sm:pt-36", className)}>{children}</main>
        <SiteFooter />
      </div>
    </MotionConfig>
  )
}
