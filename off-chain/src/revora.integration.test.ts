import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { deserializeAddress, MeshWallet, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./contract.js";
import { resolveNetwork, waitForTx, waitUntil } from "./node.js";
import {
  decodeAgreementState,
  MIN_CLAIM_WINDOW_MS,
  RevoraContract,
} from "./revora.js";

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function newWallet(provider: YaciProvider): Promise<MeshWallet> {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  return wallet;
}

async function keysOf(wallet: MeshWallet) {
  const address = await wallet.getChangeAddress();
  const decoded = deserializeAddress(address);
  return {
    address,
    paymentKeyHash: decoded.pubKeyHash,
    stakeKeyHash: decoded.stakeCredentialHash,
  };
}

async function poll<T>(
  fn: () => Promise<T>,
  ok: (value: T) => boolean,
  tries = 60,
  ms = 1000,
): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(ms);
  }
  throw new Error("timed out waiting for the devnet");
}

async function signAndSubmit(built: {
  sign: () => Promise<unknown>;
  submit: () => Promise<unknown>;
  txHash: string;
}): Promise<string> {
  await built.sign();
  await built.submit();
  return built.txHash;
}

(canRun ? describe : describe.skip)("REVORA on a Yaci devnet", () => {
  it("creates, funds, distributes, claims, and cancels agreements", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);
    const creator = await newWallet(provider);
    const alice = await newWallet(provider);
    const bob = await newWallet(provider);

    const creatorKeys = await keysOf(creator);
    await provider.addressTopup(creatorKeys.address, "10");
    await provider.addressTopup(creatorKeys.address, "10000");
    await provider.addressTopup(creatorKeys.address, "10000");
    await poll(
      () => provider.fetchAddressUTxOs(creatorKeys.address),
      (utxos) => utxos.length >= 3,
    );

    const network = await resolveNetwork(
      {
        network: "preview",
        networkId: 0,
        provider: { kind: "yaci", url: indexerUrl, adminUrl },
        mnemonic: [],
      },
      provider,
    );
    const contract = new RevoraContract({ provider, network, wallet: creator });

    const aliceKeys = await keysOf(alice);
    const bobKeys = await keysOf(bob);
    await provider.addressTopup(bobKeys.address, "10");
    await poll(
      () => provider.fetchAddressUTxOs(bobKeys.address),
      (utxos) => utxos.length >= 1,
    );
    const claimStart = Date.now() + 20_000;
    const claimExpiry = claimStart + MIN_CLAIM_WINDOW_MS;
    const reserve = 5_000_000n;

    const create = await contract.createAgreementWithSeed(creator, {
      creatorPaymentKeyHash: creatorKeys.paymentKeyHash,
      creatorStakeKeyHash: creatorKeys.stakeKeyHash,
      participants: [
        {
          paymentKeyHash: aliceKeys.paymentKeyHash,
          stakeKeyHash: aliceKeys.stakeKeyHash,
          allocationBps: 5_000,
        },
        {
          paymentKeyHash: bobKeys.paymentKeyHash,
          stakeKeyHash: bobKeys.stakeKeyHash,
          allocationBps: 5_000,
        },
      ],
      claimStart,
      claimExpiry,
      reserve,
    });
    await signAndSubmit(create.built);
    await waitForTx(provider, create.built.txHash, create.scripts.agreementAddress);

    const created = await contract.findAgreementUtxos(create.seedUtxo);
    expect(created).toHaveLength(1);
    const createdState = decodeAgreementState(created[0].output.plutusData!);
    expect(createdState.phase).toBe("Active");
    expect(createdState.deposited).toBe(0n);
    expect(createdState.reserve).toBe(reserve);

    const fund = await contract.fundAgreement(
      creator,
      create.seedUtxo,
      created[0],
      100_000_000n,
    );
    await signAndSubmit(fund);
    await waitForTx(provider, fund.txHash, create.scripts.agreementAddress);

    const funded = (await contract.findAgreementUtxos(create.seedUtxo))[0];
    const fundedState = decodeAgreementState(funded.output.plutusData!);
    expect(fundedState.deposited).toBe(100_000_000n);
    expect(funded.output.amount.find((a) => a.unit === "lovelace")?.quantity).toBe(
      (reserve + 100_000_000n).toString(),
    );

    await waitUntil(provider, claimStart);

    const distribute = await contract.distributeAgreement(
      creator,
      create.seedUtxo,
      funded,
      [0],
    );
    await signAndSubmit(distribute);
    await waitForTx(provider, distribute.txHash, create.scripts.agreementAddress);

    const distributed = (await contract.findAgreementUtxos(create.seedUtxo))[0];
    const distributedState = decodeAgreementState(distributed.output.plutusData!);
    expect(distributedState.phase).toBe("Active");
    expect(distributedState.participants.map((p) => p.paid)).toEqual([
      50_000_000n,
      0n,
    ]);
    expect(distributed.output.amount.find((a) => a.unit === "lovelace")?.quantity).toBe(
      (reserve + 50_000_000n).toString(),
    );

    const claim = await contract.claimAgreement(
      bob,
      create.seedUtxo,
      distributed,
      1,
    );
    await signAndSubmit(claim);
    await waitForTx(provider, claim.txHash, create.scripts.agreementAddress);

    const claimed = (await contract.findAgreementUtxos(create.seedUtxo))[0];
    const claimedState = decodeAgreementState(claimed.output.plutusData!);
    expect(claimedState.phase).toBe("Completed");
    expect(claimedState.participants.map((p) => p.paid)).toEqual([
      50_000_000n,
      50_000_000n,
    ]);
    expect(claimed.output.amount.find((a) => a.unit === "lovelace")?.quantity).toBe(
      reserve.toString(),
    );

    const cancelClaimStart = Date.now() + 300_000;
    const cancel = await contract.createAgreementWithSeed(creator, {
      creatorPaymentKeyHash: creatorKeys.paymentKeyHash,
      creatorStakeKeyHash: creatorKeys.stakeKeyHash,
      participants: [
        {
          paymentKeyHash: aliceKeys.paymentKeyHash,
          stakeKeyHash: aliceKeys.stakeKeyHash,
          allocationBps: 10_000,
        },
      ],
      claimStart: cancelClaimStart,
      claimExpiry: cancelClaimStart + MIN_CLAIM_WINDOW_MS,
      reserve,
    });
    await signAndSubmit(cancel.built);
    await waitForTx(provider, cancel.built.txHash, cancel.scripts.agreementAddress);

    const cancelAgreement = (await contract.findAgreementUtxos(cancel.seedUtxo))[0];
    const cancelled = await contract.cancelAgreement(
      creator,
      cancel.seedUtxo,
      cancelAgreement,
    );
    await signAndSubmit(cancelled);
    await waitForTx(provider, cancelled.txHash);

    const afterCancel = await poll(
      () => contract.findAgreementUtxos(cancel.seedUtxo),
      (utxos) => utxos.length === 0,
      30,
      2000,
    );
    expect(afterCancel).toHaveLength(0);
  }, 600_000);
});
