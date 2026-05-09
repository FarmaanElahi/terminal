/**
 * Global Kite order modal. Driven by `useKiteOrderDialog`.
 *
 * Flow is a three-step state machine: form → confirm → status.
 *   - "form"    — the user fills in the order
 *   - "confirm" — a summary card the user must accept before we submit
 *   - "status"  — for regular orders we poll until the order reaches a
 *                 terminal state (COMPLETE/REJECTED/CANCELLED) and show
 *                 the result inline; for GTTs we just show the
 *                 trigger_id since they sit in "active" until they fire.
 *
 * Sections in the form: Account · Symbol · Side & Quantity · Order
 * details · Margin · Submit. Each section is a visually-grouped block
 * so the dialog scans quickly.
 *
 * Symbol entry is search-driven by default (TradingView /search) when no
 * specific symbol is prefilled; users can drop into manual entry for
 * F&O / commodities.
 */

import { AlertCircle, ArrowLeft, ArrowRight, X } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { getBusClient } from "../../../lib/bus-client.js";
import type { KiteOrder } from "../../../lib/protocol.js";
import { useKiteOrderDialog } from "../../../stores/kite-order-dialog-store.js";
import { useKiteStore, hydrateKiteStore } from "../../../stores/kite-store.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";

import { AccountPicker } from "./account-picker.js";
import { formatPrice } from "./kite-formatting.js";
import { KiteSymbolSearch } from "./kite-symbol-search.js";
import { useKiteMargins } from "./use-kite-margins.js";

type Mode = "regular" | "gtt";
type Step = "form" | "confirm" | "status";
type Variety = "regular" | "amo" | "co";
type OrderType = "MARKET" | "LIMIT" | "SL" | "SL-M";
type Product = "CNC" | "NRML" | "MIS";
type GttType = "single" | "two-leg";

const EXCHANGES = ["NSE", "BSE", "NFO", "BFO", "CDS", "BCD", "MCX"] as const;
type Exchange = (typeof EXCHANGES)[number];

const NUMBER_INPUT_CLASS =
  "h-7 w-full rounded-sm border border-border bg-input px-1.5 font-tabular text-xs [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:m-0 [&::-webkit-outer-spin-button]:m-0";
const TEXT_INPUT_CLASS =
  "h-7 w-full rounded-sm border border-border bg-input px-1.5 text-xs";

interface MarginInfo {
  total?: number;
  available?: number;
  required?: number;
  shortfall?: number;
  /** Per-leg charges breakdown from `/margins/orders`. All values
   *  are INR. `gst` is the sum of CGST + SGST + IGST when Kite
   *  returns them split. */
  charges?: ChargesBreakdown;
}

export interface ChargesBreakdown {
  brokerage: number;
  /** STT for equities, CTT for commodities — Kite returns the type
   *  as `transaction_tax_type` so we don't need to differentiate. */
  transactionTax: number;
  exchangeTurnoverCharge: number;
  sebiTurnoverCharge: number;
  stampDuty: number;
  gst: number;
  /** Round-up of the above. Kite computes this server-side. */
  total: number;
}

interface SubmittedOrder {
  orderId: string;
  variety: Variety;
}

interface SubmittedGtt {
  triggerId: number | string;
}

export function KiteOrderDialog(): React.ReactElement | null {
  const open = useKiteOrderDialog((s) => s.open);
  const prefill = useKiteOrderDialog((s) => s.prefill);
  const close = useKiteOrderDialog((s) => s.hide);

  const defaultAccount = usePrefsStore((s) => s.settings.kiteDefaultAccountId);
  const lastContext = usePrefsStore((s) => s.settings.kiteLastOrderContext);
  const updateSettings = usePrefsStore((s) => s.updateSettings);
  const accounts = useKiteStore((s) => s.accounts);
  useEffect(() => {
    void hydrateKiteStore();
  }, []);

  // ── Step machine ──
  const [step, setStep] = useState<Step>("form");
  const [submitted, setSubmitted] = useState<SubmittedOrder | null>(null);
  const [submittedGtt, setSubmittedGtt] = useState<SubmittedGtt | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // ── Form state ──
  const [mode, setMode] = useState<Mode>("regular");
  const [accountId, setAccountId] = useState<string | null>(null);
  const [variety, setVariety] = useState<Variety>("regular");
  const [exchange, setExchange] = useState<Exchange>("NSE");
  const [tradingsymbol, setTradingsymbol] = useState("");
  const [symbolManualMode, setSymbolManualMode] = useState(false);
  const [transactionType, setTransactionType] = useState<"BUY" | "SELL">("BUY");
  const [product, setProduct] = useState<Product>("MIS");
  const [orderType, setOrderType] = useState<OrderType>("MARKET");
  const [quantity, setQuantity] = useState<number>(1);
  /**
   * User-supplied amount that overrides the qty-derived amount.
   * `null` ⇒ amount displays as `quantity × refPrice` (computed
   * live). Typing in the Amount field sets a numeric override and
   * pushes a derived qty (`floor(amount / refPrice)`) back through
   * `setQuantity`. Typing in Qty clears the override so the
   * displayed amount tracks qty again.
   */
  const [amountOverride, setAmountOverride] = useState<number | null>(null);
  const [price, setPrice] = useState<number>(0);
  const [triggerPrice, setTriggerPrice] = useState<number>(0);
  const [validity, setValidity] = useState<"DAY" | "IOC">("DAY");

  const [gttType, setGttType] = useState<GttType>("single");
  const [gttLastPrice, setGttLastPrice] = useState<number>(0);
  const [gttSingleTrigger, setGttSingleTrigger] = useState<number>(0);
  const [gttStopLoss, setGttStopLoss] = useState<number>(0);
  const [gttTarget, setGttTarget] = useState<number>(0);
  const [gttLeg1Price, setGttLeg1Price] = useState<number>(0);
  const [gttLeg2Price, setGttLeg2Price] = useState<number>(0);
  const [gttProduct, setGttProduct] = useState<Product>("CNC");
  /**
   * Non-null while the dialog is editing an existing GTT — the submit
   * step issues `gtt.modify` against this id instead of `gtt.place`.
   */
  const [editingGttId, setEditingGttId] = useState<number | null>(null);

  // Live LTP via the existing tv-realtime quote stream — used to
  // auto-populate the GTT `last_price` reference (Kite refuses to
  // create a trigger if last_price isn't a sane current value) and
  // shown next to the regular-order LIMIT field for context.
  const liveLtp = useLiveLtp(exchange, tradingsymbol);

  // ── Amount ↔ Quantity bidirectional sync ──
  // Reference price: LIMIT / SL orders use the user-entered price;
  // everything else (MARKET / SL-M, or LIMIT before the user has
  // typed a price) falls back to the live LTP.
  const refPrice =
    (orderType === "LIMIT" || orderType === "SL") && price > 0
      ? price
      : liveLtp ?? 0;
  /**
   * The amount to render in the Amount input. When the user has
   * typed an override, show that verbatim; otherwise show the
   * live qty × refPrice. Rounded to 2dp for display.
   */
  const displayedAmount =
    amountOverride !== null
      ? amountOverride
      : refPrice > 0
        ? Math.round(quantity * refPrice * 100) / 100
        : 0;
  const setQuantityFromUI = (q: number): void => {
    setQuantity(q);
    setAmountOverride(null);
  };
  const setAmountFromUI = (a: number): void => {
    setAmountOverride(a);
    if (refPrice > 0 && a > 0) {
      const q = Math.max(1, Math.floor(a / refPrice));
      setQuantity(q);
    }
  };

  // ── Margin hooks ──
  const { data: accountMargins, loading: marginsLoading } = useKiteMargins(
    accountId,
    open ? 1 : 0,
  );
  const [marginCheck, setMarginCheck] = useState<{
    loading: boolean;
    info: MarginInfo | null;
    error: string | null;
  }>({ loading: false, info: null, error: null });
  const [overrideMargin, setOverrideMargin] = useState(false);

  // ── Reset only on the close→open transition ──
  const prefillRef = useRef(prefill);
  prefillRef.current = prefill;
  const defaultAccountRef = useRef(defaultAccount);
  defaultAccountRef.current = defaultAccount;
  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;
  const lastContextRef = useRef(lastContext);
  lastContextRef.current = lastContext;

  useEffect(() => {
    if (!open) return;
    const p = prefillRef.current;
    const da = defaultAccountRef.current;
    const a = accountsRef.current;
    const lc = lastContextRef.current ?? {};

    setStep("form");
    setSubmitted(null);
    setSubmittedGtt(null);
    setErrorMsg(null);
    setSubmitting(false);
    setOverrideMargin(false);
    setMarginCheck({ loading: false, info: null, error: null });

    const initialMode = p.mode ?? "regular";
    setMode(initialMode);
    setAccountId(p.accountId ?? da ?? a[0]?.id ?? null);

    // Symbol: search-driven by default; manual mode when explicitly
    // prefilled (positions/holdings → the user already knows the symbol).
    const hasPrefillSymbol = typeof p.symbol === "string" && p.symbol !== "";
    setSymbolManualMode(hasPrefillSymbol);
    if (hasPrefillSymbol) {
      const idx = (p.symbol as string).indexOf(":");
      if (idx > 0) {
        const ex = (p.symbol as string).slice(0, idx) as Exchange;
        if ((EXCHANGES as readonly string[]).includes(ex)) setExchange(ex);
        setTradingsymbol((p.symbol as string).slice(idx + 1));
      } else {
        setTradingsymbol(p.symbol as string);
      }
    } else {
      const lastExchange =
        typeof lc.exchange === "string" &&
        (EXCHANGES as readonly string[]).includes(lc.exchange)
          ? (lc.exchange as Exchange)
          : "NSE";
      setExchange(lastExchange);
      setTradingsymbol("");
    }

    // Order details: prefer prefill, fall back to last-used context.
    setVariety(p.variety ?? lc.variety ?? "regular");
    setTransactionType(p.transactionType ?? "BUY");
    setProduct(
      p.variety === "co" ? "MIS" : (lc.product ?? "MIS"),
    );
    setOrderType(
      p.lastPrice !== undefined
        ? "LIMIT"
        : (lc.orderType ?? "MARKET"),
    );
    setQuantity(p.quantity ?? 1);
    setAmountOverride(null);
    setValidity(lc.validity ?? "DAY");

    const lp = p.lastPrice ?? 0;
    setPrice(lp);
    setTriggerPrice(0);

    // Editing an existing GTT — pull every field from the snapshot we
    // were handed. Force mode to "gtt" and keep the trigger id so
    // submit can route to gtt.modify.
    if (p.gttEdit !== undefined) {
      const e = p.gttEdit;
      setMode("gtt");
      setEditingGttId(e.triggerId);
      setGttType(e.type);
      setGttLastPrice(e.lastPrice);
      const t0 = e.triggerValues[0] ?? 0;
      const t1 = e.triggerValues[1] ?? 0;
      if (e.type === "single") {
        setGttSingleTrigger(t0);
      } else {
        setGttStopLoss(t0);
        setGttTarget(t1);
      }
      const leg0 = e.legs[0];
      if (leg0 !== undefined) {
        setTransactionType(leg0.transactionType);
        setQuantity(leg0.quantity);
        setGttProduct(leg0.product);
        setGttLeg1Price(leg0.price);
      }
      const leg1 = e.legs[1];
      if (leg1 !== undefined) setGttLeg2Price(leg1.price);
    } else {
      setEditingGttId(null);
      setGttLastPrice(lp);
      setGttSingleTrigger(lp > 0 ? roundTwo(lp * 1.05) : 0);
      setGttStopLoss(lp > 0 ? roundTwo(lp * 0.95) : 0);
      setGttTarget(lp > 0 ? roundTwo(lp * 1.05) : 0);
      setGttLeg1Price(lp);
      setGttLeg2Price(lp);
      setGttType(lc.gttType ?? "single");
      setGttProduct(lc.gttProduct ?? "CNC");
    }
  }, [open]);

  // Keep `product` in sync with `variety` (cover orders force MIS).
  useEffect(() => {
    if (variety === "co") {
      setProduct("MIS");
      if (orderType === "SL" || orderType === "SL-M") setOrderType("LIMIT");
    }
  }, [variety, orderType]);

  // Auto-populate GTT defaults from the live LTP when we have one and
  // the user hasn't typed in a reference yet. Kite rejects GTTs whose
  // `last_price` is 0 or out of band, so this prevents a common
  // failure mode when the dialog is opened from a context that didn't
  // know the current price (screener context menu, etc.).
  useEffect(() => {
    if (mode !== "gtt" || step !== "form") return;
    if (liveLtp === null || liveLtp <= 0) return;
    if (gttLastPrice !== 0) return;
    setGttLastPrice(liveLtp);
    setGttSingleTrigger(roundTwo(liveLtp * 1.05));
    setGttStopLoss(roundTwo(liveLtp * 0.95));
    setGttTarget(roundTwo(liveLtp * 1.05));
    setGttLeg1Price(liveLtp);
    setGttLeg2Price(liveLtp);
  }, [mode, step, liveLtp, gttLastPrice]);

  // ── Pre-trade margin check (regular only, debounced) ──
  const debounceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!open || step !== "form") return;
    if (mode !== "regular") {
      setMarginCheck({ loading: false, info: null, error: null });
      return;
    }
    if (
      accountId === null ||
      tradingsymbol === "" ||
      quantity <= 0 ||
      (orderType === "LIMIT" && price <= 0) ||
      ((orderType === "SL" || orderType === "SL-M") && triggerPrice <= 0)
    ) {
      setMarginCheck({ loading: false, info: null, error: null });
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
      setMarginCheck({ loading: true, info: null, error: null });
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
          margins?: { total?: number };
          required?: number;
          charges?: {
            brokerage?: number;
            transaction_tax?: number;
            exchange_turnover_charge?: number;
            sebi_turnover_charge?: number;
            stamp_duty?: number;
            gst?: {
              igst?: number;
              cgst?: number;
              sgst?: number;
              total?: number;
            };
            total?: number;
          };
        }>;
        const first = Array.isArray(res) ? res[0] : null;
        if (first === null || first === undefined) {
          setMarginCheck({ loading: false, info: null, error: "no margin response" });
          return;
        }
        // Kite's `/margins/orders` returns the REQUIRED margin per
        // leg (in `total`). It does NOT return available balance —
        // earlier code read `first.available?.live_balance` and got
        // 0, leading to a phantom "Shortfall ₹X" even when the
        // account had cash. Available balance comes from
        // `/user/margins`, fetched via `useKiteMargins(accountId)`
        // and stored on `accountMargins` above.
        const required =
          first.total ?? first.required ?? first.margins?.total ?? 0;
        const available = accountMargins?.available ?? 0;
        const shortfall = Math.max(0, required - available);
        const c = first.charges;
        const charges: ChargesBreakdown | undefined =
          c !== undefined && c !== null
            ? {
                brokerage: c.brokerage ?? 0,
                transactionTax: c.transaction_tax ?? 0,
                exchangeTurnoverCharge: c.exchange_turnover_charge ?? 0,
                sebiTurnoverCharge: c.sebi_turnover_charge ?? 0,
                stampDuty: c.stamp_duty ?? 0,
                gst:
                  c.gst?.total ??
                  (c.gst?.cgst ?? 0) + (c.gst?.sgst ?? 0) + (c.gst?.igst ?? 0),
                total: c.total ?? 0,
              }
            : undefined;
        setMarginCheck({
          loading: false,
          info: { required, available, shortfall, charges },
          error: null,
        });
      } catch (err) {
        setMarginCheck({
          loading: false,
          info: null,
          error: err instanceof Error ? err.message : "margin check failed",
        });
      }
    }
  }, [
    open,
    step,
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
    // Re-run the margin check when the user's available balance
    // updates so the Shortfall recomputes against the latest cash.
    accountMargins?.available,
  ]);

  if (!open) return null;

  const blockSubmit =
    mode === "regular" &&
    marginCheck.info?.shortfall !== undefined &&
    marginCheck.info.shortfall > 0 &&
    !overrideMargin;

  const formValid = tradingsymbol !== "" && quantity > 0 && accountId !== null;

  const handleProceed = () => {
    if (!formValid) {
      setErrorMsg(
        accountId === null ? "Pick an account" : "Symbol and quantity required",
      );
      return;
    }
    if (mode === "gtt") {
      if (gttLastPrice <= 0) {
        setErrorMsg(
          "Set the last-price reference (Kite uses it to validate the trigger).",
        );
        return;
      }
      if (gttType === "single" && gttSingleTrigger <= 0) {
        setErrorMsg("Trigger value required.");
        return;
      }
      if (gttType === "two-leg" && (gttStopLoss <= 0 || gttTarget <= 0)) {
        setErrorMsg("Stop-loss and target trigger values required.");
        return;
      }
      if (gttLeg1Price <= 0 || (gttType === "two-leg" && gttLeg2Price <= 0)) {
        setErrorMsg("Limit price for each leg required.");
        return;
      }
    }
    setErrorMsg(null);
    setStep("confirm");
  };

  const submitOrder = async () => {
    if (accountId === null) return;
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
          payload.trigger_price = triggerPrice;
        }
        const data = (await getBusClient().callKiteRest(
          accountId,
          "orders.place",
          payload,
        )) as { order_id?: string };
        if (data?.order_id === undefined) throw new Error("no order_id returned");
        setSubmitted({ orderId: data.order_id, variety });
        // Persist the user's preferred context for the next dialog open.
        updateSettings({
          kiteLastOrderContext: {
            ...(lastContext ?? {}),
            variety,
            product,
            orderType,
            validity,
            exchange,
          },
        });
        setStep("status");
      } else {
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
                  product: gttProduct,
                  price: gttLeg1Price,
                },
              ]
            : [
                {
                  exchange,
                  tradingsymbol,
                  transaction_type: transactionType,
                  quantity,
                  order_type: "LIMIT",
                  product: gttProduct,
                  price: gttLeg1Price,
                },
                {
                  exchange,
                  tradingsymbol,
                  transaction_type: transactionType,
                  quantity,
                  order_type: "LIMIT",
                  product: gttProduct,
                  price: gttLeg2Price,
                },
              ];
        if (editingGttId !== null) {
          // Modify the existing trigger — Kite returns the same id back.
          await getBusClient().callKiteRest(accountId, "gtt.modify", {
            trigger_id: editingGttId,
            type: gttType,
            condition,
            orders,
          });
          setSubmittedGtt({ triggerId: editingGttId });
        } else {
          const data = (await getBusClient().callKiteRest(
            accountId,
            "gtt.place",
            { type: gttType, condition, orders },
          )) as { trigger_id?: number };
          if (data?.trigger_id === undefined)
            throw new Error("no trigger_id returned");
          setSubmittedGtt({ triggerId: data.trigger_id });
        }
        updateSettings({
          kiteLastOrderContext: {
            ...(lastContext ?? {}),
            gttType,
            gttProduct,
            exchange,
          },
        });
        setStep("status");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "submit failed");
      setStep("form");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60"
      onClick={close}
    >
      <div
        className="flex w-[600px] max-h-[92vh] flex-col gap-2 overflow-y-auto rounded-sm border border-border bg-card p-3 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── Header ───────────────────────────────────────── */}
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">
            {step === "form"
              ? mode === "regular"
                ? "Place order"
                : editingGttId !== null
                  ? "Edit GTT"
                  : "Place GTT"
              : step === "confirm"
                ? "Confirm"
                : mode === "regular"
                  ? "Order status"
                  : editingGttId !== null
                    ? "GTT updated"
                    : "GTT created"}
          </h2>
          <button
            type="button"
            onClick={close}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {step === "form" ? (
          <FormView
            mode={mode}
            setMode={setMode}
            accountId={accountId}
            setAccountId={setAccountId}
            accountMargins={accountMargins}
            marginsLoading={marginsLoading}
            exchange={exchange}
            tradingsymbol={tradingsymbol}
            onSymbol={(next) => {
              setExchange(next.exchange);
              setTradingsymbol(next.tradingsymbol);
            }}
            symbolManualMode={symbolManualMode}
            setSymbolManualMode={setSymbolManualMode}
            transactionType={transactionType}
            setTransactionType={setTransactionType}
            lockTransactionType={prefill.lockTransactionType === true}
            quantity={quantity}
            setQuantity={setQuantityFromUI}
            amount={displayedAmount}
            setAmount={setAmountFromUI}
            refPrice={refPrice}
            variety={variety}
            setVariety={setVariety}
            product={product}
            setProduct={setProduct}
            orderType={orderType}
            setOrderType={setOrderType}
            price={price}
            setPrice={setPrice}
            triggerPrice={triggerPrice}
            setTriggerPrice={setTriggerPrice}
            validity={validity}
            setValidity={setValidity}
            gttType={gttType}
            setGttType={setGttType}
            gttProduct={gttProduct}
            setGttProduct={setGttProduct}
            gttLastPrice={gttLastPrice}
            setGttLastPrice={setGttLastPrice}
            gttSingleTrigger={gttSingleTrigger}
            setGttSingleTrigger={setGttSingleTrigger}
            gttStopLoss={gttStopLoss}
            setGttStopLoss={setGttStopLoss}
            gttTarget={gttTarget}
            setGttTarget={setGttTarget}
            gttLeg1Price={gttLeg1Price}
            setGttLeg1Price={setGttLeg1Price}
            gttLeg2Price={gttLeg2Price}
            setGttLeg2Price={setGttLeg2Price}
            margin={marginCheck}
            override={overrideMargin}
            onOverrideChange={setOverrideMargin}
            errorMsg={errorMsg}
            onCancel={close}
            onProceed={handleProceed}
            blockSubmit={blockSubmit}
            formValid={formValid}
          />
        ) : null}

        {step === "confirm" ? (
          <ConfirmView
            mode={mode}
            accountLabel={
              accounts.find((a) => a.id === accountId)?.label ?? "—"
            }
            accountAvailable={accountMargins?.available}
            exchange={exchange}
            tradingsymbol={tradingsymbol}
            transactionType={transactionType}
            quantity={quantity}
            variety={variety}
            product={product}
            orderType={orderType}
            price={price}
            triggerPrice={triggerPrice}
            validity={validity}
            gttType={gttType}
            gttSingleTrigger={gttSingleTrigger}
            gttStopLoss={gttStopLoss}
            gttTarget={gttTarget}
            gttLeg1Price={gttLeg1Price}
            gttLeg2Price={gttLeg2Price}
            gttProduct={gttProduct}
            margin={marginCheck.info}
            errorMsg={errorMsg}
            submitting={submitting}
            onBack={() => setStep("form")}
            onConfirm={submitOrder}
          />
        ) : null}

        {step === "status" ? (
          mode === "regular" && submitted !== null ? (
            <OrderStatusView
              accountId={accountId as string}
              orderId={submitted.orderId}
              onClose={close}
              onPlaceAnother={() => setStep("form")}
            />
          ) : submittedGtt !== null ? (
            <GttCreatedView
              triggerId={submittedGtt.triggerId}
              wasEdit={editingGttId !== null}
              onClose={close}
              onPlaceAnother={() => setStep("form")}
            />
          ) : null
        ) : null}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────
// FormView
// ─────────────────────────────────────────────────────────────────────

interface FormViewProps {
  mode: Mode;
  setMode: (m: Mode) => void;
  accountId: string | null;
  setAccountId: (id: string) => void;
  accountMargins: ReturnType<typeof useKiteMargins>["data"];
  marginsLoading: boolean;
  exchange: Exchange;
  tradingsymbol: string;
  onSymbol: (next: { exchange: Exchange; tradingsymbol: string }) => void;
  symbolManualMode: boolean;
  setSymbolManualMode: (v: boolean) => void;
  transactionType: "BUY" | "SELL";
  setTransactionType: (t: "BUY" | "SELL") => void;
  lockTransactionType: boolean;
  quantity: number;
  setQuantity: (n: number) => void;
  amount: number;
  setAmount: (n: number) => void;
  refPrice: number;
  variety: Variety;
  setVariety: (v: Variety) => void;
  product: Product;
  setProduct: (p: Product) => void;
  orderType: OrderType;
  setOrderType: (t: OrderType) => void;
  price: number;
  setPrice: (n: number) => void;
  triggerPrice: number;
  setTriggerPrice: (n: number) => void;
  validity: "DAY" | "IOC";
  setValidity: (v: "DAY" | "IOC") => void;
  gttType: GttType;
  setGttType: (t: GttType) => void;
  gttProduct: Product;
  setGttProduct: (p: Product) => void;
  gttLastPrice: number;
  setGttLastPrice: (n: number) => void;
  gttSingleTrigger: number;
  setGttSingleTrigger: (n: number) => void;
  gttStopLoss: number;
  setGttStopLoss: (n: number) => void;
  gttTarget: number;
  setGttTarget: (n: number) => void;
  gttLeg1Price: number;
  setGttLeg1Price: (n: number) => void;
  gttLeg2Price: number;
  setGttLeg2Price: (n: number) => void;
  margin: { loading: boolean; info: MarginInfo | null; error: string | null };
  override: boolean;
  onOverrideChange: (v: boolean) => void;
  errorMsg: string | null;
  onCancel: () => void;
  onProceed: () => void;
  blockSubmit: boolean;
  formValid: boolean;
}

function FormView(props: FormViewProps): React.ReactElement {
  const {
    mode,
    setMode,
    accountId,
    setAccountId,
    accountMargins,
    marginsLoading,
    exchange,
    tradingsymbol,
    onSymbol,
    symbolManualMode,
    setSymbolManualMode,
    transactionType,
    setTransactionType,
    lockTransactionType,
    quantity,
    setQuantity,
    amount,
    setAmount,
    refPrice,
    variety,
    setVariety,
    product,
    setProduct,
    orderType,
    setOrderType,
    price,
    setPrice,
    triggerPrice,
    setTriggerPrice,
    validity,
    setValidity,
    gttType,
    setGttType,
    gttProduct,
    setGttProduct,
    gttLastPrice,
    setGttLastPrice,
    gttSingleTrigger,
    setGttSingleTrigger,
    gttStopLoss,
    setGttStopLoss,
    gttTarget,
    setGttTarget,
    gttLeg1Price,
    setGttLeg1Price,
    gttLeg2Price,
    setGttLeg2Price,
    margin,
    override,
    onOverrideChange,
    errorMsg,
    onCancel,
    onProceed,
    blockSubmit,
    formValid,
  } = props;

  return (
    <>
      {/* ── Mode toggle + account row ── */}
      <div className="flex items-center gap-2">
        <SegBtn active={mode === "regular"} onClick={() => setMode("regular")}>
          Regular
        </SegBtn>
        <SegBtn active={mode === "gtt"} onClick={() => setMode("gtt")}>
          GTT
        </SegBtn>
        <div className="ml-auto flex items-center gap-2 text-[10px] text-muted-foreground">
          <AccountPicker
            accountId={accountId}
            onChange={(id) => setAccountId(id)}
          />
          <span className="font-tabular">
            {marginsLoading
              ? "Margins…"
              : accountMargins !== null
                ? `Avail ₹${formatPrice(accountMargins.available)}`
                : "Avail —"}
          </span>
        </div>
      </div>

      {/* ── Symbol picker ── */}
      <KiteSymbolSearch
        exchange={exchange}
        tradingsymbol={tradingsymbol}
        onChange={onSymbol}
        manual={symbolManualMode}
        onModeChange={({ manual }) => setSymbolManualMode(manual)}
        inputClass={TEXT_INPUT_CLASS}
      />

      {/* ── Side toggle + Qty + Amount ── */}
      <div className="grid grid-cols-2 overflow-hidden rounded-sm border border-border">
        <button
          type="button"
          onClick={() => !lockTransactionType && setTransactionType("BUY")}
          disabled={lockTransactionType && transactionType !== "BUY"}
          className={`py-1 text-xs font-semibold transition-colors ${
            transactionType === "BUY"
              ? "bg-success text-success-foreground"
              : "bg-muted/30 text-muted-foreground hover:text-foreground"
          } ${lockTransactionType ? "cursor-default" : ""}`}
        >
          BUY
        </button>
        <button
          type="button"
          onClick={() => !lockTransactionType && setTransactionType("SELL")}
          disabled={lockTransactionType && transactionType !== "SELL"}
          className={`py-1 text-xs font-semibold transition-colors ${
            transactionType === "SELL"
              ? "bg-destructive text-destructive-foreground"
              : "bg-muted/30 text-muted-foreground hover:text-foreground"
          } ${lockTransactionType ? "cursor-default" : ""}`}
        >
          SELL
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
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
        <Field
          label={
            refPrice > 0
              ? `Amount (₹) @ ${refPrice.toFixed(2)}`
              : "Amount (₹)"
          }
        >
          <input
            type="number"
            min={0}
            step={1}
            value={amount === 0 && refPrice <= 0 ? "" : amount}
            disabled={refPrice <= 0}
            placeholder={refPrice <= 0 ? "needs price/LTP" : "auto"}
            onChange={(e) => setAmount(Number(e.target.value))}
            className={`${NUMBER_INPUT_CLASS} disabled:opacity-50`}
          />
        </Field>
      </div>

      {/* ── Order details ── */}
      <div className="rounded-sm border border-border bg-input/40 p-2">
        <div className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">
          {mode === "regular" ? "Order details" : "GTT details"}
        </div>
        {mode === "regular" ? (
          <RegularDetails
            variety={variety}
            setVariety={setVariety}
            product={product}
            setProduct={setProduct}
            orderType={orderType}
            setOrderType={setOrderType}
            price={price}
            setPrice={setPrice}
            triggerPrice={triggerPrice}
            setTriggerPrice={setTriggerPrice}
            validity={validity}
            setValidity={setValidity}
          />
        ) : (
          <GttDetails
            gttType={gttType}
            setGttType={setGttType}
            gttProduct={gttProduct}
            setGttProduct={setGttProduct}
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
      </div>

      {/* ── Pre-trade check (regular only) ── */}
      {mode === "regular" ? (
        <MarginBlock
          margin={margin}
          override={override}
          onOverrideChange={onOverrideChange}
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
          onClick={onCancel}
          className="rounded-sm bg-secondary px-3 py-1 text-xs text-secondary-foreground hover:opacity-90"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onProceed}
          disabled={!formValid || blockSubmit}
          className={`flex items-center gap-1 rounded-sm px-3 py-1 text-xs font-medium transition-opacity disabled:opacity-40 ${
            transactionType === "BUY"
              ? "bg-success text-success-foreground"
              : "bg-destructive text-destructive-foreground"
          }`}
        >
          Review
          <ArrowRight className="h-3 w-3" />
        </button>
      </div>
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────
// ConfirmView
// ─────────────────────────────────────────────────────────────────────

function ConfirmView({
  mode,
  accountLabel,
  accountAvailable,
  exchange,
  tradingsymbol,
  transactionType,
  quantity,
  variety,
  product,
  orderType,
  price,
  triggerPrice,
  validity,
  gttType,
  gttSingleTrigger,
  gttStopLoss,
  gttTarget,
  gttLeg1Price,
  gttLeg2Price,
  gttProduct,
  margin,
  errorMsg,
  submitting,
  onBack,
  onConfirm,
}: {
  mode: Mode;
  accountLabel: string;
  accountAvailable: number | undefined;
  exchange: Exchange;
  tradingsymbol: string;
  transactionType: "BUY" | "SELL";
  quantity: number;
  variety: Variety;
  product: Product;
  orderType: OrderType;
  price: number;
  triggerPrice: number;
  validity: "DAY" | "IOC";
  gttType: GttType;
  gttSingleTrigger: number;
  gttStopLoss: number;
  gttTarget: number;
  gttLeg1Price: number;
  gttLeg2Price: number;
  gttProduct: Product;
  margin: MarginInfo | null;
  errorMsg: string | null;
  submitting: boolean;
  onBack: () => void;
  onConfirm: () => void;
}): React.ReactElement {
  return (
    <>
      <div className="rounded-sm border border-border bg-input p-3 text-xs">
        <div className="flex items-baseline justify-between text-[10px] uppercase tracking-wide text-muted-foreground">
          <span>Review the order</span>
          <span>You are about to:</span>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <span
            className={`rounded-sm px-2 py-0.5 text-[11px] font-semibold ${
              transactionType === "BUY"
                ? "bg-success text-success-foreground"
                : "bg-destructive text-destructive-foreground"
            }`}
          >
            {transactionType}
          </span>
          <span className="text-sm font-semibold text-foreground">
            {quantity}
          </span>
          <span className="text-sm font-mono text-foreground">
            {exchange}:{tradingsymbol}
          </span>
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 font-tabular text-[11px]">
          <SummaryRow label="Account" value={accountLabel} />
          <SummaryRow
            label="Account available"
            value={
              accountAvailable !== undefined
                ? `₹${formatPrice(accountAvailable)}`
                : "—"
            }
          />
          {mode === "regular" ? (
            <>
              <SummaryRow label="Variety" value={variety} />
              <SummaryRow label="Product" value={product} />
              <SummaryRow label="Order type" value={orderType} />
              <SummaryRow label="Validity" value={variety === "amo" ? "—" : validity} />
              {orderType === "LIMIT" || orderType === "SL" ? (
                <SummaryRow label="Price" value={`₹${formatPrice(price)}`} />
              ) : null}
              {orderType === "SL" || orderType === "SL-M" || variety === "co" ? (
                <SummaryRow
                  label={variety === "co" ? "SL trigger" : "Trigger"}
                  value={`₹${formatPrice(triggerPrice)}`}
                />
              ) : null}
              {margin !== null ? (
                <>
                  <SummaryRow
                    label="Required margin"
                    value={`₹${formatPrice(margin.required ?? 0)}`}
                  />
                  <SummaryRow
                    label="Shortfall"
                    value={`₹${formatPrice(margin.shortfall ?? 0)}`}
                    valueClass={
                      (margin.shortfall ?? 0) > 0
                        ? "text-destructive"
                        : "text-success"
                    }
                  />
                  {margin.charges !== undefined ? (
                    <SummaryRow
                      label="Total charges"
                      value={`₹${formatPrice(margin.charges.total)}`}
                    />
                  ) : null}
                </>
              ) : null}
            </>
          ) : (
            <>
              <SummaryRow label="GTT type" value={gttType} />
              <SummaryRow label="Product" value={gttProduct} />
              {gttType === "single" ? (
                <>
                  <SummaryRow
                    label="Trigger"
                    value={`₹${formatPrice(gttSingleTrigger)}`}
                  />
                  <SummaryRow
                    label="Limit price"
                    value={`₹${formatPrice(gttLeg1Price)}`}
                  />
                </>
              ) : (
                <>
                  <SummaryRow
                    label="Stop-loss trigger"
                    value={`₹${formatPrice(gttStopLoss)} → ₹${formatPrice(gttLeg1Price)}`}
                  />
                  <SummaryRow
                    label="Target trigger"
                    value={`₹${formatPrice(gttTarget)} → ₹${formatPrice(gttLeg2Price)}`}
                  />
                </>
              )}
            </>
          )}
        </dl>
      </div>

      {errorMsg !== null ? (
        <div className="flex items-center gap-1 text-[11px] text-destructive">
          <AlertCircle className="h-3.5 w-3.5" />
          {errorMsg}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onBack}
          disabled={submitting}
          className="flex items-center gap-1 rounded-sm bg-secondary px-3 py-1 text-xs text-secondary-foreground hover:opacity-90 disabled:opacity-40"
        >
          <ArrowLeft className="h-3 w-3" />
          Back
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={submitting}
          className={`rounded-sm px-3 py-1 text-xs font-medium transition-opacity disabled:opacity-40 ${
            transactionType === "BUY"
              ? "bg-success text-success-foreground"
              : "bg-destructive text-destructive-foreground"
          }`}
        >
          {submitting ? "Submitting…" : `Confirm ${transactionType}`}
        </button>
      </div>
    </>
  );
}

function SummaryRow({
  label,
  value,
  valueClass,
}: {
  label: string;
  value: string;
  valueClass?: string;
}): React.ReactElement {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={`text-right text-foreground ${valueClass ?? ""}`}>
        {value}
      </dd>
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────
// OrderStatusView — polls until terminal status
// ─────────────────────────────────────────────────────────────────────

const TERMINAL_STATUSES = new Set(["COMPLETE", "REJECTED", "CANCELLED"]);

function OrderStatusView({
  accountId,
  orderId,
  onClose,
  onPlaceAnother,
}: {
  accountId: string;
  orderId: string;
  onClose: () => void;
  onPlaceAnother: () => void;
}): React.ReactElement {
  const [order, setOrder] = useState<KiteOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [polling, setPolling] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      attempts++;
      try {
        const list = (await getBusClient().callKiteRest(
          accountId,
          "orders.list",
          {},
        )) as KiteOrder[];
        if (cancelled) return;
        const match = Array.isArray(list)
          ? list.find((o) => o.order_id === orderId)
          : null;
        if (match !== null && match !== undefined) {
          setOrder(match);
          if (TERMINAL_STATUSES.has(match.status as string)) {
            setPolling(false);
            return;
          }
        }
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "status fetch failed");
      }
      // Cap polling at ~30s; stop with whatever last status we saw.
      if (attempts >= 20) {
        setPolling(false);
        return;
      }
      timer = setTimeout(poll, 1500);
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
    };
  }, [accountId, orderId]);

  const status = order?.status ?? "PENDING";
  const isTerminal = TERMINAL_STATUSES.has(status as string);

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-sm border border-border bg-input p-3">
        <div className="flex items-center gap-2">
          <span
            className={`inline-block rounded-sm px-2 py-0.5 text-[11px] font-medium ${pillClass(
              status as string,
            )}`}
          >
            {status}
          </span>
          {polling && !isTerminal ? (
            <span className="text-[10px] text-muted-foreground">
              Watching for updates…
            </span>
          ) : null}
        </div>

        <div className="mt-2 flex flex-col gap-0.5 text-xs">
          <div className="font-mono text-[11px] text-muted-foreground">
            ID {orderId}
          </div>
          {order !== null ? (
            <div className="flex items-center gap-2">
              <span
                className={`text-[11px] font-medium ${
                  order.transaction_type === "BUY"
                    ? "text-success"
                    : "text-destructive"
                }`}
              >
                {order.transaction_type}
              </span>
              <span>{order.quantity}</span>
              <span className="font-mono">
                {order.exchange}:{order.tradingsymbol}
              </span>
              <span className="ml-auto font-tabular text-[11px]">
                {order.average_price > 0
                  ? `@ ₹${formatPrice(order.average_price)}`
                  : `@ ₹${formatPrice(order.price)}`}
              </span>
            </div>
          ) : null}
          {order !== null && order.filled_quantity !== order.quantity ? (
            <div className="font-tabular text-[10px] text-muted-foreground">
              Filled {order.filled_quantity} / {order.quantity}
            </div>
          ) : null}
          {status === "REJECTED" && order?.status_message !== undefined ? (
            <div className="mt-1 text-[11px] text-destructive">
              {order.status_message}
            </div>
          ) : null}
        </div>
      </div>

      {error !== null ? (
        <div className="text-[11px] text-destructive">{error}</div>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onPlaceAnother}
          className="rounded-sm bg-secondary px-3 py-1 text-xs text-secondary-foreground hover:opacity-90"
        >
          Place another
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-sm bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:opacity-90"
        >
          Close
        </button>
      </div>
    </div>
  );
}

function GttCreatedView({
  triggerId,
  wasEdit,
  onClose,
  onPlaceAnother,
}: {
  triggerId: number | string;
  wasEdit: boolean;
  onClose: () => void;
  onPlaceAnother: () => void;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-sm border border-border bg-input p-3 text-xs">
        <div className="flex items-center gap-2">
          <span className="rounded-sm bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
            {wasEdit ? "UPDATED" : "CREATED"}
          </span>
          <span className="text-[10px] text-muted-foreground">
            {wasEdit
              ? "Trigger updated; Kite will use the new condition / orders."
              : "Trigger is now active and will fire when the condition is met."}
          </span>
        </div>
        <div className="mt-2 font-mono text-[11px] text-muted-foreground">
          Trigger ID {triggerId}
        </div>
      </div>
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onPlaceAnother}
          className="rounded-sm bg-secondary px-3 py-1 text-xs text-secondary-foreground hover:opacity-90"
        >
          Place another
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-sm bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:opacity-90"
        >
          Close
        </button>
      </div>
    </div>
  );
}

function pillClass(status: string): string {
  switch (status) {
    case "COMPLETE":
      return "bg-success/15 text-success";
    case "REJECTED":
      return "bg-destructive/15 text-destructive";
    case "CANCELLED":
      return "bg-muted text-muted-foreground";
    case "OPEN":
    case "TRIGGER PENDING":
      return "bg-primary/15 text-primary";
    default:
      return "bg-warning/15 text-warning";
  }
}

// ─────────────────────────────────────────────────────────────────────
// Sub-sections + helpers
// ─────────────────────────────────────────────────────────────────────

function RegularDetails({
  variety,
  setVariety,
  product,
  setProduct,
  orderType,
  setOrderType,
  price,
  setPrice,
  triggerPrice,
  setTriggerPrice,
  validity,
  setValidity,
}: {
  variety: Variety;
  setVariety: (v: Variety) => void;
  product: Product;
  setProduct: (p: Product) => void;
  orderType: OrderType;
  setOrderType: (t: OrderType) => void;
  price: number;
  setPrice: (n: number) => void;
  triggerPrice: number;
  setTriggerPrice: (n: number) => void;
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
      <Field label="Variety">
        <select
          value={variety}
          onChange={(e) => setVariety(e.target.value as Variety)}
          className={TEXT_INPUT_CLASS}
        >
          <option value="regular">regular</option>
          <option value="amo">AMO</option>
          <option value="co">cover</option>
        </select>
      </Field>
      <Field label="Product">
        <select
          value={product}
          onChange={(e) => setProduct(e.target.value as Product)}
          disabled={variety === "co"}
          className={`${TEXT_INPUT_CLASS} disabled:opacity-60`}
        >
          <option value="MIS">MIS</option>
          <option value="CNC">CNC</option>
          <option value="NRML">NRML</option>
        </select>
      </Field>
      <Field label="Order type">
        <select
          value={orderType}
          onChange={(e) => setOrderType(e.target.value as OrderType)}
          className={TEXT_INPUT_CLASS}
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
            className={TEXT_INPUT_CLASS}
          >
            <option value="DAY">DAY</option>
            <option value="IOC">IOC</option>
          </select>
        </Field>
      ) : null}
    </div>
  );
}

function GttDetails({
  gttType,
  setGttType,
  gttProduct,
  setGttProduct,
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
  setGttType: (t: GttType) => void;
  gttProduct: Product;
  setGttProduct: (p: Product) => void;
  lastPrice: number;
  setLastPrice: (n: number) => void;
  singleTrigger: number;
  setSingleTrigger: (n: number) => void;
  stopLoss: number;
  setStopLoss: (n: number) => void;
  target: number;
  setTarget: (n: number) => void;
  leg1Price: number;
  setLeg1Price: (n: number) => void;
  leg2Price: number;
  setLeg2Price: (n: number) => void;
}): React.ReactElement {
  return (
    <div className="grid grid-cols-3 gap-2">
      <Field label="Type">
        <select
          value={gttType}
          onChange={(e) => setGttType(e.target.value as GttType)}
          className={TEXT_INPUT_CLASS}
        >
          <option value="single">single</option>
          <option value="two-leg">OCO</option>
        </select>
      </Field>
      <Field label="Product">
        <select
          value={gttProduct}
          onChange={(e) => setGttProduct(e.target.value as Product)}
          className={TEXT_INPUT_CLASS}
        >
          <option value="CNC">CNC</option>
          <option value="MIS">MIS</option>
          <option value="NRML">NRML</option>
        </select>
      </Field>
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
  const info = margin.info;
  const shortfall = info?.shortfall ?? 0;
  // Fixed min-height so the dialog doesn't jiggle as the margin
  // check transitions through loading → loaded / error states. The
  // values fit in ~140px (3-cell row + 6-row charges grid + override
  // checkbox); pin that height regardless of state.
  return (
    <div className="min-h-[148px]">
      <div className="flex items-baseline justify-between text-[10px] uppercase tracking-wide text-muted-foreground">
        <span>Pre-trade check</span>
        <span className={margin.loading ? "" : "invisible"}>Loading…</span>
      </div>
      <div className="mt-1 grid grid-cols-3 gap-2 text-xs font-tabular">
        <MarginCell
          label="Required"
          value={info ? `₹${formatPrice(info.required ?? 0)}` : "—"}
        />
        <MarginCell
          label="Available"
          value={info ? `₹${formatPrice(info.available ?? 0)}` : "—"}
        />
        <MarginCell
          label="Shortfall"
          value={info ? `₹${formatPrice(shortfall)}` : "—"}
          valueClass={
            info === null
              ? "text-muted-foreground"
              : shortfall > 0
                ? "text-destructive"
                : "text-success"
          }
        />
      </div>

      {/* Charges breakdown — reserved row height so the panel doesn't
          shift between empty/loading and loaded states. */}
      <div className="mt-2 rounded-sm border border-border bg-input/40 p-2 text-[10px]">
        <div className="mb-1 flex items-baseline justify-between uppercase tracking-wide text-muted-foreground">
          <span>Estimated charges</span>
          <span className="font-tabular text-[11px] text-foreground">
            {info?.charges
              ? `₹${formatPrice(info.charges.total)}`
              : "—"}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-x-2 gap-y-0.5 font-tabular text-[10px]">
          <ChargeRow
            label="Brokerage"
            value={info?.charges?.brokerage}
          />
          <ChargeRow
            label="STT/CTT"
            value={info?.charges?.transactionTax}
          />
          <ChargeRow
            label="GST"
            value={info?.charges?.gst}
          />
          <ChargeRow
            label="Exch. txn"
            value={info?.charges?.exchangeTurnoverCharge}
          />
          <ChargeRow
            label="SEBI"
            value={info?.charges?.sebiTurnoverCharge}
          />
          <ChargeRow
            label="Stamp"
            value={info?.charges?.stampDuty}
          />
        </div>
      </div>

      {/* Reserve a fixed line for either the override checkbox (when
          a shortfall is present) or the error message (when the API
          call failed). Either way, the row height is constant. */}
      <div className="mt-1 min-h-[18px] text-[11px]">
        {margin.error !== null ? (
          <span className="text-destructive">{margin.error}</span>
        ) : info !== null && shortfall > 0 ? (
          <label className="flex items-center gap-1.5 text-muted-foreground">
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
    </div>
  );
}

function ChargeRow({
  label,
  value,
}: {
  label: string;
  value?: number;
}): React.ReactElement {
  return (
    <div className="flex items-baseline justify-between gap-1">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-foreground">
        {typeof value === "number" ? `₹${value.toFixed(2)}` : "—"}
      </span>
    </div>
  );
}

function MarginCell({
  label,
  value,
  valueClass,
}: {
  label: string;
  value: string;
  valueClass?: string;
}): React.ReactElement {
  return (
    <div>
      <div className="text-[10px] text-muted-foreground">{label}</div>
      <div className={`text-foreground ${valueClass ?? ""}`}>{value}</div>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <section className="flex flex-col gap-2 rounded-sm border border-border bg-input/40 p-2">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
        {title}
      </div>
      {children}
    </section>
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
        active
          ? "bg-primary text-primary-foreground"
          : "bg-input text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function roundTwo(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Subscribe to the tv-realtime quote stream for one symbol while the
 * dialog is open. Returns the latest LTP (or null until a tick lands).
 * Cleans up automatically when the symbol changes or the component
 * unmounts.
 */
function useLiveLtp(
  exchange: string,
  tradingsymbol: string,
): number | null {
  const [ltp, setLtp] = useState<number | null>(null);
  useEffect(() => {
    if (tradingsymbol === "") {
      setLtp(null);
      return;
    }
    const symbol = `${exchange}:${tradingsymbol}`;
    setLtp(null);
    let cancelled = false;

    // Fallback path: one-shot scan for `close`. The TV-realtime
    // quote subscription is the primary source — if a tick lands
    // first, it overrides this. But the subscription can take a
    // beat (or sit empty when the market is closed), and the
    // dialog's amount/qty math needs *some* price to start with.
    // Scanner returns the previous close instantly so the user
    // can compute amounts immediately on open.
    void getBusClient()
      .scan({
        markets: ["india"],
        exchanges: [exchange],
        columns: ["close"],
        filter: [
          { left: "name", operation: "match", right: tradingsymbol },
        ],
        range: [0, 1],
      })
      .then((res) => {
        if (cancelled) return;
        const row = res.data.find((r) => r.s === symbol);
        const close = row?.d?.[0];
        if (typeof close === "number" && close > 0) {
          // Only seed if a live tick hasn't already arrived.
          setLtp((prev) => prev ?? close);
        }
      })
      .catch(() => {
        /* network / proxy errors fall through to the live path */
      });

    // Primary path: live quote stream. `lp` is the live price;
    // `regular_close` is the previous close (used as a tighter
    // fallback than the scanner snapshot).
    const unsub = getBusClient().subscribe([symbol], (_sym, data) => {
      if (typeof data.lp === "number" && data.lp > 0) {
        setLtp(data.lp);
        return;
      }
      if (typeof data.regular_close === "number" && data.regular_close > 0) {
        const close = data.regular_close;
        setLtp((prev) => prev ?? close);
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [exchange, tradingsymbol]);
  return ltp;
}
