use aiken/crypto.{VerificationKeyHash}
use cardano/assets.{AssetName, PolicyId}

pub type AgreementPhase {
  Active
  Completed
}

pub type Participant {
  payment_key_hash: VerificationKeyHash,
  stake_key_hash: VerificationKeyHash,
  allocation_bps: Int,
  paid: Int,
}

pub type AgreementDatum {
  agreement_nft_policy: PolicyId,
  agreement_nft_name: AssetName,
  creator_payment_key_hash: VerificationKeyHash,
  creator_stake_key_hash: VerificationKeyHash,
  participants: List<Participant>,
  phase: AgreementPhase,
  claim_start: Int,
  claim_expiry: Int,
  deposited: Int,
  reserve: Int,
  metadata_hash: Option<ByteArray>,
}

pub type AgreementRedeemer {
  Fund
  Distribute { participant_indices: List<Int> }
  Claim { participant_index: Int }
  Cancel
  Sweep
}

pub type AgreementMintRedeemer {
  MintAgreement
  BurnAgreement
}
