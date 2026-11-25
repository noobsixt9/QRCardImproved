import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { IdCard, Info, Printer } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { SummaryRow } from "@/components/app/print/checkout-parts"
import { Choice } from "@/components/app/print/choice"
import { DELIVERY_CITIES, DELIVERY_ZONES, OTHER, panProblemKey } from "@/components/app/print/delivery"
import { DiscountControls, DiscountRows } from "@/components/app/print/discount-parts"
import { discountPayload, refusalCode, refusalText, useDiscounts } from "@/components/app/print/discounts"
import { formatPaisa, providerNoteKey, startPayment } from "@/components/app/print/payment"
import { ProviderOptionLabel } from "@/components/app/print/payment-parts"
import {
  defaultQuantity, memberLines, orderableMembers, quantitySteps, TEAM_NFC, TEAM_PAPERS, TEAM_PAYMENT_METHODS,
} from "@/components/app/teams/team-order-utils"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { usePrintErrorText, usePrintText } from "@/i18n/use-print-text"
import { ordersApi, paymentsApi, teamOrdersApi } from "@/services/saasApi"

/* The form itself. Mounted each time the dialog opens, so it always starts from the current member list. */
function TeamOrderForm({ team, onClose }) {
  const { t } = usePrintText()
  const errorText = usePrintErrorText()
  const navigate = useNavigate()
  const members = orderableMembers(team)

  const [catalog, setCatalog] = useState(null)
  const [providers, setProviders] = useState(null) // null while loading
  useEffect(() => {
    let live = true
    ordersApi.pricing().then((data) => { if (live) setCatalog(data) }).catch(() => {})
    paymentsApi.providers().then((data) => { if (live) setProviders(Array.isArray(data) ? data : []) }).catch(() => { if (live) setProviders([]) })
    return () => { live = false }
  }, [])

  const [format, setFormat] = useState("PAPER_PACK") // PAPER_PACK | NFC
  const [nfcMaterial, setNfcMaterial] = useState("NFC_PVC")
  const [paper, setPaper] = useState("Standard")
  const productType = format === "PAPER_PACK" ? "PAPER_PACK" : nfcMaterial
  const steps = quantitySteps(catalog, productType)
  // Member id → number of cards, for the members who are ticked.
  const [chosen, setChosen] = useState({})
  const lines = memberLines(members, chosen)
  const totalCards = lines.reduce((sum, line) => sum + line.quantity, 0)

  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [address, setAddress] = useState("")
  const [zone, setZone] = useState("")
  const [cityChoice, setCityChoice] = useState("")
  const [cityOther, setCityOther] = useState("")
  const [landmark, setLandmark] = useState("")
  const [pan, setPan] = useState("")
  const [notes, setNotes] = useState("")
  const [method, setMethod] = useState("cod")
  const [showMissing, setShowMissing] = useState(false)
  const [placing, setPlacing] = useState(false)

  const outsideValley = zone === "OUTSIDE_VALLEY"
  const city = cityChoice === OTHER ? cityOther.trim() : cityChoice
  const panKey = panProblemKey(pan)
  const cityOptions = catalog?.delivery_cities?.length ? catalog.delivery_cities : DELIVERY_CITIES

  const changeFormat = (next) => {
    setFormat(next)
    // The allowed quantities differ between paper and smart cards, so the ticked members start again from the default.
    const nextSteps = quantitySteps(catalog, next === "PAPER_PACK" ? "PAPER_PACK" : nfcMaterial)
    setChosen((current) => Object.fromEntries(Object.keys(current).map((id) => [id, defaultQuantity(nextSteps)])))
  }
  const toggle = (id, on) => setChosen((current) => {
    const next = { ...current }
    if (on) next[id] = defaultQuantity(steps)
    else delete next[id]
    return next
  })

  const discounts = useDiscounts()
  const { blockCoupon } = discounts
  const couponCode = discounts.code
  const useCredit = discounts.useCredit
  const linesKey = lines.map((line) => `${line.member_id}=${line.quantity}`).join(",")
  const quoteKey = `${productType}:${zone}:${linesKey}:${discounts.key}`
  const [quoted, setQuoted] = useState(null) // { key, quote?, error? }
  useEffect(() => {
    if (!linesKey) return undefined
    let live = true
    const timer = setTimeout(() => {
      teamOrdersApi
        .quote({
          team_id: team.id,
          members: linesKey.split(",").map((pair) => { const [member_id, quantity] = pair.split("="); return { member_id, quantity: Number(quantity) } }),
          product_type: productType,
          ...(zone ? { delivery_zone: zone } : {}),
          ...(couponCode ? { coupon_code: couponCode } : {}),
          ...(useCredit ? { use_credit: true } : {}),
        })
        .then((data) => { if (live) setQuoted({ key: quoteKey, quote: data }) })
        .catch((err) => {
          if (!live) return
          if (refusalCode(err) === "COUPON_RATE_LIMITED") { blockCoupon("COUPON_RATE_LIMITED"); return }
          setQuoted({ key: quoteKey, error: err })
        })
    }, 250)
    return () => { live = false; clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- blockCoupon is a new function each render and must not restart the request
  }, [team.id, linesKey, productType, zone, couponCode, useCredit, quoteKey])
  const current = linesKey && quoted?.key === quoteKey ? quoted : null
  const quote = current?.quote || null
  const quoteError = current?.error ? refusalText(t, current.error) || errorText(current.error, "error.quote") : ""
  const quoteLoading = Boolean(linesKey) && !quote && !quoteError
  const nothingToPay = quote?.total === 0

  const providerFor = (item) => (providers || []).find((provider) => provider.id === item.provider) || null
  const chosenMethod = TEAM_PAYMENT_METHODS.find((item) => item.value === method) || TEAM_PAYMENT_METHODS[0]
  const methodUnavailable = Boolean(chosenMethod.provider) && !providerFor(chosenMethod)?.available

  const missing = {
    name: !name.trim(),
    phone: phone.length < 7,
    address: !address.trim(),
    zone: !zone,
    city: outsideValley && !city,
  }

  const submit = async (event) => {
    event.preventDefault()
    if (lines.length === 0) { toast.error(t("team.toast.chooseMember")); return }
    if (Object.values(missing).some(Boolean)) { setShowMissing(true); toast.error(t("checkout.hint.missing")); return }
    if (panKey) { toast.error(t(panKey)); return }
    if (!quote) { toast.error(quoteError || t("checkout.toast.priceNotReady")); return }
    if (methodUnavailable && !nothingToPay) { toast.error(t("checkout.toast.methodNotSetUp", { method: t(chosenMethod.labelKey) })); return }

    setPlacing(true)
    try {
      const order = await teamOrdersApi.create({
        team_id: team.id,
        members: lines,
        product_type: productType,
        paper_type: format === "PAPER_PACK" ? paper : undefined,
        payment_method: nothingToPay || methodUnavailable ? "cod" : method,
        delivery_name: name.trim(),
        delivery_phone: phone,
        delivery_address: address.trim(),
        delivery_notes: notes.trim() || undefined,
        delivery_zone: zone,
        delivery_city: outsideValley ? city : undefined,
        delivery_landmark: landmark.trim() || undefined,
        buyer_pan: pan || undefined,
        ...discountPayload(discounts, quote),
      })
      if (order.payment_status === "PAID") {
        toast.success(t("checkout.toast.placedFree"))
        navigate("/orders")
      } else if (chosenMethod.online) {
        try {
          toast.success(t("checkout.toast.placedOnline", { provider: t(chosenMethod.labelKey) }))
          await startPayment(order.id, chosenMethod.provider)
          return // the browser is leaving for the provider's page
        } catch (payErr) {
          toast.error(t("checkout.toast.payStartFailed", { message: errorText(payErr, "error.paymentNotStarted") }))
          navigate("/orders")
        }
      } else if (chosenMethod.provider === "BANK_TRANSFER") {
        toast.success(t("checkout.toast.placedBank"))
        navigate("/orders", { state: { proofFor: order.id } })
      } else {
        toast.success(t("team.toast.placed"))
        navigate("/orders")
      }
      onClose()
    } catch (err) {
      const named = refusalText(t, err)
      toast.error(named || errorText(err, "team.error.place"))
      if (refusalCode(err).startsWith("COUPON_")) discounts.removeCoupon()
      else if (named) discounts.refresh()
      setPlacing(false)
    }
  }

  const allChosen = members.length > 0 && lines.length === members.length
  const formatOptions = [
    { value: "PAPER_PACK", label: t("checkout.format.paper") },
    { value: "NFC", label: t("checkout.format.nfc") },
  ]

  if (members.length === 0) {
    return (
      <>
        <Empty className="border py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon"><IdCard aria-hidden="true" /></EmptyMedia>
            <EmptyTitle>{t("team.none.title")}</EmptyTitle>
            <EmptyDescription>{t("team.none.body")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
        <DialogFooter>
          <Button type="button" variant="outline" className="rounded-full" onClick={onClose}>{t("team.cancel")}</Button>
        </DialogFooter>
      </>
    )
  }

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-6" noValidate>
      <Alert>
        <Info aria-hidden="true" />
        <AlertDescription>{t("team.how.body")}</AlertDescription>
      </Alert>

      <FieldGroup>
        <Field>
          <FieldLabel id="team-order-format">{t("team.product")}</FieldLabel>
          <Choice value={format} onChange={changeFormat} options={formatOptions} labelledBy="team-order-format" className="flex-col items-stretch sm:flex-row" itemClassName="sm:flex-1" />
        </Field>
        {format === "PAPER_PACK" ? (
          <Field>
            <FieldLabel id="team-order-paper">{t("checkout.paper.label")}</FieldLabel>
            <Choice value={paper} onChange={setPaper} options={TEAM_PAPERS.map((item) => ({ value: item, label: t(`checkout.paper.${item}`) }))} labelledBy="team-order-paper" itemClassName="flex-1" />
          </Field>
        ) : (
          <Field>
            <FieldLabel id="team-order-nfc">{t("checkout.nfc.material")}</FieldLabel>
            <Choice value={nfcMaterial} onChange={setNfcMaterial} options={TEAM_NFC.map((item) => ({ value: item.value, label: t(item.labelKey) }))} labelledBy="team-order-nfc" itemClassName="flex-1" />
          </Field>
        )}
      </FieldGroup>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-sans text-sm font-semibold tracking-tight">{t("team.members")}</h3>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="rounded-full"
            onClick={() => setChosen(allChosen ? {} : Object.fromEntries(members.map((member) => [member.id, chosen[member.id] || defaultQuantity(steps)])))}
          >
            {allChosen ? t("team.clear") : t("team.selectAll")}
          </Button>
        </div>
        <ul className="flex flex-col divide-y rounded-xl border">
          {members.map((member) => {
            const on = Boolean(chosen[member.id])
            return (
              <li key={member.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                <Checkbox id={`team-order-${member.id}`} checked={on} onCheckedChange={(value) => toggle(member.id, value === true)} aria-label={t("team.selectMember", { name: member.name })} />
                <label htmlFor={`team-order-${member.id}`} className="flex min-w-0 flex-1 basis-40 flex-col">
                  <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium break-words">
                    {member.name}
                    {member.status === "INVITED" && <Badge variant="outline">{t("team.invited")}</Badge>}
                  </span>
                  <span className="text-xs break-words text-muted-foreground">{member.job_title || t("team.noTitle")}</span>
                </label>
                {on && (
                  <Select value={String(chosen[member.id])} onValueChange={(value) => setChosen((now) => ({ ...now, [member.id]: Number(value) }))}>
                    <SelectTrigger className="w-32 shrink-0" aria-label={t("team.quantityFor", { name: member.name })}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {steps.map((step) => <SelectItem key={step} value={String(step)}>{t(step === 1 ? "team.cardsOne" : "team.cards", { count: step })}</SelectItem>)}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="font-sans text-sm font-semibold tracking-tight">{t("team.deliveryTitle")}</h3>
        <FieldGroup>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field data-invalid={(showMissing && missing.name) || undefined}>
              <FieldLabel htmlFor="team-order-name">{t("checkout.delivery.name")}</FieldLabel>
              <Input id="team-order-name" type="text" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} aria-invalid={(showMissing && missing.name) || undefined} />
              {showMissing && missing.name && <FieldError>{t("checkout.delivery.nameError")}</FieldError>}
            </Field>
            <Field data-invalid={(showMissing && missing.phone) || undefined}>
              <FieldLabel htmlFor="team-order-phone">{t("checkout.delivery.phone")}</FieldLabel>
              <Input id="team-order-phone" type="tel" inputMode="numeric" maxLength={15} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} placeholder="9800000000" aria-invalid={(showMissing && missing.phone) || undefined} />
              {showMissing && missing.phone && <FieldError>{t("checkout.delivery.phoneError")}</FieldError>}
            </Field>
          </div>
          <Field data-invalid={(showMissing && missing.address) || undefined}>
            <FieldLabel htmlFor="team-order-address">{t("checkout.delivery.address")}</FieldLabel>
            <Textarea id="team-order-address" maxLength={300} value={address} onChange={(e) => setAddress(e.target.value)} placeholder={t("checkout.delivery.addressPlaceholder")} aria-invalid={(showMissing && missing.address) || undefined} />
            {showMissing && missing.address && <FieldError>{t("checkout.delivery.addressError")}</FieldError>}
          </Field>
          <Field data-invalid={(showMissing && missing.zone) || undefined}>
            <FieldLabel id="team-order-zone">{t("checkout.delivery.zone")}</FieldLabel>
            <Choice
              value={zone}
              onChange={setZone}
              options={DELIVERY_ZONES.map((item) => ({ value: item.id, label: t(item.labelKey) }))}
              labelledBy="team-order-zone"
              className="grid grid-cols-1"
              itemClassName="h-auto min-h-9 w-full justify-start py-2 text-left whitespace-normal"
            />
            {showMissing && missing.zone && <FieldError>{t("checkout.delivery.zoneError")}</FieldError>}
          </Field>
          {outsideValley && (
            <div className="grid gap-5 sm:grid-cols-2">
              <Field data-invalid={(showMissing && missing.city && !cityChoice) || undefined}>
                <FieldLabel htmlFor="team-order-city">{t("checkout.delivery.city")}</FieldLabel>
                <Select value={cityChoice} onValueChange={setCityChoice}>
                  <SelectTrigger id="team-order-city" className="w-full"><SelectValue placeholder={t("checkout.delivery.cityPlaceholder")} /></SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {cityOptions.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
                      <SelectItem value={OTHER}>{t("checkout.delivery.cityOther")}</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
                {showMissing && missing.city && !cityChoice && <FieldError>{t("checkout.delivery.cityError")}</FieldError>}
              </Field>
              {cityChoice === OTHER && (
                <Field data-invalid={(showMissing && missing.city) || undefined}>
                  <FieldLabel htmlFor="team-order-city-other">{t("checkout.delivery.cityOtherLabel")}</FieldLabel>
                  <Input id="team-order-city-other" type="text" maxLength={60} value={cityOther} onChange={(e) => setCityOther(e.target.value)} placeholder={t("checkout.delivery.cityOtherPlaceholder")} />
                  {showMissing && missing.city && <FieldError>{t("checkout.delivery.cityOtherError")}</FieldError>}
                </Field>
              )}
            </div>
          )}
          <div className="grid gap-5 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="team-order-landmark">
                {t("checkout.delivery.landmark")}
                <span className="font-normal text-muted-foreground">{t("checkout.optional")}</span>
              </FieldLabel>
              <Input id="team-order-landmark" type="text" maxLength={120} value={landmark} onChange={(e) => setLandmark(e.target.value)} placeholder={t("checkout.delivery.landmarkPlaceholder")} />
            </Field>
            <Field data-invalid={Boolean(panKey) || undefined}>
              <FieldLabel htmlFor="team-order-pan">
                {t("checkout.delivery.pan")}
                <span className="font-normal text-muted-foreground">{t("checkout.optional")}</span>
              </FieldLabel>
              <Input id="team-order-pan" type="text" inputMode="numeric" maxLength={9} value={pan} onChange={(e) => setPan(e.target.value.replace(/\D/g, "").slice(0, 9))} placeholder={t("checkout.delivery.panPlaceholder")} aria-invalid={Boolean(panKey) || undefined} />
              {panKey ? <FieldError>{t(panKey)}</FieldError> : <FieldDescription>{t("checkout.delivery.onReceipt")}</FieldDescription>}
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="team-order-notes">
              {t("checkout.delivery.notes")}
              <span className="font-normal text-muted-foreground">{t("checkout.optional")}</span>
            </FieldLabel>
            <Textarea id="team-order-notes" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("checkout.delivery.notesPlaceholder")} />
          </Field>
        </FieldGroup>
      </section>

      <section className="flex flex-col gap-4 rounded-xl bg-muted/50 p-4">
        <h3 className="font-sans text-sm font-semibold tracking-tight">{t("team.summary")}</h3>
        {lines.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("team.summary.choose")}</p>
        ) : quoteError ? (
          <Alert variant="destructive">
            <AlertTitle>{t("checkout.summary.priceMissing")}</AlertTitle>
            <AlertDescription>{quoteError}</AlertDescription>
          </Alert>
        ) : (
          <>
            <dl className="flex flex-col gap-2.5 text-sm">
              {(quote?.lines || []).map((line) => (
                <SummaryRow key={line.member_id} label={<span className="break-words">{line.name} · {t(line.quantity === 1 ? "team.cardsOne" : "team.cards", { count: line.quantity })}</span>} muted>
                  {formatPaisa(line.amount)}
                </SummaryRow>
              ))}
              {!quote && <Skeleton className="h-16 w-full" role="status" aria-label={t("checkout.summary.pricing")} />}
            </dl>
            <Separator />
            <dl className="flex flex-col gap-2.5 text-sm">
              <SummaryRow label={t("team.summary.count", { members: lines.length, count: totalCards.toLocaleString("en-US") })}>
                {quote ? formatPaisa(quote.subtotal) : <Skeleton className="h-5 w-20" />}
              </SummaryRow>
              <DiscountRows quote={quote} />
              <SummaryRow label={t("checkout.summary.delivery")}>
                {quote ? (quote.delivery === 0 ? t("checkout.summary.free") : formatPaisa(quote.delivery)) : <Skeleton className="h-5 w-14" />}
              </SummaryRow>
            </dl>
            {quote && <p className="text-xs text-pretty text-muted-foreground">{t("team.summary.tier", { price: formatPaisa(quote.unit_price) })}</p>}
            <DiscountControls discounts={discounts} quote={quote} loading={quoteLoading} idPrefix="team-order" />
            <Separator />
            <div className="flex items-end justify-between gap-4">
              <span className="flex flex-col">
                <span className="font-medium">{t("checkout.summary.total")}</span>
                {nothingToPay && <span className="text-xs text-muted-foreground">{t("checkout.summary.nothingToPay")}</span>}
              </span>
              {quote ? <span className="font-sans text-2xl font-semibold tracking-tight tabular-nums">{formatPaisa(quote.total)}</span> : <Skeleton className="h-8 w-28" />}
            </div>
          </>
        )}
      </section>

      {!nothingToPay && (
        <Field>
          <FieldLabel id="team-order-payment">{t("checkout.payment.method")}</FieldLabel>
          <Choice
            value={method}
            onChange={setMethod}
            options={TEAM_PAYMENT_METHODS.map((item) => ({
              value: item.value,
              disabled: Boolean(item.provider) && !providerFor(item)?.available,
              label: <ProviderOptionLabel label={t(item.labelKey)} note={item.provider ? t(providerNoteKey(providerFor(item), providers === null)) : ""} />,
            }))}
            labelledBy="team-order-payment"
            className="grid grid-cols-1 sm:grid-cols-2"
            itemClassName="h-auto w-full justify-start gap-2.5 py-2.5"
          />
        </Field>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-full" disabled={placing} onClick={onClose}>{t("team.cancel")}</Button>
        <Button type="submit" className="rounded-full px-5" disabled={placing || lines.length === 0 || quoteLoading || Boolean(quoteError)}>
          <Printer data-icon="inline-start" />
          {placing ? t("team.placing") : t("team.submit")}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * "Order Cards for Team", for the team's owner: a short panel on the Teams page and the
 * dialog it opens. One order for the members chosen, priced by the total number of cards.
 */
export function TeamOrder({ team }) {
  const { t, containerProps } = usePrintText()
  const [open, setOpen] = useState(false)
  if (!team?.id) return null

  return (
    <>
      <Card className={PANEL} {...containerProps()}>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <IdCard className="mt-0.5 size-5 shrink-0 text-signal" aria-hidden="true" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium">{t("team.title")}</span>
              <span className="text-sm text-pretty text-muted-foreground">{t("team.description")}</span>
            </div>
          </div>
          <Button type="button" className="h-9 shrink-0 rounded-full px-4" onClick={() => setOpen(true)}>
            <Printer data-icon="inline-start" />
            {t("team.open")}
          </Button>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl" {...containerProps()}>
          <DialogHeader>
            <DialogTitle>{t("team.title")}</DialogTitle>
            <DialogDescription>{t("team.description")}</DialogDescription>
          </DialogHeader>
          {open && <TeamOrderForm team={team} onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  )
}
