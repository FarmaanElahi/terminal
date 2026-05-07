/**
 * Global Kite order modal. Driven by the `useKiteOrderDialog` zustand
 * store — any widget calls `show({ symbol, ... })` and this modal opens.
 *
 * Two modes (selectable at the top):
 *   - Regular: BUY/SELL × MARKET/LIMIT/SL/SL-M, varieties regular/amo/co.
 *   - GTT: single or two-leg (OCO), each leg LIMIT only.
 *
 * Shows a pre-trade margin block populated by `POST /margins/orders`
 * (regular only) — submit is blocked when shortfall > 0 unless the user
 * explicitly overrides.
 */

import { AlertCircle, X } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { getBusClient } from "../../../lib/bus-client.js";
import { useKiteOrderDialog } from "../../../stores/kite-order-dialog-store.js";
import { useKiteStore, hydrateKiteStore } from "../../../stores/kite-store.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";

import { AccountPicker } from "./account-picker.js";
import { formatPrice } from "./kite-formatting.js";

type Mode = "regular" | "gtt";
type Variety = "regular" | "amo" | "co";
type OrderType = "MARKET" | "LIMIT" | "SL" | "SL-M";
type Product = "CNC" | "NRML" | "MIS";
type GttType = "single" | "two-leg";

const EXCHANGES = ["NSE", "BSE", "NFO", "BFO", "CDS", "BCD", "MCX"] as const;
type Exchange = (typeof EXCHANGES)[number];

/**
 * Tailwind class applied to every `<input type="number">` in this dialog.
 * Strips the native browser spinner controls (Chrome's hover-only up/down
 * buttons + Firefox's textfield variant) — the form already has dedicated
 * controls and the duplicates were just visual noise.
 */
const NUMBER_INPUT_CLASS =
  "h-7 w-full rounded-sm border border-border bg-input px-1.5 font-tabular text-xs [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:m-0 [&::-webkit-outer-spin-button]:m-0";

interface MarginInfo {
  total?: number;
  available?: number;
  required?: number;
  shortfall?: number;
}

export function KiteOrderDialog(): React.ReactElement | null {
  const open = useKiteOrderDialog((s) => s.open);
  const prefill = useKiteOrderDialog((s) => s.prefill);
  const close = useKiteOrderDialog((s) => s.hide);

  const defaultAccount = usePrefsStore((s) => s.settings.kiteDefaultAccountId);
  const accounts = useKiteStore((s) => s.accounts);
  useEffect(() => {
    void hydrateKiteStore();
  }, []);

  // Form state (rebuilt every time the dialog opens with a prefill).
  const [mode, setMode] = useState<Mode>("regular");
  const [accountId, setAccountId] = useState<string | null>(null);
  const [variety, setVariety] = useState<Variety>("regular");
  const [exchange, setExchange] = useState<Exchange>("NSE");
  const [tradingsymbol, setTradingsymbol] = useState("");
  const [transactionType, setTransactionType] = useState<"BUY" | "SELL">("BUY");
  const [product, setProduct] = useState<Product>("MIS");
  const [orderType, setOrderType] = useState<OrderType>("MARKET");
  const [quantity, setQuantity] = useState<number>(1);
  const [price, setPrice] = useState<number>(0);
  const [triggerPrice, setTriggerPrice] = useState<number>(0);
  const [validity, setValidity] = useState<"DAY" | "IOC">("DAY");

  // GTT-only fields
  const [gttType, setGttType] = useState<GttType>("single");
  const [gttLastPrice, setGttLastPrice] = useState<number>(0);
  const [gttSingleTrigger, setGttSingleTrigger] = useState<number>(0);
  const [gttStopLoss, setGttStopLoss] = useState<number>(0);
  const [gttTarget, setGttTarget] = useState<number>(0);
  const [gttLeg1Price, setGttLeg1Price] = useState<number>(0);
  const [gttLeg2Price, setGttLeg2Price] = useState<number>(0);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [margin, setMargin] = useState<{ loading: boolean; info: MarginInfo | null; error: string | null }>({
    loading: false,
    info: null,
    error: null,
  });
  const [overrideMargin, setOverrideMargin] = useState(false);

  // Reset form ONLY on the close→open transition. Earlier we re-ran this
  // effect every time `accounts` / `defaultAccount` changed reference, but
  // any successful REST call updates `lastVerifiedAt` on the account
  // record → `chrome.storage.onChanged` → `useKiteStore` re-emits a new
  // accounts array → form wipes mid-typing. Stash the latest values in
  // refs so the effect can read them without depending on them.
  const prefillRef = useRef(prefill);
  prefillRef.current = prefill;
  const defaultAccountRef = useRef(defaultAccount);
  defaultAccountRef.current = defaultAccount;
  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;

  useEffect(() => {
    if (!open) return;
    const p = prefillRef.current;
    const da = defaultAccountRef.current;
    const a = accountsRef.current;

    setErrorMsg(null);
    setSubmitting(false);
    setOverrideMargin(false);
    setMargin({ loading: false, info: null, error: null });
    setMode(p.mode ?? "regular");
    setAccountId(p.accountId ?? da ?? a[0]?.id ?? null);
    setVariety(p.variety ?? "regular");
    if (p.symbol !== undefined) {
      const idx = p.symbol.indexOf(":");
      if (idx > 0) {
        const ex = p.symbol.slice(0, idx) as Exchange;
        if ((EXCHANGES as readonly string[]).includes(ex)) setExchange(ex);
        setTradingsymbol(p.symbol.slice(idx + 1));
      } else {
        setTradingsymbol(p.symbol);
      }
    } else {
      setTradingsymbol("");
    }
    setTransactionType(p.transactionType ?? "BUY");
    setProduct(p.variety === "co" ? "MIS" : "MIS");
    setOrderType(p.lastPrice !== undefined ? "LIMIT" : "MARKET");
    setQuantity(p.quantity ?? 1);
    const lp = p.lastPrice ?? 0;
    setPrice(lp);
    setTriggerPrice(0);
    setGttLastPrice(lp);
    setGttSingleTrigger(lp > 0 ? Math.round(lp * 1.05 * 100) / 100 : 0);
    setGttStopLoss(lp > 0 ? Math.round(lp * 0.95 * 100) / 100 : 0);
    setGttTarget(lp > 0 ? Math.round(lp * 1.05 * 100) / 100 : 0);
    setGttLeg1Price(lp);
    setGttLeg2Price(lp);
  }, [open]);

  // ── Pre-trade margin check (regular only, debounced) ──────────────
  const debounceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!open) return;
    if (mode !== "regular") {
      setMargin({ loading: false, info: null, error: null });
      return;
    }
    if (
      accountId === null ||
      tradingsymbol === "" ||
      quantity <= 0 ||
      (orderType === "LIMIT" && price <= 0) ||
      ((orderType === "SL" || orderType === "SL-M") && triggerPrice <= 0)
    ) {
      setMargin({ loading: false, info: null, error: null });
      return;
    }
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      void runMarginCheck();
    }, 350);
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };

    async function runMarginCheck() {
      setMargin({ loading: true, info: null, error: null });
      try {
        const leg = {
          exchange,
          tradingsymbol,
          transaction_type: transactionType,
          variety,
          product,
          order_type: orderType,
          quantity,
          price: orderType === "LIMIT" ? price : 0,
          trigger_price:
            orderType === "SL" || orderType === "SL-M" ? triggerPrice : 0,
        };
        const res = (await getBusClient().callKiteRest(
          accountId as string,
          "margins.orders",
          [leg],
        )) as Array<{
          total?: number;
          available?: { live_balance?: number };
          margins?: { total?: number };
          required?: number;
        }>;
        const first = Array.isArray(res) ? res[0] : null;
        if (first === null || first === undefined) {
          setMargin({ loading: false, info: null, error: "no margin response" });
          return;
        }
        const required =
          first.total ?? first.required ?? first.margins?.total ?? 0;
        const available = first.available?.live_balance ?? 0;
        const shortfall = Math.max(0, required - available);
        setMargin({
          loading: false,
          info: { required, available, shortfall },
          error: null,
        });
      } catch (err) {
        setMargin({
          loading: false,
          info: null,
          error: err instanceof Error ? err.message : "margin check failed",
        });
      }
    }
  }, [
    open,
    mode,
    accountId,
    exchange,
    tradingsymbol,
    transactionType,
    variety,
    product,
    orderType,
    quantity,
    price,
    triggerPrice,
  ]);

  // Variety-aware field constraints
  useEffect(() => {
    if (variety === "co") {
      setProduct("MIS");
      if (orderType === "SL" || orderType === "SL-M") setOrderType("LIMIT");
    }
  }, [variety, orderType]);

  if (!open) return null;

  const blockSubmit =
    mode === "regular" &&
    margin.info?.shortfall !== undefined &&
    margin.info.shortfall > 0 &&
    !overrideMargin;

  const submit = async () => {
    if (accountId === null) {
      setErrorMsg("pick an account");
      return;
    }
    setErrorMsg(null);
    setSubmitting(true);
    try {
      if (mode === "regular") {
        const payload: Record<string, unknown> = {
          variety,
          exchange,
          tradingsymbol,
          transaction_type: transactionType,
          order_type: orderType,
          quantity,
          product,
          validity: variety === "amo" ? undefined : validity,
        };
        if (orderType === "LIMIT" || orderType === "SL") {
          payload.price = price;
        }
        if (orderType === "SL" || orderType === "SL-M") {
          payload.trigger_price = triggerPrice;
        }
        if (variety === "co") {
          // CO requires an SL trigger for the protective stop.
          payload.trigger_price = triggerPrice;
        }
        const data = (await getBusClient().callKiteRest(
          accountId,
          "orders.place",
          payload,
        )) as { order_id?: string };
        showToast(`Order placed: ${data?.order_id ?? "ok"}`);
        close();
      } else {
        // GTT
        const condition = {
          exchange,
          tradingsymbol,
          last_price: gttLastPrice,
          trigger_values:
            gttType === "single"
              ? [gttSingleTrigger]
              : [gttStopLoss, gttTarget],
        };
        const orders =
          gttType === "single"
            ? [
                {
                  exchange,
                  tradingsymbol,
                  transaction_type: transactionType,
                  quantity,
                  order_type: "LIMIT",
                  product,
                  price: gttLeg1Price,
                },
              ]
            : [
                // Two legs share transaction_type for OCO (typically SELL +
                // SELL on a long position, or BUY + BUY on a short).
                {
                  exchange,
                  tradingsymbol,
                  transaction_type: transactionType,
                  quantity,
                  order_type: "LIMIT",
                  product,
                  price: gttLeg1Price,
                },
                {
                  exchange,
                  tradingsymbol,
                  transaction_type: transactionType,
                  quantity,
                  order_type: "LIMIT",
                  product,
                  price: gttLeg2Price,
                },
              ];
        const data = (await getBusClient().callKiteRest(accountId, "gtt.place", {
          type: gttType,
          condition,
          orders,
        })) as { trigger_id?: number };
        showToast(`GTT created: ${data?.trigger_id ?? "ok"}`);
        close();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "submit failed");
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmit = !submitting && !blockSubmit && tradingsymbol !== "" && quantity > 0;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60"
      onClick={close}
    >
      <div
        className="flex w-[480px] flex-col gap-3 rounded-sm border border-border bg-card p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">
            {mode === "regular" ? "Place order" : "Place GTT"}
          </h2>
          <button
            type="button"
            onClick={close}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <SegBtn active={mode === "regular"} onClick={() => setMode("regular")}>
            Regular
          </SegBtn>
          <SegBtn active={mode === "gtt"} onClick={() => setMode("gtt")}>
            GTT
          </SegBtn>
          <span className="ml-auto" />
          <AccountPicker
            accountId={accountId}
            onChange={(id) => setAccountId(id)}
          />
        </div>

        {/* Side toggle */}
        <div className="grid grid-cols-2 overflow-hidden rounded-sm border border-border">
          <button
            type="button"
            onClick={() =>
              !prefill.lockTransactionType && setTransactionType("BUY")
            }
            disabled={prefill.lockTransactionType && transactionType !== "BUY"}
            className={`py-1 text-xs font-semibold transition-colors ${
              transactionType === "BUY"
                ? "bg-success text-success-foreground"
                : "bg-muted/30 text-muted-foreground hover:text-foreground"
            } ${prefill.lockTransactionType ? "cursor-default" : ""}`}
          >
            BUY
          </button>
          <button
            type="button"
            onClick={() =>
              !prefill.lockTransactionType && setTransactionType("SELL")
            }
            disabled={prefill.lockTransactionType && transactionType !== "SELL"}
            className={`py-1 text-xs font-semibold transition-colors ${
              transactionType === "SELL"
                ? "bg-destructive text-destructive-foreground"
                : "bg-muted/30 text-muted-foreground hover:text-foreground"
            } ${prefill.lockTransactionType ? "cursor-default" : ""}`}
          >
            SELL
          </button>
        </div>

        {/* Symbol + qty */}
        <div className="grid grid-cols-3 gap-2">
          <Field label="Exchange">
            <select
              value={exchange}
              onChange={(e) => setExchange(e.target.value as Exchange)}
              className="h-7 w-full rounded-sm border border-border bg-input px-1.5 text-xs"
            >
              {EXCHANGES.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Symbol" className="col-span-2">
            <input
              value={tradingsymbol}
              onChange={(e) => setTradingsymbol(e.target.value.toUpperCase())}
              placeholder="INFY"
              className="h-7 w-full rounded-sm border border-border bg-input px-1.5 font-mono text-xs"
            />
          </Field>
          <Field label="Quantity">
            <input
              type="number"
              min={1}
              step={1}
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
              className={NUMBER_INPUT_CLASS}
            />
          </Field>
          <Field label="Product">
            <select
              value={product}
              onChange={(e) => setProduct(e.target.value as Product)}
              disabled={variety === "co"}
              className="h-7 w-full rounded-sm border border-border bg-input px-1.5 text-xs disabled:opacity-60"
            >
              <option value="MIS">MIS</option>
              <option value="CNC">CNC</option>
              <option value="NRML">NRML</option>
            </select>
          </Field>
          <Field label={mode === "regular" ? "Variety" : "GTT type"}>
            {mode === "regular" ? (
              <select
                value={variety}
                onChange={(e) => setVariety(e.target.value as Variety)}
                className="h-7 w-full rounded-sm border border-border bg-input px-1.5 text-xs"
              >
                <option value="regular">regular</option>
                <option value="amo">AMO</option>
                <option value="co">cover</option>
              </select>
            ) : (
              <select
                value={gttType}
                onChange={(e) => setGttType(e.target.value as GttType)}
                className="h-7 w-full rounded-sm border border-border bg-input px-1.5 text-xs"
              >
                <option value="single">single</option>
                <option value="two-leg">OCO</option>
              </select>
            )}
          </Field>
        </div>

        {/* Mode-specific block */}
        {mode === "regular" ? (
          <RegularExtras
            orderType={orderType}
            setOrderType={setOrderType}
            variety={variety}
            price={price}
            setPrice={setPrice}
            triggerPrice={triggerPrice}
            setTriggerPrice={setTriggerPrice}
            validity={validity}
            setValidity={setValidity}
          />
        ) : (
          <GttExtras
            gttType={gttType}
            lastPrice={gttLastPrice}
            setLastPrice={setGttLastPrice}
            singleTrigger={gttSingleTrigger}
            setSingleTrigger={setGttSingleTrigger}
            stopLoss={gttStopLoss}
            setStopLoss={setGttStopLoss}
            target={gttTarget}
            setTarget={setGttTarget}
            leg1Price={gttLeg1Price}
            setLeg1Price={setGttLeg1Price}
            leg2Price={gttLeg2Price}
            setLeg2Price={setGttLeg2Price}
          />
        )}

        {/* Margin block (regular only) */}
        {mode === "regular" ? (
          <MarginBlock
            margin={margin}
            override={overrideMargin}
            onOverrideChange={setOverrideMargin}
          />
        ) : null}

        {errorMsg !== null ? (
          <div className="flex items-center gap-1 text-[11px] text-destructive">
            <AlertCircle className="h-3.5 w-3.5" />
            {errorMsg}
          </div>
        ) : null}

        <div className="mt-1 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={close}
            className="rounded-sm bg-secondary px-3 py-1 text-xs text-secondary-foreground hover:opacity-90"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!canSubmit}
            className={`rounded-sm px-3 py-1 text-xs font-medium transition-opacity disabled:opacity-40 ${
              transactionType === "BUY"
                ? "bg-success text-success-foreground"
                : "bg-destructive text-destructive-foreground"
            }`}
          >
            {submitting
              ? "Submitting…"
              : `${transactionType} ${tradingsymbol || "—"}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function RegularExtras({
  orderType,
  setOrderType,
  variety,
  price,
  setPrice,
  triggerPrice,
  setTriggerPrice,
  validity,
  setValidity,
}: {
  orderType: OrderType;
  setOrderType: (v: OrderType) => void;
  variety: Variety;
  price: number;
  setPrice: (v: number) => void;
  triggerPrice: number;
  setTriggerPrice: (v: number) => void;
  validity: "DAY" | "IOC";
  setValidity: (v: "DAY" | "IOC") => void;
}): React.ReactElement {
  const allowedTypes: OrderType[] =
    variety === "co" ? ["MARKET", "LIMIT"] : ["MARKET", "LIMIT", "SL", "SL-M"];
  const showPrice = orderType === "LIMIT" || orderType === "SL";
  const showTrigger =
    orderType === "SL" || orderType === "SL-M" || variety === "co";

  return (
    <div className="grid grid-cols-3 gap-2">
      <Field label="Order type">
        <select
          value={orderType}
          onChange={(e) => setOrderType(e.target.value as OrderType)}
          className="h-7 w-full rounded-sm border border-border bg-input px-1.5 text-xs"
        >
          {allowedTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Price" muted={!showPrice}>
        <input
          type="number"
          min={0}
          step={0.05}
          value={price}
          disabled={!showPrice}
          onChange={(e) => setPrice(Number(e.target.value))}
          className={`${NUMBER_INPUT_CLASS} disabled:opacity-50`}
        />
      </Field>
      <Field
        label={variety === "co" ? "SL trigger" : "Trigger price"}
        muted={!showTrigger}
      >
        <input
          type="number"
          min={0}
          step={0.05}
          value={triggerPrice}
          disabled={!showTrigger}
          onChange={(e) => setTriggerPrice(Number(e.target.value))}
          className={`${NUMBER_INPUT_CLASS} disabled:opacity-50`}
        />
      </Field>
      {variety !== "amo" ? (
        <Field label="Validity">
          <select
            value={validity}
            onChange={(e) => setValidity(e.target.value as "DAY" | "IOC")}
            className="h-7 w-full rounded-sm border border-border bg-input px-1.5 text-xs"
          >
            <option value="DAY">DAY</option>
            <option value="IOC">IOC</option>
          </select>
        </Field>
      ) : null}
    </div>
  );
}

function GttExtras({
  gttType,
  lastPrice,
  setLastPrice,
  singleTrigger,
  setSingleTrigger,
  stopLoss,
  setStopLoss,
  target,
  setTarget,
  leg1Price,
  setLeg1Price,
  leg2Price,
  setLeg2Price,
}: {
  gttType: GttType;
  lastPrice: number;
  setLastPrice: (v: number) => void;
  singleTrigger: number;
  setSingleTrigger: (v: number) => void;
  stopLoss: number;
  setStopLoss: (v: number) => void;
  target: number;
  setTarget: (v: number) => void;
  leg1Price: number;
  setLeg1Price: (v: number) => void;
  leg2Price: number;
  setLeg2Price: (v: number) => void;
}): React.ReactElement {
  return (
    <div className="grid grid-cols-3 gap-2">
      <Field label="Last price (ref)">
        <input
          type="number"
          min={0}
          step={0.05}
          value={lastPrice}
          onChange={(e) => setLastPrice(Number(e.target.value))}
          className={NUMBER_INPUT_CLASS}
        />
      </Field>
      {gttType === "single" ? (
        <>
          <Field label="Trigger value">
            <input
              type="number"
              min={0}
              step={0.05}
              value={singleTrigger}
              onChange={(e) => setSingleTrigger(Number(e.target.value))}
              className={NUMBER_INPUT_CLASS}
            />
          </Field>
          <Field label="Limit price">
            <input
              type="number"
              min={0}
              step={0.05}
              value={leg1Price}
              onChange={(e) => setLeg1Price(Number(e.target.value))}
              className={NUMBER_INPUT_CLASS}
            />
          </Field>
        </>
      ) : (
        <>
          <Field label="Stop-loss trigger">
            <input
              type="number"
              min={0}
              step={0.05}
              value={stopLoss}
              onChange={(e) => setStopLoss(Number(e.target.value))}
              className={NUMBER_INPUT_CLASS}
            />
          </Field>
          <Field label="Target trigger">
            <input
              type="number"
              min={0}
              step={0.05}
              value={target}
              onChange={(e) => setTarget(Number(e.target.value))}
              className={NUMBER_INPUT_CLASS}
            />
          </Field>
          <Field label="SL limit">
            <input
              type="number"
              min={0}
              step={0.05}
              value={leg1Price}
              onChange={(e) => setLeg1Price(Number(e.target.value))}
              className={NUMBER_INPUT_CLASS}
            />
          </Field>
          <Field label="Target limit">
            <input
              type="number"
              min={0}
              step={0.05}
              value={leg2Price}
              onChange={(e) => setLeg2Price(Number(e.target.value))}
              className={NUMBER_INPUT_CLASS}
            />
          </Field>
        </>
      )}
    </div>
  );
}

function MarginBlock({
  margin,
  override,
  onOverrideChange,
}: {
  margin: { loading: boolean; info: MarginInfo | null; error: string | null };
  override: boolean;
  onOverrideChange: (v: boolean) => void;
}): React.ReactElement {
  return (
    <div className="rounded-sm border border-border bg-input p-2">
      <div className="flex items-baseline justify-between text-[10px] uppercase tracking-wide text-muted-foreground">
        <span>Margin check</span>
        {margin.loading ? <span>Loading…</span> : null}
      </div>
      {margin.error !== null ? (
        <div className="mt-1 text-[11px] text-destructive">{margin.error}</div>
      ) : null}
      {margin.info !== null ? (
        <div className="mt-1 grid grid-cols-3 gap-2 text-xs font-tabular">
          <div>
            <div className="text-[10px] text-muted-foreground">Required</div>
            <div className="text-foreground">
              ₹{formatPrice(margin.info.required ?? 0)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-muted-foreground">Available</div>
            <div className="text-foreground">
              ₹{formatPrice(margin.info.available ?? 0)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-muted-foreground">Shortfall</div>
            <div
              className={
                (margin.info.shortfall ?? 0) > 0
                  ? "text-destructive"
                  : "text-success"
              }
            >
              ₹{formatPrice(margin.info.shortfall ?? 0)}
            </div>
          </div>
          {(margin.info.shortfall ?? 0) > 0 ? (
            <label className="col-span-3 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                className="accent-destructive"
                checked={override}
                onChange={(e) => onOverrideChange(e.target.checked)}
              />
              Override and place anyway
            </label>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Field({
  label,
  className,
  muted,
  children,
}: {
  label: string;
  className?: string;
  muted?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <label className={`flex flex-col gap-1 ${className ?? ""}`}>
      <span
        className={`text-[10px] uppercase tracking-wide ${
          muted === true ? "text-muted-foreground/60" : "text-muted-foreground"
        }`}
      >
        {label}
      </span>
      {children}
    </label>
  );
}

function SegBtn({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-sm border border-border px-2.5 py-0.5 text-xs transition-colors ${
        active ? "bg-primary text-primary-foreground" : "bg-input text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function showToast(message: string): void {
  // The terminal extension doesn't ship a toast lib in v1 — surface via
  // `chrome.notifications.create` so the user always sees the result. The
  // SW handles persistent order-event notifications separately; this is
  // the per-action confirmation.
  try {
    void chrome.notifications.create({
      type: "basic",
      iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
      title: "Kite",
      message,
    });
  } catch {
    // Fallback for any environment without notifications — silent.
  }
}
