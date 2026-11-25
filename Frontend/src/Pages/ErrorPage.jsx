import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/landing/primitives";
import { useCommonText } from "@/i18n/use-common-text";

const ErrorPage = () => {
  const navigate = useNavigate();
  const { t, containerProps } = useCommonText();

  return (
    <div className="relative flex min-h-svh flex-col overflow-hidden bg-background font-sans text-foreground antialiased">
      <div aria-hidden="true" className="light-pool absolute top-1/2 left-1/2 h-80 w-[min(90vw,40rem)] -translate-1/2 opacity-60" />
      <header className="relative px-6 py-4">
        <Link to="/" aria-label={t("brand.home")} className="inline-block"><Logo /></Link>
      </header>

      <main className="relative flex flex-1 flex-col items-center justify-center gap-6 px-6 pb-24 text-center" {...containerProps()}>
        <p className="text-fade font-sans text-8xl font-medium tracking-tighter sm:text-9xl">404</p>
        <h1 className="font-sans text-3xl font-medium tracking-tight">{t("notFound.title")}</h1>
        <p className="max-w-md text-pretty text-muted-foreground">
          {t("notFound.body")}
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Button variant="secondary" size="lg" className="h-11 rounded-full px-5" onClick={() => navigate(-1)}>
            <ArrowLeft data-icon="inline-start" />
            {t("action.goBack")}
          </Button>
          <Button size="lg" className="h-11 rounded-full px-5" asChild>
            <Link to="/">{t("action.goHome")}</Link>
          </Button>
        </div>
      </main>
    </div>
  );
};

export default ErrorPage;
