# Miners and evaluation material on Telegraph

Ethereum Sepolia, a test network. 1 January 2027. Owner and fee address: `0xcB9DD96CbC5D68bb24ee8E04dFb06d6D5429CCaC`, a wallet made only for this.

## Miners

| Miner | Registration | Intent | Transaction |
|---|---|---|---|
| nomos-registry | 7980 | `CORPORATE_REGISTRY_LOOKUP_GENERAL` | [`0xd8c806a8...a3d7`](https://sepolia.etherscan.io/tx/0xd8c806a87a1d83df213359538e7573e3bfd1d2119aee602469d99ecc8053a3d7) |
| nomos-sanctions | 7981 | `SANCTIONS_SCREENING_MATCH_GENERAL` | [`0x6295d97f...f484`](https://sepolia.etherscan.io/tx/0x6295d97f20f25d99ea62c641e7f1cc56b82b9b7a31e97d14b2abfdfef4b3f484) |

Price: 0.01 test USDC for each answer. Bond: 1.10 test USDC for both. The first files were refused by the node's schema check at 17:09 UTC: two blocks that the documentation calls optional were missing, and our list of allowed values had a form that it does not take. We corrected both files and updated the same registrations at 17:11 UTC:

| Registration | Update | SHA-256 of the file |
|---|---|---|
| 7980 | [`0xb6cebe0d...746f`](https://sepolia.etherscan.io/tx/0xb6cebe0dfe92c0eac8a67d84c6aa5236779f39bc8e3eb13362fddb6e24b0746f) | `f0ce4f2871e3f4019978b572901178606fe044c2282a0edf9012f478727fdce6` |
| 7981 | [`0xb2a58170...e815`](https://sepolia.etherscan.io/tx/0xb2a58170a6b1d0657ce15cc7ce43d7f1001abb28a4f1e45eca7c255ab2eae815) | `d82cbc8be811099bc229e74aa046879e1cb27795b89b8d2c9320a521f4a7fbe9` |

The registered files are those of commit [`5cebb0b`](https://github.com/pextacy/nomos/tree/5cebb0bc423f791c1668c68eab9d7c974eb1deca/deploy).

## Validation by the node

| Registration | Asked | Answered | Passed | Needed | Decision |
|---|---|---|---|---|---|
| 7980 | 5 | 5 | 5 | 3 | approved, 17:26 UTC |
| 7981 | 5 | 5 | 3 | 3 | approved, 17:21 UTC |

Source: `https://devnode.telegraphprotocol.com/api/miners/7980/validation`, and the same for 7981. Two of the five sanctions answers did not pass; the node does not show the questions.

## Evaluation material

Uploaded and signed by the same wallet. The questions stay private until they have been reviewed.

| Intent | Received | Accepted | Duplicate | Rejected | SHA-256 of the file |
|---|---|---|---|---|---|
| `CORPORATE_REGISTRY_LOOKUP_GENERAL` | 74 | 74 | 0 | 0 | `81b56eabdb30ef028c311c8814cc9e00e268738446f0e7cd245af7ebeee06473` |
| `SANCTIONS_SCREENING_MATCH_GENERAL` | 75 | 75 | 0 | 0 | `a483f1d7f0a080c2f5a6fd3dc4a939f8f41ccb127b58d11c3640f76b15a017ce` |

Accepted means that the rows were read and stored. They still go through the pool's material check. The state of each row, without its text, is public:
`https://devnode.telegraphprotocol.com/api/evalpool/submissions/mine?submitter=0xcB9DD96CbC5D68bb24ee8E04dFb06d6D5429CCaC&intent_id=<INTENT>`

## Our cases against the service

| Run on 1 January 2027 | Passed |
|---|---|
| 75 sanctions cases, hosted service | 75 |
| 74 register cases, the same code run locally | 74 |

We fixed the code after seeing failures in the first run (65 of 74 and 67 of 75), so this is not a measure of accuracy on new questions.
