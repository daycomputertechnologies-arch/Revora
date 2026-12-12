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

export async function connectWallet(name: string): Promise<ConnectedWallet> {
  const wallet = await BrowserWallet.enable(name);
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
