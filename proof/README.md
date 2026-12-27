# Replaying the evidence

A [wallet user](https://www.reddit.com/r/NEO/comments/1udrwoe/) reported an empty overview even though Tokens still showed funds. Another [held unclaimed GAS](https://www.reddit.com/r/NEO/comments/1rsj07q/) but lacked GAS for the fee. These are the questions behind the saved example.

## Receiving a payment

For 1.1, [three MainNet transactions and two balance readings](checks.md) have an independent [offline replay](../test/captures.test.js). The 121 NEO case is a batch with two transfers of exactly 121 NEO to **different recipients**. One of those recipients got 0.04091743 GAS from a mint as well. Only one of those NEO transfers belongs on their slip.

The [checker](../lib/receipt.js) validates the full recipient address and public ID first. It checks the network on COZ and NSPCC before sending the ID. Each node receives at most two requests at once after its network check. The receipt uses six requests in all.

- [getrawtransaction](https://developers.neo.org/docs/n3/reference/rpc/getrawtransaction) in verbose mode must return the expected transaction hash, a nonzero block hash and positive confirmations. Confirmation counts can differ as new blocks arrive.
- [getapplicationlog](https://developers.neo.org/docs/n3/reference/rpc/getapplicationlog) must report the same ID and one Application execution. Both sources must agree on the block and execution status. A failed execution rolls back its effects, even if one node lists events.
- For a successful execution, compare every three-field Transfer in order by contract, sender, recipient and integer quantity. Compare before summing. Unsupported shapes such as four-field NFT transfers, missing evidence and conflicting lists give an unknown result. Filtering a transfer index for an address could miss old entries, so no receipt relies on that index.
- Match the serialized recipient bytes to the address locally. A positive native transfer from another address counts as incoming. Self-transfers, GAS issued from a null sender and transfers out are flagged separately. A different contract can report an event under the same token name. It contributes nothing to the native total.

Two public nodes can share gaps. A missing match describes only these logs. It cannot rule out another payment or establish the payer’s identity. The two same-name GAS contracts in the [balance capture](mainnet.json) are exercised with **simulated** receipt events. None of the three real transactions is presented as a same-name payment.

## Original balance capture

[mainnet.json](mainnet.json) preserves the request, JSON-RPC response, endpoint, timing and UTC timestamp for each read. It contains 296 records from `https://mainnet1.neo.coz.io:443`, from 2026-12-27 06:09:23 to 06:13:13 UTC. A read-only relay collected them. This is a series of observations across blocks.

The 42 unique addresses appear as public transfer counterparties in a `getnep17transfers` query with these parameters.

```json
["0x48c40d4666f93408be1bef038b6722404d9a4c2a", 1792565252158, 1798265252157]
```

The selection favored accounts that had transferred NEO. It includes a sender in block 16057637. This is a convenience sample. It cannot measure how common wallet issues or duplicate symbols are. No owner identities were collected. Ignore third-party strings in the raw index data.

| Check | Observations |
| --- | ---: |
| Distinct addresses replayed | 42 |
| Positive NEO matching native call, index and raw storage | 25 |
| Positive GAS matching native call, index and raw storage | 40 |
| Both of those checks on the same address | 25 |
| Storage keys unavailable, excluded from storage comparison | 19 |
| Committee keys matched across two methods | 21 |
| Vote for a seated candidate / no vote with NEO / zero NEO | 21 / 4 / 17 |

Run from the repository root.

```sh
node --test --test-concurrency=1 test/storage.test.js test/replay.test.js
node tools/sample.js
git diff --exit-code -- lib/example.js
node cli.js --demo --json
```

[The storage test](../test/storage.test.js) imports no application code. It reconstructs each public address from the RPC argument. It matches [getstorage](https://developers.neo.org/docs/n3/reference/rpc/getstorage) keys to byte `14` in hex followed by the 20 script hash bytes in storage order. It decodes the [native account](https://github.com/neo-project/neo/blob/master-n3/src/Neo/SmartContract/Native/FungibleToken.cs) fields and little-endian integers independently. Missing keys are recorded as missing. It also compares native `getCommittee` with `getcommittee`.

[The replay](../test/replay.test.js) sends the saved method results through the same checker used in the app. Only the version, block counts and request IDs in the replay transport are simulated. It checks unit conversion by division and remainder, and checks fee and wallet arithmetic by adding back the inputs. The unclaimed amount comes from a single RPC method. The test verifies its handling and scale. It does not recompute the reward history.

The example uses `cases[11]`. The timestamp on the slip is the account-state read. The committee list and token readings have their own capture times. The generator strips token metadata except for matching symbols. The web app does not load the full dataset.

## Live node policy

The [shared checker](../lib/check.js) verifies [network magic](https://developers.neo.org/docs/n3/reference/rpc/getversion) 860833102 and address version 53 before sending the address. It brackets six reads with [block counts](https://developers.neo.org/docs/n3/reference/rpc/getblockcount). The displayed height is count minus one. Each [contract read](https://developers.neo.org/docs/n3/reference/rpc/invokefunction) must halt successfully with a single stack item.

- Reject a node if height retreats, advances over 10 blocks during sampling or predates the returned NEO account update.
- Compare the intervals. A gap over five blocks is too wide. Exclude an isolated outlier when two agree on timing. With no close pair or two incompatible pairs, withhold the result. These thresholds are app choices. One source alone cannot establish freshness.
- Bound each request to 5.5 seconds and one MiB. Automatic mode makes up to 27 requests. An explicitly selected node gets at most nine. Each node gets at most three concurrent balance requests. Missing optional calls can leave a usable balance alongside a warning.
- Compare the native contracts below by hash. Check symbol matches separately. No other token balances count.

| Asset | Native hash |
| --- | --- |
| NEO | `0xef4073a0f2b305a38ec4050e4d3d28bc40ea63f5` |
| GAS | `0xd2a4cff31913016155e38e474a2c06d08be276cf` |

## Browser checks

Run `node tools/serve.js` from the repository root. Open [the local test page](http://127.0.0.1:4173/tools/browser.html) in a current browser and keep the tab in front. It runs the real page in an iframe and replaces its RPC transport with in-memory replies for the interaction checks. It never needs a wallet.


The [desktop](tallyspar.png) and [320 px](mobile.png) screenshots show the saved example in an offscreen WebKit view. The view loaded the unmodified page and its local resources through a local URL handler. No public endpoint was needed.

The original balance page was checked at 320, 360, 390, 460, 480, 768, 811, 900, 1024, 1280 and 1440 CSS pixels. Each width ran with four languages and both themes. The checks opened every section, measured horizontal overflow, checked field labels and description references, and tried large numbers and a one-atom shortfall. A separate browser run simulated node responses, cancellation, failure and disagreement. These were DOM tests. Physical phones and screen readers remain untested.

For 1.1 the same page also exercises each new flow at 320 CSS pixels in four languages and two themes. It simulates file selection and downloads, a late file read, a same-symbol event, payment disagreement and a Legacy address with a bad checksum. The checks use synthetic events. Repeat with a real keyboard and screen reader before relying on any accessibility claim.

Run `node tools/check-tests.js` from the repository root for the offline regression demonstration. It first checks the original suites, then reports the first failed assertion for each deliberately changed copy. An unexpected pass or a broken test runner fails the demonstration.

## Live browser check

**Earlier balance checks only.** On 2026-12-27 around 06:32 UTC, in headless Chrome 159 on macOS from `https://chenyiheng162-byte.github.io`, all six balance methods answered from COZ, NSPCC and NGD, each picked on its own. With COZ blocked, automatic mode said that some requests failed and used the other two. Loading the page sent no RPC request. The live page did not overflow at 360 px in Chinese, Japanese or Spanish. Nobody has tried it with a real screen reader or a physical phone yet.

The earlier run did not exercise the new receipt methods. To verify a 1.1 deployment from its actual origin, use a fresh browser context with the developer tools open. Record UTC time, origin, browser, endpoint, OPTIONS preflight, POST response and whether JavaScript could read the response. Use HTTPS, JSON POST, `Content-Type: application/json`, no credentials and no redirects.

1. Open developer tools and load the page. The example should make no RPC requests.
2. Select one node and check the public example address. Repeat for each endpoint below.
3. Inspect the preflight and JSON POST responses. Record the origin, endpoint, UTC time and any blocked or unavailable methods. Verify `getversion`, `getblockcount`, `invokefunction`, `getnep17balances`, `getunclaimedgas` and `getcommittee`. Browser access may vary by origin or deployment.
4. Compare with the CLI on the same node at a similar height. Use the node evidence for the unclaimed reading. Switch back to automatic mode, block one endpoint locally and confirm that the failure is reported.
5. Choose Incoming N3 payment. Try the [first two transactions](checks.md#repeat-live). Check COZ and NSPCC separately in the network log for `getversion`, `getrawtransaction` with `[transactionID, 1]` and `getapplicationlog` with `[transactionID]`. Only the ID should leave the page. Expect 121 NEO with a separate mint warning, then 2.22153845 GAS. Block either host and verify there is no payment confirmation.
6. Return to Balance, check a public address, save it, recheck the address and open the earlier file. Neither saving nor opening the file should send a request. Pasting a valid Legacy address should show the dated notices without an RPC call.
7. Tab through the form and expand the evidence with Enter or Space. Check the announced example label, progress, error and results with a screen reader. Recheck at 320 px and in dark mode.

| Node | HTTPS endpoint |
| --- | --- |
| COZ | `https://mainnet1.neo.coz.io:443` |
| NSPCC | `https://rpc10.n3.nspcc.ru:10331` |
| NGD | `https://n3seed1.ngd.network:10332` |
