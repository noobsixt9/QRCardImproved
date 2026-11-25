import { SurfaceLink } from "@/components/surface/surface-link"
import { parseMarkdown } from "@/lib/markdown"
import { cn } from "@/lib/utils"

/*
 * Renders an article written in the blog's Markdown subset. The text is parsed to a tree
 * (lib/markdown.js) and every node becomes a React element here: no HTML string is ever
 * built, so whatever an author types is shown as text. Links and pictures were already
 * checked by the parser; anything it refused arrives here as plain text.
 */

function InlineNodes({ nodes, newTabLabel }) {
  return nodes.map((node, index) => {
    if (node.type === "text") return node.value
    if (node.type === "strong") return <strong key={index} className="font-semibold text-foreground"><InlineNodes nodes={node.children} newTabLabel={newTabLabel} /></strong>
    if (node.type === "em") return <em key={index}><InlineNodes nodes={node.children} newTabLabel={newTabLabel} /></em>
    if (node.type === "code") return <code key={index} className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[0.9em] text-foreground">{node.value}</code>
    if (node.type === "link") {
      const className = "font-medium text-foreground underline decoration-signal decoration-2 underline-offset-4 transition-colors hover:text-signal"
      const children = <InlineNodes nodes={node.children} newTabLabel={newTabLabel} />
      if (!node.external) return <SurfaceLink key={index} to={node.href} className={className}>{children}</SurfaceLink>
      return (
        <a key={index} href={node.href} target="_blank" rel="noopener noreferrer" className={className}>
          {children}
          {newTabLabel && <span className="sr-only"> {newTabLabel}</span>}
        </a>
      )
    }
    if (node.type === "image") {
      return (
        <img
          key={index}
          src={node.src}
          alt={node.alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="my-2 block aspect-video w-full rounded-2xl bg-muted object-contain ring-1 ring-foreground/8"
        />
      )
    }
    return null
  })
}

function Block({ block, newTabLabel }) {
  const inline = (nodes) => <InlineNodes nodes={nodes} newTabLabel={newTabLabel} />
  if (block.type === "heading") {
    return block.level === 2
      ? <h2 className="mt-6 font-sans text-2xl font-medium tracking-tight text-balance text-foreground sm:text-3xl">{inline(block.children)}</h2>
      : <h3 className="mt-3 font-sans text-xl font-medium tracking-tight text-balance text-foreground">{inline(block.children)}</h3>
  }
  if (block.type === "paragraph") return <p className="text-pretty">{inline(block.children)}</p>
  if (block.type === "code") {
    return (
      <pre className="overflow-x-auto rounded-2xl bg-muted p-4 font-mono text-sm leading-relaxed text-foreground ring-1 ring-foreground/8" data-language={block.lang || undefined}>
        <code>{block.text}</code>
      </pre>
    )
  }
  if (block.type === "list") {
    const List = block.ordered ? "ol" : "ul"
    return (
      <List start={block.ordered && block.start !== 1 ? block.start : undefined} className={cn("flex flex-col gap-2 pl-6 marker:text-signal", block.ordered ? "list-decimal" : "list-disc")}>
        {block.items.map((item, index) => <li key={index} className="pl-1 text-pretty">{inline(item)}</li>)}
      </List>
    )
  }
  if (block.type === "quote") {
    return (
      <blockquote className="flex flex-col gap-3 border-l-2 border-signal pl-5 text-foreground italic">
        {block.paragraphs.map((paragraph, index) => <p key={index} className="text-pretty">{inline(paragraph)}</p>)}
      </blockquote>
    )
  }
  if (block.type === "rule") return <hr className="my-2 border-border" />
  return null
}

/**
 * `source` is the Markdown text. `imagePrefixes` are the only addresses a picture may come
 * from (the API sends them with a post). `newTabLabel` is read out after a link that opens
 * in a new tab.
 */
export function MarkdownView({ source, imagePrefixes, newTabLabel = "", className, ...props }) {
  const blocks = parseMarkdown(source, { imagePrefixes: imagePrefixes || [] })
  return (
    <div className={cn("flex max-w-[70ch] flex-col gap-5 text-lg leading-relaxed break-words text-muted-foreground", className)} {...props}>
      {blocks.map((block, index) => <Block key={index} block={block} newTabLabel={newTabLabel} />)}
    </div>
  )
}
