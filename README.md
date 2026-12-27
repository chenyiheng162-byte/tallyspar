# Tallyspar

[Open Tallyspar](https://chenyiheng162-byte.github.io/tallyspar/) to check a public Neo N3 address without installing anything. When your wallet looks empty, check the native balances, look up one incoming payment or see what changed since your last check. No wallet connection, account or signature.

## What did I receive?

Choose **Incoming N3 payment**. Enter the full receiving address from your wallet and the public transaction ID from the transaction history or a block explorer. Select **Check payment**. Only use a public ID starting with `0x` followed by 64 hex digits. A secret can look similar. Never paste a private key or recovery phrase.

Try a [recorded MainNet case](proof/checks.md) with these public values.

| Field | Value |
| --- | --- |
| Recipient | `NNUGdmqVs215jYMQP4FEKq8RBPLuK7vaWb` |
| Transaction ID | `0xd9127f58e276471ca91129abb7712449f0e3fb5d0c6fa06b62873e304f869521` |

The log shows **2.22153845 native GAS** sent to this address. The live check asks COZ and NSPCC separately. A missing reply or disagreement leaves the payment unverified. Retry later. In a successful transaction with no matching transfer, check the recipient, network and transaction ID with the sender.

The total includes only positive incoming native NEO and GAS from other addresses. A reward, a transfer to yourself and a token using the GAS name are different events. The receipt separates them. An incoming amount cannot establish your current balance, the net change or who was behind the payment. See [how the evidence is checked](proof/README.md#receiving-a-payment).

## What changed since last time?

1. In **Balance**, check your public N3 address. Open **Save or compare balances** on the live result and choose **Save this check**.
2. Keep the small JSON file private. It contains the address, UTC time and balances. No wallet inputs, fee quotes, voting keys or node replies are saved.
3. Next time, check the address in that file again. Choose **Open an earlier check**. The file stays on this device. The page shows both readings and the change in NEO, available GAS and unclaimed GAS separately.

A missing reading on either side leaves the change unknown. The [30-second example](proof/checks.md#what-changed-between-two-checks) gained 0.0000041 unclaimed GAS while the available balance stayed the same. Files are editable. A difference alone cannot prove any particular payment. Only Tallyspar balance files up to 4096 bytes for the same network and address with an earlier timestamp work here. The saved example and full CLI reports have different purposes.

## Why does my old address fail?

A valid Legacy address belongs to an older chain. Tallyspar checks its format and checksum locally, without sending it to any node or converting it into an N3 address. To check N3, use the public N address on your N3 Receive screen.

[Neo’s shutdown notice](https://neo.org/blog/details/4320) gave October 31, 2025 as the Legacy MainNet closing date. [NGD’s later announcement](https://x.com/ngd_neo/status/2062776789496463787) covered a separate registration for Legacy NEO and GAS. [Neo News Today’s account of the announcement](https://neonewstoday.com/general/ngd-opens-window-to-recover-un-migrated-legacy-assets/) gives July 8, 2026 as the registration deadline. This was a limited process involving Neo X. The N3 portal stayed closed.

As of December 27, 2026, we could not verify a new open registration period. These notices cannot tell us the status of your assets. Never give anyone your private key or recovery phrase.

## Checking a wallet balance

The page opens with a **saved example**. No public node is contacted until you ask for a live check. Try **Check a fee quote** on the example. Enter a fee of `0.01`, a transfer of `0.85` and a reserve of `0.02`. The budget is short by **0.00546156 GAS**. The 2.41233235 unclaimed GAS cannot cover that gap.

For your own check, copy the **public N address** from your N3 wallet’s Receive screen. Never paste a recovery phrase or private key. You do not need to connect or sign anything.

1. Choose automatic comparison or a single node. Select **Check address**.
2. Confirm the full address on the slip. Open **Compare with my wallet**. Enter zero only if the wallet explicitly shows zero. Leave a blank display blank.
3. If the readings differ, open **Inspect node evidence**. Check the network and block ranges. Retry after a few blocks or pick another node and submit again.
4. To ask for help, review **Support summary** and copy it. It omits the address, amounts and candidate public key. A printout or full JSON report includes account data.

The page and CLI support English, 简体中文, 日本語 and Español. Earlier screenshots show the original balance slip on [desktop](proof/tallyspar.png) and [a narrow screen](proof/mobile.png).

## Run locally

Use Node 24.2 or later for [the CLI entry point](https://nodejs.org/api/esm.html#importmetamain). No packages, API keys or build step are required.

```sh
node cli.js --demo
node cli.js --demo --wallet-gas 0 --fee 0.01 --send 0.85 --reserve 0.02
node cli.js --demo --lang ja --summary
node cli.js --lang es --help
node tools/serve.js
```

Open [the local page](http://127.0.0.1:4173). The preview server only serves files on loopback. The browser sends its own requests. To make a single file for offline use, run `node tools/portable.js > Tallyspar.html`. Some browsers restrict live requests from local files.

For a live CLI check, replace the sample with a public address. These commands contact public nodes.

```sh
node cli.js NNUGdmqVs215jYMQP4FEKq8RBPLuK7vaWb
node cli.js NNUGdmqVs215jYMQP4FEKq8RBPLuK7vaWb --node coz --lang zh --json
node cli.js NNUGdmqVs215jYMQP4FEKq8RBPLuK7vaWb --tx 0xd9127f58e276471ca91129abb7712449f0e3fb5d0c6fa06b62873e304f869521
node cli.js NNUGdmqVs215jYMQP4FEKq8RBPLuK7vaWb --save first.json
node cli.js NNUGdmqVs215jYMQP4FEKq8RBPLuK7vaWb --compare first.json --save second.json
```

The CLI creates new files and refuses to overwrite a file. Use a fresh path for each check. The browser and CLI can open each other’s balance files. A file never chooses which address to query. Use `--tx` with a recipient, optionally `--lang` and `--json`. Payment checks always use two nodes. Use `--help` for all options.

JSON amounts are integer strings in the units given in `units`. Unknown values are `null`. A payment with no matching amount also uses `null`. Read `status` for the distinction. The smaller balance files use `units` for decimal places, 0 for NEO and 8 for GAS. Exit 0 means both native balances were read without a flagged disagreement or that an incoming native transfer was found in payment mode. Check `degraded` and `rows` for failed or excluded sources. Exit 1 means a missing balance, a disagreement, no confirmed native transfer in payment mode or a runtime failure. Exit 2 means invalid input.

For [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site), publish the root of `main`. The static site uses relative paths. Serve the source modules over HTTPS or localhost. Check [browser access](proof/README.md#live-browser-check) from the final origin.

## Why can my wallet list 100 million GAS?

Two N3 MainNet contracts use the symbol GAS and report exactly 100,000,000 GAS for every address in the capture, all 42 of them. A freshly made, never used address gets the same answer from the COZ and NSPCC nodes. The NGD node leaves both out. The token index lists both with `lastupdatedblock` 0. That field alone cannot establish whether a transfer happened.

| Contract | Name it gives |
| --- | --- |
| `0xb249c1c038545a9e9d223f54accd85e457e4909e` | GAS |
| `0x53186ae99546421509079d44a5383ed26e3bca44` | FakeToken2 |

Native GAS is `0xd2a4cff31913016155e38e474a2c06d08be276cf`. Tallyspar counts only that one and lists the others separately. If you read `getnep17balances` in your own app, match the hash and never the symbol.

## What the numbers mean

| Reading | How it is checked |
| --- | --- |
| NEO and GAS | Call each native contract’s `balanceOf`. Compare any entries from the [token index](https://developers.neo.org/docs/n3/reference/rpc/getnep17balances) by contract hash. Compare NEO with the account state too. Only an explicit contract result can establish zero. |
| Unclaimed GAS | Read [getunclaimedgas](https://developers.neo.org/docs/n3/reference/rpc/getunclaimedgas) for this address. It can change between blocks. When positive readings differ by at most 1% of the larger value, the lowest is shown. A wider gap is shown as unknown. |
| Wallet difference | Subtract the amount you typed from the corresponding on-chain balance. A positive result means the wallet shows less. |
| Fee budget | Subtract the quoted total fee, GAS to send and reserve from the GAS balance. A negative remainder is the shortfall. No estimated fee is supplied. |
| Vote | Compare the vote key in NEO account state with the [committee keys](https://developers.neo.org/docs/n3/reference/rpc/getcommittee). An outside candidate and an absent vote are different outcomes. |

NEO uses whole units. One [GAS](https://developers.neo.org/docs/n3/foundation/Native%20tokens) is 100,000,000 atomic units. Calculations use integers. The two extra GAS symbols in the screenshot belong to different contracts. Neither contributes to the native balance.

Automatic mode checks COZ and NSPCC first. A failure or disagreement can trigger a third read from NGD. A conflicting native balance stays unknown even if two nodes outvote one. A missing index entry supplies no number. Open the evidence for individual readings. [Source selection and limits](proof/README.md) explain when entire readings are excluded.

## Evidence and limits

Run `node --test --test-concurrency=1` offline. Run `node tools/check-tests.js` to see which assertions catch twelve deliberate mistakes. Each change lives in a separate process. The files on disk stay unchanged.

The [1.1 evidence](proof/checks.md) includes three MainNet transactions and two sets of balances. The recorded replies came from one COZ node. The second node in the replay is simulated.

With the local preview running, open [the browser checks](http://127.0.0.1:4173/tools/browser.html) to repeat the layout and simulated-node tests. The [MainNet capture](proof/mainnet.json) covers 42 distinct public addresses. For 25 addresses both positive native balances matched the index and an independent decoder of raw storage. All captures came from **one endpoint**. The test suite simulates other nodes, outages and conflicting responses. For the earlier balance checker, Chrome 159 ran live checks from the published page against each of the three nodes, and with one of them blocked. See [the live browser check](proof/README.md#live-browser-check).

The page uses no analytics, cookies or automatic history. Balance checks send the address to public nodes. Payment checks send only the transaction ID to both nodes and match the address locally. A public transaction can reveal the addresses involved. Nodes can see your IP. The site host may log page requests. Your shell may keep command history. Wallet figures and fee inputs stay local.

This checks one N3 MainNet address. It cannot verify ownership, identify the cause of a wallet outage, recover Legacy assets, inspect Neo X, forecast rewards or guarantee a transfer. A single node can be stale. Multiple nodes can share a fault. Balance warnings depend on the token index. Payment warnings can name only the two known GAS namesakes listed above. Other contracts are excluded from native transfers.

Tallyspar is an independent community project, unaffiliated with Neo or COZ. [Apache-2.0](LICENSE).

## AI disclosure

AI agents researched the problem, wrote the code and translations, ran tests and reviewed each other’s work. The MainNet replies came from a public RPC node. The linked WebKit screenshots are from the original saved example.
