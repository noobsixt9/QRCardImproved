import { SettingRow } from "@/components/app/account/setting-row"
import { useAccountText } from "@/i18n/use-account-text"

/**
 * Settings → Account: the "Username" row. Read-only: a username is permanent (the card's
 * address, its QR codes and every printed card are built from it), so there is nothing to
 * change here and the row says so.
 */
export function UsernameRow({ username }) {
  const { t, containerProps } = useAccountText()
  return (
    <div {...containerProps()}>
      <SettingRow title={t("username.title")} description={t("username.permanent")}>
        <span className="truncate font-mono text-sm" lang="en">{username || "—"}</span>
      </SettingRow>
    </div>
  )
}
