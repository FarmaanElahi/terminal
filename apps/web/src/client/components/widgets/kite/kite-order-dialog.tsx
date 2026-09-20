/**
 * Global Kite Order Window Modal for @terminal/web.
 * Driven by `useKiteOrderDialog`.
 *
 * Flow is a 3-step state machine:
 *   - "form"    — user configures exchange, symbol, side (BUY/SELL), qty, order type, product, price
 *   - "confirm" — summary review before placing order
 *   - "status"  — polls order until COMPLETE / REJECTED / CANCELLED or displays GTT trigger ID
 *
 * Fully reactive with live margins calculation, charges breakdown, and bidirectional amount/qty sync.
 * Zero non-null assertions (!).
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  RefreshCw,
  X,
  XCircle,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../ui/dialog.js";
import { AccountPicker } from "./account-picker.js";
import { KiteSymbolSearch, type Exchange } from "./kite-symbol-search.js";
import { formatPrice } from "./kite-formatting.js";
import { useKiteStore } from "../../../stores/kite-store.js";
import {
  useKiteOrderDialog,
  type OrderDialogPrefill,
} from "../../../stores/kite-order-dialog-store.js";
import {
  kiteClient,
  type KiteOrder,
  type KiteRestResult,
} from "../../../lib/kite/kite-client.js";

type Mode = "regular" | "gtt";
type Step = "form" | "confirm" | "status";
type Variety = "regular" | "amo" | "co";
type OrderType = "MARKET" | "LIMIT" | "SL" | "SL-M";
type Product = "CNC" | "NRML" | "MIS";
type GttType = "single" | "two-leg";

interface ChargesBreakdown {
  brokerage: number;
  transactionTax: number;
  exchangeTurnoverCharge: number;
  sebiTurnoverCharge: number;
  stampDuty: number;
  gst: number;
  total: number;
}

interface MarginInfo {
  total?: number;
  available?: number;
  required?: number;
  shortfall?: number;
  charges?: ChargesBreakdown;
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

  const accounts = useKiteStore((s) => s.accounts);
  const defaultAccountId = useKiteStore((s) => s.defaultAccountId);
  const marginsCache = useKiteStore((s) => s.marginsCache);

  // ── Step machine ──
  const [step, setStep] = useState<Step>("form");
  const [submitted, setSubmitted] = useState<SubmittedOrder | null>(null);
  const [submittedGtt, setSubmittedGtt] = useState<SubmittedGtt | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // ── Form fields ──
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
  const [amountOverride, setAmountOverride] = useState<number | null>(null);
  const [price, setPrice] = useState<number>(0);
  const [triggerPrice, setTriggerPrice] = useState<number>(0);
  const [validity, setValidity] = useState<"DAY" | "IOC">("DAY");

  // GTT fields
  const [gttType, setGttType] = useState<GttType>("single");
  const [gttLastPrice, setGttLastPrice] = useState<number>(0);
  const [gttSingleTrigger, setGttSingleTrigger] = useState<number>(0);
  const [gttStopLoss, setGttStopLoss] = useState<number>(0);
  const [gttTarget, setGttTarget] = useState<number>(0);
  const [gttLeg1Price, setGttLeg1Price] = useState<number>(0);
  const [gttLeg2Price, setGttLeg2Price] = useState<number>(0);
  const [gttProduct, setGttProduct] = useState<Product>("CNC");
  const [editingGttId, setEditingGttId] = useState<number | null>(null);

  // Live LTP query state
  const [liveLtp, setLiveLtp] = useState<number | null>(null);
  const [showCharges, setShowCharges] = useState(false);

  // Margins
  const [marginCheck, setMarginCheck] = useState<{
    loading: boolean;
    info: MarginInfo | null;
    error: string | null;
  }>({ loading: false, info: null, error: null });

  // ── Reset & Initialize on open ──
  useEffect(() => {
    if (!open) return;

    setStep("form");
    setSubmitted(null);
    setSubmittedGtt(null);
    setErrorMsg(null);
    setSubmitting(false);
    setMarginCheck({ loading: false, info: null, error: null });

    const initialMode = prefill.mode ?? "regular";
    setMode(initialMode);
    setAccountId(prefill.accountId ?? defaultAccountId ?? accounts[0]?.id ?? null);

    const hasPrefillSymbol = typeof prefill.symbol === "string" && prefill.symbol !== "";
    setSymbolManualMode(hasPrefillSymbol);
    if (hasPrefillSymbol && prefill.symbol) {
      const idx = prefill.symbol.indexOf(":");
      if (idx > 0) {
        setExchange(prefill.symbol.slice(0, idx) as Exchange);
        setTradingsymbol(prefill.symbol.slice(idx + 1));
      } else {
        setTradingsymbol(prefill.symbol);
      }
    } else {
      setExchange("NSE");
      setTradingsymbol("");
    }

    setVariety(prefill.variety ?? "regular");
    setTransactionType(prefill.transactionType ?? "BUY");
    setProduct(prefill.variety === "co" ? "MIS" : "MIS");
    setOrderType(prefill.lastPrice !== undefined && prefill.lastPrice > 0 ? "LIMIT" : "MARKET");
    setQuantity(prefill.quantity ?? 1);
    setAmountOverride(null);
    setPrice(prefill.lastPrice ?? 0);
    setTriggerPrice(0);
    setValidity("DAY");

    if (prefill.lastPrice !== undefined) {
      setLiveLtp(prefill.lastPrice);
    } else {
      setLiveLtp(null);
    }

    // GTT prefill handling
    if (prefill.gttEdit) {
      const edit = prefill.gttEdit;
      setEditingGttId(edit.triggerId);
      setGttType(edit.type);
      setGttLastPrice(edit.lastPrice);
      if (edit.type === "single") {
        setGttSingleTrigger(edit.triggerValues[0] ?? 0);
        const leg = edit.legs[0];
        if (leg) {
          setTransactionType(leg.transactionType);
          setQuantity(leg.quantity);
          setGttLeg1Price(leg.price);
          setGttProduct(leg.product);
        }
      } else {
        setGttStopLoss(edit.triggerValues[0] ?? 0);
        setGttTarget(edit.triggerValues[1] ?? 0);
        const leg1 = edit.legs[0];
        const leg2 = edit.legs[1];
        if (leg1) {
          setTransactionType(leg1.transactionType);
          setQuantity(leg1.quantity);
          setGttLeg1Price(leg1.price);
          setGttProduct(leg1.product);
        }
        if (leg2) {
          setGttLeg2Price(leg2.price);
        }
      }
    } else {
      setEditingGttId(null);
      setGttType("single");
      const lp = prefill.lastPrice ?? 0;
      setGttLastPrice(lp);
      setGttSingleTrigger(lp > 0 ? Math.round(lp * 0.95 * 100) / 100 : 0);
      setGttLeg1Price(lp > 0 ? Math.round(lp * 0.95 * 100) / 100 : 0);
      setGttStopLoss(lp > 0 ? Math.round(lp * 0.95 * 100) / 100 : 0);
      setGttTarget(lp > 0 ? Math.round(lp * 1.05 * 100) / 100 : 0);
      setGttLeg2Price(lp > 0 ? Math.round(lp * 1.05 * 100) / 100 : 0);
      setGttProduct("CNC");
    }
  }, [open, prefill, defaultAccountId, accounts]);

  // ── Fetch LTP when symbol changes ──
  useEffect(() => {
    if (!open || !tradingsymbol || !accountId) return;
    const activeAcc = accounts.find((a) => a.id === accountId);
    if (!activeAcc || !activeAcc.accessToken || activeAcc.expired) return;

    const inst = `${exchange}:${tradingsymbol}`;
    let cancelled = false;

    kiteClient.getQuoteLtp(activeAcc, inst).then((res) => {
      if (cancelled) return;
      if (res.ok && res.data) {
        const item = res.data[inst] ?? Object.values(res.data)[0];
        if (item && item.last_price > 0) {
          setLiveLtp(item.last_price);
          if (gttLastPrice === 0) {
            setGttLastPrice(item.last_price);
            setGttSingleTrigger(Math.round(item.last_price * 0.95 * 100) / 100);
            setGttLeg1Price(Math.round(item.last_price * 0.95 * 100) / 100);
            setGttStopLoss(Math.round(item.last_price * 0.95 * 100) / 100);
            setGttTarget(Math.round(item.last_price * 1.05 * 100) / 100);
            setGttLeg2Price(Math.round(item.last_price * 1.05 * 100) / 100);
          }
          if (price === 0 && orderType === "LIMIT") {
            setPrice(item.last_price);
          }
        }
      }
    }).catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [open, exchange, tradingsymbol, accountId, accounts, gttLastPrice, price, orderType]);

  // ── Reference Price for Amount calculation ──
  const refPrice = (orderType === "LIMIT" || orderType === "SL") && price > 0 ? price : (liveLtp ?? 0);
  const displayedAmount =
    amountOverride !== null
      ? amountOverride
      : refPrice > 0
        ? Math.round(quantity * refPrice * 100) / 100
        : 0;

  const handleQuantityChange = (q: number) => {
    setQuantity(Math.max(1, q));
    setAmountOverride(null);
  };

  const handleAmountChange = (a: number) => {
    setAmountOverride(a);
    if (refPrice > 0 && a > 0) {
      setQuantity(Math.max(1, Math.floor(a / refPrice)));
    }
  };

  // ── Check Margins Effect (Debounced) ──
  useEffect(() => {
    if (!open || mode !== "regular" || !tradingsymbol || !accountId) {
      setMarginCheck({ loading: false, info: null, error: null });
      return;
    }
    const activeAcc = accounts.find((a) => a.id === accountId);
    if (!activeAcc || !activeAcc.accessToken || activeAcc.expired) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      setMarginCheck((prev) => ({ ...prev, loading: true }));
      const leg = {
        exchange,
        tradingsymbol,
        transaction_type: transactionType,
        variety,
        product,
        order_type: orderType,
        quantity,
        price: orderType === "LIMIT" ? price : 0,
        trigger_price: orderType === "SL" || orderType === "SL-M" || variety === "co" ? triggerPrice : 0,
      };

      kiteClient.calculateOrderMargins(activeAcc, [leg]).then((res) => {
        if (cancelled) return;
        if (res.ok && Array.isArray(res.data) && res.data[0]) {
          const m = res.data[0];
          const available = marginsCache[accountId]?.available ?? 0;
          const req = m.total ?? m.margins?.total ?? m.required ?? 0;
          const ch = m.charges;
          setMarginCheck({
            loading: false,
            error: null,
            info: {
              required: req,
              available,
              shortfall: req > available ? req - available : 0,
              charges: ch
                ? {
                    brokerage: ch.brokerage ?? 0,
                    transactionTax: ch.transaction_tax ?? 0,
                    exchangeTurnoverCharge: ch.exchange_turnover_charge ?? 0,
                    sebiTurnoverCharge: ch.sebi_turnover_charge ?? 0,
                    stampDuty: ch.stamp_duty ?? 0,
                    gst: ch.gst?.total ?? 0,
                    total: ch.total ?? 0,
                  }
                : undefined,
            },
          });
        } else {
          setMarginCheck({
            loading: false,
            info: null,
            error: res.error ?? "Failed to fetch margin",
          });
        }
      }).catch((err) => {
        if (!cancelled) {
          setMarginCheck({
            loading: false,
            info: null,
            error: err instanceof Error ? err.message : "Margin check error",
          });
        }
      });
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    open,
    mode,
    accountId,
    accounts,
    exchange,
    tradingsymbol,
    transactionType,
    variety,
    product,
    orderType,
    quantity,
    price,
    triggerPrice,
    marginsCache,
  ]);

  // ── Form Validation ──
  const validationError = useMemo(() => {
    if (!tradingsymbol.trim()) return "Please select or enter a symbol.";
    if (!accountId) return "Please select a Kite account.";
    if (quantity <= 0) return "Quantity must be greater than 0.";

    if (mode === "regular") {
      if ((orderType === "LIMIT" || orderType === "SL") && price <= 0) {
        return "Please specify a valid limit price.";
      }
      if ((orderType === "SL" || orderType === "SL-M" || variety === "co") && triggerPrice <= 0) {
        return "Please specify a valid trigger price.";
      }
    } else {
      if (gttType === "single") {
        if (gttSingleTrigger <= 0) return "Single trigger price must be > 0.";
        if (gttLeg1Price <= 0) return "Limit price must be > 0.";
      } else {
        if (gttStopLoss <= 0 || gttTarget <= 0) return "Stop loss and target triggers must be > 0.";
        if (gttLeg1Price <= 0 || gttLeg2Price <= 0) return "Leg prices must be > 0.";
      }
    }
    return null;
  }, [
    tradingsymbol,
    accountId,
    quantity,
    mode,
    orderType,
    price,
    triggerPrice,
    variety,
    gttType,
    gttSingleTrigger,
    gttLeg1Price,
    gttStopLoss,
    gttTarget,
    gttLeg2Price,
  ]);

  // ── Place Order Handler ──
  const handleSubmitOrder = async () => {
    if (validationError || !accountId) return;
    const activeAcc = accounts.find((a) => a.id === accountId);
    if (!activeAcc || !activeAcc.accessToken || activeAcc.expired) {
      setErrorMsg("Account is not connected. Please log in first.");
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      if (mode === "regular") {
        const payload: Record<string, unknown> = {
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
        if (orderType === "SL" || orderType === "SL-M" || variety === "co") {
          payload.trigger_price = triggerPrice;
        }

        const res = await kiteClient.placeOrder(activeAcc, variety, payload);
        if (!res.ok || !res.data?.order_id) {
          throw new Error(res.error ?? "Failed to place order.");
        }

        setSubmitted({ orderId: res.data.order_id, variety });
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
          const res = await kiteClient.modifyGtt(activeAcc, editingGttId, {
            type: gttType,
            condition,
            orders,
          });
          if (!res.ok) throw new Error(res.error ?? "Failed to modify GTT trigger.");
          setSubmittedGtt({ triggerId: editingGttId });
        } else {
          const res = await kiteClient.placeGtt(activeAcc, {
            type: gttType,
            condition,
            orders,
          });
          if (!res.ok || !res.data?.trigger_id) {
            throw new Error(res.error ?? "Failed to create GTT trigger.");
          }
          setSubmittedGtt({ triggerId: res.data.trigger_id });
        }
        setStep("status");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Order execution failed");
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  const isBuy = transactionType === "BUY";
  const activeAcc = accounts.find((a) => a.id === accountId);

  return (
    <Dialog open={open} onOpenChange={(val) => { if (!val) close(); }}>
      <DialogContent className="max-w-md p-0 overflow-hidden gap-0 border-border bg-card">
        {/* Top Header */}
        <div className={`flex items-center justify-between border-b px-3 py-2 text-xs select-none transition-colors ${
          step === "status"
            ? "border-border bg-card"
            : isBuy
              ? "bg-primary/10 border-primary/20 text-primary"
              : "bg-destructive/10 border-destructive/20 text-destructive"
        }`}>
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm">
              {editingGttId ? "Modify GTT Trigger" : `${transactionType} ${tradingsymbol || "Order"}`}
            </span>
            {tradingsymbol && (
              <span className="rounded bg-background/50 px-1.5 py-0.2 text-[10px] font-mono text-foreground">
                {exchange}
              </span>
            )}
            {liveLtp !== null && liveLtp > 0 && (
              <span className="font-mono text-xs text-foreground font-semibold">
                ₹{formatPrice(liveLtp)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step === "form" && (
              <div className="flex rounded border border-border/80 bg-background/80 p-0.5">
                <button
                  type="button"
                  onClick={() => setMode("regular")}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
                    mode === "regular"
                      ? isBuy ? "bg-primary text-primary-foreground" : "bg-destructive text-destructive-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Regular
                </button>
                <button
                  type="button"
                  onClick={() => setMode("gtt")}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
                    mode === "gtt"
                      ? isBuy ? "bg-primary text-primary-foreground" : "bg-destructive text-destructive-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  GTT
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={close}
              className="rounded p-1 text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="flex items-center gap-2 border-b border-destructive/20 bg-destructive/10 p-2.5 text-xs text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="text-[11px] leading-tight">{errorMsg}</span>
          </div>
        )}

        {/* Step 1: Form */}
        {step === "form" && (
          <div className="flex flex-col gap-3 p-3 text-xs max-h-[75vh] overflow-y-auto">
            {/* Account & Side selector */}
            <div className="flex items-center justify-between gap-2">
              <AccountPicker accountId={accountId} onChange={setAccountId} />

              <div className="flex rounded border border-border bg-input p-0.5 shrink-0">
                <button
                  type="button"
                  disabled={prefill.lockTransactionType}
                  onClick={() => setTransactionType("BUY")}
                  className={`rounded px-3 py-1 text-xs font-semibold transition-colors ${
                    isBuy
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  BUY
                </button>
                <button
                  type="button"
                  disabled={prefill.lockTransactionType}
                  onClick={() => setTransactionType("SELL")}
                  className={`rounded px-3 py-1 text-xs font-semibold transition-colors ${
                    !isBuy
                      ? "bg-destructive text-destructive-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  SELL
                </button>
              </div>
            </div>

            {/* Symbol picker */}
            <div className="flex flex-col gap-1 rounded border border-border/80 bg-muted/20 p-2.5">
              <label className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
                Instrument
              </label>
              <KiteSymbolSearch
                exchange={exchange}
                tradingsymbol={tradingsymbol}
                onChange={({ exchange: ex, tradingsymbol: sym }) => {
                  setExchange(ex);
                  setTradingsymbol(sym);
                }}
                manual={symbolManualMode}
                onModeChange={({ manual }) => setSymbolManualMode(manual)}
                inputClass="h-7 w-full rounded-sm border border-border bg-input px-2 text-xs font-medium focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            {mode === "regular" ? (
              <>
                {/* Product selector: MIS vs CNC/NRML */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-medium text-muted-foreground block mb-1">
                      Product
                    </label>
                    <div className="flex rounded border border-border bg-input p-0.5">
                      <button
                        type="button"
                        onClick={() => setProduct("MIS")}
                        className={`flex-1 rounded py-1 text-[11px] font-medium transition-colors ${
                          product === "MIS"
                            ? "bg-card text-foreground shadow-sm border border-border/50"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Intraday (MIS)
                      </button>
                      <button
                        type="button"
                        onClick={() => setProduct(exchange === "NFO" || exchange === "MCX" ? "NRML" : "CNC")}
                        className={`flex-1 rounded py-1 text-[11px] font-medium transition-colors ${
                          product === "CNC" || product === "NRML"
                            ? "bg-card text-foreground shadow-sm border border-border/50"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {exchange === "NFO" || exchange === "MCX" ? "Overnight (NRML)" : "Longterm (CNC)"}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-medium text-muted-foreground block mb-1">
                      Order Type
                    </label>
                    <div className="flex rounded border border-border bg-input p-0.5">
                      {(["MARKET", "LIMIT", "SL", "SL-M"] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setOrderType(t)}
                          className={`flex-1 rounded py-1 text-[10px] font-medium transition-colors ${
                            orderType === t
                              ? "bg-card text-foreground shadow-sm border border-border/50"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Quantity & Amount live calculation */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-muted-foreground">Quantity</label>
                    <input
                      type="number"
                      min={1}
                      value={quantity}
                      onChange={(e) => handleQuantityChange(parseInt(e.target.value, 10) || 1)}
                      className="h-7 w-full rounded border border-border bg-input px-2 text-xs font-mono font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-muted-foreground flex items-center justify-between">
                      <span>Amount (Approx)</span>
                      {refPrice > 0 && (
                        <span className="text-[9px] text-muted-foreground">@ ₹{formatPrice(refPrice)}</span>
                      )}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={displayedAmount || ""}
                      onChange={(e) => handleAmountChange(parseFloat(e.target.value) || 0)}
                      placeholder="₹ 0.00"
                      className="h-7 w-full rounded border border-border bg-input px-2 text-xs font-mono text-muted-foreground focus:text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>

                {/* Price fields for Limit / SL */}
                {(orderType === "LIMIT" || orderType === "SL") && (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-medium text-muted-foreground">Limit Price</label>
                      <input
                        type="number"
                        step="0.05"
                        min={0.05}
                        value={price || ""}
                        onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
                        placeholder="0.00"
                        className="h-7 w-full rounded border border-border bg-input px-2 text-xs font-mono font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                    </div>
                    {orderType === "SL" && (
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] font-medium text-muted-foreground">Trigger Price</label>
                        <input
                          type="number"
                          step="0.05"
                          min={0.05}
                          value={triggerPrice || ""}
                          onChange={(e) => setTriggerPrice(parseFloat(e.target.value) || 0)}
                          placeholder="0.00"
                          className="h-7 w-full rounded border border-border bg-input px-2 text-xs font-mono font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                    )}
                  </div>
                )}

                {orderType === "SL-M" && (
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-muted-foreground">Trigger Price</label>
                    <input
                      type="number"
                      step="0.05"
                      min={0.05}
                      value={triggerPrice || ""}
                      onChange={(e) => setTriggerPrice(parseFloat(e.target.value) || 0)}
                      placeholder="0.00"
                      className="h-7 w-full rounded border border-border bg-input px-2 text-xs font-mono font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                )}

                {/* Validity & Variety */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span>Validity:</span>
                    <button
                      type="button"
                      onClick={() => setValidity(validity === "DAY" ? "IOC" : "DAY")}
                      className="font-semibold text-foreground underline decoration-dotted"
                    >
                      {validity}
                    </button>
                  </div>

                  <div className="flex items-center gap-1 text-[11px]">
                    <span className="text-muted-foreground">Variety:</span>
                    <select
                      value={variety}
                      onChange={(e) => setVariety(e.target.value as Variety)}
                      className="rounded bg-input border border-border px-1.5 py-0.5 text-xs text-foreground"
                    >
                      <option value="regular">Regular</option>
                      <option value="amo">AMO (After Market)</option>
                      <option value="co">Cover Order (CO)</option>
                    </select>
                  </div>
                </div>

                {/* Dynamic Margin & Charges Summary */}
                <div className="flex flex-col gap-1.5 rounded border border-border/80 bg-muted/20 p-2.5 mt-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-muted-foreground">Required Margin:</span>
                    {marginCheck.loading ? (
                      <Loader2 className="h-3 w-3 animate-spin text-primary" />
                    ) : marginCheck.info ? (
                      <strong className="font-mono text-foreground">
                        ₹{formatPrice(marginCheck.info.required ?? 0)}
                      </strong>
                    ) : (
                      <span className="font-mono text-muted-foreground">—</span>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-muted-foreground">Available Cash:</span>
                    <span className="font-mono text-muted-foreground">
                      ₹{formatPrice(marginsCache[accountId ?? ""]?.available ?? 0)}
                    </span>
                  </div>

                  {marginCheck.info?.shortfall ? (
                    <div className="flex items-center justify-between text-[11px] text-amber-500 font-medium">
                      <span>Margin Shortfall:</span>
                      <span className="font-mono">₹{formatPrice(marginCheck.info.shortfall)}</span>
                    </div>
                  ) : null}

                  {marginCheck.info?.charges && (
                    <div className="pt-1 border-t border-border/60">
                      <button
                        type="button"
                        onClick={() => setShowCharges(!showCharges)}
                        className="flex w-full items-center justify-between text-[10px] text-muted-foreground hover:text-foreground"
                      >
                        <span>Estimated Charges: ₹{formatPrice(marginCheck.info.charges.total)}</span>
                        {showCharges ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                      </button>

                      {showCharges && (
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] text-muted-foreground pt-1.5 font-mono">
                          <div>Brokerage: ₹{formatPrice(marginCheck.info.charges.brokerage)}</div>
                          <div>STT / CTT: ₹{formatPrice(marginCheck.info.charges.transactionTax)}</div>
                          <div>Exchange: ₹{formatPrice(marginCheck.info.charges.exchangeTurnoverCharge)}</div>
                          <div>GST: ₹{formatPrice(marginCheck.info.charges.gst)}</div>
                          <div>SEBI: ₹{formatPrice(marginCheck.info.charges.sebiTurnoverCharge)}</div>
                          <div>Stamp Duty: ₹{formatPrice(marginCheck.info.charges.stampDuty)}</div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* GTT Trigger Form */
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex rounded border border-border bg-input p-0.5 w-full">
                    <button
                      type="button"
                      onClick={() => setGttType("single")}
                      className={`flex-1 rounded py-1 text-xs font-medium transition-colors ${
                        gttType === "single"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Single Trigger
                    </button>
                    <button
                      type="button"
                      onClick={() => setGttType("two-leg")}
                      className={`flex-1 rounded py-1 text-xs font-medium transition-colors ${
                        gttType === "two-leg"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      OCO (Stoploss + Target)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-muted-foreground">Quantity</label>
                    <input
                      type="number"
                      min={1}
                      value={quantity}
                      onChange={(e) => setQuantity(parseInt(e.target.value, 10) || 1)}
                      className="h-7 w-full rounded border border-border bg-input px-2 text-xs font-mono font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-medium text-muted-foreground">Product</label>
                    <select
                      value={gttProduct}
                      onChange={(e) => setGttProduct(e.target.value as Product)}
                      className="h-7 w-full rounded border border-border bg-input px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="CNC">CNC (Delivery)</option>
                      <option value="NRML">NRML (Overnight)</option>
                      <option value="MIS">MIS (Intraday)</option>
                    </select>
                  </div>
                </div>

                {gttType === "single" ? (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-medium text-muted-foreground">Trigger Price</label>
                      <input
                        type="number"
                        step="0.05"
                        value={gttSingleTrigger || ""}
                        onChange={(e) => setGttSingleTrigger(parseFloat(e.target.value) || 0)}
                        placeholder="0.00"
                        className="h-7 w-full rounded border border-border bg-input px-2 text-xs font-mono font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-medium text-muted-foreground">Limit Price</label>
                      <input
                        type="number"
                        step="0.05"
                        value={gttLeg1Price || ""}
                        onChange={(e) => setGttLeg1Price(parseFloat(e.target.value) || 0)}
                        placeholder="0.00"
                        className="h-7 w-full rounded border border-border bg-input px-2 text-xs font-mono font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 rounded border border-border/80 bg-muted/20 p-2.5">
                    <div className="text-[11px] font-semibold text-foreground">Stop Loss Leg</div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] text-muted-foreground">Trigger Price</label>
                        <input
                          type="number"
                          step="0.05"
                          value={gttStopLoss || ""}
                          onChange={(e) => setGttStopLoss(parseFloat(e.target.value) || 0)}
                          className="h-7 w-full rounded border border-border bg-input px-2 text-xs font-mono font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] text-muted-foreground">Limit Price</label>
                        <input
                          type="number"
                          step="0.05"
                          value={gttLeg1Price || ""}
                          onChange={(e) => setGttLeg1Price(parseFloat(e.target.value) || 0)}
                          className="h-7 w-full rounded border border-border bg-input px-2 text-xs font-mono font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                    </div>

                    <div className="text-[11px] font-semibold text-foreground pt-1 border-t border-border/50">Target Leg</div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] text-muted-foreground">Trigger Price</label>
                        <input
                          type="number"
                          step="0.05"
                          value={gttTarget || ""}
                          onChange={(e) => setGttTarget(parseFloat(e.target.value) || 0)}
                          className="h-7 w-full rounded border border-border bg-input px-2 text-xs font-mono font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] text-muted-foreground">Limit Price</label>
                        <input
                          type="number"
                          step="0.05"
                          value={gttLeg2Price || ""}
                          onChange={(e) => setGttLeg2Price(parseFloat(e.target.value) || 0)}
                          className="h-7 w-full rounded border border-border bg-input px-2 text-xs font-mono font-medium focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Bottom Actions */}
            <div className="flex items-center justify-between pt-2 border-t border-border mt-1">
              <button
                type="button"
                onClick={close}
                className="rounded px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                Cancel
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep("confirm")}
                  disabled={Boolean(validationError) || submitting}
                  className={`flex items-center gap-1.5 rounded px-4 py-1.5 text-xs font-semibold text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                    isBuy
                      ? "bg-primary hover:bg-primary/90"
                      : "bg-destructive hover:bg-destructive/90"
                  }`}
                >
                  <span>Review {mode === "gtt" ? "GTT" : "Order"}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Step 2: Confirm Order Summary */}
        {step === "confirm" && (
          <div className="flex flex-col gap-3 p-4 text-xs">
            <div className="rounded-md border border-border bg-muted/30 p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between pb-2 border-b border-border/80">
                <span className="font-bold text-sm text-foreground">
                  {transactionType} {quantity} × {exchange}:{tradingsymbol}
                </span>
                <span className={`rounded px-2 py-0.5 text-xs font-bold text-white ${
                  isBuy ? "bg-primary" : "bg-destructive"
                }`}>
                  {transactionType}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-muted-foreground block text-[10px]">Product</span>
                  <span className="font-medium text-foreground">{mode === "gtt" ? gttProduct : product}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Order Type</span>
                  <span className="font-medium text-foreground">{mode === "gtt" ? "GTT Trigger" : orderType}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Price</span>
                  <span className="font-mono font-medium text-foreground">
                    {mode === "gtt"
                      ? `₹${formatPrice(gttLeg1Price)}`
                      : orderType === "MARKET" ? "MARKET" : `₹${formatPrice(price)}`}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">Account</span>
                  <span className="font-medium text-foreground">{activeAcc?.label ?? activeAcc?.userId ?? "—"}</span>
                </div>
              </div>

              {marginCheck.info?.required ? (
                <div className="flex items-center justify-between pt-2 border-t border-border/60 text-xs">
                  <span className="text-muted-foreground">Required Margin:</span>
                  <span className="font-mono font-semibold text-foreground">
                    ₹{formatPrice(marginCheck.info.required)}
                  </span>
                </div>
              ) : null}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-border mt-1">
              <button
                type="button"
                onClick={() => setStep("form")}
                disabled={submitting}
                className="flex items-center gap-1 rounded px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-3 w-3" />
                <span>Edit</span>
              </button>

              <button
                type="button"
                onClick={handleSubmitOrder}
                disabled={submitting}
                className={`flex items-center gap-1.5 rounded px-4 py-1.5 text-xs font-semibold text-white transition-colors disabled:opacity-50 ${
                  isBuy ? "bg-primary hover:bg-primary/90" : "bg-destructive hover:bg-destructive/90"
                }`}
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Confirm & Place {transactionType}</span>
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Status / Live Polling */}
        {step === "status" && (
          <OrderStatusView
            submittedOrder={submitted}
            submittedGtt={submittedGtt}
            accountId={accountId}
            onClose={close}
            onNewOrder={() => setStep("form")}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function OrderStatusView({
  submittedOrder,
  submittedGtt,
  accountId,
  onClose,
  onNewOrder,
}: {
  submittedOrder: SubmittedOrder | null;
  submittedGtt: SubmittedGtt | null;
  accountId: string | null;
  onClose: () => void;
  onNewOrder: () => void;
}): React.ReactElement {
  const accounts = useKiteStore((s) => s.accounts);
  const activeAcc = accounts.find((a) => a.id === accountId);

  const [order, setOrder] = useState<KiteOrder | null>(null);
  const [loading, setLoading] = useState(Boolean(submittedOrder));
  const [error, setError] = useState<string | null>(null);

  // Poll order until terminal state
  useEffect(() => {
    if (!submittedOrder || !activeAcc) return;
    let pollCount = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const poll = async () => {
      pollCount++;
      try {
        const res = await kiteClient.getOrderHistory(activeAcc, submittedOrder.orderId);
        if (cancelled) return;
        if (res.ok && res.data && res.data.length > 0) {
          const latest = res.data[res.data.length - 1];
          if (latest) {
            setOrder(latest);
            const status = latest.status;
            if (status === "COMPLETE" || status === "REJECTED" || status === "CANCELLED") {
              setLoading(false);
              return;
            }
          }
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Error polling order status");
      }

      if (pollCount < 30 && !cancelled) {
        timer = setTimeout(poll, 1000);
      } else {
        setLoading(false);
      }
    };

    void poll();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [submittedOrder, activeAcc]);

  if (submittedGtt) {
    return (
      <div className="flex flex-col items-center justify-center p-6 text-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-500">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <div className="flex flex-col gap-1">
          <h4 className="font-semibold text-foreground text-sm">GTT Trigger Created</h4>
          <p className="text-[11px] text-muted-foreground">
            Trigger ID: <strong className="font-mono text-foreground">{submittedGtt.triggerId}</strong>
          </p>
        </div>
        <div className="flex items-center gap-2 mt-3">
          <button
            type="button"
            onClick={onNewOrder}
            className="rounded px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted"
          >
            Place Another
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
          >
            Done
          </button>
        </div>
      </div>
    );
  }

  const status = order?.status;
  const isComplete = status === "COMPLETE";
  const isRejected = status === "REJECTED";
  const isCancelled = status === "CANCELLED";

  return (
    <div className="flex flex-col items-center justify-center p-6 text-center gap-3">
      {loading ? (
        <>
          <Loader2 className="h-10 w-10 text-primary animate-spin" />
          <div className="flex flex-col gap-1">
            <h4 className="font-semibold text-foreground text-sm">Order Placed</h4>
            <p className="text-[11px] text-muted-foreground">
              Waiting for exchange confirmation... ID:{" "}
              <span className="font-mono">{submittedOrder?.orderId}</span>
            </p>
          </div>
        </>
      ) : isComplete ? (
        <>
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-500">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div className="flex flex-col gap-1">
            <h4 className="font-semibold text-emerald-500 text-sm">Order Executed</h4>
            <p className="text-[11px] text-muted-foreground">
              Filled {order?.filled_quantity} / {order?.quantity} @ ₹
              {formatPrice(order?.average_price ?? 0)}
            </p>
          </div>
        </>
      ) : isRejected ? (
        <>
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <XCircle className="h-6 w-6" />
          </div>
          <div className="flex flex-col gap-1">
            <h4 className="font-semibold text-destructive text-sm">Order Rejected</h4>
            <p className="text-[11px] text-muted-foreground max-w-xs">
              {order?.status_message ?? "The order was rejected by exchange or broker."}
            </p>
          </div>
        </>
      ) : isCancelled ? (
        <>
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <X className="h-6 w-6" />
          </div>
          <div className="flex flex-col gap-1">
            <h4 className="font-semibold text-foreground text-sm">Order Cancelled</h4>
            <p className="text-[11px] text-muted-foreground">
              Order {submittedOrder?.orderId} was cancelled.
            </p>
          </div>
        </>
      ) : (
        <>
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Info className="h-6 w-6" />
          </div>
          <div className="flex flex-col gap-1">
            <h4 className="font-semibold text-foreground text-sm">Order Status: {status ?? "PENDING"}</h4>
            <p className="text-[11px] text-muted-foreground">
              Order ID: <span className="font-mono">{submittedOrder?.orderId}</span>
            </p>
          </div>
        </>
      )}

      {error && <p className="text-[10px] text-destructive">{error}</p>}

      <div className="flex items-center gap-2 mt-3">
        <button
          type="button"
          onClick={onNewOrder}
          className="rounded px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted"
        >
          Place Another
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
        >
          Done
        </button>
      </div>
    </div>
  );
}
