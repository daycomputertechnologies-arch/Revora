use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/interval
use cardano/address
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
  placeholder,
}
use agreement_types.{
  Active, AgreementDatum, AgreementMintRedeemer,
  AgreementRedeemer, Completed, Participant, BurnAgreement,
  MintAgreement, Fund, Distribute, Claim, Cancel, Sweep,
}

pub const agreement_asset_name = #"5245564f52415f41475245454d454e54"
pub const minimum_participant_lovelace = 2_000_000
pub const minimum_claim_window = 2_592_000_000
pub const basis_points = 10_000
pub const maximum_participants = 20

fn only_ada(value: assets.Assets) -> Bool {
  list.length(assets.flatten(value)) == 1
}

fn only_ada_and_nft(
  value: assets.Assets,
  policy_id: assets.PolicyId,
  asset_name: assets.AssetName,
) -> Bool {
  assets.quantity_of(value, policy_id, asset_name) == 1
    && list.length(assets.flatten(value)) == 2
}

fn creator_address(datum: AgreementDatum) -> address.Address {
  address.from_verification_key(datum.creator_payment_key_hash)
    |> address.with_delegation_key(datum.creator_stake_key_hash)
}

fn participant_address(participant: Participant) -> address.Address {
  address.from_verification_key(participant.payment_key_hash)
    |> address.with_delegation_key(participant.stake_key_hash)
}

fn entitlement(datum: AgreementDatum, participant: Participant) -> Int {
  datum.deposited * participant.allocation_bps / basis_points
}

fn outstanding(datum: AgreementDatum, participant: Participant) -> Int {
  entitlement(datum, participant) - participant.paid
}

fn sum_outstanding(
  datum: AgreementDatum,
  participants: List<Participant>,
) -> Int {
  list.foldl(
    participants,
    0,
    fn(participant, total) {
      total + outstanding(datum, participant)
    },
  )
}

fn residual(datum: AgreementDatum) -> Int {
  let allocated =
    list.foldl(
      datum.participants,
      0,
      fn(participant, total) {
        total + entitlement(datum, participant)
      },
    )
  datum.deposited - allocated
}

fn all_allocations_valid(participants: List<Participant>) -> Bool {
  let count = list.length(participants)
  let total =
    list.foldl(
      participants,
      0,
      fn(participant, sum) { sum + participant.allocation_bps },
    )
  let each_positive =
    list.all(
      participants,
      fn(participant) { participant.allocation_bps > 0 },
    )
  count > 0
    && count <= maximum_participants
    && total == basis_points
    && each_positive
}

fn unique_addresses(participants: List<Participant>) -> Bool {
  list.indexed_map(
    participants,
    fn(index, participant) {
      list.indexed_map(
        participants,
        fn(other_index, other) {
          index == other_index
            || !(participant.payment_key_hash == other.payment_key_hash
              && participant.stake_key_hash == other.stake_key_hash)
        },
      )
        |> list.all(fn(result) { result })
    },
  )
    |> list.all(fn(result) { result })
}

fn state_outputs_at(
  outputs: List<Output>,
  state_address: address.Address,
) -> List<Output> {
  list.filter(
    outputs,
    fn(output) { output.address == state_address },
  )
}

fn holds_agreement_token(
  value: assets.Assets,
  asset_name: assets.AssetName,
) -> Bool {
  list.any(
    assets.flatten(value),
    fn(token) {
      let (_, token_name, quantity) = token
      token_name == asset_name && quantity > 0
    },
  )
}

fn agreement_input_count(
  tx: Transaction,
  asset_name: assets.AssetName,
) -> Int {
  list.foldl(
    tx.inputs,
    0,
    fn(input, total) {
      if holds_agreement_token(input.output.value, asset_name) {
        total + 1
      } else {
        total
      }
    },
  )
}

fn paid_bounds_valid(datum: AgreementDatum) -> Bool {
  list.all(
    datum.participants,
    fn(participant) {
      participant.paid >= 0
        && participant.paid <= entitlement(datum, participant)
    },
  )
}

fn inline_agreement(output: Output) -> Option<AgreementDatum> {
  when output.datum is {
    InlineDatum(data) -> {
      expect datum: AgreementDatum = data
      Some(datum)
    }
    _ -> None
  }
}

fn same_participant_terms(
  old: List<Participant>,
  next: List<Participant>,
) -> Bool {
  list.length(old) == list.length(next)
    && (list.indexed_map(
      old,
      fn(index, participant) {
        when list.at(next, index) is {
          Some(other) ->
            participant.payment_key_hash == other.payment_key_hash
              && participant.stake_key_hash == other.stake_key_hash
              && participant.allocation_bps == other.allocation_bps
          None -> False
        }
      },
    )
      |> list.all(fn(result) { result }))
}

fn immutable_terms(old: AgreementDatum, next: AgreementDatum) -> Bool {
  old.agreement_nft_policy == next.agreement_nft_policy
    && old.agreement_nft_name == next.agreement_nft_name
    && old.creator_payment_key_hash == next.creator_payment_key_hash
    && old.creator_stake_key_hash == next.creator_stake_key_hash
    && old.claim_start == next.claim_start
    && old.claim_expiry == next.claim_expiry
    && old.reserve == next.reserve
    && old.metadata_hash == next.metadata_hash
    && same_participant_terms(old.participants, next.participants)
}

fn has_duplicate_index(indices: List<Int>, size: Int) -> Bool {
  list.any(
    indices,
    fn(index) {
      index < 0
        || index >= size
        || list.length(
          list.filter(indices, fn(other) { other == index }),
        ) > 1
    },
  )
}

fn validate_participant_outputs(
  outputs: List<Output>,
  datum: AgreementDatum,
  indices: List<Int>,
) -> Bool {
  list.all(
    indices,
    fn(index) {
      expect Some(participant) = list.at(datum.participants, index)
      let amount = outstanding(datum, participant)
      let matching_outputs =
        list.filter(
          outputs,
          fn(output) {
            output.address == participant_address(participant)
              && assets.lovelace_of(output.value) == amount
              && only_ada(output.value)
              && output.datum == NoDatum
          },
        )
      amount >= minimum_participant_lovelace
        && list.length(matching_outputs) == 1
    },
  )
}

fn mint_burned(
  tx: Transaction,
  policy_id: assets.PolicyId,
  asset_name: assets.AssetName,
) -> Bool {
  let minted =
    tx.mint
      |> assets.tokens(policy_id)
      |> dict.to_pairs()
  when minted is {
    [pair] -> {
      let Pair(name, quantity) = pair
      name == asset_name && quantity == -1
    }
    _ -> False
  }
}

fn validate_minted_agreement_output(
  outputs: List<Output>,
  policy_id: assets.PolicyId,
  asset_name: assets.AssetName,
  agreement_address: address.Address,
) -> Bool {
  let nft_outputs =
    list.filter(
      outputs,
      fn(output) {
        assets.quantity_of(output.value, policy_id, asset_name) == 1
      },
    )
  when nft_outputs is {
    [single_output] -> {
      assets.quantity_of(single_output.value, policy_id, asset_name) == 1
        && single_output.address == agreement_address
        && list.length(assets.flatten(single_output.value)) == 2
        && when single_output.datum is {
          InlineDatum(data) -> {
            expect datum: AgreementDatum = data
            and {
              datum.agreement_nft_policy == policy_id,
              datum.agreement_nft_name == asset_name,
              datum.phase == Active,
              datum.reserve >= 0,
              datum.deposited == 0,
              datum.claim_expiry - datum.claim_start >= minimum_claim_window,
              all_allocations_valid(datum.participants),
              unique_addresses(datum.participants),
              paid_bounds_valid(datum),
              assets.lovelace_of(single_output.value) >= minimum_participant_lovelace,
              assets.lovelace_of(single_output.value)
                == datum.reserve
                  + sum_outstanding(datum, datum.participants)
                  + residual(datum),
            }
          }
          _ -> False
        }
    }
    _ -> False
  }
}

validator agreement(
  _seed: OutputReference,
  agreement_name: assets.AssetName,
) {
  spend(
    datum: Option<AgreementDatum>,
    redeemer: AgreementRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(input_datum) = datum
    expect Some(state_input) =
      tx.inputs |> transaction.find_input(own_ref)
    let state_address = state_input.output.address
    let input_value = state_input.output.value
    and {
      input_datum.agreement_nft_name == agreement_name,
      only_ada_and_nft(
        input_value,
        input_datum.agreement_nft_policy,
        input_datum.agreement_nft_name,
      ),
      all_allocations_valid(input_datum.participants),
      unique_addresses(input_datum.participants),
      paid_bounds_valid(input_datum),
      agreement_input_count(tx, agreement_name) == 1,
      input_datum.reserve >= 0,
      input_datum.deposited >= 0,
      when redeemer is {
        Fund -> {
          let next_outputs = state_outputs_at(tx.outputs, state_address)
          expect Some(next_output) = list.head(next_outputs)
          expect Some(next_datum) = inline_agreement(next_output)
          and {
            list.length(next_outputs) == 1,
            interval.is_entirely_before(tx.validity_range, input_datum.claim_start),
            list.has(tx.extra_signatories, input_datum.creator_payment_key_hash),
            input_datum.phase == Active,
            only_ada_and_nft(
              next_output.value,
              input_datum.agreement_nft_policy,
              input_datum.agreement_nft_name,
            ),
            immutable_terms(input_datum, next_datum),
            paid_bounds_valid(next_datum),
            next_datum.phase == Active,
            next_datum.participants == input_datum.participants,
            next_datum.deposited > input_datum.deposited,
            assets.lovelace_of(next_output.value)
              == next_datum.reserve
                + sum_outstanding(next_datum, next_datum.participants)
                + residual(next_datum),
          }
        }
        Distribute { participant_indices } -> {
          let next_outputs = state_outputs_at(tx.outputs, state_address)
          expect Some(next_output) = list.head(next_outputs)
          expect Some(next_datum) = inline_agreement(next_output)
          expect interval.Finite(low) =
            tx.validity_range.lower_bound.bound_type
          let old_outstanding =
            sum_outstanding(input_datum, input_datum.participants)
          let new_outstanding =
            sum_outstanding(next_datum, next_datum.participants)
          let payments = paid_by_indices(input_datum, participant_indices)
          and {
            list.length(next_outputs) == 1,
            list.length(participant_indices) > 0,
            !has_duplicate_index(
              participant_indices,
              list.length(input_datum.participants),
            ),
            low >= input_datum.claim_start,
            interval.is_entirely_before(
              tx.validity_range,
              input_datum.claim_expiry,
            ),
            list.has(tx.extra_signatories, input_datum.creator_payment_key_hash),
            input_datum.phase == Active,
            validate_participant_outputs(
              tx.outputs,
              input_datum,
              participant_indices,
            ),
            only_ada_and_nft(
              next_output.value,
              input_datum.agreement_nft_policy,
              input_datum.agreement_nft_name,
            ),
            immutable_terms(input_datum, next_datum),
            paid_bounds_valid(next_datum),
            next_datum.deposited == input_datum.deposited,
            next_datum.participants
              == update_paid_participants(input_datum, participant_indices),
            new_outstanding == (old_outstanding - payments),
            assets.lovelace_of(next_output.value)
              == next_datum.reserve
                + sum_outstanding(next_datum, next_datum.participants)
                + residual(next_datum),
            all_paid(input_datum, next_datum)
              == (next_datum.phase == Completed),
          }
        }
        Claim { participant_index } -> {
          expect Some(participant) =
            list.at(input_datum.participants, participant_index)
          let next_outputs = state_outputs_at(tx.outputs, state_address)
          expect Some(next_output) = list.head(next_outputs)
          expect Some(next_datum) = inline_agreement(next_output)
          expect interval.Finite(low) =
            tx.validity_range.lower_bound.bound_type
          and {
            participant_index >= 0
              && participant_index < list.length(input_datum.participants),
            list.length(next_outputs) == 1,
            low >= input_datum.claim_start,
            interval.is_entirely_before(
              tx.validity_range,
              input_datum.claim_expiry,
            ),
            list.has(tx.extra_signatories, participant.payment_key_hash),
            input_datum.phase == Active,
            validate_participant_outputs(
              tx.outputs,
              input_datum,
              [participant_index],
            ),
            only_ada_and_nft(
              next_output.value,
              input_datum.agreement_nft_policy,
              input_datum.agreement_nft_name,
            ),
            immutable_terms(input_datum, next_datum),
            paid_bounds_valid(next_datum),
            next_datum.deposited == input_datum.deposited,
            next_datum.participants
              == update_paid_participants(
                input_datum,
                [participant_index],
              ),
            assets.lovelace_of(next_output.value)
              == next_datum.reserve
                + sum_outstanding(next_datum, next_datum.participants)
                + residual(next_datum),
            all_paid(input_datum, next_datum)
              == (next_datum.phase == Completed),
          }
        }
        Cancel -> {
          let creator_outputs =
            list.filter(
              tx.outputs,
              fn(output) {
                output.address == creator_address(input_datum)
                  && assets.lovelace_of(output.value)
                    == assets.lovelace_of(input_value)
                  && only_ada(output.value)
              },
            )
          and {
            interval.is_entirely_before(tx.validity_range, input_datum.claim_start),
            list.has(tx.extra_signatories, input_datum.creator_payment_key_hash),
            input_datum.phase == Active,
            mint_burned(tx, input_datum.agreement_nft_policy, input_datum.agreement_nft_name),
            list.length(creator_outputs) == 1,
          }
        }
        Sweep -> {
          let state_value =
            input_datum.reserve
              + sum_outstanding(input_datum, input_datum.participants)
              + residual(input_datum)
          let creator_outputs =
            list.filter(
              tx.outputs,
              fn(output) {
                output.address == creator_address(input_datum)
                  && assets.lovelace_of(output.value) == state_value
                  && only_ada(output.value)
              },
            )
          and {
            interval.is_entirely_after(tx.validity_range, input_datum.claim_expiry),
            assets.lovelace_of(input_value) == state_value,
            mint_burned(tx, input_datum.agreement_nft_policy, input_datum.agreement_nft_name),
            list.length(creator_outputs) == 1,
          }
        }
      },
    }
  }

  else(_) {
    fail
  }
}

fn update_paid_participants(
  old: AgreementDatum,
  indices: List<Int>,
) -> List<Participant> {
  list.indexed_map(
    old.participants,
    fn(index, participant) {
      if list.has(indices, index) {
        Participant { ..participant, paid: entitlement(old, participant) }
      } else {
        participant
      }
    },
  )
}

fn paid_by_indices(
  datum: AgreementDatum,
  indices: List<Int>,
) -> Int {
  list.foldl(
    indices,
    0,
    fn(index, total) {
      expect Some(participant) = list.at(datum.participants, index)
      total + outstanding(datum, participant)
    },
  )
}

fn all_paid(old: AgreementDatum, next: AgreementDatum) -> Bool {
  list.all(
    next.participants,
    fn(participant) {
      participant.paid == old.deposited * participant.allocation_bps / basis_points
    },
  )
}

validator agreement_mint(
  seed: OutputReference,
  agreement_name: assets.AssetName,
  spend_script_hash: ScriptHash,
) {
  mint(redeemer: AgreementMintRedeemer, policy_id: assets.PolicyId, tx: Transaction) {
    expect [Pair(asset_name, quantity)] =
      tx.mint
        |> assets.tokens(policy_id)
        |> dict.to_pairs()
    when redeemer is {
      MintAgreement ->
        quantity == 1
          && asset_name == agreement_name
          && list.has(tx.inputs |> list.map(fn(input) { input.output_reference }), seed)
          && validate_minted_agreement_output(
            tx.outputs,
            policy_id,
            agreement_name,
            address.from_script(spend_script_hash),
          )
      BurnAgreement ->
        quantity == -1 && asset_name == agreement_name
    }
  }

  else(_) {
    fail
  }
}

fn mock_ref(index: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
    output_index: index,
  }
}

fn mock_participant(payment: Int, stake: Int, bps: Int) -> Participant {
  Participant {
    payment_key_hash:
      if payment == 1 {
        #"11111111111111111111111111111111111111111111111111111111"
      } else {
        #"22222222222222222222222222222222222222222222222222222222"
      },
    stake_key_hash:
      if stake == 1 {
        #"33333333333333333333333333333333333333333333333333333333"
      } else {
        #"44444444444444444444444444444444444444444444444444444444"
      },
    allocation_bps: bps,
    paid: 0,
  }
}

test allocation_total_succeeds() {
  all_allocations_valid([
    mock_participant(1, 1, 5_000),
    mock_participant(2, 2, 3_000),
    mock_participant(2, 1, 2_000),
  ])
}

test allocation_total_below_100_percent_fails() {
  !all_allocations_valid([
    mock_participant(1, 1, 5_000),
    mock_participant(2, 2, 3_000),
  ])
}

test allocation_zero_fails() {
  !all_allocations_valid([
    mock_participant(1, 1, 0),
  ])
}

test duplicate_participant_address_fails() {
  !unique_addresses([
    mock_participant(1, 1, 5_000),
    mock_participant(1, 1, 5_000),
  ])
}

test residual_rounding_succeeds() {
  let datum =
    AgreementDatum {
      agreement_nft_policy:
        #"00000000000000000000000000000000000000000000000000000000",
      agreement_nft_name: agreement_asset_name,
      creator_payment_key_hash:
        #"55555555555555555555555555555555555555555555555555555555",
      creator_stake_key_hash:
        #"66666666666666666666666666666666666666666666666666666666",
      participants: [
        mock_participant(1, 1, 5_000),
        mock_participant(2, 2, 3_000),
        mock_participant(2, 1, 2_000),
      ],
      phase: Active,
      claim_start: 10,
      claim_expiry: 20,
      deposited: 175_000_001,
      reserve: 5_000_000,
      metadata_hash: None,
    }
  residual(datum) == 1
}

test mint_agreement_succeeds() {
  let seed = mock_ref(0)
  let policy =
    #"77777777777777777777777777777777777777777777777777777777"
  let agreement_address = mock_agreement_address()
  let datum =
    AgreementDatum {
      agreement_nft_policy: policy,
      agreement_nft_name: agreement_asset_name,
      creator_payment_key_hash:
        #"55555555555555555555555555555555555555555555555555555555",
      creator_stake_key_hash:
        #"66666666666666666666666666666666666666666666666666666666",
      participants: [
        mock_participant(1, 1, 5_000),
        mock_participant(2, 2, 3_000),
        mock_participant(2, 1, 2_000),
      ],
      phase: Active,
      claim_start: 1_000,
      claim_expiry: 2_592_001_000,
      deposited: 0,
      reserve: 5_000_000,
      metadata_hash: None,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        Input {
          output_reference: seed,
          output:
            Output {
              address:
                address.from_verification_key(
                  #"88888888888888888888888888888888888888888888888888888888",
                ),
              value: assets.zero,
              datum: NoDatum,
              reference_script: None,
            },
        },
      ],
      outputs: [
        Output {
          address: agreement_address,
          value:
            assets.from_lovelace(5_000_000)
              |> assets.add(policy, agreement_asset_name, 1),
          datum: InlineDatum(datum),
          reference_script: None,
        },
      ],
      mint: assets.from_asset(policy, agreement_asset_name, 1),
    }
  agreement_mint.mint(seed, agreement_asset_name, mock_spend_hash(), MintAgreement, policy, tx)
}

test mint_agreement_without_state_output_fails() fail {
  let seed = mock_ref(0)
  let policy =
    #"77777777777777777777777777777777777777777777777777777777"
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        Input {
          output_reference: seed,
          output:
            Output {
              address:
                address.from_verification_key(
                  #"88888888888888888888888888888888888888888888888888888888",
                ),
              value: assets.zero,
              datum: NoDatum,
              reference_script: None,
            },
        },
      ],
      mint: assets.from_asset(policy, agreement_asset_name, 1),
    }
  agreement_mint.mint(seed, agreement_asset_name, mock_spend_hash(), MintAgreement, policy, tx)
}

test mint_wrong_quantity_fails() fail {
  let seed = mock_ref(0)
  let policy =
    #"77777777777777777777777777777777777777777777777777777777"
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        Input {
          output_reference: seed,
          output:
            Output {
              address:
                address.from_verification_key(
                  #"88888888888888888888888888888888888888888888888888888888",
                ),
              value: assets.zero,
              datum: NoDatum,
              reference_script: None,
            },
        },
      ],
      mint: assets.from_asset(policy, agreement_asset_name, 2),
    }
  agreement_mint.mint(seed, agreement_asset_name, mock_spend_hash(), MintAgreement, policy, tx)
}

fn mock_spend_hash() -> ScriptHash {
  #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}

fn mock_agreement_address() -> address.Address {
  address.from_script(mock_spend_hash())
}

fn mock_valid_datum() -> AgreementDatum {
  AgreementDatum {
    agreement_nft_policy:
      #"77777777777777777777777777777777777777777777777777777777",
    agreement_nft_name: agreement_asset_name,
    creator_payment_key_hash:
      #"55555555555555555555555555555555555555555555555555555555",
    creator_stake_key_hash:
      #"66666666666666666666666666666666666666666666666666666666",
    participants: [
      mock_participant(1, 1, 5_000),
      mock_participant(2, 2, 3_000),
      mock_participant(2, 1, 2_000),
    ],
    phase: Active,
    claim_start: 100,
    claim_expiry: 200,
    deposited: 175_000_001,
    reserve: 5_000_000,
    metadata_hash: None,
  }
}

fn mock_state_input() -> Input {
  Input {
    output_reference: mock_ref(0),
    output: Output {
      address: mock_agreement_address(),
      value:
        assets.from_lovelace(180_000_001)
          |> assets.add(
            #"77777777777777777777777777777777777777777777777777777777",
            agreement_asset_name,
            1,
          ),
      datum: InlineDatum(mock_valid_datum()),
      reference_script: None,
    },
  }
}

fn mock_tx_with_state_input() -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [mock_state_input()],
  }
}

test fund_succeeds() {
  let tx =
    Transaction {
      ..mock_tx_with_state_input(),
      validity_range: interval.entirely_before(99),
      extra_signatories:
        [#"55555555555555555555555555555555555555555555555555555555"],
      outputs: [
        Output {
          address: mock_agreement_address(),
          value:
            assets.from_lovelace(205_000_001)
              |> assets.add(
                #"77777777777777777777777777777777777777777777777777777777",
                agreement_asset_name,
                1,
              ),
          datum: InlineDatum(
            AgreementDatum {
              ..mock_valid_datum(),
              deposited: 200_000_001,
            },
          ),
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(mock_valid_datum()),
    Fund,
    mock_ref(0),
    tx,
  )
}

test fund_at_or_after_claim_start_fails() fail {
  let tx =
    Transaction {
      ..mock_tx_with_state_input(),
      validity_range: interval.between(99, 100),
      extra_signatories:
        [#"55555555555555555555555555555555555555555555555555555555"],
      outputs: [
        Output {
          address: mock_agreement_address(),
          value:
            assets.from_lovelace(200_000_001)
              |> assets.add(
                #"77777777777777777777777777777777777777777777777777777777",
                agreement_asset_name,
                1,
              ),
          datum: InlineDatum(
            AgreementDatum {
              ..mock_valid_datum(),
              deposited: 200_000_001,
            },
          ),
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(mock_valid_datum()),
    Fund,
    mock_ref(0),
    tx,
  )
}

test fund_without_creator_signature_fails() fail {
  let tx =
    Transaction {
      ..mock_tx_with_state_input(),
      validity_range: interval.entirely_before(99),
      extra_signatories: [],
      outputs: [
        Output {
          address: mock_agreement_address(),
          value:
            assets.from_lovelace(200_000_001)
              |> assets.add(
                #"77777777777777777777777777777777777777777777777777777777",
                agreement_asset_name,
                1,
              ),
          datum: InlineDatum(
            AgreementDatum {
              ..mock_valid_datum(),
              deposited: 200_000_001,
            },
          ),
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(mock_valid_datum()),
    Fund,
    mock_ref(0),
    tx,
  )
}

test distribute_succeeds() {
  let next_datum =
    AgreementDatum {
      ..mock_valid_datum(),
      participants: [
        Participant {
          ..mock_participant(1, 1, 5_000),
          paid: 87_500_000,
        },
        Participant {
          ..mock_participant(2, 2, 3_000),
          paid: 52_500_000,
        },
        mock_participant(2, 1, 2_000),
      ],
    }
  let tx =
    Transaction {
      ..mock_tx_with_state_input(),
      validity_range: interval.between(100, 199),
      extra_signatories:
        [#"55555555555555555555555555555555555555555555555555555555"],
      outputs: [
        Output {
          address: mock_agreement_address(),
          value:
            assets.from_lovelace(40_000_001)
              |> assets.add(
                #"77777777777777777777777777777777777777777777777777777777",
                agreement_asset_name,
                1,
              ),
          datum: InlineDatum(next_datum),
          reference_script: None,
        },
        Output {
          address: participant_address(mock_participant(1, 1, 5_000)),
          value: assets.from_lovelace(87_500_000),
          datum: NoDatum,
          reference_script: None,
        },
        Output {
          address: participant_address(mock_participant(2, 2, 3_000)),
          value: assets.from_lovelace(52_500_000),
          datum: NoDatum,
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(mock_valid_datum()),
    Distribute { participant_indices: [0, 1] },
    mock_ref(0),
    tx,
  )
}

test claim_succeeds() {
  let next_datum =
    AgreementDatum {
      ..mock_valid_datum(),
      participants: [
        Participant {
          ..mock_participant(1, 1, 5_000),
          paid: 87_500_000,
        },
        mock_participant(2, 2, 3_000),
        mock_participant(2, 1, 2_000),
      ],
    }
  let tx =
    Transaction {
      ..mock_tx_with_state_input(),
      validity_range:
        interval.between(100, 199),
      extra_signatories:
        [#"11111111111111111111111111111111111111111111111111111111"],
      outputs: [
        Output {
          address: mock_agreement_address(),
          value:
            assets.from_lovelace(92_500_001)
              |> assets.add(
                #"77777777777777777777777777777777777777777777777777777777",
                agreement_asset_name,
                1,
              ),
          datum: InlineDatum(next_datum),
          reference_script: None,
        },
        Output {
          address: participant_address(mock_participant(1, 1, 5_000)),
          value: assets.from_lovelace(87_500_000),
          datum: NoDatum,
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(mock_valid_datum()),
    Claim { participant_index: 0 },
    mock_ref(0),
    tx,
  )
}

test cancel_succeeds() {
  let tx =
    Transaction {
      ..mock_tx_with_state_input(),
      validity_range: interval.entirely_before(99),
      extra_signatories:
        [#"55555555555555555555555555555555555555555555555555555555"],
      mint:
        assets.from_asset(
          #"77777777777777777777777777777777777777777777777777777777",
          agreement_asset_name,
          -1,
        ),
      outputs: [
        Output {
          address: creator_address(mock_valid_datum()),
          value: assets.from_lovelace(180_000_001),
          datum: NoDatum,
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(mock_valid_datum()),
    Cancel,
    mock_ref(0),
    tx,
  )
}

test sweep_succeeds() {
  let completed_datum =
    AgreementDatum {
      ..mock_valid_datum(),
      participants: [
        Participant {
          ..mock_participant(1, 1, 5_000),
          paid: 87_500_000,
        },
        Participant {
          ..mock_participant(2, 2, 3_000),
          paid: 52_500_000,
        },
        Participant {
          ..mock_participant(2, 1, 2_000),
          paid: 35_000_000,
        },
      ],
      phase: Completed,
    }
  let state_input =
    Input {
      output_reference: mock_ref(0),
      output: Output {
        address: mock_agreement_address(),
        value:
          assets.from_lovelace(5_000_001)
            |> assets.add(
              #"77777777777777777777777777777777777777777777777777777777",
              agreement_asset_name,
              1,
            ),
        datum: InlineDatum(completed_datum),
        reference_script: None,
      },
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [state_input],
      validity_range: interval.entirely_after(200),
      mint:
        assets.from_asset(
          #"77777777777777777777777777777777777777777777777777777777",
          agreement_asset_name,
          -1,
        ),
      outputs: [
        Output {
          address: creator_address(completed_datum),
          value: assets.from_lovelace(5_000_001),
          datum: NoDatum,
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(completed_datum),
    Sweep,
    mock_ref(0),
    tx,
  )
}

test sweep_before_claim_expiry_fails() fail {
  let tx =
    Transaction {
      ..mock_tx_with_state_input(),
      validity_range: interval.entirely_before(199),
      outputs: [
        Output {
          address: creator_address(mock_valid_datum()),
          value: assets.from_lovelace(180_000_001),
          datum: NoDatum,
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(mock_valid_datum()),
    Sweep,
    mock_ref(0),
    tx,
  )
}

test duplicate_participant_output_rejected() fail {
  let next_datum =
    AgreementDatum {
      ..mock_valid_datum(),
      participants: [
        Participant {
          ..mock_participant(1, 1, 5_000),
          paid: 87_500_000,
        },
        Participant {
          ..mock_participant(2, 2, 3_000),
          paid: 52_500_000,
        },
        mock_participant(2, 1, 2_000),
      ],
    }
  let participant_addr =
    participant_address(mock_participant(1, 1, 5_000))
  let tx =
    Transaction {
      ..mock_tx_with_state_input(),
      validity_range: interval.between(100, 199),
      extra_signatories:
        [#"55555555555555555555555555555555555555555555555555555555"],
      outputs: [
        Output {
          address: mock_agreement_address(),
          value:
            assets.from_lovelace(40_000_001)
              |> assets.add(
                #"77777777777777777777777777777777777777777777777777777777",
                agreement_asset_name,
                1,
              ),
          datum: InlineDatum(next_datum),
          reference_script: None,
        },
        Output {
          address: participant_addr,
          value: assets.from_lovelace(87_500_000),
          datum: NoDatum,
          reference_script: None,
        },
        Output {
          address: participant_addr,
          value: assets.from_lovelace(87_500_000),
          datum: NoDatum,
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(mock_valid_datum()),
    Distribute { participant_indices: [0] },
    mock_ref(0),
    tx,
  )
}

test multiple_state_outputs_rejected() fail {
  let next_datum =
    AgreementDatum {
      ..mock_valid_datum(),
      participants: [
        Participant {
          ..mock_participant(1, 1, 5_000),
          paid: 87_500_000,
        },
        Participant {
          ..mock_participant(2, 2, 3_000),
          paid: 52_500_000,
        },
        mock_participant(2, 1, 2_000),
      ],
    }
  let tx =
    Transaction {
      ..mock_tx_with_state_input(),
      validity_range: interval.between(100, 199),
      extra_signatories:
        [#"55555555555555555555555555555555555555555555555555555555"],
      outputs: [
        Output {
          address: mock_agreement_address(),
          value:
            assets.from_lovelace(40_000_001)
              |> assets.add(
                #"77777777777777777777777777777777777777777777777777777777",
                agreement_asset_name,
                1,
              ),
          datum: InlineDatum(next_datum),
          reference_script: None,
        },
        Output {
          address: mock_agreement_address(),
          value:
            assets.from_lovelace(40_000_001)
              |> assets.add(
                #"77777777777777777777777777777777777777777777777777777777",
                agreement_asset_name,
                1,
              ),
          datum: InlineDatum(next_datum),
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(mock_valid_datum()),
    Distribute { participant_indices: [0, 1] },
    mock_ref(0),
    tx,
  )
}

fn mock_mint_tx(
  policy: assets.PolicyId,
  datum: AgreementDatum,
  value: assets.Assets,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: mock_ref(0),
        output:
          Output {
            address: mock_agreement_address(),
            value: assets.zero,
            datum: NoDatum,
            reference_script: None,
          },
      },
    ],
    outputs: [
      Output {
        address: mock_agreement_address(),
        value,
        datum: InlineDatum(datum),
        reference_script: None,
      },
    ],
    mint: assets.from_asset(policy, agreement_asset_name, 1),
  }
}

fn mock_creation_datum(policy: assets.PolicyId) -> AgreementDatum {
  AgreementDatum {
    ..mock_valid_datum(),
    agreement_nft_policy: policy,
    claim_start: 1_000,
    claim_expiry: 2_592_001_000,
    deposited: 0,
    reserve: 5_000_000,
  }
}

fn mock_creation_value(policy: assets.PolicyId) -> assets.Assets {
  assets.from_lovelace(5_000_000)
    |> assets.add(policy, agreement_asset_name, 1)
}

test mint_invalid_allocations_fails() fail {
  let policy =
    #"77777777777777777777777777777777777777777777777777777777"
  let datum =
    AgreementDatum {
      ..mock_creation_datum(policy),
      participants: [
        mock_participant(1, 1, 5_000),
        mock_participant(2, 2, 3_000),
      ],
    }
  agreement_mint.mint(
    mock_ref(0),
    agreement_asset_name,
    mock_spend_hash(),
    MintAgreement,
    policy,
    mock_mint_tx(policy, datum, mock_creation_value(policy)),
  )
}

test mint_wrong_datum_policy_fails() fail {
  let policy =
    #"77777777777777777777777777777777777777777777777777777777"
  let datum =
    AgreementDatum {
      ..mock_creation_datum(policy),
      agreement_nft_policy:
        #"99999999999999999999999999999999999999999999999999999999",
    }
  agreement_mint.mint(
    mock_ref(0),
    agreement_asset_name,
    mock_spend_hash(),
    MintAgreement,
    policy,
    mock_mint_tx(policy, datum, mock_creation_value(policy)),
  )
}

test mint_short_claim_window_fails() fail {
  let policy =
    #"77777777777777777777777777777777777777777777777777777777"
  let datum =
    AgreementDatum {
      ..mock_creation_datum(policy),
      claim_expiry: 1_001,
    }
  agreement_mint.mint(
    mock_ref(0),
    agreement_asset_name,
    mock_spend_hash(),
    MintAgreement,
    policy,
    mock_mint_tx(policy, datum, mock_creation_value(policy)),
  )
}

test participant_allocation_change_detected() {
  !same_participant_terms(
    [
      mock_participant(1, 1, 5_000),
      mock_participant(2, 2, 5_000),
    ],
    [
      mock_participant(1, 1, 6_000),
      mock_participant(2, 2, 4_000),
    ],
  )
}

test participant_paid_change_ignored() {
  same_participant_terms(
    [mock_participant(1, 1, 5_000)],
    [Participant { ..mock_participant(1, 1, 5_000), paid: 1 }],
  )
}

test fund_with_changed_paid_fails() fail {
  let next_datum =
    AgreementDatum {
      ..mock_valid_datum(),
      deposited: 200_000_001,
      participants: [
        Participant { ..mock_participant(1, 1, 5_000), paid: 1 },
        mock_participant(2, 2, 3_000),
        mock_participant(2, 1, 2_000),
      ],
    }
  let tx =
    Transaction {
      ..mock_tx_with_state_input(),
      validity_range: interval.entirely_before(99),
      extra_signatories:
        [#"55555555555555555555555555555555555555555555555555555555"],
      outputs: [
        Output {
          address: mock_agreement_address(),
          value:
            assets.from_lovelace(205_000_000)
              |> assets.add(
                #"77777777777777777777777777777777777777777777777777777777",
                agreement_asset_name,
                1,
              ),
          datum: InlineDatum(next_datum),
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(mock_valid_datum()),
    Fund,
    mock_ref(0),
    tx,
  )
}

test fund_with_two_agreement_inputs_fails() fail {
  let second_input =
    Input {
      output_reference: mock_ref(1),
      output: Output {
        address: mock_agreement_address(),
        value:
          assets.from_lovelace(180_000_001)
            |> assets.add(
              #"77777777777777777777777777777777777777777777777777777777",
              agreement_asset_name,
              1,
            ),
        datum: InlineDatum(mock_valid_datum()),
        reference_script: None,
      },
    }
  let tx =
    Transaction {
      ..mock_tx_with_state_input(),
      inputs: [mock_state_input(), second_input],
      validity_range: interval.entirely_before(99),
      extra_signatories:
        [#"55555555555555555555555555555555555555555555555555555555"],
      outputs: [
        Output {
          address: mock_agreement_address(),
          value:
            assets.from_lovelace(205_000_001)
              |> assets.add(
                #"77777777777777777777777777777777777777777777777777777777",
                agreement_asset_name,
                1,
              ),
          datum: InlineDatum(
            AgreementDatum {
              ..mock_valid_datum(),
              deposited: 200_000_001,
            },
          ),
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(mock_valid_datum()),
    Fund,
    mock_ref(0),
    tx,
  )
}

test distribute_unselected_negative_paid_fails() fail {
  let next_datum =
    AgreementDatum {
      ..mock_valid_datum(),
      participants: [
        Participant {
          ..mock_participant(1, 1, 5_000),
          paid: 87_500_000,
        },
        Participant {
          ..mock_participant(2, 2, 3_000),
          paid: -100,
        },
        Participant {
          ..mock_participant(2, 1, 2_000),
          paid: 100,
        },
      ],
    }
  let tx =
    Transaction {
      ..mock_tx_with_state_input(),
      validity_range: interval.between(100, 199),
      extra_signatories:
        [#"55555555555555555555555555555555555555555555555555555555"],
      outputs: [
        Output {
          address: mock_agreement_address(),
          value:
            assets.from_lovelace(92_500_001)
              |> assets.add(
                #"77777777777777777777777777777777777777777777777777777777",
                agreement_asset_name,
                1,
              ),
          datum: InlineDatum(next_datum),
          reference_script: None,
        },
        Output {
          address: participant_address(mock_participant(1, 1, 5_000)),
          value: assets.from_lovelace(87_500_000),
          datum: NoDatum,
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(mock_valid_datum()),
    Distribute { participant_indices: [0] },
    mock_ref(0),
    tx,
  )
}

test distribute_unselected_over_entitlement_fails() fail {
  let next_datum =
    AgreementDatum {
      ..mock_valid_datum(),
      participants: [
        Participant {
          ..mock_participant(1, 1, 5_000),
          paid: 87_500_000,
        },
        Participant {
          ..mock_participant(2, 2, 3_000),
          paid: 52_500_001,
        },
        Participant {
          ..mock_participant(2, 1, 2_000),
          paid: 34_999_999,
        },
      ],
    }
  let tx =
    Transaction {
      ..mock_tx_with_state_input(),
      validity_range: interval.between(100, 199),
      extra_signatories:
        [#"55555555555555555555555555555555555555555555555555555555"],
      outputs: [
        Output {
          address: mock_agreement_address(),
          value:
            assets.from_lovelace(92_500_001)
              |> assets.add(
                #"77777777777777777777777777777777777777777777777777777777",
                agreement_asset_name,
                1,
              ),
          datum: InlineDatum(next_datum),
          reference_script: None,
        },
        Output {
          address: participant_address(mock_participant(1, 1, 5_000)),
          value: assets.from_lovelace(87_500_000),
          datum: NoDatum,
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(mock_valid_datum()),
    Distribute { participant_indices: [0] },
    mock_ref(0),
    tx,
  )
}

test sweep_with_extra_input_lovelace_fails() fail {
  let completed_datum =
    AgreementDatum {
      ..mock_valid_datum(),
      participants: [
        Participant {
          ..mock_participant(1, 1, 5_000),
          paid: 87_500_000,
        },
        Participant {
          ..mock_participant(2, 2, 3_000),
          paid: 52_500_000,
        },
        Participant {
          ..mock_participant(2, 1, 2_000),
          paid: 35_000_000,
        },
      ],
      phase: Completed,
    }
  let state_input =
    Input {
      output_reference: mock_ref(0),
      output: Output {
        address: mock_agreement_address(),
        value:
          assets.from_lovelace(5_000_002)
            |> assets.add(
              #"77777777777777777777777777777777777777777777777777777777",
              agreement_asset_name,
              1,
            ),
        datum: InlineDatum(completed_datum),
        reference_script: None,
      },
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [state_input],
      validity_range: interval.entirely_after(200),
      mint:
        assets.from_asset(
          #"77777777777777777777777777777777777777777777777777777777",
          agreement_asset_name,
          -1,
        ),
      outputs: [
        Output {
          address: creator_address(completed_datum),
          value: assets.from_lovelace(5_000_001),
          datum: NoDatum,
          reference_script: None,
        },
      ],
    }
  agreement.spend(
    mock_ref(0),
    agreement_asset_name,
    Some(completed_datum),
    Sweep,
    mock_ref(0),
    tx,
  )
}

test mint_with_initial_deposit_fails() fail {
  let policy =
    #"77777777777777777777777777777777777777777777777777777777"
  let datum =
    AgreementDatum {
      ..mock_creation_datum(policy),
      deposited: 1,
    }
  let value =
    assets.from_lovelace(5_000_001)
      |> assets.add(policy, agreement_asset_name, 1)
  agreement_mint.mint(
    mock_ref(0),
    agreement_asset_name,
    mock_spend_hash(),
    MintAgreement,
    policy,
    mock_mint_tx(policy, datum, value),
  )
}

test mint_with_negative_deposit_fails() fail {
  let policy =
    #"77777777777777777777777777777777777777777777777777777777"
  let datum =
    AgreementDatum {
      ..mock_creation_datum(policy),
      deposited: -1,
    }
  let value =
    assets.from_lovelace(4_999_999)
      |> assets.add(policy, agreement_asset_name, 1)
  agreement_mint.mint(
    mock_ref(0),
    agreement_asset_name,
    mock_spend_hash(),
    MintAgreement,
    policy,
    mock_mint_tx(policy, datum, value),
  )
}
