import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Ban, CircleAlert, CircleCheck, PackageOpen, PanelRight, Pencil, Plus, RefreshCw, Truck } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { idFromParam } from "@/components/app/admin/admin-links";
import { PageBody, PageHeader, PANEL } from "@/components/app/page";
import { PeopleToolbar } from "@/components/app/admin/people-parts";
import { PrintConfirm, PrintPageSkeleton, PrintStat } from "@/components/app/admin/print-parts";
import { useAdminResource } from "@/components/app/admin/use-admin-resource";
import { usePanelOpener } from "@/components/app/admin/use-panel-opener";
import { VendorDetailSheet } from "@/components/app/admin/vendor-detail-sheet";
import { VendorEditDialog, VendorFields } from "@/components/app/admin/vendor-parts";
import { buildVendorPayload, EMPTY_VENDOR_FORM, filterVendors, VENDOR_FILTERS, vendorErrorField } from "@/components/app/admin/vendors";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { adminVendorsApi } from "@/services/saasApi";

/*
 * Print vendors: every vendor, active and blocked. A blocked vendor stays in the list (it
 * still holds the orders it was sent) and can be made active again; it is only left out
 * of the list an order is sent from.
 *
 * One vendor's detail panel is named in the page address (/admin-vendors?vendor=<id>), so
 * the Orders page can link to it and it survives a refresh.
 */

/* An id the server does not know is an answer, not a failure: the panel says "Vendor Not Found". */
const loadVendor = (id) =>
  adminVendorsApi.get(id).catch((err) => {
    if (err.status === 404 || err.status === 400) return { not_found: true, id };
    throw err;
  });

const AdminVendors = () => {
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  const [form, setForm] = useState(EMPTY_VENDOR_FORM);
  const [errors, setErrors] = useState({});
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState("");
  const [blockTarget, setBlockTarget] = useState(null);
  // The vendor whose detail panel is open, from the page address.
  const [searchParams, setSearchParams] = useSearchParams();
  const vendorId = idFromParam(searchParams.get("vendor"));
  const detail = useAdminResource(loadVendor, vendorId);
  const opener = usePanelOpener();
  const openVendor = (id) => { opener.remember(); setSearchParams({ vendor: id }); };
  const closeVendor = () => setSearchParams({}, { replace: true });
  // The vendor last opened for editing is kept so the dialog keeps its content while it closes.
  const [edit, setEdit] = useState({ vendor: null, open: false });

  useEffect(() => {
    let live = true;
    adminVendorsApi
      .list()
      .then((data) => { if (live) { setVendors(Array.isArray(data) ? data : []); setError(""); } })
      .catch((err) => { if (live) setError(err.message); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [round]);

  // The server's answer to a change has no order counts; the ones already shown are kept.
  const applyVendor = (updated) => setVendors((current) => current.map((vendor) => (vendor.id === updated.id ? { ...vendor, ...updated } : vendor)));

  const addVendor = async (event) => {
    event.preventDefault();
    const built = buildVendorPayload(form, { requirePhone: true });
    setErrors(built.errors || {});
    if (built.errors) { toast.error("Check the highlighted fields."); return; }
    setAdding(true);
    try {
      const created = await adminVendorsApi.create(built.payload);
      setVendors((current) => [{ ...created, order_count: 0, open_order_count: 0 }, ...current]);
      setForm(EMPTY_VENDOR_FORM);
      toast.success(`${created.name} added.`);
    } catch (err) {
      const field = vendorErrorField(err);
      if (field) setErrors({ [field]: err.message });
      toast.error(err.message);
    } finally {
      setAdding(false);
    }
  };

  const setActive = async (vendor, active) => {
    if (busyId) return;
    setBusyId(vendor.id);
    try {
      applyVendor(active ? await adminVendorsApi.activate(vendor.id) : await adminVendorsApi.block(vendor.id));
      detail.reload();
      toast.success(active ? `${vendor.name} is active again and can be sent orders.` : `${vendor.name} blocked. They are no longer offered when sending an order.`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId("");
    }
  };

  const active = vendors.filter((vendor) => vendor.is_active).length;
  const blocked = vendors.length - active;
  const openOrders = vendors.reduce((sum, vendor) => sum + (vendor.open_order_count || 0), 0);
  const shown = filterVendors(vendors, filter, query);
  const blockOpen = blockTarget?.open_order_count || 0;

  return (
    <AppShell admin title="Vendors">
      <PageBody>
        <PageHeader
          eyebrow="Print & Billing"
          title="Vendors"
          description="Manage printing partners and track open print orders assigned to each vendor."
        >
          <Button variant="secondary" className="h-10 rounded-full px-4" disabled={loading} onClick={() => { setLoading(true); setRound((r) => r + 1); }}>
            <RefreshCw data-icon="inline-start" />
            Refresh
          </Button>
        </PageHeader>

        {error && (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>Vendors Could Not Be Loaded</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {loading ? (
          <PrintPageSkeleton label="Loading vendors" panels={2} />
        ) : error && vendors.length === 0 ? null : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <PrintStat icon={Truck} label="Total Vendors" value={vendors.length} />
              <PrintStat icon={CircleCheck} label="Active Vendors" value={active} />
              <PrintStat icon={Ban} label="Blocked" value={blocked} />
              <PrintStat icon={PackageOpen} label="Orders in Progress" value={openOrders} />
            </div>

            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-xl tracking-tight">Add Vendor</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={addVendor} className="flex flex-col gap-6" noValidate>
                  <VendorFields prefix="vendor" form={form} errors={errors} disabled={adding} onChange={setForm} phoneRequired />
                  <Button type="submit" className="h-10 w-full rounded-full px-4 sm:w-fit" disabled={adding}>
                    {adding ? <Spinner data-icon="inline-start" /> : <Plus data-icon="inline-start" />}
                    {adding ? "Adding…" : "Add Vendor"}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-xl tracking-tight">Vendor List</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {vendors.length > 0 && (
                  <PeopleToolbar
                    query={query}
                    onQueryChange={setQuery}
                    placeholder="Search by name, email, phone or address"
                    filter={filter}
                    onFilterChange={setFilter}
                    filters={VENDOR_FILTERS}
                  />
                )}

                {shown.length === 0 ? (
                  <Empty className="border">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <Truck />
                      </EmptyMedia>
                      <EmptyTitle>{vendors.length === 0 ? "No Vendors Registered" : "No Vendors Match"}</EmptyTitle>
                      {vendors.length !== 0 && (
                        <EmptyDescription>Try a different search term or pick another filter.</EmptyDescription>
                      )}
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Vendor</TableHead>
                        <TableHead>Email</TableHead>
                        <TableHead>Phone</TableHead>
                        <TableHead>Location</TableHead>
                        <TableHead className="text-right">Orders</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shown.map((vendor) => (
                        <TableRow key={vendor.id} className={vendor.is_active ? undefined : "bg-muted/40"}>
                          <TableCell>
                            <div className="flex max-w-64 flex-col gap-0.5">
                              <button
                                type="button"
                                className="rounded-sm text-left font-medium whitespace-normal underline underline-offset-4 outline-none hover:text-signal focus-visible:ring-3 focus-visible:ring-ring/50"
                                aria-label={`Open the details of ${vendor.name}`}
                                onClick={() => openVendor(vendor.id)}
                              >
                                {vendor.name}
                              </button>
                              {vendor.notes && <span className="text-xs whitespace-normal text-muted-foreground">{vendor.notes}</span>}
                            </div>
                          </TableCell>
                          <TableCell className="text-muted-foreground">{vendor.email}</TableCell>
                          <TableCell className="tabular-nums">{vendor.phone || "Not Given"}</TableCell>
                          <TableCell>{vendor.address || "Not Given"}</TableCell>
                          <TableCell className="text-right">
                            <div className="flex flex-col items-end gap-0.5">
                              <span className="font-medium tabular-nums">{vendor.order_count ?? 0} orders</span>
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {vendor.open_order_count ?? 0} open · {(vendor.total_cards_printed ?? 0).toLocaleString("en-US")} cards
                              </span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant={vendor.is_active ? "default" : "destructive"}>
                              {vendor.is_active ? "Active" : "Blocked"}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Button size="sm" variant="outline" className="rounded-full" aria-label={`Details of ${vendor.name}`} onClick={() => openVendor(vendor.id)}>
                                <PanelRight data-icon="inline-start" />
                                Details
                              </Button>
                              <Button size="sm" variant="outline" className="rounded-full" aria-label={`Edit ${vendor.name}`} onClick={() => setEdit({ vendor, open: true })}>
                                <Pencil data-icon="inline-start" />
                                Edit
                              </Button>
                              {vendor.is_active ? (
                                <Button size="sm" variant="ghost" className="rounded-full text-destructive" disabled={busyId === vendor.id} aria-label={`Block ${vendor.name}`} onClick={() => setBlockTarget(vendor)}>
                                  Block
                                </Button>
                              ) : (
                                <Button size="sm" className="rounded-full" disabled={busyId === vendor.id} aria-label={`Activate ${vendor.name}`} onClick={() => setActive(vendor, true)}>
                                  Activate
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </PageBody>

      {/* Edit and Block open over the panel, which stays open and shows the result. */}
      <VendorDetailSheet
        vendorId={vendorId}
        row={vendors.find((vendor) => vendor.id === vendorId) || null}
        vendor={detail.data && !detail.data.not_found ? detail.data : null}
        missing={Boolean(detail.data?.not_found)}
        error={detail.error}
        loading={detail.loading}
        onRetry={detail.reload}
        onClose={closeVendor}
        onCloseAutoFocus={opener.returnFocus}
        onEdit={(vendor) => setEdit({ vendor, open: true })}
        onBlock={setBlockTarget}
        onActivate={(vendor) => setActive(vendor, true)}
        busy={Boolean(busyId)}
      />

      <VendorEditDialog
        vendor={edit.vendor}
        open={edit.open}
        onOpenChange={(open) => setEdit((current) => ({ ...current, open }))}
        onSaved={(updated) => { applyVendor(updated); setRound((current) => current + 1); detail.reload(); }}
      />

      <PrintConfirm
        open={Boolean(blockTarget)}
        onOpenChange={(open) => !open && setBlockTarget(null)}
        title={`Block ${blockTarget?.name || "Vendor"}`}
        description={blockOpen > 0
          ? `${blockTarget?.name} still has ${blockOpen} open ${blockOpen === 1 ? "order" : "orders"}. Reassign ${blockOpen === 1 ? "it" : "them"} on the Orders page.`
          : `${blockTarget?.name} will no longer be offered for new orders.`}
        actionLabel="Block Vendor"
        onConfirm={() => { setActive(blockTarget, false); setBlockTarget(null); }}
      />
    </AppShell>
  );
};

export default AdminVendors;
