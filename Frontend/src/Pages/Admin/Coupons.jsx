import { useEffect, useState } from "react";
import { BadgePercent, CircleAlert, CircleCheck, Plus, RefreshCw, TicketPercent, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import {
  buildCouponPayload, canDeleteCoupon, couponStatus, discountLabel, EMPTY_COUPON_FORM, formatWhen, tidyCouponCode,
} from "@/components/app/admin/coupons";
import { PrintConfirm, PrintPageSkeleton, PrintStat } from "@/components/app/admin/print-parts";
import { PageBody, PageHeader, PANEL } from "@/components/app/page";
import { formatPaisa } from "@/components/app/print/payment";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { adminCouponsApi } from "@/services/saasApi";

/* The admin panel's coupon codes: create one, see how often each was used, switch it off, delete an unused one. English only. */
const AdminCoupons = () => {
  const [coupons, setCoupons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  const [form, setForm] = useState(EMPTY_COUPON_FORM);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [now] = useState(() => Date.now());

  useEffect(() => {
    let live = true;
    adminCouponsApi
      .list()
      .then((data) => { if (live) { setCoupons(Array.isArray(data) ? data : []); setError(""); } })
      .catch((err) => { if (live) setError(err.message); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [round]);

  const set = (name) => (event) => setForm((current) => ({ ...current, [name]: event.target.value }));
  const invalid = (name) => (errors[name] ? true : undefined);

  const create = async (event) => {
    event.preventDefault();
    const built = buildCouponPayload(form);
    setErrors(built.errors || {});
    if (built.errors) { toast.error("Check the highlighted fields."); return; }
    setSaving(true);
    try {
      const created = await adminCouponsApi.create(built.payload);
      setCoupons((current) => [created, ...current]);
      setForm(EMPTY_COUPON_FORM);
      toast.success(`Coupon ${created.code} created.`);
    } catch (err) {
      // "already exists" belongs to the code field; a validation answer names its own field.
      const first = err.body?.errors?.[0];
      if (first?.field && first.message) setErrors({ [{ max_discount: "maxDiscount", min_amount: "minAmount", max_uses: "maxUses", per_user_limit: "perUser", starts_at: "startsAt", expires_at: "expiresAt" }[first.field] || first.field]: first.message });
      else if (err.status === 409) setErrors({ code: err.message });
      toast.error(first?.message || err.message);
    } finally {
      setSaving(false);
    }
  };

  const setActive = async (coupon, isActive) => {
    if (busyId) return;
    setBusyId(coupon.id);
    try {
      const updated = await adminCouponsApi.update(coupon.id, { is_active: isActive });
      setCoupons((current) => current.map((item) => (item.id === coupon.id ? { ...item, ...updated, discount_given: item.discount_given } : item)));
      toast.success(`Coupon ${coupon.code} ${isActive ? "activated" : "deactivated"}.`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId("");
    }
  };

  const remove = async (coupon) => {
    setDeleteTarget(null);
    setBusyId(coupon.id);
    try {
      await adminCouponsApi.remove(coupon.id);
      setCoupons((current) => current.filter((item) => item.id !== coupon.id));
      toast.success(`Coupon ${coupon.code} deleted.`);
    } catch (err) {
      toast.error(err.message);
      setRound((value) => value + 1);
    } finally {
      setBusyId("");
    }
  };

  const percent = form.kind === "PERCENT";
  const live = coupons.filter((coupon) => couponStatus(coupon, now).label === "Active").length;
  const uses = coupons.reduce((sum, coupon) => sum + (coupon.used_count || 0), 0);
  const given = coupons.reduce((sum, coupon) => sum + (coupon.discount_given || 0), 0);

  return (
    <AppShell admin title="Coupons">
      <PageBody>
        <PageHeader
          eyebrow="Print"
          title="Coupons"
          description="Create and manage discount codes for print orders and plan purchases."
        >
          <Button className="h-10 rounded-full px-4" disabled={loading} onClick={() => { setLoading(true); setRound((value) => value + 1); }}>
            <RefreshCw data-icon="inline-start" />
            Refresh
          </Button>
        </PageHeader>

        {error && (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>Coupons Could Not Be Loaded</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {loading ? (
          <PrintPageSkeleton label="Loading coupons" panels={2} />
        ) : error && coupons.length === 0 ? null : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <PrintStat icon={TicketPercent} label="Total Codes" value={coupons.length} />
              <PrintStat icon={CircleCheck} label="Active Now" value={live} />
              <PrintStat icon={Users} label="Uses" value={uses} />
              <PrintStat icon={BadgePercent} label="Discount Given" value={formatPaisa(given)} />
            </div>

            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-xl tracking-tight">Create Coupon</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={create} className="flex flex-col gap-6" noValidate>
                  <FieldGroup className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                    <Field data-invalid={invalid("code")}>
                      <FieldLabel htmlFor="coupon-code">Code</FieldLabel>
                      <Input
                        id="coupon-code"
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={20}
                        className="font-mono uppercase placeholder:font-sans placeholder:normal-case"
                        value={form.code}
                        onChange={(event) => setForm((current) => ({ ...current, code: tidyCouponCode(event.target.value) }))}
                        placeholder="e.g. DASHAIN10"
                        aria-invalid={invalid("code")}
                      />
                      {errors.code && <FieldError>{errors.code}</FieldError>}
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="coupon-kind">Type</FieldLabel>
                      <Select value={form.kind} onValueChange={(kind) => setForm((current) => ({ ...current, kind, value: "", maxDiscount: "" }))}>
                        <SelectTrigger id="coupon-kind" className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="PERCENT">Percent Off</SelectItem>
                            <SelectItem value="FIXED">Fixed Amount Off</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>

                    <Field data-invalid={invalid("value")}>
                      <FieldLabel htmlFor="coupon-value">{percent ? "Percent Off" : "Amount Off (Rs.)"}</FieldLabel>
                      <Input id="coupon-value" type="text" inputMode={percent ? "numeric" : "decimal"} value={form.value} onChange={set("value")} placeholder={percent ? "e.g. 10" : "e.g. 100"} aria-invalid={invalid("value")} />
                      {errors.value && <FieldError>{errors.value}</FieldError>}
                    </Field>

                    {percent && (
                      <Field data-invalid={invalid("maxDiscount")}>
                        <FieldLabel htmlFor="coupon-max-discount">Maximum Discount (Rs.) <span className="font-normal text-muted-foreground">Optional</span></FieldLabel>
                        <Input id="coupon-max-discount" type="text" inputMode="decimal" value={form.maxDiscount} onChange={set("maxDiscount")} placeholder="No cap" aria-invalid={invalid("maxDiscount")} />
                        {errors.maxDiscount && <FieldError>{errors.maxDiscount}</FieldError>}
                      </Field>
                    )}

                    <Field data-invalid={invalid("minAmount")}>
                      <FieldLabel htmlFor="coupon-min-amount">Minimum Order (Rs.) <span className="font-normal text-muted-foreground">Optional</span></FieldLabel>
                      <Input id="coupon-min-amount" type="text" inputMode="decimal" value={form.minAmount} onChange={set("minAmount")} placeholder="No minimum" aria-invalid={invalid("minAmount")} />
                      {errors.minAmount && <FieldError>{errors.minAmount}</FieldError>}
                    </Field>

                    <Field data-invalid={invalid("maxUses")}>
                      <FieldLabel htmlFor="coupon-max-uses">Total Uses <span className="font-normal text-muted-foreground">Optional</span></FieldLabel>
                      <Input id="coupon-max-uses" type="text" inputMode="numeric" value={form.maxUses} onChange={set("maxUses")} placeholder="No limit" aria-invalid={invalid("maxUses")} />
                      {errors.maxUses && <FieldError>{errors.maxUses}</FieldError>}
                    </Field>

                    <Field data-invalid={invalid("perUser")}>
                      <FieldLabel htmlFor="coupon-per-user">Uses per Customer</FieldLabel>
                      <Input id="coupon-per-user" type="text" inputMode="numeric" value={form.perUser} onChange={set("perUser")} aria-invalid={invalid("perUser")} />
                      {errors.perUser && <FieldError>{errors.perUser}</FieldError>}
                    </Field>

                    <Field data-invalid={invalid("startsAt")}>
                      <FieldLabel htmlFor="coupon-starts">Starts <span className="font-normal text-muted-foreground">Optional</span></FieldLabel>
                      <Input id="coupon-starts" type="datetime-local" value={form.startsAt} onChange={set("startsAt")} aria-invalid={invalid("startsAt")} />
                      {errors.startsAt && <FieldError>{errors.startsAt}</FieldError>}
                    </Field>

                    <Field data-invalid={invalid("expiresAt")}>
                      <FieldLabel htmlFor="coupon-expires">Expires <span className="font-normal text-muted-foreground">Optional</span></FieldLabel>
                      <Input id="coupon-expires" type="datetime-local" value={form.expiresAt} onChange={set("expiresAt")} aria-invalid={invalid("expiresAt")} />
                      {errors.expiresAt && <FieldError>{errors.expiresAt}</FieldError>}
                    </Field>

                    <Field data-invalid={invalid("note")} className="md:col-span-2 xl:col-span-3">
                      <FieldLabel htmlFor="coupon-note">Note <span className="font-normal text-muted-foreground">Optional</span></FieldLabel>
                      <Input id="coupon-note" type="text" maxLength={200} value={form.note} onChange={set("note")} placeholder="Internal note" aria-invalid={invalid("note")} />
                      {errors.note && <FieldError>{errors.note}</FieldError>}
                    </Field>
                  </FieldGroup>

                  <Button type="submit" className="h-10 w-full rounded-full px-4 sm:w-fit" disabled={saving}>
                    <Plus data-icon="inline-start" />
                    {saving ? "Creating…" : "Create Coupon"}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-xl tracking-tight">All Coupons</CardTitle>
              </CardHeader>
              <CardContent>
                {coupons.length === 0 ? (
                  <Empty className="border">
                    <EmptyHeader>
                      <EmptyMedia variant="icon"><TicketPercent /></EmptyMedia>
                      <EmptyTitle>No Coupons Yet</EmptyTitle>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Code</TableHead>
                        <TableHead>Discount</TableHead>
                        <TableHead>Uses</TableHead>
                        <TableHead>Limits</TableHead>
                        <TableHead>Valid</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {coupons.map((coupon) => {
                        const status = couponStatus(coupon, now);
                        return (
                          <TableRow key={coupon.id}>
                            <TableCell>
                              <div className="flex max-w-56 flex-col gap-0.5">
                                <span className="font-mono text-sm font-medium">{coupon.code}</span>
                                {coupon.note && <span className="text-xs break-words whitespace-normal text-muted-foreground">{coupon.note}</span>}
                              </div>
                            </TableCell>
                            <TableCell>{discountLabel(coupon)}</TableCell>
                            <TableCell>
                              <div className="flex flex-col gap-0.5">
                                <span className="tabular-nums">{coupon.used_count}{coupon.max_uses ? ` of ${coupon.max_uses}` : ""}</span>
                                <span className="text-xs text-muted-foreground tabular-nums">{formatPaisa(coupon.discount_given || 0)} Given</span>
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                                <span>{coupon.per_user_limit} per Customer</span>
                                <span>{coupon.min_amount ? `Orders From ${formatPaisa(coupon.min_amount)}` : "No Minimum Order"}</span>
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-col gap-0.5 text-xs text-muted-foreground tabular-nums">
                                <span>{coupon.starts_at ? `From ${formatWhen(coupon.starts_at)}` : "From Creation"}</span>
                                <span>{coupon.expires_at ? `Until ${formatWhen(coupon.expires_at)}` : "No Expiry"}</span>
                              </div>
                            </TableCell>
                            <TableCell><Badge variant={status.variant}>{status.label}</Badge></TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2">
                                {coupon.is_active ? (
                                  <Button size="sm" variant="outline" className="rounded-full" disabled={busyId === coupon.id} aria-label={`Deactivate coupon ${coupon.code}`} onClick={() => setActive(coupon, false)}>
                                    Deactivate
                                  </Button>
                                ) : (
                                  <Button size="sm" className="rounded-full" disabled={busyId === coupon.id} aria-label={`Activate coupon ${coupon.code}`} onClick={() => setActive(coupon, true)}>
                                    Activate
                                  </Button>
                                )}
                                {canDeleteCoupon(coupon) ? (
                                  <Button size="sm" variant="ghost" className="rounded-full text-destructive" disabled={busyId === coupon.id} aria-label={`Delete coupon ${coupon.code}`} onClick={() => setDeleteTarget(coupon)}>
                                    <Trash2 data-icon="inline-start" />
                                    Delete
                                  </Button>
                                ) : (
                                  <span className="text-xs text-muted-foreground">Used: Cannot Be Deleted</span>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </PageBody>

      <PrintConfirm
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={`Delete Coupon ${deleteTarget?.code || ""}`}
        description="This cannot be undone."
        actionLabel="Delete Coupon"
        onConfirm={() => remove(deleteTarget)}
      />
    </AppShell>
  );
};

export default AdminCoupons;
