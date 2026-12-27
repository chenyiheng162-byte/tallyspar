# Three receipts and a 30-second balance comparison

The [13 saved replies](checks.json) came from one Neo N3 MainNet endpoint, `https://mainnet1.neo.coz.io:443`, through a read-only relay on 2026-12-27 between 06:51:55 and 06:55:08 UTC. The records retain each method, its parameters and all 18 notifications in order. We omitted scripts and witnesses. The version record keeps the node software, address version and network ID.

## Repeat offline

```sh
node --test --test-concurrency=1 test/captures.test.js
```

The [test](../test/captures.test.js) reconstructs N3 addresses directly from the bytes in the logs and checks the amounts in atomic units. To exercise the receipt checker offline it supplies the same COZ replies to **both** simulated nodes, changing the request IDs. These captures cannot establish what a second node returned.

1. A batch sent **121 NEO** to each of two addresses. The first command below checks one recipient. That address also got **0.04091743 GAS** from a mint with a null sender. The checker flags the reward separately.
2. The example address received **2.22153845 GAS** in one transfer.
3. That same address sent **22.53865656 GAS** to a contract. The contract logged several events, including the deposit. Only one native GAS transfer counts. Use the sender in place of the recipient in the third command to check the direction.

## Repeat live

These commands query public nodes. The two nodes may disagree or lack older records. Check the transaction and application log together. Confirmation counts change over time.

```sh
node cli.js NWf1NLqnUEe55eq4TW3V1DwUhhhzJfrDTe --tx 0xd3c2736d0563e23b8dbeb05bd5112e5ff5b19a4f33ec09c76d49c61f23e7e333
node cli.js NNUGdmqVs215jYMQP4FEKq8RBPLuK7vaWb --tx 0xd9127f58e276471ca91129abb7712449f0e3fb5d0c6fa06b62873e304f869521
node cli.js NSy3Gffa2X45rzEP8x5wwLBbukEUVCg4KE --tx 0x8001537d7f4fc4440fa68bbf4c889a53c151220e727b4bd4389e96778c07ee63
```

## What changed between two checks?

The test also saves and reopens the first of two readings of the example address. Each uses two native `balanceOf` calls and one `getunclaimedgas` call. Times below refer to the latter. The calls span adjacent seconds and may cross a block boundary.

| UTC | NEO | Available GAS | Unclaimed GAS |
| --- | ---: | ---: | ---: |
| 06:53:58 | 455 | 0.87453844 | 2.42369320 |
| 06:54:28 | 455 | 0.87453844 | 2.42369730 |
| Change | 0 | 0 | +0.00000410 |

Only the unclaimed figure rose. A balance difference alone cannot tell you which transactions occurred. Repeating these balance calls today gives current readings.
