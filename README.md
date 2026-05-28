# XAUUSD Trigger-Proof Bot V1

This is the V1 build for the agreed idea:

**XAUUSD Liquidity Sweep + Displacement + OB/FVG strategy** behind a **Trigger-Proof Trade Manager**.

The strategy creates **one pending stop trade idea at a time**. After the order triggers, the manager checks whether price behaves like a winner.

## Dumb-proof behaviour

1. Bot scans XAU/USD.
2. It only wants a liquidity sweep + displacement + OB/FVG style setup.
3. It creates one BUY STOP or SELL STOP.
4. If price never triggers entry, the setup expires.
5. If entry triggers, the proof timer starts.
6. If price reaches the proof level, the trade has life.
7. If price reaches protection level, the bot moves stop safer.
8. If price stalls and does not prove itself, the bot cuts/tightens depending on settings.
9. Final TP defaults to 1.5R.
10. Everything is logged in Supabase.

## Project files

- `public/index.html` — dashboard.
- `netlify/functions/refresh.js` — manual scan / setup creation.
- `netlify/functions/scheduled-scan.js` — scheduled scan every 5 minutes, controlled by runtime settings.
- `netlify/functions/monitor.js` — server-side monitor for active trade using Twelve Data.
- `netlify/functions/mt5-poll.js` — MT5 bridge polls this for queued commands.
- `netlify/functions/mt5-report.js` — MT5 bridge reports order/tick/position state here.
- `supabase/sql/schema.sql` — database schema.
- `mt5/XAUUSD_TriggerProof_EA.mq5` — starter MT5 bridge EA.

## Supabase setup

1. Create a new Supabase project.
2. Open **SQL Editor**.
3. Paste the full contents of `supabase/sql/schema.sql`.
4. Press **Run**.
5. Go to **Project Settings → API**.
6. Copy:
   - Project URL
   - Service role key

## Netlify setup

Deploy this whole folder to Netlify.

Set these environment variables in Netlify:

```text
SUPABASE_URL=your Supabase project URL
SUPABASE_SERVICE_ROLE_KEY=your Supabase service role key
TWELVE_DATA_API_KEY=your Twelve Data key
TWELVE_DATA_SYMBOL=XAU/USD
BRIDGE_TOKEN=make-a-long-random-password
BOT_TIMEZONE=Europe/London
ALLOW_SYNTHETIC_DATA=false
```

The dashboard will be at the Netlify site root.

## Useful test links

Replace `your-site.netlify.app` with your real Netlify URL.

```text
https://your-site.netlify.app/api/state
https://your-site.netlify.app/api/refresh?source=manual_test
https://your-site.netlify.app/api/monitor
https://your-site.netlify.app/api/seed-test?direction=BUY&entry=2350&stop_distance=3
```

## MT5 bridge setup

1. Open MetaEditor.
2. Create a new Expert Advisor file.
3. Paste the contents of `mt5/XAUUSD_TriggerProof_EA.mq5`.
4. Compile.
5. In MT5, go to **Tools → Options → Expert Advisors**.
6. Tick **Allow WebRequest for listed URL**.
7. Add your Netlify site URL, for example:

```text
https://your-site.netlify.app
```

8. Attach the EA to an XAUUSD chart.
9. Input your:
   - Netlify site URL
   - Bridge token
   - Magic number
   - Lot size cap

## Important live safety

Default settings are safe:

- Auto Trading = OFF
- Test Mode = ON
- Fixed lot = 0.01
- Max lot cap = 0.05

Do not turn live execution on until the dashboard, Supabase logs, MT5 bridge polling, and demo fills are all confirmed.

## Strategy rules in V1

### Higher timeframe bias

- H1 EMA50 filter.
- H4 EMA200 filter.
- Direction should agree before a trade idea is allowed.

### Liquidity sweep

The bot checks:

- Previous day high / low
- Asia high / low
- Recent swing high / low

### Displacement

After sweep, the bot looks for a strong candle away from the swept level.

### FVG / OB support

The bot gives extra score if a fresh FVG and nearby order block are present.

### Entry

- BUY STOP above confirmation high.
- SELL STOP below confirmation low.
- No market entries.

### Stop

- BUY SL below swept low / OB / FVG structure.
- SELL SL above swept high / OB / FVG structure.
- ATR buffer added.

### Trigger-Proof Manager

Defaults:

```text
Proof level: +0.30R
Protection level: +0.50R
Final TP: +1.50R
Proof timeout: 9 minutes
Weak trade action: CLOSE_EARLY
Trail after: +0.90R
Trailing distance: 0.35R
```

## What this build does not promise

This does not guarantee profitable trading. It is a controlled V1 implementation designed for demo testing, logging, and refinement.

The edge must be proven by logged trade outcomes before using real money.
