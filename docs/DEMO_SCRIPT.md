# REVORA — Demo Video Script

**Published video:** https://www.youtube.com/watch?v=WDPaWVfpncU
**Voice:** American female. Rendered with Windows SAPI Microsoft Zira (en-US); the planned `af_heart` voice was not available offline.
**Format:** 16:9, 1920x1080, 2:05 final runtime.
**Flow:** progressive — concept → create → review → live confirmed agreement → settle.
**Music:** soft ambient, low, ducked −18 dB under narration.

Screenshots live in: `C:\Users\dayta\Pictures\Screenshots\screenshots for revora\`
Do NOT use the error-toast screenshots listed at the bottom.

---

## Shot list + voiceover

### 1 · Hero / Overview — 0:00–0:12
**Screen:** `Screenshot 2026-12-13 140539.png` (Overview, wallet connected, hero "Revenue sharing that settles itself.")
**On-screen caption:** REVORA — Revenue agreements on Cardano

> Cardano moves value effortlessly, but splitting revenue between collaborators still lives in spreadsheets and trust. Revora replaces that with one on-chain agreement that settles itself.

### 2 · The model — 0:12–0:24
**Screen:** same Overview, slow zoom into the "Agreement state" portfolio card and the "Each agreement lives in one UTxO with a unique NFT" note.
**On-screen caption:** One UTxO · One NFT · Rules in the datum

> Every agreement lives in a single UTxO, bound to a unique NFT. The allocation schedule is written into the datum. Anyone can read it — only the rules can spend it.

### 3 · Create · Parties — 0:24–0:40
**Screen:** `Screenshot 2026-12-13 140828.png` (Create revenue agreement, step 1 Parties, empty form). Highlight creator keys and participants.
**On-screen caption:** Step 1 — Parties · Up to 20 · 10,000 bps

> Creating an agreement takes three steps. First, the parties: a creator and up to twenty participants. Each participant gets a base address and a share in basis points. Allocations must total ten thousand.

### 4 · Create · Schedule — 0:40–0:52
**Screen:** `Screenshot 2026-12-13 140603.png` (Review panel showing Reserve 3 ADA, Claim start, Claim expiry — narrate schedule over it).
**On-screen caption:** Step 2 — Schedule · Reserve · Claim window

> Next, the schedule: a reserve that seeds the state, a claim start, and a claim expiry. Funding is separate — you create the agreement empty, then deposit before claims open.

### 5 · Review — 0:52–1:05
**Screen:** `Screenshot 2026-12-13 140603.png` (full Review, "Ready for wallet signature", participant table at 100%).
**On-screen caption:** Step 3 — Review · Locked by the validator

> Review locks the terms: creator keys, participant shares, reserve, and timestamps. Nothing here depends on a server — the validator enforces every line.

### 6 · Sign — 1:05–1:15
**Screen:** subtle overlay/cut on the Review screen, cursor to "Create agreement" button. Optional real recording of the Eternl signature prompt.
**On-screen caption:** One signature → mint NFT + write state

> One signature creates the agreement. The transaction mints the NFT, writes the shared state, and pays the minimum reserve.

### 7 · Live confirmed agreement — 1:15–1:32
**Screen:** `Screenshot 2026-12-14 134002.png` (Agreements page, Active, State Value 3.00 ADA, lifecycle timeline, toast "Create agreement: confirmed d5cf2de46b...2238fe").
**On-screen caption:** Live on Preprod · Active · 3.00 ADA

> And here it is live on Preprod. The agreement is active, the state value is three ADA, and the lifecycle is on screen: claims open, claims close, then sweep. The confirmation links the transaction on-chain.

### 8 · Settle — 1:32–1:48
**Screen:** Zoom into the workspace actions: "Fund agreement", participant claim, "Cancel", "Forget from browser".
**On-screen caption:** Fund → Claim exact share → Sweep after expiry

> From the workspace, the creator funds the agreement, each participant claims their exact share, and after expiry anyone can sweep the remainder. No custody. No reconciliation.

### 9 · Close — 1:48–1:58
**Screen:** Return to hero Overview. Fade logo.
**On-screen caption:** REVORA · Revenue sharing that settles itself

> Revora: revenue sharing that settles itself. Built on Cardano.

---

## Timing summary

| # | Section | Start | Dur |
|---|---------|-------|-----|
| 1 | Hero | 0:00 | 12s |
| 2 | The model | 0:12 | 12s |
| 3 | Parties | 0:24 | 16s |
| 4 | Schedule | 0:40 | 12s |
| 5 | Review | 0:52 | 13s |
| 6 | Sign | 1:05 | 10s |
| 7 | Live confirmed | 1:15 | 17s |
| 8 | Settle | 1:32 | 16s |
| 9 | Close | 1:48 | 10s |

Total ≈ 1:58.

---

## Screenshots — use / avoid

**Use:**
- `Screenshot 2026-12-13 140539.png` — hero, wallet connected
- `Screenshot 2026-12-13 140828.png` — create, Parties step
- `Screenshot 2026-12-13 140603.png` — review "Ready for wallet signature"
- `Screenshot 2026-12-14 134002.png` — live confirmed agreement

**Do NOT use (contain error toasts):**
- `121716`, `122122` — address validation errors
- `131757`, `132559` — submit failures
- `140643`, `140709`, `155653`, `174610` — protocol param / proxy network errors
- `150035` — "transaction was not submitted"

Avoid `140517` unless you crop the "Wallet disconnected" toast; `140539` is the clean hero.
