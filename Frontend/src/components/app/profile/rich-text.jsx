import { Fragment } from "react"

/**
 * A translated sentence with elements inside it. `text` holds `{name}` placeholders and
 * `parts` maps each name to what goes there (a link, say), so the sentence stays one
 * dictionary entry and each language keeps its own word order.
 */
export function RichText({ text, parts = {} }) {
  return String(text).split(/(\{\w+\})/).map((piece, index) => {
    const name = /^\{(\w+)\}$/.exec(piece)?.[1]
    return <Fragment key={index}>{name && name in parts ? parts[name] : piece}</Fragment>
  })
}
