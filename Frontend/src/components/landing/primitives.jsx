import { useRef } from "react"
import { motion, useScroll, useTransform } from "motion/react"
import { useLandingText } from "@/i18n/use-landing-text"
import { cn } from "@/lib/utils"
import { EASE } from "./shared"

/** Lifts its children into place the first time they scroll into view. */
export function Reveal({ className, delay = 0, y = 28, children, ...props }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.9, ease: EASE, delay }}
      {...props}
    >
      {children}
    </motion.div>
  )
}

/** The brand mark: a QR finder pattern. */
export function Logo({ className }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-sans text-base font-semibold tracking-tight", className)}>
      <svg viewBox="0 0 14 14" className="size-5" aria-hidden="true">
        <rect x="1" y="1" width="12" height="12" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <rect x="4.5" y="4.5" width="5" height="5" rx="1.5" className="fill-signal" />
      </svg>
      QRCard
    </span>
  )
}

export function Section({ id, className, children }) {
  return (
    <section id={id} className={cn("mx-auto w-full max-w-6xl scroll-mt-20 px-5 py-12 sm:px-6 sm:py-24", className)}>
      {children}
    </section>
  )
}

/**
 * A heading whose words rise out of a mask, one after another.
 * Devanagari is taller than Latin, above and below the line: in Nepali each word gets a
 * looser line and some padding, so the mask and the gradient fill do not cut the matras.
 * The text is only ever split at spaces, never inside a word.
 */
export function Heading({ as: Tag = "h2", children, className }) {
  const { isNepali } = useLandingText()
  return (
    <Tag
      className={cn("font-sans font-medium tracking-tighter text-balance", className, isNepali && "leading-[1.45] tracking-normal")}
      aria-label={children}
    >
      {children.split(" ").map((word, i) => (
        <span key={i} className="inline-block overflow-hidden pb-[0.14em] align-bottom" aria-hidden="true">
          <motion.span
            className={cn("text-fade inline-block", isNepali && "py-[0.1em]")}
            initial={{ y: "110%" }}
            whileInView={{ y: 0 }}
            viewport={{ once: true, margin: "-60px" }}
            transition={{ duration: 0.9, ease: EASE, delay: i * 0.05 }}
          >
            {word}&nbsp;
          </motion.span>
        </span>
      ))}
    </Tag>
  )
}

export function SectionIntro({ eyebrow, title, description, align = "left", className }) {
  return (
    <div className={cn("flex max-w-3xl flex-col gap-5", align === "center" && "mx-auto items-center text-center", className)}>
      <Reveal y={10}>
        <p className="text-sm font-medium text-signal">{eyebrow}</p>
      </Reveal>
      <Heading className="text-4xl sm:text-6xl">{title}</Heading>
      {description && (
        <Reveal delay={0.2} y={12}>
          <p className="max-w-xl text-lg text-pretty text-muted-foreground">{description}</p>
        </Reveal>
      )}
    </div>
  )
}

/**
 * A statement that lights up word by word as it is scrolled through,
 * like a line being read aloud.
 */
export function ScrollStatement({ text, className }) {
  const ref = useRef(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "end 0.5"] })
  const { isNepali } = useLandingText()
  const words = text.split(" ")
  return (
    <p
      ref={ref}
      className={cn("font-sans font-medium tracking-tighter text-balance", className, isNepali && "leading-[1.5] tracking-normal")}
      aria-label={text}
    >
      {words.map((word, i) => (
        <LitWord key={i} progress={scrollYProgress} from={i / words.length} to={(i + 1.5) / words.length}>
          {word}
        </LitWord>
      ))}
    </p>
  )
}

function LitWord({ progress, from, to, children }) {
  const opacity = useTransform(progress, [from, to], [0.16, 1])
  return (
    <motion.span aria-hidden="true" style={{ opacity }}>
      {children}{" "}
    </motion.span>
  )
}
