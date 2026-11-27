import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { QrCode, TriangleAlert } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { Designer } from "@/components/app/designer/designer";
import { newHandoffId, savePrintHandoff } from "@/components/app/designer/print-handoff";
import { PageBody, PageHeader } from "@/components/app/page";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { styledQrDataUrl } from "@/components/app/share/qr-design";
import { API_URL, getHeaders } from "../../config/api";

/* The accent picked in the landing page's mini studio, if a design was started there. */
function readDraftAccent() {
  try {
    const draft = JSON.parse(localStorage.getItem("qrcardStudioDraft") || "null");
    return /^#[0-9a-f]{6}$/i.test(draft?.accent || "") ? draft.accent : null;
  } catch { return null; }
}

const CardDesign = () => {
  const navigate = useNavigate();
  const [data,    setData]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState("");
  const [draftAccent] = useState(readDraftAccent);

  useEffect(() => {
    const load = async () => {
      // username lives on the user row, not the profile row
      let username = "";
      try { username = JSON.parse(localStorage.getItem("user") || "{}").username || ""; } catch { /* signed-out data */ }
      try {
        setLoading(true);
        const [pRes, qrRes] = await Promise.all([
          fetch(`${API_URL}/profile`,  { headers: getHeaders() }),
          fetch(`${API_URL}/qr`,       { headers: getHeaders() }),
        ]);
        let profile = {};
        let codes = null;
        if (pRes.ok)  { const r = await pRes.json();  profile = r.data?.profile || r.data || {}; }
        if (qrRes.ok) { const r = await qrRes.json(); codes = r.data; }
        // The codes are drawn in the account's saved style, the same as everywhere else. The
        // plain server images (qr_data_url) are kept for the print handoff, which the
        // server-rendered card still uses. Falls back to the plain image if styling fails.
        const design = codes?.design || null;
        const styled = async (code, value) => {
          if (!code || !value) return code?.qr_data_url || null;
          try { return await styledQrDataUrl(design, value, { size: 600 }); }
          catch { return code.qr_data_url || null; }
        };
        const [onlineStyled, offlineStyled] = await Promise.all([
          styled(codes?.online, codes?.online?.url),
          styled(codes?.offline, codes?.offline?.vcard_content),
        ]);
        setData({
          profile,
          username,
          qr: { online: onlineStyled, offline: offlineStyled },
          // Plain images, for the print handoff metadata (small URLs, not data URLs).
          qrPlain: { online: codes?.online?.qr_data_url || null, offline: codes?.offline?.qr_data_url || null },
        });
      } catch { setError("Failed to load profile details."); }
      finally  { setLoading(false); }
    };
    load();
  }, []);

  /*
   * Hand the finished card to the order page. The small summary (previews and the details
   * it prints) travels through the router; the print renders and the editable design are
   * megabytes, so they go through the print handoff and are found again by `print_handoff`.
   */
  const handleOrder = ({ front, back, codes, corner, print, doc }) => {
    const profile = data?.profile;
    const handoff = newHandoffId();
    savePrintHandoff({ id: handoff, front: print.front, back: print.back, doc });
    const design = {
      custom:        true,
      print_handoff: handoff,
      preview_front: front,
      preview_back:  back,
      corner:        corner,
      corner_style:  corner === "square" ? "sharp" : "rounded",
      card_qr_type:  codes.online && codes.offline ? "BOTH" : codes.offline ? "OFFLINE" : "ONLINE",
      front_qr_url:  data?.qrPlain?.online  || null,
      back_qr_url:   data?.qrPlain?.offline || null,
      profile_name:     profile?.full_name    || "",
      profile_title:    profile?.job_title    || "",
      profile_company:  profile?.company      || "",
      profile_phone:    profile?.phone        || "",
      profile_email:    profile?.public_email || "",
      profile_website:  (profile?.website || "").replace(/^https?:\/\//, ""),
      profile_username: data?.username,
    };
    // Kept so the order page still shows the card after a reload.
    try { localStorage.setItem("qrCardActiveDesign", JSON.stringify({ design })); } catch { /* too large to keep */ }
    navigate("/printing-order", { state: { design } });
  };

  const missingCodes = data && (!data.qr.online || !data.qr.offline);

  return (
    <AppShell title="Card Design">
      <PageBody>
        <PageHeader title="Card Design" description="Customise the front and back of your physical business card for print." />

        {error && (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>Something Went Wrong</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {missingCodes && (
          <Alert>
            <QrCode aria-hidden="true" />
            <AlertTitle>{!data.qr.online && !data.qr.offline ? "No QR Codes Yet" : "One QR Code Is Missing"}</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-2">
              Generate it to add it to your card.
              <Button variant="outline" size="sm" asChild><Link to="/qr-codes">Open QR Codes</Link></Button>
            </AlertDescription>
          </Alert>
        )}

        {loading && (
          <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]" role="status" aria-label="Loading the editor">
            <Skeleton className="hidden h-96 rounded-2xl lg:block" />
            <Skeleton className="aspect-[7/4] w-full rounded-2xl" />
          </div>
        )}

        {data && <Designer data={data} accent={draftAccent || "#059669"} onOrder={handleOrder} />}
      </PageBody>
    </AppShell>
  );
};

export default CardDesign;
