import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Banknote, BadgeCheck, Check, ChevronDown, FileCheck, FlaskConical, Info, Landmark, Layers, Nfc, PenTool, ShieldCheck, Smartphone, TriangleAlert, Truck, Wallet } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { loadPrintHandoff, peekPrintHandoff } from "@/components/app/designer/print-handoff";
import { PageBody, PageHeader } from "@/components/app/page";
import { BankDetails } from "@/components/app/print/bank-parts";
import { ScaledCard } from "@/components/app/print/card-thumb";
import { SummaryRow } from "@/components/app/print/checkout-parts";
import { Choice } from "@/components/app/print/choice";
import { panProblemKey } from "@/components/app/print/delivery";
import { previewPropsFromDesign } from "@/components/app/print/design";
import { DiscountControls, DiscountRows } from "@/components/app/print/discount-parts";
import { discountPayload, refusalCode, refusalText, useDiscounts } from "@/components/app/print/discounts";
import { shortId } from "@/components/app/print/order-status";
import { formatPaisa as money, providerNoteKey, startPayment } from "@/components/app/print/payment";
import { ProviderOptionLabel, TestModeBadge } from "@/components/app/print/payment-parts";
import { reorderInitial, useReorderTemplate } from "@/components/app/print/reorder";
import { ReorderBanner, ReorderOutdated, ReorderUnavailable } from "@/components/app/print/reorder-parts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { usePrintErrorText, usePrintText } from "@/i18n/use-print-text";
import { cn } from "@/lib/utils";
import { ordersApi, paymentsApi } from "@/services/saasApi";
import { API_URL, getHeaders } from "../../config/api";

/*
 * Cash on delivery always works. The others work when the server says they are set up.
 * `manual` marks bank transfer: nothing is paid on another site, the buyer transfers the
 * money themselves and uploads the slip from the Orders page.
 * `labelKey` is the method's name in the `print` text namespace.
 */
const PAYMENT_METHODS = [
  { value: "cod", labelKey: "method.COD", icon: Banknote },
  { value: "esewa", labelKey: "method.ESEWA", icon: Wallet, provider: "ESEWA" },
  { value: "khalti", labelKey: "method.KHALTI", icon: Smartphone, provider: "KHALTI" },
  { value: "bank", labelKey: "method.BANK_TRANSFER", icon: Landmark, provider: "BANK_TRANSFER", manual: true },
];

/* "Rs. 8 a card. 200 or more cost Rs. 7.50 each, and 500 or more cost Rs. 7 each." from the server's price rules ("" until they load). */
/* The per-card price (paisa) and bulk saving for `qty`, from the server's paper tiers. null until loaded. */
function priceForQty(paper, qty) {
  const tiers = paper?.tiers;
  if (!tiers?.length) return null;
  const sorted = [...tiers].sort((a, b) => a.min_quantity - b.min_quantity);
  const base = sorted[0].unit_price;
  let unit = base;
  for (const tier of sorted) if (qty >= tier.min_quantity) unit = tier.unit_price;
  return { unit, savePct: base > unit ? Math.round((1 - unit / base) * 100) : 0 };
}

/* The values are what is stored with the order; the names shown come from the text namespace. */
const QUANTITIES = ["100", "200", "500", "Custom"];
const PAPERS = ["Standard", "Premium", "Matte", "Glossy"];

const PRODUCT_FORMATS = [
  { value: "PAPER_PACK", titleKey: "checkout.format.paper", noteKey: "checkout.format.paperNote", icon: Layers },
  { value: "NFC_HYBRID", titleKey: "checkout.format.nfc", noteKey: "checkout.format.nfcNote", icon: Nfc },
];

/*
 * Prices are not kept here: they come from the server (GET /orders/pricing).
 * `label` is the English name stored with the order; `labelKey` and `noteKey` are what is shown.
 */
const NFC_MATERIALS = [
  { value: "NFC_PVC", label: "Matte PVC", labelKey: "checkout.nfc.NFC_PVC", noteKey: "checkout.nfc.NFC_PVC.note" },
  { value: "NFC_BAMBOO", label: "Eco Bamboo", labelKey: "checkout.nfc.NFC_BAMBOO", noteKey: "checkout.nfc.NFC_BAMBOO.note" },
  { value: "NFC_METAL", label: "Brushed Metal", labelKey: "checkout.nfc.NFC_METAL", noteKey: "checkout.nfc.NFC_METAL.note" },
];

/* Nepal's seven provinces. `label` is the English name kept with the order; `key` is shown. */
const PROVINCES = [
  { id: "KOSHI", key: "province.KOSHI", label: "Koshi" },
  { id: "MADHESH", key: "province.MADHESH", label: "Madhesh" },
  { id: "BAGMATI", key: "province.BAGMATI", label: "Bagmati" },
  { id: "GANDAKI", key: "province.GANDAKI", label: "Gandaki" },
  { id: "LUMBINI", key: "province.LUMBINI", label: "Lumbini" },
  { id: "KARNALI", key: "province.KARNALI", label: "Karnali" },
  { id: "SUDURPASHCHIM", key: "province.SUDURPASHCHIM", label: "Sudurpashchim" },
];

/* A single-choice option tile: a left-aligned card that turns primary-bordered when chosen. */
const TILE_CARD =
  "h-auto justify-start gap-3 rounded-xl border-border p-3.5 data-[state=on]:border-primary data-[state=on]:bg-primary/10 data-[state=on]:text-foreground data-[state=on]:ring-1 data-[state=on]:ring-primary";

/** One block of the checkout form: a quiet heading, a tick once the block is complete. */
function FormSection({ title, done = false, children }) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
        {done && <Check className="size-4 text-signal" aria-hidden="true" />}
      </div>
      {children}
    </section>
  );
}

/*
 * The checkout. `reorder` is the server's template of an earlier order when one is being
 * repeated (see PrintingOrders at the bottom): the design and print file then come from
 * that order on the server, and its options and delivery details are the starting values.
 */
const Checkout = ({ reorder = null }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = usePrintText();
  const errorText = usePrintErrorText();
  const [init] = useState(() => reorderInitial(reorder));
  // A repeated custom design carries the old details: the buyer says they want that.
  const [keptOldDetails, setKeptOldDetails] = useState(false);
  const needsChoice = Boolean(reorder?.custom && reorder?.outdated) && !keptOldDetails;

  // Load design config passed from navigation state or localStorage
  const [designConfig] = useState(() => {
    if (reorder) return reorder.design_config || null;
    if (location.state && location.state.design) {
      return location.state.design;
    }
    const savedDesign = localStorage.getItem("qrCardActiveDesign");
    if (savedDesign) {
      try {
        const parsed = JSON.parse(savedDesign);
        return parsed.design || null;
      } catch (e) {
        console.error("Failed to parse saved design:", e);
      }
    }
    return null;
  });

  const [qrType] = useState(() => {
    if (reorder) return reorder.qr_type || "ONLINE";
    if (location.state && location.state.qrType) {
      return location.state.qrType;
    }
    const savedDesign = localStorage.getItem("qrCardActiveDesign");
    if (savedDesign) {
      try {
        const parsed = JSON.parse(savedDesign);
        return parsed.qrType || "ONLINE";
      } catch (e) {
        console.error("Failed to parse saved design:", e);
      }
    }
    return "ONLINE";
  });

  // A custom design is printed from its own file. The two print renders and the editable
  // design come from the editor through the print handoff: straight from memory normally,
  // from IndexedDB after a reload. If they are gone the order cannot be placed from here.
  const isCustom = Boolean(designConfig?.custom);
  // A reorder needs no handoff: the server uses the print file stored with the earlier order.
  const handoffId = reorder ? null : designConfig?.print_handoff || null;
  const [printFiles, setPrintFiles] = useState(() => (isCustom && !reorder ? peekPrintHandoff(handoffId) : null));
  const [printChecked, setPrintChecked] = useState(() => !isCustom || !handoffId || Boolean(peekPrintHandoff(handoffId)));
  useEffect(() => {
    if (printChecked) return undefined;
    let live = true;
    loadPrintHandoff(handoffId).then((found) => {
      if (!live) return;
      setPrintFiles(found);
      setPrintChecked(true);
    });
    return () => { live = false; };
  }, [printChecked, handoffId]);
  const printMissing = isCustom && !reorder && printChecked && !printFiles;
  const printReady = isCustom && (Boolean(printFiles) || Boolean(reorder));

  const [productFormat, setProductFormat] = useState(init?.productFormat || "PAPER_PACK");
  const [nfcMaterial, setNfcMaterial] = useState(init?.nfcMaterial || "NFC_PVC");
  const [nfcQty, setNfcQty] = useState(init?.nfcQty || "1");
  const [quantity, setQuantity] = useState(init?.quantity || "100");
  const [customQty, setCustomQty] = useState(init?.customQty || "150");
  const [paperType, setPaperType] = useState(init?.paperType || "Standard");
  const [paymentMethod, setPaymentMethod] = useState("cod");
  const [fullName, setFullName] = useState(init?.fullName || "");
  const [deliveryAddress, setDeliveryAddress] = useState(init?.deliveryAddress || "");
  const [province, setProvince] = useState(init?.province || ""); // one of PROVINCES
  const [city, setCity] = useState(init?.city || ""); // city or municipality
  const [company, setCompany] = useState(init?.company || "");
  const [pan, setPan] = useState(init?.pan || "");
  const [phone, setPhone] = useState(init?.phone || "");
  // The delivery zone drives the delivery fee; it is no longer asked, but derived from the
  // province (the Kathmandu Valley rate for Bagmati, the outside-valley rate elsewhere).
  const zone = province === "BAGMATI" ? "KATHMANDU_VALLEY" : province ? "OUTSIDE_VALLEY" : "";
  const [submitting, setSubmitting] = useState(false);
  // Set once a submit was refused for blank details, to mark those fields.
  const [showMissing, setShowMissing] = useState(false);
  // On narrow screens the order summary collapses into a bar; this opens it.
  const [summaryOpen, setSummaryOpen] = useState(false);

  const handlePhoneChange = (e) => {
    const numbersOnly = e.target.value.replace(/\D/g, "");
    setPhone(numbersOnly);
  };

  const isNfc = productFormat === "NFC_HYBRID";
  const selectedNfc = NFC_MATERIALS.find((m) => m.value === nfcMaterial) || NFC_MATERIALS[0];

  const getNumericQuantity = () => {
    if (isNfc) return Math.max(1, Math.min(100, parseInt(nfcQty) || 1));
    if (quantity === "Custom") {
      return Math.max(50, parseInt(customQty) || 50);
    }
    return parseInt(quantity);
  };

  // Prices are worked out by the server, never here: the rules (for the wording) once,
  // and a quote for what is chosen every time the product or quantity changes. The quote
  // is the same sum the order is charged when it is placed.
  const cardCount = getNumericQuantity();
  const productType = isNfc ? nfcMaterial : "PAPER_PACK";
  const [catalog, setCatalog] = useState(null);
  const [providers, setProviders] = useState(null); // null while loading
  useEffect(() => {
    let live = true;
    ordersApi.pricing().then((data) => { if (live) setCatalog(data); }).catch(() => {});
    paymentsApi.providers().then((data) => { if (live) setProviders(Array.isArray(data) ? data : []); }).catch(() => { if (live) setProviders([]); });
    return () => { live = false; };
  }, []);

  // A coupon code to try and the "Use Credit" switch. What they take off is the server's answer.
  const discounts = useDiscounts();
  const { blockCoupon } = discounts;
  const couponCode = discounts.code;
  const useCredit = discounts.useCredit;

  // { key, quote?, error? } for the newest answer. It counts only while its key matches the choice.
  const quoteKey = `${productType}:${cardCount}:${zone}:${discounts.key}`;
  const [quoted, setQuoted] = useState(null);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      ordersApi
        .quote({
          product_type: productType,
          quantity: cardCount,
          ...(zone ? { delivery_zone: zone } : {}),
          ...(couponCode ? { coupon_code: couponCode } : {}),
          ...(useCredit ? { use_credit: true } : {}),
        })
        .then((data) => { if (live) setQuoted({ key: quoteKey, quote: data }); })
        .catch((err) => {
          if (!live) return;
          // Too many codes tried: the code is dropped and the price is asked for without it.
          if (refusalCode(err) === "COUPON_RATE_LIMITED") { blockCoupon("COUPON_RATE_LIMITED"); return; }
          setQuoted({ key: quoteKey, error: { message: err.message, status: err.status } });
        });
    }, 200);
    return () => { live = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- blockCoupon is a new function each render and must not restart the request
  }, [productType, cardCount, zone, quoteKey, couponCode, useCredit]);
  const quote = quoted?.key === quoteKey ? quoted.quote || null : null;
  const quoteError = quoted?.key === quoteKey && quoted.error ? errorText(quoted.error, "error.quote") : "";
  const quoteLoading = !quote && !quoteError;
  const nothingToPay = quote?.total === 0;

  // Coming back from the provider's page with the browser's Back button can bring this
  // page back exactly as it was left, mid-submit. The order already exists by then.
  const leftToPay = useRef(false);
  useEffect(() => {
    const onShow = (event) => { if (event.persisted && leftToPay.current) navigate("/orders", { replace: true }); };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [navigate]);

  const providerFor = (method) => (providers || []).find((item) => item.id === method.provider) || null;
  const chosenMethod = PAYMENT_METHODS.find((method) => method.value === paymentMethod) || PAYMENT_METHODS[0];
  const chosenProvider = providerFor(chosenMethod);
  const chosenLabel = t(chosenMethod.labelKey);
  const payingByBank = Boolean(chosenMethod.manual);
  // eSewa and Khalti: the buyer is taken to the provider's page straight after ordering.
  const payingOnline = Boolean(chosenMethod.provider) && !payingByBank;
  // A method that turned out not to be set up cannot be used to place the order.
  const methodUnavailable = Boolean(chosenMethod.provider) && !chosenProvider?.available;

  const provinceName = PROVINCES.find((item) => item.id === province)?.label || "";
  const panKey = panProblemKey(pan);
  const panError = panKey ? t(panKey) : "";
  const quantityOptions = QUANTITIES.map((item) => {
    if (item === "Custom") {
      return {
        value: item,
        label: (
          <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
            <span className="text-base font-semibold">{t("checkout.quantity.custom")}</span>
            <span className="text-xs font-normal text-muted-foreground">{t("checkout.quantity.customNote")}</span>
          </span>
        ),
      };
    }
    const meta = priceForQty(catalog?.paper, parseInt(item));
    return {
      value: item,
      label: (
        <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
          <span className="flex items-baseline gap-1">
            <span className="text-base font-semibold tabular-nums">{Number(item).toLocaleString("en-US")}</span>
            <span className="text-xs font-normal text-muted-foreground">{t("checkout.quantity.cards")}</span>
          </span>
          <span className="text-xs font-normal tabular-nums text-muted-foreground">
            {meta ? t("checkout.quantity.perCard", { price: money(meta.unit) }) : t("checkout.nfc.priceLoading")}
          </span>
          {meta?.savePct > 0 && (
            <span className="text-xs font-medium text-signal">{t("checkout.quantity.save", { percent: meta.savePct })}</span>
          )}
        </span>
      ),
    };
  });
  const paperOptions = PAPERS.map((item) => ({
    value: item,
    label: (
      <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
        <span className="text-sm font-semibold">{t(`checkout.paper.${item}`)}</span>
        <span className="text-xs font-normal text-pretty text-muted-foreground">{t(`checkout.paper.${item}.note`)}</span>
      </span>
    ),
  }));
  const formatOptions = PRODUCT_FORMATS.map((item) => ({
    value: item.value,
    icon: item.icon,
    label: (
      <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
        <span>{t(item.titleKey)}</span>
        <span className="text-xs font-normal text-muted-foreground">{t(item.noteKey)}</span>
      </span>
    ),
  }));
  // Once the server has said which methods are set up, only those are offered (cash on delivery
  // needs no setup). The list is complete while it loads, and the chosen one is never removed.
  const offered = PAYMENT_METHODS.filter((method) => !method.provider || providers === null || providerFor(method)?.available || method.value === paymentMethod);
  const paymentOptions = offered.map((method) => ({
    value: method.value,
    icon: method.icon,
    disabled: Boolean(method.provider) && !providerFor(method)?.available,
    label: (
      <ProviderOptionLabel
        label={t(method.labelKey)}
        note={method.provider ? t(providerNoteKey(providerFor(method), providers === null)) : ""}
      />
    ),
  }));

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!fullName.trim() || !deliveryAddress.trim() || !phone.trim()) {
      setShowMissing(true);
      toast.error(t("checkout.toast.missingDetails"));
      return;
    }
    if (!province || !city.trim()) {
      setShowMissing(true);
      toast.error(t("checkout.toast.missingAddress"));
      return;
    }
    if (panError) {
      toast.error(panError);
      return;
    }

    if (isCustom && !reorder && !printFiles) {
      toast.error(t("checkout.toast.printFileMissing"));
      return;
    }
    if (needsChoice) {
      toast.error(t("reorder.outdated.title"));
      return;
    }

    if (!quote) {
      toast.error(quoteError || t("checkout.toast.priceNotReady"));
      return;
    }
    // With nothing left to pay, the payment method no longer matters.
    if (methodUnavailable && !nothingToPay) {
      toast.error(t("checkout.toast.methodNotSetUp", { method: chosenLabel }));
      return;
    }

    const qtyVal = cardCount;

    // A custom design sends its small previews and the editable design to be kept with the
    // order, and the two print renders, which the server turns into the print-ready PDF.
    const payload = {
      // A reorder's design is taken from the earlier order by the server: only the options go along.
      design_config: reorder ? {
        paper_type: isNfc ? selectedNfc.label : paperType,
        product_type: productType,
        payment_method: nothingToPay || methodUnavailable ? "cod" : paymentMethod,
      } : {
        template: designConfig?.custom ? "Custom Studio" : designConfig?.template || "Minimal",
        primary_color: designConfig?.primary_color || designConfig?.theme_color || "#2e8b65",
        secondary_color: designConfig?.secondary_color || "#ffffff",
        show_avatar: designConfig?.show_avatar !== undefined ? designConfig.show_avatar : true,
        font: designConfig?.font || "inter",
        custom: Boolean(designConfig?.custom),
        corner: designConfig?.corner || "soft",
        preview_front: designConfig?.preview_front || undefined,
        preview_back: designConfig?.preview_back || undefined,
        design: isCustom ? printFiles?.doc : undefined,
        paper_type: isNfc ? selectedNfc.label : paperType,
        product_type: productType,
        payment_method: nothingToPay || methodUnavailable ? "cod" : paymentMethod,
      },
      ...(reorder ? { reorder_of: reorder.order_id } : {}),
      ...discountPayload(discounts, quote),
      print_front: isCustom && !reorder ? printFiles?.front : undefined,
      print_back: isCustom && !reorder ? printFiles?.back : undefined,
      qr_type: qrType,
      quantity: qtyVal,
      delivery_zone: zone,
      delivery_city: city.trim() || undefined,
      buyer_company: company.trim() || undefined,
      buyer_pan: pan || undefined,
      notes: `Product: ${isNfc ? selectedNfc.label + " NFC + QR" : paperType + " Paper Pack"}. Name: ${fullName}. Phone: ${phone}. Address: ${[deliveryAddress.trim(), city.trim(), provinceName].filter(Boolean).join(", ")}`
    };

    try {
      setSubmitting(true);

      const response = await fetch(`${API_URL}/orders`, {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify(payload)
      });

      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const failure = new Error(result.message || "");
        failure.status = response.status;
        failure.body = result;
        // Too large to send: the page's own wording in either language.
        if (response.status === 413) failure.textKey = "checkout.toast.tooLarge";
        throw failure;
      }

      if (result.data?.payment_status === "PAID") {
        // The discounts covered everything: there is nothing to pay and no provider to visit.
        toast.success(t("checkout.toast.placedFree"));
        setTimeout(() => { navigate("/orders"); }, 2000);
        return;
      }

      if (payingOnline && result.data?.id) {
        // The order exists. Paying for it happens on the provider's own page.
        try {
          toast.success(t("checkout.toast.placedOnline", { provider: chosenLabel }));
          await startPayment(result.data.id, chosenMethod.provider);
          leftToPay.current = true;
          return; // the browser is leaving; the button stays busy
        } catch (payErr) {
          toast.error(t("checkout.toast.payStartFailed", { message: errorText(payErr, "error.paymentNotStarted") }));
          navigate("/orders");
          return;
        }
      }

      if (payingByBank && result.data?.id) {
        // The Orders page opens with the bank details and the place to upload the slip.
        toast.success(t("checkout.toast.placedBank"));
        navigate("/orders", { state: { proofFor: result.data.id } });
        return;
      }

      toast.success(isCustom ? t("checkout.toast.placedCustom") : t("checkout.toast.placed"));

      setTimeout(() => {
        navigate("/orders");
      }, 2000);
    } catch (err) {
      console.error("Place order error:", err.message);
      // A reason the server named (a coupon that stopped applying, a changed price) has its own wording.
      const named = refusalText(t, err);
      toast.error(named || (err.textKey ? t(err.textKey) : errorText(err, "error.placeOrder")));
      if (refusalCode(err).startsWith("COUPON_")) discounts.removeCoupon();
      else if (named) discounts.refresh();
      setSubmitting(false);
    }
  };

  const hasDesign = Boolean(designConfig?.theme_color || designConfig?.custom);
  // A repeated template design has no preview to draw here: the summary names the order instead.
  const reorderedTemplate = Boolean(reorder) && !designConfig?.custom;
  const missingName = showMissing && !fullName.trim();
  const missingPhone = showMissing && !phone.trim();
  const missingAddress = showMissing && !deliveryAddress.trim();

  const customTooLow = !isNfc && quantity === "Custom" && (parseInt(customQty) || 0) < 50;
  const missingProvince = showMissing && !province;
  const missingCity = showMissing && !city.trim();
  const deliveryDone = Boolean(fullName.trim() && phone.trim() && deliveryAddress.trim() && province && city.trim() && !panError);
  const totalText = quote ? money(quote.total) : t("checkout.payment.theTotal");
  // The line under the headline amount: how this order is settled.
  const payCaption = nothingToPay
    ? t("checkout.summary.nothingToPay")
    : payingOnline ? t("checkout.summary.paidOnline", { provider: chosenLabel })
    : payingByBank ? t("checkout.summary.paidByBank")
    : t("checkout.summary.paidCash");
  const nfcRules = catalog?.nfc;
  // What still stops the order, under the Place Order button; nothing once it can be placed.
  const submitHint = printMissing ? t("checkout.hint.printMissing") : needsChoice ? t("reorder.outdated.title") : deliveryDone ? "" : panError ? panError : t("checkout.hint.missing");

  return (
    <AppShell title={t("checkout.title")}>
      <PageBody>
        <PageHeader title={t("checkout.title")} description={t("checkout.description")}>
          <Button variant="outline" className="h-9 rounded-full px-4" asChild>
            <Link to="/card-design">
              <PenTool data-icon="inline-start" />
              {t("checkout.editDesign")}
            </Link>
          </Button>
        </PageHeader>

        {reorder && <ReorderBanner template={reorder} />}
        {reorder && <ReorderOutdated template={reorder} acknowledged={keptOldDetails} onAcknowledge={() => setKeptOldDetails(true)} />}

        {printMissing && (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle>{t("checkout.printMissing.title")}</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-2">
              {t("checkout.printMissing.body")}
              <Button variant="outline" size="sm" asChild>
                <Link to="/card-design">
                  <PenTool data-icon="inline-start" />
                  {t("checkout.printMissing.back")}
                </Link>
              </Button>
            </AlertDescription>
          </Alert>
        )}

        <div className="flex flex-col overflow-hidden rounded-2xl border border-border shadow-sm lg:grid lg:grid-cols-2 lg:items-stretch">
          <form id="print-order-form" onSubmit={handleSubmit} className="order-2 flex min-w-0 flex-col gap-6 bg-card p-6 lg:p-8">
            <FormSection title={t("checkout.cards.title")} done>
              <FieldGroup>
                <Field>
                  <FieldLabel id="order-format">{t("checkout.format.label")}</FieldLabel>
                  <Choice
                    value={productFormat}
                    onChange={setProductFormat}
                    options={formatOptions}
                    labelledBy="order-format"
                    className="flex-col items-stretch sm:flex-row"
                    itemClassName={cn(TILE_CARD, "sm:flex-1")}
                  />
                </Field>

                {isNfc ? (
                  <>
                    <Field>
                      <FieldLabel id="order-nfc-material">{t("checkout.nfc.material")}</FieldLabel>
                      <Choice
                        value={nfcMaterial}
                        onChange={setNfcMaterial}
                        options={NFC_MATERIALS.map((m) => ({
                          value: m.value,
                          label: (
                            <span className="flex flex-col items-start text-left">
                              <span>{t(m.labelKey)}</span>
                              <span className="text-xs font-normal text-muted-foreground">
                                {nfcRules?.materials?.[m.value] ? money(nfcRules.materials[m.value].unit_price) : t("checkout.nfc.priceLoading")}
                              </span>
                            </span>
                          ),
                        }))}
                        labelledBy="order-nfc-material"
                        itemClassName={cn(TILE_CARD, "flex-1")}
                      />
                      <FieldDescription>
                        {nfcRules
                          ? t("checkout.nfc.noteWithRules", {
                            note: t(selectedNfc.noteKey),
                            min: nfcRules.bulk_min_quantity,
                            percent: nfcRules.bulk_discount_percent,
                            free: nfcRules.free_delivery_min_quantity,
                          })
                          : t("checkout.nfc.noteOnly", { note: t(selectedNfc.noteKey) })}
                      </FieldDescription>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="order-nfc-qty">{t("checkout.nfc.quantity")}</FieldLabel>
                      <Input
                        id="order-nfc-qty"
                        type="number"
                        min="1"
                        max="100"
                        className="sm:max-w-40"
                        value={nfcQty}
                        onChange={(e) => setNfcQty(e.target.value)}
                      />
                    </Field>
                  </>
                ) : (
                  <>
                    <Field>
                      <FieldLabel id="order-quantity">{t("checkout.quantity.label")}</FieldLabel>
                      <Choice value={quantity} onChange={setQuantity} options={quantityOptions} labelledBy="order-quantity" className="grid grid-cols-2 sm:grid-cols-4" itemClassName={cn(TILE_CARD, "items-start")} />
                    </Field>

                    {quantity === "Custom" && (
                      <Field>
                        <FieldLabel htmlFor="order-custom-quantity">{t("checkout.quantity.customLabel")}</FieldLabel>
                        <Input
                          id="order-custom-quantity"
                          type="number"
                          min="50"
                          max="2000"
                          className="sm:max-w-40"
                          value={customQty}
                          onChange={(e) => setCustomQty(e.target.value)}
                          placeholder={t("checkout.quantity.customPlaceholder")}
                        />
                        <FieldDescription>
                          {customTooLow ? t("checkout.quantity.tooLow") : t("checkout.quantity.minimum")}
                        </FieldDescription>
                      </Field>
                    )}

                    <Field>
                      <FieldLabel id="order-paper">{t("checkout.paper.label")}</FieldLabel>
                      <Choice value={paperType} onChange={setPaperType} options={paperOptions} labelledBy="order-paper" className="grid grid-cols-2 sm:grid-cols-4" itemClassName={cn(TILE_CARD, "items-start")} />
                    </Field>
                  </>
                )}
              </FieldGroup>
            </FormSection>

            <Separator />

            <FormSection title={t("checkout.delivery.title")} done={deliveryDone}>
              <FieldGroup>
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field data-invalid={missingName || undefined}>
                    <FieldLabel htmlFor="order-name">{t("checkout.delivery.name")}</FieldLabel>
                    <Input
                      id="order-name"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Aarav Shrestha"
                      aria-invalid={missingName || undefined}
                      required
                    />
                    {missingName && <FieldError>{t("checkout.delivery.nameError")}</FieldError>}
                  </Field>

                  <Field data-invalid={missingPhone || undefined}>
                    <FieldLabel htmlFor="order-phone">{t("checkout.delivery.phone")}</FieldLabel>
                    <Input
                      id="order-phone"
                      type="tel"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength="15"
                      value={phone}
                      onChange={handlePhoneChange}
                      placeholder="9800000000"
                      aria-invalid={missingPhone || undefined}
                      required
                    />
                    {missingPhone && <FieldError>{t("checkout.delivery.phoneError")}</FieldError>}
                  </Field>
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                  <Field data-invalid={missingProvince || undefined}>
                    <FieldLabel htmlFor="order-province">{t("checkout.delivery.province")}</FieldLabel>
                    <Select value={province} onValueChange={setProvince}>
                      <SelectTrigger id="order-province" className="w-full" aria-invalid={missingProvince || undefined}>
                        <SelectValue placeholder={t("checkout.delivery.provincePlaceholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {PROVINCES.map((item) => <SelectItem key={item.id} value={item.id}>{t(item.key)}</SelectItem>)}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                    {missingProvince && <FieldError>{t("checkout.delivery.provinceError")}</FieldError>}
                  </Field>

                  <Field data-invalid={missingCity || undefined}>
                    <FieldLabel htmlFor="order-city">{t("checkout.delivery.cityMuni")}</FieldLabel>
                    <Input
                      id="order-city"
                      type="text"
                      maxLength={60}
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder={t("checkout.delivery.cityMuniPlaceholder")}
                      aria-invalid={missingCity || undefined}
                      required
                    />
                    {missingCity && <FieldError>{t("checkout.delivery.cityMuniError")}</FieldError>}
                  </Field>
                </div>

                <Field data-invalid={missingAddress || undefined}>
                  <FieldLabel htmlFor="order-address">{t("checkout.delivery.address")}</FieldLabel>
                  <Textarea
                    id="order-address"
                    placeholder={t("checkout.delivery.addressPlaceholder")}
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    aria-invalid={missingAddress || undefined}
                    required
                  />
                  {missingAddress && <FieldError>{t("checkout.delivery.addressError")}</FieldError>}
                </Field>

                <div className="grid gap-5 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="order-company">
                      {t("checkout.delivery.company")}
                      <span className="font-normal text-muted-foreground">{t("checkout.optional")}</span>
                    </FieldLabel>
                    <Input
                      id="order-company"
                      type="text"
                      maxLength={120}
                      value={company}
                      onChange={(e) => setCompany(e.target.value)}
                      placeholder={t("checkout.delivery.companyPlaceholder")}
                    />
                  </Field>
                  <Field data-invalid={Boolean(panError) || undefined}>
                    <FieldLabel htmlFor="order-pan">
                      {t("checkout.delivery.pan")}
                      <span className="font-normal text-muted-foreground">{t("checkout.optional")}</span>
                    </FieldLabel>
                    <Input
                      id="order-pan"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={9}
                      value={pan}
                      onChange={(e) => setPan(e.target.value.replace(/\D/g, "").slice(0, 9))}
                      placeholder={t("checkout.delivery.panPlaceholder")}
                      aria-invalid={Boolean(panError) || undefined}
                    />
                    {panError ? <FieldError>{panError}</FieldError> : <FieldDescription>{t("checkout.delivery.onReceipt")}</FieldDescription>}
                  </Field>
                </div>
              </FieldGroup>
            </FormSection>

            <Separator />

            <FormSection title={t("checkout.payment.title")} done={!methodUnavailable || nothingToPay}>
              {nothingToPay ? (
                <p className="flex items-start gap-2 text-sm text-muted-foreground">
                  <BadgeCheck className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
                  <span>{t("checkout.summary.covered")}</span>
                </p>
              ) : (
              <FieldGroup>
                <Field>
                  <FieldLabel id="order-payment">{t("checkout.payment.method")}</FieldLabel>
                  <Choice
                    value={paymentMethod}
                    onChange={setPaymentMethod}
                    options={paymentOptions}
                    labelledBy="order-payment"
                    className="grid grid-cols-1 sm:grid-cols-2"
                    itemClassName={cn(TILE_CARD, "w-full")}
                  />
                </Field>
                {payingByBank && !methodUnavailable ? (
                  <>
                    <p className="flex items-start gap-2 text-sm text-muted-foreground">
                      <Landmark className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
                      <span>{t("checkout.payment.bankNote", { total: totalText })}</span>
                    </p>
                    <BankDetails details={chosenProvider?.details} />
                  </>
                ) : !chosenMethod.provider ? (
                  <p className="flex items-start gap-2 text-sm text-muted-foreground">
                    <Truck className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
                    <span>{t("checkout.payment.codNote", { total: totalText })}</span>
                  </p>
                ) : methodUnavailable ? (
                  <Alert>
                    <Info aria-hidden="true" />
                    <AlertTitle>{t("checkout.payment.notSetUpTitle", { method: chosenLabel })}</AlertTitle>
                    <AlertDescription>{t("checkout.payment.notSetUpBody")}</AlertDescription>
                  </Alert>
                ) : (
                  <>
                    <p className="flex items-start gap-2 text-sm text-muted-foreground">
                      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
                      <span>{t("checkout.payment.onlineNote", { provider: chosenLabel, total: totalText })}</span>
                    </p>
                    {chosenProvider?.test_mode && (
                      <Alert>
                        <FlaskConical aria-hidden="true" />
                        <AlertTitle>{t("testMode.title")}</AlertTitle>
                        <AlertDescription>
                          {t("testMode.body", { provider: chosenLabel })}
                        </AlertDescription>
                      </Alert>
                    )}
                  </>
                )}
              </FieldGroup>
              )}
            </FormSection>

            <div className="flex flex-col gap-2 pt-1">
              <Button type="submit" form="print-order-form" className="h-11 w-full rounded-full px-4 text-base whitespace-normal" disabled={submitting || printMissing || !printChecked || quoteLoading || Boolean(quoteError) || (methodUnavailable && !nothingToPay) || needsChoice}>
                {submitting
                  ? payingOnline && !nothingToPay ? t("checkout.submit.opening", { provider: chosenLabel }) : t("checkout.submit.placing")
                  : !printChecked ? t("checkout.submit.checkingFile")
                  : nothingToPay ? t("checkout.submit.free")
                  : payingOnline ? t("checkout.submit.online", { provider: chosenLabel })
                  : payingByBank ? t("checkout.submit.bank") : t("checkout.submit.confirm")}
              </Button>
              {submitHint && (
                <p className={cn("text-center text-xs text-muted-foreground", ((showMissing && !deliveryDone) || printMissing || needsChoice) && "text-destructive")}>
                  {submitHint}
                </p>
              )}
            </div>
          </form>

          <aside className="order-1 flex flex-col gap-5 border-b border-border bg-muted p-6 lg:border-r lg:border-b-0 lg:p-8">
            <button
              type="button"
              onClick={() => setSummaryOpen((v) => !v)}
              aria-expanded={summaryOpen}
              className="flex items-center justify-between gap-3 text-left lg:hidden"
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                {summaryOpen ? t("checkout.summary.hide") : t("checkout.summary.show")}
                <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", summaryOpen && "rotate-180")} aria-hidden="true" />
              </span>
              <span className="text-lg font-semibold tabular-nums">{totalText}</span>
            </button>

            <div className={cn("flex-col gap-6", summaryOpen ? "flex" : "hidden", "lg:flex")}>
              <div className="hidden flex-col gap-1 lg:flex">
                <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{t("checkout.summary.title")}</span>
                {quoteError ? (
                  <span className="font-sans text-3xl font-semibold tracking-tight">—</span>
                ) : quote ? (
                  <span className="font-sans text-3xl font-semibold tracking-tight tabular-nums">{money(quote.total)}</span>
                ) : (
                  <Skeleton className="h-9 w-32" role="status" aria-label={t("checkout.summary.pricing")} />
                )}
                <span className="text-xs text-muted-foreground">{payCaption}</span>
              </div>

              {reorderedTemplate ? (
                <div className="flex flex-col items-center gap-2 rounded-xl bg-card p-4 text-center ring-1 ring-border">
                  <Badge variant="secondary">{t("reorder.summary.sameDesign", { id: shortId(reorder.order_id) })}</Badge>
                  <p className="text-xs text-pretty text-muted-foreground">{t("reorder.outdated.template")}</p>
                </div>
              ) : hasDesign ? (
                <div className="flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-border">
                  {designConfig.custom ? (
                    <>
                      <img src={designConfig.preview_front} alt={t("checkout.summary.frontAlt")} className="aspect-[7/4] w-full shadow-md ring-1 ring-black/10" style={{ borderRadius: designConfig.corner === "square" ? 0 : designConfig.corner === "round" ? "6.9% / 12%" : "3.4% / 6%" }} />
                      <img src={designConfig.preview_back} alt={t("checkout.summary.backAlt")} className="aspect-[7/4] w-full shadow-md ring-1 ring-black/10" style={{ borderRadius: designConfig.corner === "square" ? 0 : designConfig.corner === "round" ? "6.9% / 12%" : "3.4% / 6%" }} />
                    </>
                  ) : (
                    <ScaledCard {...previewPropsFromDesign(designConfig)} side="front" />
                  )}
                  <Badge variant="outline" className="self-center capitalize">
                    {designConfig?.card_qr_type || qrType} · {designConfig.custom ? t("checkout.summary.customDesign") : designConfig?.layout || "Standard"}
                  </Badge>
                  {printReady && (
                    <Badge variant="secondary" className="self-center">
                      <FileCheck data-icon="inline-start" />
                      {t("checkout.summary.pdfIncluded")}
                    </Badge>
                  )}
                  {printMissing && <Badge variant="destructive" className="self-center">{t("checkout.summary.printMissing")}</Badge>}
                </div>
              ) : (
                <Empty className="border bg-card p-5">
                  <EmptyHeader>
                    <EmptyMedia variant="icon"><PenTool aria-hidden="true" /></EmptyMedia>
                    <EmptyTitle>{t("checkout.summary.noDesignTitle")}</EmptyTitle>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button variant="outline" className="h-9 rounded-full px-4" asChild>
                      <Link to="/card-design">{t("checkout.summary.openDesign")}</Link>
                    </Button>
                  </EmptyContent>
                </Empty>
              )}

              <dl className="flex flex-col gap-3 text-sm">
                <SummaryRow label={t("checkout.summary.product")}>{isNfc ? t("checkout.summary.productNfc", { material: t(selectedNfc.labelKey) }) : t("checkout.summary.productPaper")}</SummaryRow>
                <SummaryRow label={t("checkout.summary.template")}>{designConfig?.custom ? "Custom Studio" : designConfig?.template || "Minimal"}</SummaryRow>
                <SummaryRow label={isNfc ? t("checkout.summary.chip") : t("checkout.summary.paper")}>{isNfc ? t("checkout.summary.chipValue") : t(`checkout.paper.${paperType}`)}</SummaryRow>
                <SummaryRow label={t("checkout.summary.payment")}>
                  <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                    {nothingToPay ? t("detail.methodNone") : chosenLabel}
                    {!nothingToPay && payingOnline && chosenProvider?.test_mode && <TestModeBadge localized />}
                  </span>
                </SummaryRow>
              </dl>

              <Separator />

              {quoteError ? (
                <Alert variant="destructive">
                  <TriangleAlert aria-hidden="true" />
                  <AlertTitle>{t("checkout.summary.priceMissing")}</AlertTitle>
                  <AlertDescription>{quoteError}</AlertDescription>
                </Alert>
              ) : (
                <>
                  <dl className="flex flex-col gap-3 text-sm">
                    <SummaryRow label={quote ? t("checkout.summary.cardsPriced", { count: quote.quantity.toLocaleString("en-US"), price: money(quote.unit_price) }) : t("checkout.summary.cards", { count: cardCount.toLocaleString("en-US") })}>
                      {quote ? money(quote.subtotal) : <Skeleton className="h-5 w-20" />}
                    </SummaryRow>
                    {quote && quote.bulk_saving > 0 && (
                      <SummaryRow label={t("checkout.summary.bulkSaving")} muted>
                        <span className="text-signal">{money(quote.bulk_saving)}</span>
                      </SummaryRow>
                    )}
                    <DiscountRows quote={quote} />
                    <SummaryRow label={t("checkout.summary.delivery")}>{quote ? (quote.delivery === 0 ? t("checkout.summary.free") : money(quote.delivery)) : <Skeleton className="h-5 w-14" />}</SummaryRow>
                  </dl>

                  <DiscountControls discounts={discounts} quote={quote} loading={quoteLoading} />

                  <Separator />

                  <div className="flex items-baseline justify-between gap-4">
                    <span className="text-sm font-semibold">{t("checkout.summary.total")}</span>
                    {quote ? (
                      <span className="font-sans text-xl font-semibold tracking-tight tabular-nums">{money(quote.total)}</span>
                    ) : (
                      <Skeleton className="h-6 w-24" role="status" aria-label={t("checkout.summary.pricing")} />
                    )}
                  </div>
                </>
              )}
            </div>
          </aside>
        </div>
      </PageBody>
    </AppShell>
  );
};

/*
 * The address decides what the checkout starts from: `?reorder=<order id>` repeats one of
 * the user's own orders, anything else is a new order from Card Design. The checkout is
 * mounted only once the earlier order has loaded, so its fields start from that order.
 */
const PrintingOrders = () => {
  const [searchParams] = useSearchParams();
  const reorderId = searchParams.get("reorder") || "";
  const { status, template } = useReorderTemplate(reorderId);
  if (status === "idle") return <Checkout />;
  if (status === "ready") return <Checkout key={template.order_id} reorder={template} />;
  return <ReorderUnavailable status={status} template={template} orderId={reorderId} />;
};

export default PrintingOrders;
