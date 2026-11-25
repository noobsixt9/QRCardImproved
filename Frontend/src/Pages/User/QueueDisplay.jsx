import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Maximize, Minimize, WifiOff } from "lucide-react";
import { useQueueConsole } from "@/components/app/requests/use-queues";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useQueueText } from "@/i18n/use-queue-text";

const canFullscreen = () => typeof document !== "undefined" && typeof document.documentElement.requestFullscreen === "function";

/**
 * /queue-display/:queueId — the queue's numbers and nothing else, in very large type, for a
 * spare screen or a tablet facing the waiting room. It shows the queue's name, the number
 * now being served and the next three; no names. It refreshes on its own every few seconds.
 * A page of the app (signed in): the queue must be the signed-in owner's.
 */
const QueueDisplay = () => {
  const { t, containerProps } = useQueueText();
  const { queueId } = useParams();
  const { status, data, stale } = useQueueConsole(queueId);
  const [full, setFull] = useState(false);

  useEffect(() => {
    const onChange = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // A screen facing the room should not go to sleep. Asked for where the browser can (and again
  // each time the tab comes back, since the lock is dropped while it is hidden); never relied on.
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.wakeLock?.request) return undefined;
    let lock = null;
    let gone = false;
    const hold = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then((held) => {
        if (gone) held.release().catch(() => {});
        else lock = held;
      }).catch(() => { /* not allowed, or the battery is low */ });
    };
    document.addEventListener("visibilitychange", hold);
    hold();
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", hold);
      lock?.release().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const previous = document.title;
    document.title = data?.queue?.name ? `${data.queue.name} · ${t("display.title")}` : t("display.title");
    return () => { document.title = previous; };
  }, [data?.queue?.name, t]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const back = (
    <Button variant="ghost" size="sm" className="rounded-full text-muted-foreground" asChild>
      <Link to="/requests?tab=queue">
        <ArrowLeft data-icon="inline-start" />
        {t("display.back")}
      </Link>
    </Button>
  );

  if (status === "loading") {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background" role="status" aria-label={t("state.loading")}>
        <Spinner className="size-8" />
      </div>
    );
  }

  if (status !== "ready" || !data) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-4 bg-background px-6 text-center font-sans text-foreground" {...containerProps()}>
        <h1 className="text-3xl font-semibold">{t(status === "missing" ? "display.notFoundTitle" : "state.errorTitle")}</h1>
        <p className="max-w-sm text-pretty text-muted-foreground">{t(status === "missing" ? "display.notFoundBody" : "display.offline")}</p>
        {back}
      </div>
    );
  }

  const { queue, current, next } = data;

  return (
    <div className="flex min-h-svh flex-col bg-background font-sans text-foreground antialiased" {...containerProps()}>
      <header className="flex items-center justify-between gap-3 px-4 py-3 sm:px-8">
        {/* The controls fade back so the room sees numbers, not buttons; they return on hover or focus. */}
        <div className="opacity-40 transition-opacity focus-within:opacity-100 hover:opacity-100">{back}</div>
        <div className="flex items-center gap-2 opacity-40 transition-opacity focus-within:opacity-100 hover:opacity-100">
          {canFullscreen() && (
            <Button variant="ghost" size="sm" className="rounded-full text-muted-foreground" onClick={toggleFullscreen}>
              {full ? <Minimize data-icon="inline-start" /> : <Maximize data-icon="inline-start" />}
              {t(full ? "display.exitFullscreen" : "display.fullscreen")}
            </Button>
          )}
        </div>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center gap-[3vh] px-4 pb-[4vh] text-center">
        <h1 className="max-w-full text-[clamp(1.5rem,5vw,4.5rem)] leading-tight font-semibold break-words">{queue.name}</h1>

        <section className="flex flex-col items-center" aria-live="polite">
          <p className="text-[clamp(1rem,3vw,2.5rem)] font-medium tracking-wide text-muted-foreground uppercase">{t("display.nowServing")}</p>
          <p className="text-[clamp(7rem,38vw,34vh)] leading-none font-semibold text-signal tabular-nums">
            {current ? current.number : "–"}
          </p>
        </section>

        <section className="flex flex-col items-center gap-[1.5vh]">
          <p className="text-[clamp(0.9rem,2.4vw,2rem)] font-medium tracking-wide text-muted-foreground uppercase">{t("display.next")}</p>
          {next.length > 0 ? (
            <ol className="flex flex-wrap items-center justify-center gap-[3vw]">
              {next.map((number) => (
                <li key={number} className="min-w-[14vw] rounded-3xl border bg-card px-[3vw] py-[1.5vh] text-[clamp(2.5rem,11vw,12vh)] leading-none font-semibold tabular-nums">
                  {number}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-[clamp(1.1rem,3vw,2.5rem)] text-muted-foreground">{t(queue.is_open ? "display.noNext" : "display.closed")}</p>
          )}
        </section>
      </main>

      {stale && (
        <p className="flex items-center justify-center gap-2 bg-muted px-4 py-2 text-sm text-muted-foreground" role="status">
          <WifiOff className="size-4 shrink-0" aria-hidden="true" />
          {t("display.offline")}
        </p>
      )}
    </div>
  );
};

export default QueueDisplay;
