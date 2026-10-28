export const DEFAULT_PINE_TEMPLATE = `//@version=6
indicator("My script", overlay=true)

length = input.int(20, "Length")
plot(ta.ema(close, length), "EMA", color=color.orange)
`;

export const PINE_TEMPLATES = [
  {
    id: "blank",
    name: "Blank indicator",
    source: DEFAULT_PINE_TEMPLATE,
  },
  {
    id: "ema-cross",
    name: "EMA cross",
    source: `//@version=6
indicator("EMA Cross", overlay=true)

fastLen = input.int(10, "Fast length")
slowLen = input.int(30, "Slow length")
fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)

plot(fast, "Fast", color=color.aqua)
plot(slow, "Slow", color=color.orange)
`,
  },
  {
    id: "rsi",
    name: "RSI",
    source: `//@version=6
indicator("RSI", overlay=false)

length = input.int(14, "Length")
rsi = ta.rsi(close, length)
plot(rsi, "RSI", color=color.blue)
hline(70, "Overbought", color=color.red)
hline(30, "Oversold", color=color.green)
`,
  },
] as const;
