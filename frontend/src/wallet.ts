import { BrowserWallet, deserializeAddress } from "@meshsdk/core";

export type ConnectedWallet = {
  name: string;
  wallet: BrowserWallet;
  address: string;
  paymentKeyHash: string;
  stakeKeyHash: string;
  networkId: number;
};

export function listWallets(): { name: string; displayName: string; icon: string }[] {
  return BrowserWallet.getInstalledWallets().map((wallet) => ({
    name: wallet.id,
    displayName: wallet.name,
    icon: wallet.icon,
  }));
}

function walletEnableHint(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  // Eternl returns code -2 "no account set" when no account is active/selected,
  // the wallet is locked, or it is not on testnet.
  if (raw.includes('"code":-2') || raw.toLowerCase().includes("no account set")) {
    return "The wallet has no active account. Open the extension, unlock it, select an account, switch it to Preprod, then click Connect again.";
  }
  if (raw.toLowerCase().includes("not installed")) {
    return "Wallet not detected. Install or unlock the extension, then refresh the page.";
  }
  return raw;
}

export async function connectWallet(name: string): Promise<ConnectedWallet> {
  let wallet: BrowserWallet;
  try {
    wallet = await BrowserWallet.enable(name);
  } catch (error) {
    throw new Error(walletEnableHint(error));
  }
  const address = await wallet.getChangeAddress();
  const networkId = await wallet.getNetworkId();

  let keyHashes: ReturnType<typeof deserializeAddress>;
  try {
    keyHashes = deserializeAddress(address);
  } catch {
    throw new Error("Wallet returned an invalid change address");
  }
  if (!keyHashes.pubKeyHash) {
    throw new Error("Wallet change address has no payment key hash");
  }
  if (!keyHashes.stakeCredentialHash) {
    throw new Error(
      "Wallet change address has no stake credential. Use a base address wallet.",
    );
  }

  return {
    name,
    wallet,
    address,
    paymentKeyHash: keyHashes.pubKeyHash,
    stakeKeyHash: keyHashes.stakeCredentialHash,
    networkId,
  };
}
