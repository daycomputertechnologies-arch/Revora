import "./polyfills.js";
import "./styles.css";

import type { BuiltTx, TxWallet, UTxO } from "@meshsdk/core";
import {
  agreementStateValue,
  decodeAgreementState,
  outstandingFor,
  RevoraContract,
  type AgreementState,
  type RevoraAgreementInput,
  type RevoraSeedUtxo,
} from "@revora/off-chain";

import {
  agreementKey,
  loadAgreements,
  markTerminal,
  removeAgreement,
  saveAgreement,
  type SavedAgreement,
} from "./agreement-store.js";
import {
  actionAvailability,
  outstandingRows,
  participantIndexFor,
  waitForAgreement,
} from "./actions.js";
import { createChain, type ChainContext } from "./chain.js";
import { runtimeChainEnv, selectChainKind } from "./config.js";
import { formatLovelace, parseAdaToLovelace } from "./format.js";
import { submitWithStatus, type SubmitUpdate } from "./submit.js";
import {
  keyHashesFromAddress,
  validateClaimTimes,
  validateFormParticipants,
} from "./validation.js";
import {
  connectWallet,
  listWallets,
  type ConnectedWallet,
} from "./wallet.js";

type Route = "overview" | "create" | "agreements" | "how";
type AgreementFilter = "all" | "active" | "completed";
type ToastKind = "info" | "success" | "error";
type AgreementView = {
  saved: SavedAgreement;
  state: AgreementState | null;
  utxo: UTxO | null;
  error?: string;
};

const MS_DAY = 86_400_000;
const LOVELACE = 1_000_000n;
const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const ICONS = {
  overview:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 13h6V4H4v9Zm0 7h6v-4H4v4Zm10 0h6v-9h-6v9Zm0-16v4h6V4h-6Z"/></svg>',
  create:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 5v14M5 12h14"/></svg>',
  agreements:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M7 3h7l4 4v14H7V3Zm7 0v4h4M10 12h5M10 16h5M10 8h2"/></svg>',
  how:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4.2 1.8c-.9.7-1.7 1.2-1.7 2.7M12 17h.01"/></svg>',
  wallet:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 7h16v12H4V7Zm0 0 2-3h11l2 3M16 13h4"/></svg>',
  shield:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3 5 6v5c0 4.4 2.9 8.2 7 10 4.1-1.8 7-5.6 7-10V6l-7-3Z"/><path d="m9.5 12 1.8 1.8 3.5-3.6"/></svg>',
  users:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.6-3 2.7-4.5 5.5-4.5S14 16 14.6 19M16 5.5a3 3 0 0 1 0 5.8M18 14.8c1.6.6 2.5 2 2.8 4.2"/></svg>',
  pulse:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 12h4l2-6 4 12 2-6h6"/></svg>',
  clock:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  arrow:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
};

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Missing #app element");

const state = {
  wallet: null as ConnectedWallet | null,
  chain: null as ChainContext | null,
  contracts: new Map<string, RevoraContract>(),
  agreements: [] as SavedAgreement[],
  views: new Map<string, AgreementView>(),
  busy: false,
  route: "overview" as Route,
  selectedKey: null as string | null,
  filter: "all" as AgreementFilter,
  search: "",
  wizardStep: 1,
};

function esc(value: unknown): string {
  return String(value).replace(
    /[&<>"']/g,
    (character) => HTML_ESCAPES[character] ?? character,
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function shortHash(value: string): string {
  return value.length > 20 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatAda(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / LOVELACE;
  const fraction = (absolute % LOVELACE).toString().padStart(6, "0").slice(0, 2);
  return `${negative ? "-" : ""}${whole.toLocaleString()}.${fraction}`;
}

function icon(name: keyof typeof ICONS): string {
  return `<span class="icon" aria-hidden="true">${ICONS[name]}</span>`;
}

function setToast(kind: ToastKind, message: string): void {
  const toast = document.querySelector<HTMLDivElement>("#toast");
  if (!toast) return;
  toast.hidden = false;
  toast.className = `toast ${kind}`;
  toast.textContent = message;
}

function setCreateStatus(kind: ToastKind, message: string): void {
  const element = document.querySelector<HTMLDivElement>("#createStatus");
  if (!element) return;
  element.className = `status-line ${kind}`;
  element.textContent = message;
}

function setBusy(value: boolean): void {
  state.busy = value;
  document.body.classList.toggle("is-busy", value);
  renderHeader();
  renderAgreements();
  const createButton = document.querySelector<HTMLButtonElement>("#createAgreement");
  if (createButton) createButton.disabled = value;
}

function renderShell(): void {
  app!.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <a class="brand" href="#/overview" aria-label="REVORA overview">
          <span class="brand-mark">R</span>
          <span class="brand-word">REVORA</span>
        </a>

        <nav class="topnav" aria-label="Primary">
          <a href="#/overview" data-route="overview">${icon("overview")}<span>Overview</span></a>
          <a href="#/create" data-route="create">${icon("create")}<span>Create</span></a>
          <a href="#/agreements" data-route="agreements">${icon("agreements")}<span>Agreements</span><span class="nav-count" id="agreementCount"></span></a>
          <a href="#/how" data-route="how">${icon("how")}<span>How it works</span></a>
        </nav>

        <div class="topbar-actions">
          <span id="chainPill" class="status-pill offline"><span class="dot"></span>Chain offline</span>
          <div class="wallet-wrap">
            <button id="walletButton" type="button" class="wallet-button">${icon("wallet")}<span>Connect wallet</span></button>
            <div id="walletMenu" class="wallet-menu" hidden></div>
          </div>
        </div>
      </header>

      <main class="main">
        <section id="view-overview" class="view" data-view="overview">
          <div class="hero">
            <div class="hero-copy">
              <span class="eyebrow">Cardano · shared revenue agreements</span>
              <div class="hero-badges">
                <span class="badge">Live on preprod</span>
                <span class="badge terminal">Testnet · unaudited</span>
              </div>
              <h1>Revenue sharing that settles itself.</h1>
              <p class="lede">Create one on-chain agreement, fund it over time, and let every participant claim their exact share. No spreadsheet reconciliation. No custody.</p>
              <div class="hero-actions">
                <a class="button primary" href="#/create">Create agreement ${icon("arrow")}</a>
                <a class="button ghost" href="#/how">How it works</a>
                <a class="button ghost" href="https://www.youtube.com/watch?v=WDPaWVfpncU" target="_blank" rel="noreferrer">Watch the demo</a>
              </div>
              <div class="trust-row">
                <span>${icon("shield")} NFT-bound state</span>
                <span>${icon("users")} Up to 20 participants</span>
                <span>${icon("pulse")} Permissionless fallback</span>
              </div>
            </div>

            <aside class="hero-panel">
              <div class="panel-head">
                <div>
                  <span class="eyebrow">Portfolio</span>
                  <h2>Agreement state</h2>
                </div>
                <span class="live-pill"><span class="dot"></span>Live</span>
              </div>
              <div class="stat-grid">
                <div class="stat"><span>Active</span><strong id="statActive">0</strong></div>
                <div class="stat"><span>Completed</span><strong id="statCompleted">0</strong></div>
                <div class="stat"><span>Deposited</span><strong id="statDeposited">0.00<span> ADA</span></strong></div>
                <div class="stat"><span>Participants</span><strong id="statParticipants">0</strong></div>
              </div>
              <div class="panel-note">
                <span class="note-mark">01</span>
                <p>Each agreement lives in one UTxO with a unique NFT. State is readable by anyone, spendable only by the rules.</p>
              </div>
            </aside>
          </div>

          <section class="section" id="preprod-evidence">
            <div class="section-head">
              <div>
                <span class="eyebrow">Seen on preprod</span>
                <h2>One agreement, settled on chain</h2>
              </div>
              <a class="text-link" href="https://preprod.cardanoscan.io/transaction/d5cf2de46b937bc74f3d627e1d10b67b725c2c63735fa0835288f406ee2238fe" target="_blank" rel="noreferrer">Open the transaction ${icon("arrow")}</a>
            </div>
            <p class="lede">Created in this app on 14 December 2026. Every value below is read from the chain, not a mock.</p>
            <div class="evidence-grid">
              <article class="evidence-item">
                <span class="evidence-label">Creation transaction</span>
                <a class="mono hash" href="https://preprod.cardanoscan.io/transaction/d5cf2de46b937bc74f3d627e1d10b67b725c2c63735fa0835288f406ee2238fe" target="_blank" rel="noreferrer">d5cf2de46b937bc74f3d627e1d10b67b725c2c63735fa0835288f406ee2238fe</a>
                <p>2,976 bytes · fee 0.314152 ADA · block 5,528,107</p>
              </article>
              <article class="evidence-item">
                <span class="evidence-label">Agreement address</span>
                <a class="mono hash" href="https://preprod.cardanoscan.io/address/addr_test1wzjlwjg5emwzx099g6d0ruhdqez3tem7mjvtqflt3vmk5lgk6tx0e" target="_blank" rel="noreferrer">addr_test1wzjlwjg5emwzx099g6d0ruhdqez3tem7mjvtqflt3vmk5lgk6tx0e</a>
                <p>Parameterized script address for this agreement.</p>
              </article>
              <article class="evidence-item">
                <span class="evidence-label">Agreement NFT policy</span>
                <a class="mono hash" href="https://preprod.cardanoscan.io/transaction/d5cf2de46b937bc74f3d627e1d10b67b725c2c63735fa0835288f406ee2238fe" target="_blank" rel="noreferrer">8ab043478f9655e4ee1057d70138758d61453b011037f16e9a69f91a</a>
                <p>One-shot policy bound to the seed UTxO and spend script hash.</p>
              </article>
              <article class="evidence-item">
                <span class="evidence-label">State UTxO</span>
                <a class="mono hash" href="https://preprod.cardanoscan.io/transaction/d5cf2de46b937bc74f3d627e1d10b67b725c2c63735fa0835288f406ee2238fe" target="_blank" rel="noreferrer">d5cf2de46b937bc74f3d627e1d10b67b725c2c63735fa0835288f406ee2238fe#0</a>
                <p>Active · reserve 3.00 ADA · deposited 0.00 ADA.</p>
              </article>
              <article class="evidence-item">
                <span class="evidence-label">Terms locked in the datum</span>
                <p><strong>1 participant · 100%</strong></p>
                <p>Claim window: 21 Dec 2026, 1:38 PM to 20 Jan 2027, 1:38 PM.</p>
              </article>
              <article class="evidence-item">
                <span class="evidence-label">Seed UTxO</span>
                <span class="mono hash">ad3039738ea6998287f269ac9a2512d4af17d3dfbd01d435caaf93959934cdf6#0</span>
                <p>Address and policy above are derived from this reference.</p>
              </article>
            </div>
            <div class="panel-note">
              <span class="note-mark">02</span>
              <p>REVORA is parameterized per agreement. Another agreement gets a different address and policy, derived from its own seed UTxO. There is no shared registry.</p>
            </div>
          </section>

          <section class="section">
            <div class="section-head">
              <div>
                <span class="eyebrow">Workspace</span>
                <h2>Your agreements</h2>
              </div>
              <a class="text-link" href="#/agreements">Open workspace ${icon("arrow")}</a>
            </div>
            <div id="overviewAgreements" class="overview-agreements"></div>
          </section>

          <section class="section">
            <div class="section-head">
              <div>
                <span class="eyebrow">Lifecycle</span>
                <h2>One agreement, four clear moves</h2>
              </div>
            </div>
            <div class="step-cards">
              <article class="step-card"><span class="step-number">01</span><h3>Create</h3><p>Define participants, allocations, reserve, and claim window. The NFT binds the state to a seed UTxO.</p></article>
              <article class="step-card"><span class="step-number">02</span><h3>Fund</h3><p>The creator adds deposits before claims start. Accounting updates in the same shared state UTxO.</p></article>
              <article class="step-card"><span class="step-number">03</span><h3>Distribute or claim</h3><p>Inside the window, the creator can batch-pay or each participant can claim their own share.</p></article>
              <article class="step-card"><span class="step-number">04</span><h3>Sweep or cancel</h3><p>Cancel before claims start. After expiry, anyone can sweep the remaining reserve to the creator.</p></article>
            </div>
          </section>
        </section>

        <section id="view-create" class="view" data-view="create" hidden>
          <div class="page-head">
            <div>
              <span class="eyebrow">New agreement</span>
              <h1>Create revenue agreement</h1>
              <p class="lede">Set the parties and schedule. The agreement is created empty, then funded before claims open.</p>
            </div>
            <a class="button ghost" href="#/agreements">Back to agreements</a>
          </div>

          <div class="wizard">
            <div class="wizard-steps" aria-label="Create agreement steps">
              <div class="wizard-step-label active" data-step-indicator="1"><span>1</span>Parties</div>
              <div class="wizard-step-label" data-step-indicator="2"><span>2</span>Schedule</div>
              <div class="wizard-step-label" data-step-indicator="3"><span>3</span>Review</div>
            </div>
            <div class="wizard-body">
              <div class="form-card">
                <div class="wizard-panel" data-step="1">
                  <div class="panel-title"><h2>Parties</h2><p>Use base addresses with a stake credential. Allocations must total 10,000 basis points.</p></div>
                  <div class="grid2">
                    <label>Creator payment key hash
                      <input id="creatorPayment" placeholder="28-byte hex key hash" autocomplete="off" />
                    </label>
                    <label>Creator stake key hash
                      <input id="creatorStake" placeholder="28-byte hex key hash" autocomplete="off" />
                    </label>
                  </div>

                  <div class="subhead">
                    <h3>Participants</h3>
                    <span id="participantTotal" class="mono muted">0 / 10,000 bps</span>
                  </div>
                  <div id="participants" class="participant-list"></div>
                  <button id="addParticipant" type="button" class="button ghost small">Add participant</button>
                  <div id="step1Status" class="status-line"></div>
                  <div class="wizard-actions">
                    <span></span>
                    <button id="toStep2" type="button" class="button primary">Continue to schedule ${icon("arrow")}</button>
                  </div>
                </div>

                <div class="wizard-panel" data-step="2" hidden>
                  <div class="panel-title"><h2>Schedule and reserve</h2><p>Claims cannot start for at least 30 days. The reserve keeps the state UTxO alive.</p></div>
                  <div class="grid2">
                    <label>Funding window (days before claims)
                      <input id="startDays" type="number" min="1" step="1" value="7" />
                    </label>
                    <label>Claim window (days)
                      <input id="claimDays" type="number" min="30" step="1" value="30" />
                    </label>
                  </div>
                  <div class="grid2">
                    <label>Reserve (ADA)
                      <input id="reserve" inputmode="decimal" value="3" />
                    </label>
                    <label>Metadata hash (optional, 32-byte hex)
                      <input id="metadataHash" placeholder="64 hex characters" autocomplete="off" />
                    </label>
                  </div>
                  <div id="step2Status" class="status-line"></div>
                  <div class="wizard-actions">
                    <button id="toStep1" type="button" class="button ghost">Back</button>
                    <button id="toStep3" type="button" class="button primary">Review agreement ${icon("arrow")}</button>
                  </div>
                </div>

                <div class="wizard-panel" data-step="3" hidden>
                  <div class="panel-title"><h2>Review</h2><p>Check the terms before the wallet signature. This locks the allocation schedule on-chain.</p></div>
                  <div id="reviewSummary" class="review-summary"></div>
                  <div id="createStatus" class="status-line"></div>
                  <div class="wizard-actions">
                    <button id="toStep2b" type="button" class="button ghost">Back</button>
                    <button id="createAgreement" type="button" class="button primary" disabled>Create agreement ${icon("arrow")}</button>
                  </div>
                </div>
              </div>

              <aside class="aside-card">
                <span class="eyebrow">What gets created</span>
                <h2>Shared agreement state</h2>
                <ul class="check-list">
                  <li>Unique agreement NFT derived from the seed UTxO</li>
                  <li>Creator and participant key hashes</li>
                  <li>Allocation schedule in basis points</li>
                  <li>Claim start and expiry timestamps</li>
                  <li>Reserve and deposited accounting</li>
                </ul>
                <div class="aside-note">
                  <strong>Funding is separate.</strong>
                  <p>After creation, fund the agreement before claims start. Participants cannot claim an empty agreement.</p>
                </div>
              </aside>
            </div>
          </div>
        </section>

        <section id="view-agreements" class="view" data-view="agreements" hidden>
          <div class="page-head">
            <div>
              <span class="eyebrow">Workspace</span>
              <h1>Agreements</h1>
              <p class="lede">Track state, fund deposits, distribute, claim, cancel, and sweep expired agreements.</p>
            </div>
            <div class="button-row">
              <button id="refreshAgreements" type="button" class="button ghost">Refresh states</button>
              <a class="button primary" href="#/create">New agreement ${icon("arrow")}</a>
            </div>
          </div>

          <div class="workspace">
            <aside class="list-panel">
              <div class="list-tools">
                <input id="agreementSearch" placeholder="Search tx, policy, participant" autocomplete="off" />
                <div class="filter-row" role="group" aria-label="Filter agreements">
                  <button type="button" data-filter="all" class="filter active">All</button>
                  <button type="button" data-filter="active" class="filter">Active</button>
                  <button type="button" data-filter="completed" class="filter">Completed</button>
                </div>
              </div>
              <div id="agreementList" class="agreement-list"></div>
            </aside>
            <section id="agreementDetail" class="detail-panel"></section>
          </div>
        </section>

        <section id="view-how" class="view" data-view="how" hidden>
          <div class="page-head">
            <div>
              <span class="eyebrow">Protocol</span>
              <h1>How REVORA works</h1>
              <p class="lede">A shared UTxO holds the agreement. The validator enforces the schedule, allocations, and authorization on every spend.</p>
            </div>
            <a class="button primary" href="#/create">Create agreement ${icon("arrow")}</a>
          </div>

          <div class="how-grid">
            <article class="info-card">
              <span class="icon large">${ICONS.shield}</span>
              <h2>State is the contract</h2>
              <p>The agreement NFT and inline datum live in one script UTxO. There is no separate database to trust or reconcile.</p>
            </article>
            <article class="info-card">
              <span class="icon large">${ICONS.users}</span>
              <h2>Roles are explicit</h2>
              <p>The creator funds, distributes, and cancels before claims start. Participants claim their own share. Anyone can sweep after expiry.</p>
            </article>
            <article class="info-card">
              <span class="icon large">${ICONS.pulse}</span>
              <h2>Fallback is permissionless</h2>
              <p>If a participant never claims, the expired remainder can be swept. The creator receives the reserve; no funds are stranded.</p>
            </article>
          </div>

          <section class="section">
            <div class="section-head"><div><span class="eyebrow">Timeline</span><h2>Agreement lifecycle</h2></div></div>
            <div class="lifecycle">
              <div class="life-row"><span class="life-dot"></span><div><h3>Create</h3><p>Mint the NFT, lock the datum, and set the reserve.</p></div><span class="life-when">Creator</span></div>
              <div class="life-row"><span class="life-dot"></span><div><h3>Fund</h3><p>Add deposits while the agreement is active and before claims start.</p></div><span class="life-when">Creator</span></div>
              <div class="life-row"><span class="life-dot"></span><div><h3>Distribute or claim</h3><p>Pay one or many participants inside the claim window. Every payment updates paid amounts.</p></div><span class="life-when">Creator or participant</span></div>
              <div class="life-row"><span class="life-dot"></span><div><h3>Cancel or sweep</h3><p>Cancel before claims start. Sweep after expiry burns the NFT and returns the reserve.</p></div><span class="life-when">Creator or anyone</span></div>
            </div>
          </section>

          <section class="section">
            <div class="section-head">
              <div>
                <span class="eyebrow">Tried and refused</span>
                <h2>Attacks the validator rejects</h2>
              </div>
            </div>
            <p class="lede">Each case below is a unit test against the Aiken validator. The contract refuses the transaction before it reaches the chain.</p>
            <div class="faq">
              <details><summary>Spend two agreements in one transaction <span class="badge terminal">refused</span></summary><p>Every lifecycle transaction must consume exactly one REVORA state input. <span class="mono">fund_with_two_agreement_inputs_fails</span></p></details>
              <details><summary>Move paid value between unselected participants <span class="badge terminal">refused</span></summary><p>The successor participant list is rebuilt from the input datum. Unselected records must stay byte-for-byte unchanged, and paid must stay between zero and entitlement. <span class="mono">distribute_unselected_over_entitlement_fails</span>, <span class="mono">distribute_unselected_negative_paid_fails</span></p></details>
              <details><summary>Sweep more than the state holds <span class="badge terminal">refused</span></summary><p>Sweep pays exactly the state value. Extra lovelace attached to the input cannot be redirected to the creator. <span class="mono">sweep_with_extra_input_lovelace_fails</span></p></details>
              <details><summary>Create the agreement with a starting deposit <span class="badge terminal">refused</span></summary><p>Creation requires deposited to equal zero, so funding rules and the claim window cannot be bypassed at mint. <span class="mono">mint_with_initial_deposit_fails</span></p></details>
              <details><summary>Create with a negative deposit <span class="badge terminal">refused</span></summary><p>Negative accounting would create an unspendable state. Mint rejects it. <span class="mono">mint_with_negative_deposit_fails</span></p></details>
              <details><summary>Duplicate the state output or a participant output <span class="badge terminal">refused</span></summary><p>One state output and at most one output per selected participant. Duplicates and extra state outputs are rejected. <span class="mono">duplicate_participant_output_rejected</span>, <span class="mono">multiple_state_outputs_rejected</span></p></details>
              <details><summary>Fund after claims open, or without the creator <span class="badge terminal">refused</span></summary><p>Funding is closed at claim start and requires the creator signature. <span class="mono">fund_at_or_after_claim_start_fails</span>, <span class="mono">fund_without_creator_signature_fails</span></p></details>
              <details><summary>Mint with invalid terms <span class="badge terminal">refused</span></summary><p>Allocations must total 10,000 bps, stay positive, avoid duplicate addresses, and pass the minimum claim window. The datum policy and asset name must match. <span class="mono">mint_invalid_allocations_fails</span>, <span class="mono">mint_wrong_datum_policy_fails</span>, <span class="mono">mint_short_claim_window_fails</span></p></details>
            </div>
          </section>

          <section class="section">
            <div class="section-head">
              <div>
                <span class="eyebrow">Stated plainly</span>
                <h2>What it protects, and where it stops</h2>
              </div>
            </div>
            <div class="info-card limits-card">
              <ul class="check-list">
                <li>Testnet software. It has not been audited, and it should not hold real funds.</li>
                <li>Each agreement has its own address and policy. This app keeps a saved list in your browser and reads each agreement from its seed UTxO. There is no global registry or indexer.</li>
                <li>The optional metadata hash is recorded in the datum, but the validator does not check its length.</li>
                <li>Base addresses with a stake credential only. Script, enterprise, pointer and Byron addresses are out of scope.</li>
                <li>Claim windows are at least 30 days, participants are capped at 20, and allocations must total exactly 10,000 basis points.</li>
                <li>The script is immutable. A new agreement gets a new address and policy; there is no upgrade path.</li>
                <li>Sweep is permissionless after expiry and burns the NFT. The remaining reserve and unclaimed amounts go to the creator.</li>
                <li>Payments update the shared state UTxO. The protocol never takes custody.</li>
              </ul>
            </div>
          </section>

          <section class="section">
            <div class="section-head">
              <div>
                <span class="eyebrow">Under the hood</span>
                <h2>Small surface, tested hard</h2>
              </div>
            </div>
            <div class="how-grid">
              <article class="info-card">
                <span class="eyebrow">37 checks</span>
                <h2>On-chain</h2>
                <p>Aiken covers mint, fund, distribute, claim, cancel, sweep, the regressions from the security review, and every refusal case above.</p>
              </article>
              <article class="info-card">
                <span class="eyebrow">34 passed · 2 skipped</span>
                <h2>Off-chain</h2>
                <p>MeshJS builders and redeemer encodings. The two skipped tests are devnet integration tests that need a running Yaci devnet.</p>
              </article>
              <article class="info-card">
                <span class="eyebrow">40 tests</span>
                <h2>Frontend</h2>
                <p>Validation, chain selection, formatting, saved agreements, and wallet actions run in Vitest.</p>
              </article>
            </div>
            <div class="panel-note">
              <span class="note-mark">03</span>
              <p>Integer accounting only: lovelace for value, basis points for shares. Minimum state is 2 ADA. One agreement cost 2,976 bytes on preprod.</p>
            </div>
          </section>

          <section class="section">
            <div class="section-head"><div><span class="eyebrow">Details</span><h2>Common questions</h2></div></div>
            <div class="faq">
              <details><summary>What happens if a participant never claims?</summary><p>After the claim window expires, anyone can sweep the agreement. The remaining reserve returns to the creator, and the NFT is burned.</p></details>
              <details><summary>Can the creator change allocations after creation?</summary><p>No. The allocation schedule is fixed in the datum. Only paid amounts change as distributions and claims happen.</p></details>
              <details><summary>What stops one transaction from spending two agreements?</summary><p>The validator requires exactly one REVORA agreement state input per transaction. A transaction that spends two is rejected on-chain.</p></details>
              <details><summary>Which wallet addresses are supported?</summary><p>Base addresses with both a payment key hash and a stake credential. Script addresses and enterprise addresses are rejected in the form.</p></details>
            </div>
          </section>
        </section>
      </main>

      <footer class="footer">
        <span>REVORA · revenue agreements on Cardano</span>
        <span class="mono footer-links"><a href="https://www.youtube.com/watch?v=WDPaWVfpncU" target="_blank" rel="noreferrer">Demo video</a> · <a href="https://github.com/daycomputertechnologies-arch/Revora" target="_blank" rel="noreferrer">GitHub</a> · state UTxO + NFT + permissionless fallback</span>
      </footer>

      <div id="toast" class="toast" hidden></div>
    </div>
  `;

  document.querySelector("#walletButton")?.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleWalletMenu();
  });

  document.querySelector("#walletMenu")?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const wallet = target.closest<HTMLButtonElement>("button[data-wallet]");
    if (wallet?.dataset.wallet) {
      void connect(wallet.dataset.wallet);
      return;
    }
    const disconnect = target.closest<HTMLButtonElement>("button[data-disconnect]");
    if (disconnect) disconnectWallet();
  });

  document.addEventListener("click", (event) => {
    const menu = document.querySelector<HTMLDivElement>("#walletMenu");
    const wrap = document.querySelector<HTMLDivElement>(".wallet-wrap");
    if (!menu || !wrap || menu.hidden) return;
    if (!wrap.contains(event.target as Node)) menu.hidden = true;
  });

  document.querySelector("#addParticipant")?.addEventListener("click", () => addParticipantRow());
  document.querySelector("#toStep2")?.addEventListener("click", () => validateAndStep(2));
  document.querySelector("#toStep3")?.addEventListener("click", () => validateAndStep(3));
  document.querySelector("#toStep1")?.addEventListener("click", () => setWizardStep(1));
  document.querySelector("#toStep2b")?.addEventListener("click", () => setWizardStep(2));
  document.querySelector("#createAgreement")?.addEventListener("click", () => {
    void createAgreement();
  });
  document.querySelector("#participants")?.addEventListener("input", () => {
    renderParticipantTotal();
  });
  document.querySelector("#agreementSearch")?.addEventListener("input", (event) => {
    state.search = (event.target as HTMLInputElement).value;
    renderAgreementList();
  });
  document.querySelector(".filter-row")?.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-filter]");
    if (!button?.dataset.filter) return;
    state.filter = button.dataset.filter as AgreementFilter;
    renderAgreementList();
  });
  document.querySelector("#refreshAgreements")?.addEventListener("click", () => {
    void refreshAgreements(true);
  });
  document.querySelector("#agreementList")?.addEventListener("click", (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-select]");
    if (!target?.dataset.select) return;
    state.selectedKey = target.dataset.select;
    renderAgreements();
  });
  document.querySelector("#agreementDetail")?.addEventListener("click", (event) => {
    void handleAgreementClick(event as MouseEvent);
  });

  window.addEventListener("hashchange", renderRoute);

  addParticipantRow();
  renderParticipantTotal();
  renderRoute();
  renderHeader();
  renderOverview();
  void ensureChain();
}

function renderRoute(): void {
  const raw = window.location.hash.replace(/^#\/?/, "");
  const route: Route =
    raw === "create" || raw === "agreements" || raw === "how" || raw === "overview"
      ? raw
      : "overview";
  state.route = route;

  document.querySelectorAll<HTMLElement>("[data-view]").forEach((view) => {
    view.hidden = view.dataset.view !== route;
  });
  document.querySelectorAll<HTMLAnchorElement>("[data-route]").forEach((link) => {
    link.classList.toggle("active", link.dataset.route === route);
  });

  if (route === "overview") renderOverview();
  if (route === "agreements") renderAgreements();
  if (route === "create") renderCreateSummary();
  window.scrollTo({ top: 0 });
}

function renderHeader(): void {
  const button = document.querySelector<HTMLButtonElement>("#walletButton");
  if (button) {
    if (state.wallet) {
      button.classList.add("connected");
      button.innerHTML = `${icon("wallet")}<span>${esc(shortHash(state.wallet.paymentKeyHash))}</span>`;
    } else {
      button.classList.remove("connected");
      button.innerHTML = `${icon("wallet")}<span>Connect wallet</span>`;
    }
  }

  const count = document.querySelector<HTMLSpanElement>("#agreementCount");
  if (count) {
    count.textContent = state.agreements.length > 0 ? String(state.agreements.length) : "";
    count.hidden = state.agreements.length === 0;
  }

  renderChainPill();
}

function renderChainPill(): void {
  const pill = document.querySelector<HTMLSpanElement>("#chainPill");
  if (!pill) return;
  if (state.chain) {
    pill.className = "status-pill online";
    pill.innerHTML = `<span class="dot"></span>${esc(state.chain.label)}`;
  } else {
    pill.className = "status-pill offline";
    pill.innerHTML = '<span class="dot"></span>Chain offline';
  }
}

function toggleWalletMenu(): void {
  const menu = document.querySelector<HTMLDivElement>("#walletMenu");
  if (!menu) return;
  if (!menu.hidden) {
    menu.hidden = true;
    return;
  }

  if (state.wallet) {
    menu.innerHTML = `
      <div class="wallet-menu-head">
        <strong>${esc(state.wallet.name)}</strong>
        <span class="muted">Network ${state.wallet.networkId}</span>
      </div>
      <div class="wallet-address mono">${esc(state.wallet.address)}</div>
      <button type="button" class="button ghost small" data-disconnect="true">Disconnect</button>
    `;
  } else {
    const wallets = listWallets();
    if (wallets.length === 0) {
      menu.innerHTML = '<p class="wallet-empty">No CIP-30 wallet detected. Install Lace, Eternl, or Nami, then refresh.</p>';
    } else {
      menu.innerHTML = wallets
        .map(
          (wallet) =>
            `<button type="button" class="wallet-option" data-wallet="${esc(wallet.name)}"><span>${esc(wallet.displayName)}</span><span class="mono">CIP-30</span></button>`,
        )
        .join("");
    }
  }

  menu.hidden = false;
}

async function connect(name: string): Promise<void> {
  if (state.busy) return;
  const menu = document.querySelector<HTMLDivElement>("#walletMenu");
  if (menu) menu.hidden = true;
  setBusy(true);
  setToast("info", "Connecting wallet...");

  try {
    const wallet = await connectWallet(name);
    state.wallet = wallet;
    state.contracts.clear();
    state.views.clear();

    const payment = document.querySelector<HTMLInputElement>("#creatorPayment");
    const stake = document.querySelector<HTMLInputElement>("#creatorStake");
    if (payment && !payment.value.trim()) payment.value = wallet.paymentKeyHash;
    if (stake && !stake.value.trim()) stake.value = wallet.stakeKeyHash;

    const firstParticipantAddress = document.querySelector<HTMLInputElement>(".participant-row input");
    const firstParticipantBps = document.querySelector<HTMLInputElement>(".participant-row input[type='number']");
    if (firstParticipantAddress && !firstParticipantAddress.value.trim()) {
      firstParticipantAddress.value = wallet.address;
    }
    if (firstParticipantBps && (!firstParticipantBps.value.trim() || firstParticipantBps.value === "0")) {
      firstParticipantBps.value = "10000";
    }

    renderHeader();
    setToast("success", `Connected ${wallet.name}`);
    await ensureChain();
    await refreshAgreements(false);
  } catch (error) {
    setToast("error", errorMessage(error));
  } finally {
    setBusy(false);
  }
}

function disconnectWallet(): void {
  state.wallet = null;
  state.contracts.clear();
  state.views.clear();
  state.selectedKey = null;
  state.agreements = loadAgreements(localStorage);
  const menu = document.querySelector<HTMLDivElement>("#walletMenu");
  if (menu) menu.hidden = true;
  renderHeader();
  renderOverview();
  renderAgreements();
  setToast("info", "Wallet disconnected from this session");
}

async function ensureChain(): Promise<ChainContext | null> {
  if (state.chain) return state.chain;

  const env = runtimeChainEnv();
  if (selectChainKind(env) === "missing") {
    renderChainPill();
    return null;
  }

  const pill = document.querySelector<HTMLSpanElement>("#chainPill");
  if (pill) pill.innerHTML = '<span class="dot"></span>Connecting...';

  try {
    state.chain = await createChain(env);
    renderChainPill();
    return state.chain;
  } catch {
    renderChainPill();
    return null;
  }
}

function addParticipantRow(): void {
  const container = document.querySelector<HTMLDivElement>("#participants");
  if (!container) return;

  const index = container.children.length + 1;
  const row = document.createElement("div");
  row.className = "participant-row";
  row.innerHTML = `
    <span class="participant-index">${String(index).padStart(2, "0")}</span>
    <input class="address" placeholder="Participant base address" autocomplete="off" />
    <input class="bps" type="number" min="1" max="10000" step="1" placeholder="Basis points" />
    <button type="button" class="icon-button remove" aria-label="Remove participant">x</button>
  `;
  row.querySelector(".remove")?.addEventListener("click", () => {
    row.remove();
    renumberParticipants();
    renderParticipantTotal();
  });
  container.append(row);
  renderParticipantTotal();
}

function renumberParticipants(): void {
  document.querySelectorAll<HTMLElement>("#participants .participant-index").forEach((node, index) => {
    node.textContent = String(index + 1).padStart(2, "0");
  });
}

function participantRows(): { address: string; allocationBps: number }[] {
  return [...document.querySelectorAll<HTMLDivElement>("#participants .participant-row")].map(
    (row) => ({
      address: row.querySelector<HTMLInputElement>(".address")?.value.trim() ?? "",
      allocationBps: Number(row.querySelector<HTMLInputElement>(".bps")?.value ?? ""),
    }),
  );
}

function renderParticipantTotal(): void {
  const total = participantRows().reduce(
    (sum, row) => sum + (Number.isFinite(row.allocationBps) ? row.allocationBps : 0),
    0,
  );
  const element = document.querySelector<HTMLSpanElement>("#participantTotal");
  if (!element) return;
  element.textContent = `${total.toLocaleString()} / 10,000 bps`;
  element.className = total === 10_000 ? "mono success" : "mono muted";
}

function readCreateForm(): {
  input: RevoraAgreementInput;
  claimStart: number;
  claimExpiry: number;
} {
  const creatorPayment =
    document.querySelector<HTMLInputElement>("#creatorPayment")?.value.trim() ?? "";
  const creatorStake =
    document.querySelector<HTMLInputElement>("#creatorStake")?.value.trim() ?? "";
  const startDays = Number(document.querySelector<HTMLInputElement>("#startDays")?.value ?? "");
  const claimDays = Number(document.querySelector<HTMLInputElement>("#claimDays")?.value ?? "");
  const reserveInput = document.querySelector<HTMLInputElement>("#reserve")?.value ?? "";
  const metadataHash =
    document.querySelector<HTMLInputElement>("#metadataHash")?.value.trim() ?? "";

  if (!/^[0-9a-f]{56}$/i.test(creatorPayment)) {
    throw new Error("Creator payment key hash must be 28-byte hex");
  }
  if (!/^[0-9a-f]{56}$/i.test(creatorStake)) {
    throw new Error("Creator stake key hash must be 28-byte hex");
  }
  if (!Number.isSafeInteger(startDays) || startDays < 1) {
    throw new Error("Funding window must be a whole number of days, at least 1");
  }
  if (!Number.isSafeInteger(claimDays) || claimDays < 30) {
    throw new Error("Claim window must be a whole number of days, at least 30");
  }
  if (metadataHash && !/^[0-9a-f]{64}$/i.test(metadataHash)) {
    throw new Error("Metadata hash must be 32-byte hex");
  }

  const rows = participantRows();
  validateFormParticipants(rows);

  const claimStart = Date.now() + startDays * MS_DAY;
  const claimExpiry = claimStart + claimDays * MS_DAY;
  validateClaimTimes(claimStart, claimExpiry);

  const participants = rows.map((row) => {
    const keyHashes = keyHashesFromAddress(row.address);
    return {
      paymentKeyHash: keyHashes.paymentKeyHash,
      stakeKeyHash: keyHashes.stakeKeyHash,
      allocationBps: row.allocationBps,
    };
  });

  return {
    claimStart,
    claimExpiry,
    input: {
      creatorPaymentKeyHash: creatorPayment,
      creatorStakeKeyHash: creatorStake,
      participants,
      claimStart,
      claimExpiry,
      reserve: parseAdaToLovelace(reserveInput),
      metadataHash: metadataHash || undefined,
    },
  };
}

function validateAndStep(step: number): void {
  try {
    readCreateForm();
    setWizardStep(step);
  } catch (error) {
    const status = document.querySelector<HTMLDivElement>(
      step === 2 ? "#step1Status" : "#step2Status",
    );
    if (status) {
      status.className = "status-line error";
      status.textContent = errorMessage(error);
    }
  }
}

function setWizardStep(step: number): void {
  state.wizardStep = step;
  document.querySelectorAll<HTMLElement>(".wizard-panel").forEach((panel) => {
    panel.hidden = Number(panel.dataset.step) !== step;
  });
  document.querySelectorAll<HTMLElement>("[data-step-indicator]").forEach((indicator) => {
    const number = Number(indicator.dataset.stepIndicator);
    indicator.classList.toggle("active", number === step);
    indicator.classList.toggle("done", number < step);
  });
  if (step === 3) renderCreateSummary();
}

function renderCreateSummary(): void {
  const container = document.querySelector<HTMLDivElement>("#reviewSummary");
  if (!container) return;

  let form: ReturnType<typeof readCreateForm>;
  try {
    form = readCreateForm();
  } catch (error) {
    container.innerHTML = `<div class="empty-state"><strong>Agreement not ready</strong><p>${esc(errorMessage(error))}</p></div>`;
    const createButton = document.querySelector<HTMLButtonElement>("#createAgreement");
    if (createButton) createButton.disabled = true;
    return;
  }

  const { input, claimStart, claimExpiry } = form;
  const participantRowsHtml = input.participants
    .map(
      (participant, index) => `
        <tr>
          <td>${String(index + 1).padStart(2, "0")}</td>
          <td class="mono">${esc(shortHash(participant.paymentKeyHash))}</td>
          <td class="mono">${esc(shortHash(participant.stakeKeyHash))}</td>
          <td>${((participant.allocationBps / 10_000) * 100).toFixed(2)}%</td>
        </tr>
      `,
    )
    .join("");

  container.innerHTML = `
    <div class="review-grid">
      <div><span class="muted">Creator payment</span><strong class="mono">${esc(shortHash(input.creatorPaymentKeyHash))}</strong></div>
      <div><span class="muted">Creator stake</span><strong class="mono">${esc(shortHash(input.creatorStakeKeyHash))}</strong></div>
      <div><span class="muted">Reserve</span><strong>${esc(formatLovelace(input.reserve))} ADA</strong></div>
      <div><span class="muted">Claim start</span><strong>${esc(formatDate(claimStart))}</strong></div>
      <div><span class="muted">Claim expiry</span><strong>${esc(formatDate(claimExpiry))}</strong></div>
      <div><span class="muted">Metadata</span><strong class="mono">${input.metadataHash ? esc(shortHash(input.metadataHash)) : "None"}</strong></div>
    </div>

    <table class="data-table">
      <thead><tr><th>#</th><th>Payment key hash</th><th>Stake key hash</th><th>Share</th></tr></thead>
      <tbody>${participantRowsHtml}</tbody>
    </table>
  `;

  const createButton = document.querySelector<HTMLButtonElement>("#createAgreement");
  if (createButton) createButton.disabled = state.busy || !state.wallet;
  setCreateStatus("info", state.wallet ? "Ready for wallet signature." : "Connect a wallet to create.");
}

function newContract(): RevoraContract {
  if (!state.wallet || !state.chain) {
    throw new Error("Connect a wallet and chain first");
  }

  return new RevoraContract({
    network: state.chain.network,
    provider: state.chain.provider,
    wallet: state.wallet.wallet as unknown as TxWallet,
  });
}

function contractForSeed(seed: RevoraSeedUtxo): RevoraContract {
  const key = `${seed.txHash}#${seed.outputIndex}`;
  const existing = state.contracts.get(key);
  if (existing) return existing;
  const contract = newContract();
  state.contracts.set(key, contract);
  return contract;
}

async function createAgreement(): Promise<void> {
  if (state.busy) return;
  if (!state.wallet) {
    setCreateStatus("error", "Connect a CIP-30 wallet first");
    return;
  }

  const chain = await ensureChain();
  if (!chain) {
    setCreateStatus("error", "Chain is not configured");
    return;
  }

  let input: RevoraAgreementInput;
  try {
    input = readCreateForm().input;
  } catch (error) {
    setCreateStatus("error", errorMessage(error));
    return;
  }

  setBusy(true);
  try {
    setCreateStatus("info", "Building create transaction...");
    const contract = newContract();
    const created = await contract.createAgreementWithSeed(
      state.wallet.wallet as unknown as TxWallet,
      input,
    );
    const submitted = await submitAction(created.built, "Create agreement");
    if (!submitted) {
      setCreateStatus("error", "Create transaction was not submitted.");
      return;
    }

    saveAgreement(localStorage, {
      seed: created.seedUtxo,
      policyId: created.scripts.policyId,
      address: created.scripts.agreementAddress,
      createdAt: Date.now(),
    });
    state.agreements = loadAgreements(localStorage);
    state.selectedKey = agreementKey(created.seedUtxo);

    setCreateStatus("info", "Create submitted. Waiting for the agreement UTxO...");
    await waitForAgreement(contractForSeed(created.seedUtxo), created.seedUtxo, 90_000);
    setCreateStatus("success", "Agreement created and indexed.");
    await refreshAgreements(false);
    window.location.hash = "#/agreements";
    setWizardStep(1);
  } catch (error) {
    setCreateStatus("error", errorMessage(error));
    setToast("error", errorMessage(error));
  } finally {
    setBusy(false);
  }
}

async function submitAction(built: BuiltTx, label: string): Promise<boolean> {
  if (!state.wallet) throw new Error("Connect a wallet first");

  let last: SubmitUpdate = { phase: "building" };
  setToast("info", `${label}: waiting for wallet...`);

  const result = await submitWithStatus(built, state.wallet.wallet, (update) => {
    last = update;
    if (update.phase === "failed") {
      setToast("error", update.error?.message ?? `${label} failed`);
    } else if (update.phase === "awaiting-signature") {
      setToast("info", `${label}: confirm in wallet`);
    } else if (update.phase === "submitted") {
      setToast("info", `${label}: submitted ${shortHash(update.txHash ?? "")}`);
    } else if (update.phase === "confirmed") {
      setToast("success", `${label}: confirmed ${shortHash(update.txHash ?? "")}`);
    }
  });

  if (last.phase === "failed") {
    const code = last.error?.code;
    return (
      code === "confirmation-timeout" ||
      code === "confirmation-unavailable" ||
      code === "submit-unknown"
    );
  }

  return result.confirmed || last.phase === "submitted" || last.phase === "confirmed";
}

async function refreshAgreements(showToast: boolean): Promise<void> {
  state.agreements = loadAgreements(localStorage);

  if (!state.wallet || !state.chain) {
    renderHeader();
    renderOverview();
    renderAgreements();
    if (showToast) setToast("error", "Connect a wallet first");
    return;
  }

  setBusy(true);
  const views = new Map<string, AgreementView>();

  for (const saved of state.agreements) {
    const key = agreementKey(saved.seed);
    try {
      const contract = contractForSeed(saved.seed);
      const utxos = await contract.findAgreementUtxos(saved.seed);
      if (utxos.length === 0) {
        views.set(key, { saved, state: null, utxo: null });
        continue;
      }

      const utxo = utxos[0];
      if (!utxo.output.plutusData) {
        views.set(key, {
          saved,
          state: null,
          utxo: null,
          error: "Agreement UTxO has no inline datum",
        });
        continue;
      }

      views.set(key, {
        saved,
        state: decodeAgreementState(utxo.output.plutusData),
        utxo,
      });
    } catch (error) {
      views.set(key, { saved, state: null, utxo: null, error: errorMessage(error) });
    }
  }

  state.views = views;
  const keys = state.agreements.map((saved) => agreementKey(saved.seed));
  if (!state.selectedKey || !keys.includes(state.selectedKey)) {
    state.selectedKey = keys[0] ?? null;
  }

  setBusy(false);
  renderHeader();
  renderOverview();
  renderAgreements();
  if (showToast) setToast("success", "Agreement states refreshed.");
}

function utxoKey(utxo: UTxO): string {
  return `${utxo.input.txHash}#${utxo.input.outputIndex}`;
}

async function waitForAgreementChange(
  contract: RevoraContract,
  seed: RevoraSeedUtxo,
  previous: UTxO,
  timeoutMs = 90_000,
): Promise<boolean> {
  const previousKey = utxoKey(previous);
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const utxos = await contract.findAgreementUtxos(seed);
    if (utxos.some((utxo) => utxoKey(utxo) !== previousKey)) return true;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }

  return false;
}

function renderOverview(): void {
  const views = [...state.views.values()];
  const active = views.filter((view) => view.state?.phase === "Active").length;
  const completed = views.filter((view) => view.state?.phase === "Completed").length;
  const deposited = views.reduce((sum, view) => sum + (view.state?.deposited ?? 0n), 0n);
  const participants = views.reduce(
    (sum, view) => sum + (view.state?.participants.length ?? 0),
    0,
  );

  setText("#statActive", String(active));
  setText("#statCompleted", String(completed));
  setText("#statDeposited", formatAda(deposited));
  setText("#statParticipants", String(participants));

  const container = document.querySelector<HTMLDivElement>("#overviewAgreements");
  if (!container) return;

  if (!state.wallet) {
    container.innerHTML = `
      <div class="empty-state wide">
        <strong>Connect a CIP-30 wallet</strong>
        <p>Your agreements are stored in this browser, then read from the chain by seed UTxO.</p>
        <button type="button" class="button primary" data-overview-connect="true">Connect wallet</button>
      </div>
    `;
    container.querySelector("[data-overview-connect]")?.addEventListener("click", toggleWalletMenu);
    return;
  }

  if (state.agreements.length === 0) {
    container.innerHTML = `
      <div class="empty-state wide">
        <strong>No agreements yet</strong>
        <p>Create the first shared revenue agreement. It can be funded before claims open.</p>
        <a class="button primary" href="#/create">Create agreement ${icon("arrow")}</a>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="overview-table">
      ${state.agreements
        .slice(0, 4)
        .map((saved) => {
          const view = state.views.get(agreementKey(saved.seed));
          const phase = view?.state?.phase ?? (saved.terminal ? saved.terminal.action : "Not loaded");
          const amount = view?.state ? formatAda(view.state.deposited) : "0.00";
          return `
            <button type="button" class="overview-row" data-overview-open="${esc(agreementKey(saved.seed))}">
              <span class="mono">${esc(shortHash(saved.seed.txHash))}#${saved.seed.outputIndex}</span>
              <span class="badge ${phase === "Completed" || saved.terminal ? "terminal" : ""}">${esc(phase)}</span>
              <span>${esc(amount)} ADA deposited</span>
              <span class="mono muted">${esc(shortHash(saved.policyId))}</span>
            </button>
          `;
        })
        .join("")}
    </div>
  `;

  container.querySelectorAll<HTMLButtonElement>("[data-overview-open]").forEach((row) => {
    row.addEventListener("click", () => {
      state.selectedKey = row.dataset.overviewOpen ?? null;
      window.location.hash = "#/agreements";
    });
  });
}

function setText(selector: string, text: string): void {
  const element = document.querySelector<HTMLElement>(selector);
  if (element) element.textContent = text;
}

function filteredAgreements(): SavedAgreement[] {
  const query = state.search.trim().toLowerCase();
  return state.agreements.filter((saved) => {
    const view = state.views.get(agreementKey(saved.seed));
    const phase = view?.state?.phase?.toLowerCase() ?? "";
    if (state.filter === "active" && phase !== "active") return false;
    if (state.filter === "completed" && phase !== "completed") return false;
    if (!query) return true;
    const haystack = [
      saved.seed.txHash,
      saved.policyId,
      saved.address,
      ...(view?.state?.participants.map((participant) => participant.paymentKeyHash) ?? []),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  });
}

function renderAgreements(): void {
  renderAgreementList();
  renderAgreementDetail();
  renderHeader();
}

function renderAgreementList(): void {
  const container = document.querySelector<HTMLDivElement>("#agreementList");
  if (!container) return;

  document.querySelectorAll<HTMLButtonElement>("[data-filter]").forEach((button) => {
    button.classList.toggle("active", button.dataset.filter === state.filter);
  });

  if (!state.wallet) {
    container.innerHTML = '<div class="empty-state"><strong>Wallet disconnected</strong><p>Connect a wallet to load agreement state.</p></div>';
    return;
  }

  const agreements = filteredAgreements();
  if (agreements.length === 0) {
    container.innerHTML = '<div class="empty-state"><strong>No agreements</strong><p>Adjust the filter or create a new agreement.</p></div>';
    return;
  }

  if (!state.selectedKey || !agreements.some((saved) => agreementKey(saved.seed) === state.selectedKey)) {
    state.selectedKey = agreementKey(agreements[0].seed);
  }

  container.innerHTML = agreements
    .map((saved) => {
      const key = agreementKey(saved.seed);
      const view = state.views.get(key);
      const phase = saved.terminal?.action ?? view?.state?.phase ?? "Not loaded";
      const amount = view?.state ? formatAda(view.state.deposited) : "0.00";
      const selected = key === state.selectedKey ? " selected" : "";
      return `
        <button type="button" class="agreement-item${selected}" data-select="${esc(key)}">
          <div class="agreement-item-top">
            <span class="mono">${esc(shortHash(saved.seed.txHash))}#${saved.seed.outputIndex}</span>
            <span class="badge ${phase === "Completed" || saved.terminal ? "terminal" : ""}">${esc(phase)}</span>
          </div>
          <div class="agreement-item-meta">
            <span>${esc(amount)} ADA</span>
            <span class="mono muted">${esc(shortHash(saved.policyId))}</span>
          </div>
        </button>
      `;
    })
    .join("");
}

function renderAgreementDetail(): void {
  const container = document.querySelector<HTMLDivElement>("#agreementDetail");
  if (!container) return;

  const saved = state.agreements.find(
    (item) => agreementKey(item.seed) === state.selectedKey,
  );

  if (!saved) {
    container.innerHTML = `
      <div class="empty-state wide">
        <strong>Select an agreement</strong>
        <p>The detail panel shows participants, accounting, lifecycle actions, and timestamps.</p>
      </div>
    `;
    return;
  }

  const key = agreementKey(saved.seed);
  const title = `${shortHash(saved.seed.txHash)}#${saved.seed.outputIndex}`;
  const view = state.views.get(key);

  if (saved.terminal) {
    container.innerHTML = `
      <div class="detail-head">
        <div><span class="eyebrow">Agreement</span><h2>${esc(title)}</h2><p class="mono muted">${esc(saved.policyId)}</p></div>
        <span class="badge terminal">${esc(saved.terminal.action)}</span>
      </div>
      <div class="empty-state wide">
        <strong>${saved.terminal.action === "cancelled" ? "Agreement cancelled" : "Agreement swept"}</strong>
        <p>${esc(formatDate(saved.terminal.at))} · ${esc(shortHash(saved.terminal.txHash))}</p>
        <button type="button" class="button ghost" data-action="forget" data-key="${esc(key)}">Forget from browser</button>
      </div>
    `;
    return;
  }

  if (!view) {
    container.innerHTML = `
      <div class="detail-head">
        <div><span class="eyebrow">Agreement</span><h2>${esc(title)}</h2><p class="mono muted">${esc(saved.policyId)}</p></div>
        <span class="badge">Not loaded</span>
      </div>
      <div class="empty-state wide">
        <strong>State not loaded</strong>
        <p>Press Refresh states to read this agreement from the chain.</p>
        <button type="button" class="button primary" data-action="refresh" data-key="${esc(key)}">Refresh states</button>
      </div>
    `;
    return;
  }

  if (!view.state || !view.utxo) {
    container.innerHTML = `
      <div class="detail-head">
        <div><span class="eyebrow">Agreement</span><h2>${esc(title)}</h2><p class="mono muted">${esc(saved.policyId)}</p></div>
        <span class="badge terminal">Not found</span>
      </div>
      <div class="empty-state wide">
        <strong>No agreement UTxO</strong>
        <p>${esc(view.error ?? "The state UTxO may have been spent. Refresh to check again.")}</p>
        <div class="button-row">
          <button type="button" class="button primary" data-action="refresh" data-key="${esc(key)}">Refresh states</button>
          <button type="button" class="button ghost" data-action="forget" data-key="${esc(key)}">Forget from browser</button>
        </div>
      </div>
    `;
    return;
  }

  const agreement = view.state;
  const wallet = state.wallet;
  if (!wallet) return;
  const isCreator = wallet.paymentKeyHash === agreement.creatorPaymentKeyHash;
  const participantIndex = participantIndexFor(agreement, wallet.paymentKeyHash);
  const availability = actionAvailability({
    state: agreement,
    now: Date.now(),
    isCreator,
    participantIndex,
  });
  const outstanding = outstandingRows(agreement);
  const stateValue = agreementStateValue(agreement);
  const disabled = state.busy ? "disabled" : "";

  const rows = agreement.participants
    .map((participant, index) => {
      const owed = outstandingFor(agreement, participant);
      const canSelect = isCreator && availability.distribute && owed > 0n;
      return `
        <tr>
          <td><input type="checkbox" data-index="${index}" ${canSelect ? "" : "disabled"} /></td>
          <td class="mono">${esc(shortHash(participant.paymentKeyHash))}</td>
          <td>${((participant.allocationBps / 10_000) * 100).toFixed(2)}%</td>
          <td>${esc(formatAda(participant.paid))}</td>
          <td class="${owed > 0n ? "success" : "muted"}">${esc(formatAda(owed))}</td>
        </tr>
      `;
    })
    .join("");

  container.innerHTML = `
    <div class="detail-head">
      <div>
        <span class="eyebrow">Agreement</span>
        <h2>${esc(title)}</h2>
        <p class="mono muted">${esc(saved.policyId)}</p>
      </div>
      <div class="button-row">
        <span class="badge ${agreement.phase === "Completed" ? "terminal" : ""}">${esc(agreement.phase)}</span>
        <button type="button" class="button ghost small" data-action="refresh" data-key="${esc(key)}" ${disabled}>Refresh</button>
      </div>
    </div>

    <div class="stats-row">
      <div><span class="muted">Reserve</span><strong>${esc(formatAda(agreement.reserve))} ADA</strong></div>
      <div><span class="muted">Deposited</span><strong>${esc(formatAda(agreement.deposited))} ADA</strong></div>
      <div><span class="muted">State value</span><strong>${esc(formatAda(stateValue))} ADA</strong></div>
      <div><span class="muted">Claim start</span><strong>${esc(formatDate(agreement.claimStart))}</strong></div>
      <div><span class="muted">Claim expiry</span><strong>${esc(formatDate(agreement.claimExpiry))}</strong></div>
    </div>

    <div class="detail-grid">
      <div>
        <div class="subhead"><h3>Participants</h3><span class="muted">${outstanding.length} outstanding</span></div>
        <table class="data-table participant-table">
          <thead><tr><th></th><th>Payment key hash</th><th>Share</th><th>Paid</th><th>Outstanding</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>

        <div class="action-zone">
          <div class="action-row">
            ${availability.fund ? '<input class="fund-amount" inputmode="decimal" placeholder="Fund amount (ADA)" />' : ""}
            ${availability.fund ? `<button type="button" class="button primary" data-action="fund" data-key="${esc(key)}" ${disabled}>Fund agreement</button>` : ""}
            ${availability.distribute ? `<button type="button" class="button primary" data-action="distribute" data-key="${esc(key)}" ${disabled}>Distribute selected</button>` : ""}
            ${participantIndex !== null && availability.claim ? `<button type="button" class="button primary" data-action="claim" data-key="${esc(key)}" ${disabled}>Claim my share</button>` : ""}
            ${availability.cancel ? `<button type="button" class="button ghost" data-action="cancel" data-key="${esc(key)}" ${disabled}>Cancel</button>` : ""}
            ${availability.sweep ? `<button type="button" class="button ghost" data-action="sweep" data-key="${esc(key)}" ${disabled}>Sweep expired</button>` : ""}
          </div>
          <p class="muted">${renderAvailabilityHint(availability, isCreator, participantIndex, agreement.phase)}</p>
        </div>
      </div>

      <aside class="detail-side">
        <div class="timeline">
          <div class="timeline-item done"><span class="timeline-dot"></span><div><strong>Created</strong><small>${esc(formatDate(saved.createdAt))}</small></div></div>
          <div class="timeline-item ${Date.now() >= agreement.claimStart ? "done" : ""}"><span class="timeline-dot"></span><div><strong>Claims open</strong><small>${esc(formatDate(agreement.claimStart))}</small></div></div>
          <div class="timeline-item ${Date.now() >= agreement.claimExpiry ? "done" : ""}"><span class="timeline-dot"></span><div><strong>Claims close</strong><small>${esc(formatDate(agreement.claimExpiry))}</small></div></div>
          <div class="timeline-item ${availability.sweep ? "done" : ""}"><span class="timeline-dot"></span><div><strong>Sweep available</strong><small>After expiry</small></div></div>
        </div>

        <div class="aside-note">
          <strong>Seed UTxO</strong>
          <p class="mono">${esc(saved.seed.txHash)}#${saved.seed.outputIndex}</p>
        </div>

        <button type="button" class="button ghost small" data-action="forget" data-key="${esc(key)}" ${disabled}>Forget from browser</button>
      </aside>
    </div>
  `;
}

function renderAvailabilityHint(
  availability: ReturnType<typeof actionAvailability>,
  isCreator: boolean,
  participantIndex: number | null,
  phase: AgreementState["phase"],
): string {
  if (phase === "Completed") {
    return "All entitlements are paid. Sweep after expiry returns the reserve to the creator.";
  }
  if (availability.cancel) {
    return "Creator can cancel before claims start. Cancel burns the NFT and refunds the state value.";
  }
  if (availability.fund) {
    return "Creator can add deposits before claims start.";
  }
  if (availability.distribute || availability.claim) {
    return "Distribution and claims are open.";
  }
  if (availability.sweep) {
    return "Claims are closed. Anyone can sweep; the reserve returns to the creator.";
  }
  if (!isCreator && participantIndex === null) {
    return "Connect the creator or a participant wallet to act on this agreement.";
  }
  return "No action is available right now.";
}

async function handleAgreementClick(event: MouseEvent): Promise<void> {
  const target = event.target as HTMLElement;
  const button = target.closest<HTMLButtonElement>("button[data-action]");
  if (!button) return;

  const key = button.dataset.key;
  const action = button.dataset.action;
  if (!key || !action) return;

  if (action === "refresh") {
    await refreshAgreements(true);
    return;
  }

  if (action === "forget") {
    if (!window.confirm("Remove this agreement from this browser?")) return;
    const view = state.views.get(key);
    const saved = view?.saved ?? state.agreements.find((item) => agreementKey(item.seed) === key);
    if (saved) removeAgreement(localStorage, saved.seed);
    state.views.delete(key);
    state.agreements = loadAgreements(localStorage);
    state.selectedKey = state.agreements.length
      ? agreementKey(state.agreements[0].seed)
      : null;
    renderAgreements();
    renderOverview();
    return;
  }

  if (state.busy) return;
  if (!state.wallet || !state.chain) {
    setToast("error", "Connect a wallet and chain first");
    return;
  }

  const view = state.views.get(key);
  if (!view?.state || !view.utxo) {
    setToast("error", "Refresh agreement state first");
    return;
  }

  const agreement = view.state;
  const utxo = view.utxo;
  const wallet = state.wallet;
  const isCreator = wallet.paymentKeyHash === agreement.creatorPaymentKeyHash;
  const participantIndex = participantIndexFor(agreement, wallet.paymentKeyHash);
  const availability = actionAvailability({
    state: agreement,
    now: Date.now(),
    isCreator,
    participantIndex,
  });

  const container = document.querySelector<HTMLElement>("#agreementDetail");
  const contract = contractForSeed(view.saved.seed);

  const fundAmountRaw =
    container?.querySelector<HTMLInputElement>(".fund-amount")?.value ?? "";
  const distributeIndices = [
    ...(container?.querySelectorAll<HTMLInputElement>("input[data-index]:checked") ?? []),
  ].map((input) => Number(input.dataset.index));

  setBusy(true);
  try {
    if (action === "fund") {
      if (!availability.fund) throw new Error("Funding is not available now");
      const amount = parseAdaToLovelace(fundAmountRaw);
      const built = await contract.fundAgreement(
        wallet.wallet as unknown as TxWallet,
        view.saved.seed,
        utxo,
        amount,
      );
      if (await submitAction(built, "Fund agreement")) {
        await waitForAgreementChange(contract, view.saved.seed, utxo);
        await refreshAgreements(false);
      }
    } else if (action === "distribute") {
      if (!availability.distribute) throw new Error("Distribution is not available now");
      const indices = distributeIndices;
      if (indices.length === 0) throw new Error("Select at least one participant");
      const built = await contract.distributeAgreement(
        wallet.wallet as unknown as TxWallet,
        view.saved.seed,
        utxo,
        indices,
      );
      if (await submitAction(built, "Distribute")) {
        await waitForAgreementChange(contract, view.saved.seed, utxo);
        await refreshAgreements(false);
      }
    } else if (action === "claim") {
      if (!availability.claim || participantIndex === null) {
        throw new Error("No claim is available for this wallet");
      }
      const built = await contract.claimAgreement(
        wallet.wallet as unknown as TxWallet,
        view.saved.seed,
        utxo,
        participantIndex,
      );
      if (await submitAction(built, "Claim")) {
        await waitForAgreementChange(contract, view.saved.seed, utxo);
        await refreshAgreements(false);
      }
    } else if (action === "cancel") {
      if (!availability.cancel) throw new Error("Cancellation is not available now");
      const built = await contract.cancelAgreement(
        wallet.wallet as unknown as TxWallet,
        view.saved.seed,
        utxo,
      );
      if (await submitAction(built, "Cancel agreement")) {
        markTerminal(localStorage, view.saved.seed, {
          action: "cancelled",
          txHash: built.txHash,
          at: Date.now(),
        });
        state.agreements = loadAgreements(localStorage);
        await refreshAgreements(false);
      }
    } else if (action === "sweep") {
      if (!availability.sweep) throw new Error("Sweep is not available yet");
      const built = await contract.sweepAgreement(
        wallet.wallet as unknown as TxWallet,
        view.saved.seed,
        utxo,
      );
      if (await submitAction(built, "Sweep agreement")) {
        markTerminal(localStorage, view.saved.seed, {
          action: "swept",
          txHash: built.txHash,
          at: Date.now(),
        });
        state.agreements = loadAgreements(localStorage);
        await refreshAgreements(false);
      }
    }
  } catch (error) {
    setToast("error", errorMessage(error));
  } finally {
    setBusy(false);
  }
}

renderShell();
