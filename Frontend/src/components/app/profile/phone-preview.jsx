import { Mail, MessageCircle, MessagesSquare, Phone, Star, UserRoundPlus, Users, Wifi } from "lucide-react"
import { OpenToWorkArc } from "@/components/app/open-to-work-arc"
import { VerifiedIcon } from "@/components/app/verified-icon"
import { readableOn } from "@/data/theme"
import { useCareerText } from "@/i18n/use-career-text"
import { useProfileText } from "@/i18n/use-profile-text"
import { usePublicText } from "@/i18n/use-public-text"
import { cn } from "@/lib/utils"
import { initialsOf } from "../nav"
import { LINK_ICON } from "./link-icons"

/**
 * The public profile as a visitor sees it on a phone, drawn with a theme.
 * Used wherever the profile's content or look is being edited.
 *
 * profile: { full_name, job_title, company, bio, phone, public_email, avatar_url }
 *          plus, optionally, { profile_type, business } to hint at a business's review link and guest Wi-Fi
 * links:   [{ id, title, icon, active }]   (only active ones are shown)
 * theme:   from resolveTheme()             ({ background, surface, text, muted, accent, button })
 * options: { showAvatar, showBio }
 * openToWork: true puts the "Open to Work" curved around the photo, as on the public profile
 * verified: true when the owner has an active verification, which puts the verified icon after the name
 *
 * The colours are the visitor-facing theme, which is user data, so they are
 * applied inline rather than through the app's own tokens.
 */
export function PhonePreview({ profile = {}, links = [], theme, username = "you", options = {}, verified = false, openToWork = false, className }) {
  const { t } = useProfileText()
  // The labels inside the phone are the public page's own, so they read as visitors will see them.
  const { t: pt } = usePublicText()
  const openToWorkLabel = useCareerText().t("public.tag")
  const { showAvatar = true, showBio = true } = options
  const name = profile.full_name || t("preview.yourName")
  const role = [profile.job_title, profile.company].filter(Boolean).join(" · ")
  const onAccent = readableOn(theme.accent)
  const shown = links.filter((link) => link.active)
  // Only a hint: the full business block is on the real page.
  const business = profile.profile_type === "BUSINESS" && profile.business ? profile.business : null
  const hasReview = Boolean(business?.review_url?.trim())
  const wifiName = business?.wifi?.ssid?.trim() || ""

  const buttonStyle =
    theme.button === "outline"
      ? { border: `1.5px solid ${theme.accent}`, color: theme.text, background: "transparent" }
      : theme.button === "soft"
        ? { background: theme.surface, color: theme.text, border: `1px solid ${theme.muted}33` }
        : { background: theme.accent, color: onAccent, border: "1.5px solid transparent" }

  return (
    <div className={cn("relative mx-auto w-full max-w-[19rem]", className)} aria-label={t("preview.phoneLabel")} role="img">
      {/* Phone body */}
      <div className="rounded-[2.75rem] border-[10px] border-foreground/90 bg-foreground/90 shadow-2xl shadow-black/25">
        <div
          className="relative flex h-[36rem] flex-col gap-5 overflow-y-auto rounded-[2.1rem] px-5 pt-10 pb-6 [scrollbar-width:none]"
          style={{ background: theme.background, color: theme.text }}
        >
          <span className="absolute top-2.5 left-1/2 h-5 w-24 -translate-x-1/2 rounded-full bg-black/85" aria-hidden="true" />

          {/* Identity */}
          <div className="flex flex-col items-center gap-3 text-center">
            {showAvatar && (
              <span className={cn("relative inline-flex", openToWork && "mt-5")}>
                {profile.avatar_url ? (
                  <img src={profile.avatar_url} alt="" className="size-20 rounded-full object-cover" style={{ boxShadow: `0 0 0 3px ${theme.background}, 0 0 0 5px ${theme.accent}` }} />
                ) : (
                  <span className="flex size-20 items-center justify-center rounded-full text-xl font-semibold" style={{ background: theme.accent, color: onAccent, boxShadow: `0 0 0 3px ${theme.background}, 0 0 0 5px ${theme.accent}` }}>
                    {initialsOf(name)}
                  </span>
                )}
                {openToWork && <OpenToWorkArc label={openToWorkLabel} style={{ color: theme.accent }} />}
              </span>
            )}
            <div className="flex flex-col gap-0.5">
              <span className="text-lg leading-tight font-semibold tracking-tight">
                {name}
                {verified && <VerifiedIcon className="ml-1 inline size-[1.15em] -translate-y-px" style={{ color: theme.accent }} />}
              </span>
              {role && <span className="text-xs" style={{ color: theme.muted }}>{role}</span>}
            </div>
            {showBio && profile.bio && <p className="line-clamp-4 text-xs leading-relaxed text-balance" style={{ color: theme.muted }}>{profile.bio}</p>}
          </div>

          {/* Quick contact */}
          {(profile.phone || profile.public_email) && (
            <div className="flex justify-center gap-2">
              {profile.phone && (
                <span className="flex size-9 items-center justify-center rounded-full" style={{ background: theme.surface, color: theme.accent }}><Phone className="size-4" /></span>
              )}
              {profile.public_email && (
                <span className="flex size-9 items-center justify-center rounded-full" style={{ background: theme.surface, color: theme.accent }}><Mail className="size-4" /></span>
              )}
            </div>
          )}

          {/* Links */}
          {shown.length > 0 && (
            <ul className="flex flex-col gap-2">
              {shown.map((link) => {
                const Icon = LINK_ICON[link.icon] || LINK_ICON.globe
                return (
                  <li key={link.id} className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-medium" style={buttonStyle}>
                    <Icon className="size-3.5 shrink-0" />
                    <span className="truncate">{link.title}</span>
                  </li>
                )
              })}
            </ul>
          )}

          {(hasReview || wifiName) && (
            <div className="flex flex-wrap justify-center gap-2">
              {hasReview && (
                <span className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold" style={{ background: theme.surface, color: theme.text }}>
                  <Star className="size-3.5" />
                  {pt("business.review")}
                </span>
              )}
              {wifiName && (
                <span className="flex min-w-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold" style={{ background: theme.surface, color: theme.text }}>
                  <Wifi className="size-3.5 shrink-0" />
                  <span className="truncate">{wifiName}</span>
                </span>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="mt-auto flex flex-col gap-2 pt-2">
            <span className="flex items-center justify-center gap-2 rounded-full py-2.5 text-xs font-semibold" style={{ background: theme.accent, color: onAccent }}>
              <UserRoundPlus className="size-3.5" />
              {pt("action.saveContact")}
            </span>
            <span className="flex items-center justify-center gap-2 rounded-full py-2.5 text-xs font-semibold" style={{ background: theme.surface, color: theme.text }}>
              <Users className="size-3.5" />
              {pt("action.exchangeContact")}
            </span>
            {(profile.whatsapp || profile.viber) && (
              <div className="flex gap-2">
                {profile.whatsapp && (
                  <span className="flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-[11px] font-semibold" style={{ background: theme.surface, color: theme.text }}>
                    <MessageCircle className="size-3.5" />
                    WhatsApp
                  </span>
                )}
                {profile.viber && (
                  <span className="flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-[11px] font-semibold" style={{ background: theme.surface, color: theme.text }}>
                    <MessagesSquare className="size-3.5" />
                    Viber
                  </span>
                )}
              </div>
            )}
            <span className="pt-2 text-center font-mono text-[9px]" style={{ color: theme.muted }}>qrcard.dev/u/{username}</span>
          </div>
        </div>
      </div>
    </div>
  )
}
