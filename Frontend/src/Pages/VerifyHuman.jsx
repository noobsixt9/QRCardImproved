import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCommonText } from "@/i18n/use-common-text";

/**
 * VerifyHuman — reCAPTCHA checkpoint page.
 * Users are redirected here when suspicious activity is detected.
 * After passing the CAPTCHA they are sent back to the previous page.
 */
const VerifyHuman = () => {
  const navigate = useNavigate();
  const { t, containerProps } = useCommonText();
  const tabTitle = t("human.tabTitle");

  useEffect(() => {
    document.title = `${tabTitle} — QRCard`;
  }, [tabTitle]);

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-background px-6 py-10 text-center font-sans text-foreground antialiased" {...containerProps()}>
      <span className="flex size-14 items-center justify-center rounded-2xl bg-muted text-signal">
        <ShieldCheck className="size-6" aria-hidden="true" />
      </span>
      <h1 className="font-sans text-3xl font-medium tracking-tight">{t("human.title")}</h1>
      <p className="max-w-sm text-pretty text-muted-foreground">{t("human.body")}</p>
      <Button size="lg" className="h-11 rounded-full px-6" onClick={() => navigate(-1)}>{t("action.continue")}</Button>
    </div>
  );
};

export default VerifyHuman;
