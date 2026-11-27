import { GoogleButton } from "@/components/app/auth-layout"
import { Logo } from "@/components/landing/primitives"

// The local Google client authorizes localhost. Return its result only to the app
// on the matching local port, where the normal signup/login handler owns the session.
export default function LocalGoogle() {
  const finish = (credential) => {
    const app = new URL(window.location.origin)
    app.hostname = "app.localhost"
    window.opener?.postMessage({ type: "qrcard-local-google", credential }, app.origin)
    window.close()
  }
  return (
    <main className="mx-auto flex min-h-svh max-w-sm flex-col justify-center gap-6 px-6">
      <Logo />
      <GoogleButton onSuccess={({ credential }) => finish(credential)} onError={() => finish(null)} />
    </main>
  )
}
