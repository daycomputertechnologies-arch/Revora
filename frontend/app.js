const participants = document.querySelector("#participants");
const walletStatus = document.querySelector("#walletStatus");
const validation = document.querySelector("#validation");

function participantRow() {
  const row = document.createElement("div");
  row.className = "row";
  row.innerHTML = `
    <input class="payment" placeholder="Payment key hash" />
    <input class="stake" placeholder="Stake key hash" />
    <input class="bps" type="number" min="1" max="10000" placeholder="Basis points" />
    <button type="button" class="remove secondary">×</button>
  `;
  row.querySelector(".remove").addEventListener("click", () => row.remove());
  participants.append(row);
}

document.querySelector("#addParticipant").addEventListener("click", participantRow);
participantRow();

document.querySelector("#connectWallet").addEventListener("click", async () => {
  const cardano = window.cardano;
  if (!cardano) {
    walletStatus.textContent = "No CIP-30 wallet extension detected.";
    walletStatus.className = "error";
    return;
  }

  const enabled = cardano.lace
    ? await cardano.lace.enable()
    : cardano.eternl
      ? await cardano.eternl.enable()
      : cardano.nami
        ? await cardano.nami.enable()
        : await cardano.enable();

  const networkId = await enabled.getNetworkId();
  walletStatus.textContent =
    networkId === 0
      ? "Wallet connected. Network: testnet."
      : networkId === 1
        ? "Wallet connected. Mainnet detected — use test funds only."
        : "Wallet connected.";
  walletStatus.className = networkId === 1 ? "error" : "success";
});

document.querySelector("#validateAgreement").addEventListener("click", () => {
  const rows = [...participants.querySelectorAll(".row")];
  const entries = rows.map((row) => ({
    payment: row.querySelector(".payment").value.trim(),
    stake: row.querySelector(".stake").value.trim(),
    bps: Number(row.querySelector(".bps").value),
  }));
  const total = entries.reduce((sum, entry) => sum + entry.bps, 0);

  if (entries.length === 0) {
    validation.textContent = "At least one participant is required.";
    validation.className = "error";
  } else if (entries.length > 20) {
    validation.textContent = "Maximum participant count is 20.";
    validation.className = "error";
  } else if (!entries.every((entry) => Number.isInteger(entry.bps) && entry.bps > 0)) {
    validation.textContent = "Allocations must be positive integers.";
    validation.className = "error";
  } else if (total !== 10_000) {
    validation.textContent = `Allocations total ${total}; expected 10,000 basis points.`;
    validation.className = "error";
  } else if (entries.some((entry) => !/^[0-9a-f]{56}$/i.test(entry.payment) || !/^[0-9a-f]{56}$/i.test(entry.stake))) {
    validation.textContent = "Participant payment and stake key hashes must be 28-byte hex values.";
    validation.className = "error";
  } else {
    validation.textContent = "Agreement terms pass the client-side allocation checks.";
    validation.className = "success";
  }
});
