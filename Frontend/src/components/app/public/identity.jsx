import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { usePublicText } from "@/i18n/use-public-text"
import { NE_FONT, clean, getInitials } from "./helpers"
import { OpenToWorkArc } from "@/components/app/open-to-work-arc"
import { useCareerText } from "@/i18n/use-career-text"
import { OpenToWorkTag } from "./open-to-work"
import { VerifiedMark } from "./verifications"

/**
 * Avatar, name, role and bio, with the Nepali versions alongside when the owner added them.
 * While the visitor reads the page in Nepali, the Nepali versions come first.
 * The verified icon follows the name when the profile carries an active verification;
 * it sits beside the heading, not inside it, so the heading stays just the name.
 * An owner who is open to work gets the words curved around the upper right of their photo, outside its ring, or a small tag under
 * the role when the photo is hidden.
 */
export function Identity({ profile, username, avatarUrl, showAvatar, showBio, tone, surface }) {
  const { isNepali } = usePublicText()
  const { t: careerText } = useCareerText()
  const openToWork = profile.career?.open_to_work === true
  const name = clean(profile.full_name)
  const nameNe = clean(profile.full_name_ne)
  const role = [clean(profile.job_title), clean(profile.company)].filter(Boolean).join(" · ")
  const roleNe = [clean(profile.job_title_ne), clean(profile.company_ne)].filter(Boolean).join(" · ")
  const displayName = name || nameNe || username
  const nepaliFirst = isNepali && Boolean(nameNe)
  const mark = (
    <VerifiedMark verification={profile.verification} name={nepaliFirst ? nameNe : displayName} tone={tone} className="ml-1 -translate-y-0.5" />
  )

  const roleLine = role && (
    <p className="break-words text-muted-foreground" style={tone.muted}>{role}</p>
  )
  const roleNeLine = roleNe && (
    <p lang="ne" className="leading-relaxed break-words text-muted-foreground" style={{ ...NE_FONT, ...tone.muted }}>
      {roleNe}
    </p>
  )

  return (
    <div className="flex flex-col items-center gap-4 text-center">
      {showAvatar && (
        <div className="relative">
          <Avatar
            className="size-24 ring-2 ring-signal/40 ring-offset-4 ring-offset-card"
            style={tone.themed ? { "--tw-ring-color": tone.accent, "--tw-ring-offset-color": surface } : undefined}
          >
            {avatarUrl && <AvatarImage src={avatarUrl} alt={nepaliFirst ? nameNe : displayName} />}
            <AvatarFallback
              className="bg-primary text-2xl font-medium text-primary-foreground"
              style={tone.primaryButton}
            >
              {getInitials(name || nameNe)}
            </AvatarFallback>
          </Avatar>
          {openToWork && <OpenToWorkArc label={careerText("public.tag")} style={tone.themed ? tone.accentText : undefined} />}
        </div>
      )}
      <div className="flex max-w-full flex-col gap-1">
        {nepaliFirst ? (
          <>
            <div className="break-words">
              <h1 lang="ne" className="inline text-3xl leading-snug font-medium" style={NE_FONT}>{nameNe}</h1>
              {mark}
            </div>
            {name && (
              <p className="font-sans text-xl font-medium tracking-tight break-words">{name}</p>
            )}
          </>
        ) : (
          <>
            <div className="break-words">
              {name || !nameNe ? (
                <h1 className="inline font-sans text-3xl font-medium tracking-tight">{displayName}</h1>
              ) : (
                <h1 lang="ne" className="inline text-3xl leading-snug font-medium" style={NE_FONT}>{nameNe}</h1>
              )}
              {mark}
            </div>
            {name && nameNe && (
              <p lang="ne" className="text-xl leading-snug font-medium break-words" style={NE_FONT}>{nameNe}</p>
            )}
          </>
        )}
        {isNepali ? <>{roleNeLine}{roleLine}</> : <>{roleLine}{roleNeLine}</>}
        {!showAvatar && <OpenToWorkTag career={profile.career} tone={tone} className="mt-1.5" />}
      </div>
      {showBio && profile.bio && (
        <p className="mx-auto max-w-[36ch] text-sm leading-relaxed text-balance break-words text-muted-foreground" style={tone.muted}>
          {profile.bio}
        </p>
      )}
    </div>
  )
}
