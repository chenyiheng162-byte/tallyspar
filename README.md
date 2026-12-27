# Tallyspar

If your wallet looks empty but the token list still shows funds, check one public Neo N3 address here. Tallyspar compares native NEO and GAS balances with what your wallet shows. It also tells you how much of your GAS is still unclaimed.

![The saved MainNet example in WebKit shows 455 NEO, 0.87453844 GAS and 2.41233235 unclaimed GAS. Two other contracts use the GAS symbol.](proof/tallyspar.png)

## Try it

The page opens with a **saved example**. No public node is contacted until you ask for a live check. Try **Check a fee quote** on the example. Enter a fee of `0.01`, a transfer of `0.85` and a reserve of `0.02`. The budget is short by **0.00546156 GAS**. The 2.41233235 unclaimed GAS cannot cover that gap.

For your own check, copy the **public N address** from your N3 wallet’s Receive screen. Never paste a recovery phrase or private key. You do not need to connect or sign anything.

1. Choose automatic comparison or a single node. Select **Check address**.
2. Confirm the full address on the slip. Open **Compare with my wallet**. Enter zero only if the wallet explicitly shows zero. Leave a blank display blank.
3. If the readings differ, open **Inspect node evidence**. Check the network and block ranges. Retry after a few blocks or pick another node and submit again.
4. To ask for help, review **Support summary** and copy it. It omits the address, amounts and candidate public key. A printout or full JSON report includes account data.

The page and CLI support English, 简体中文, 日本語 and Español. [View the 320 px dark layout](proof/mobile.png).

## Run locally

Use Node 24.2 or later for [the CLI entry point](https://nodejs.org/api/esm.html#importmetamain). No packages, API keys or build step are required.

```sh
node cli.js --demo
node cli.js --demo --wallet-gas 0 --fee 0.01 --send 0.85 --reserve 0.02
node cli.js --demo --lang ja --summary
node tools/serve.js
```

Open [the local page](http://127.0.0.1:4173). The preview server only serves files on loopback. The browser sends its own requests. To make a single file for offline use, run `node tools/portable.js > Tallyspar.html`. Some browsers restrict live requests from local files.

For a live CLI check, replace the sample with a public address. These commands contact public nodes.

```sh
node cli.js NNUGdmqVs215jYMQP4FEKq8RBPLuK7vaWb
node cli.js NNUGdmqVs215jYMQP4FEKq8RBPLuK7vaWb --node coz --lang zh --json
```

Use `--help` for all options. JSON amounts are integer strings in the units given in `units`. Unknown values are `null`. Exit 0 means both native balances were read without a flagged disagreement. Check `degraded` and `rows` for failed or excluded sources. Exit 1 means a missing balance, a disagreement or a runtime failure. Exit 2 means invalid input.

For [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site), publish the root of `main`. The static site uses relative paths. Serve the source modules over HTTPS or localhost. Check [browser access](proof/README.md#live-browser-check) from the final origin.

## The two GAS tokens you never bought

Two N3 MainNet contracts use the symbol GAS and report exactly 100,000,000 GAS for every address in the capture, all 42 of them. A freshly made, never used address gets the same answer from the COZ and NSPCC nodes. The NGD node leaves both out. The token index lists both with `lastupdatedblock` 0, so no transfer put them there.

| Contract | Name it gives |
| --- | --- |
| `0xb249c1c038545a9e9d223f54accd85e457e4909e` | GAS |
| `0x53186ae99546421509079d44a5383ed26e3bca44` | FakeToken2 |

Native GAS is `0xd2a4cff31913016155e38e474a2c06d08be276cf`. Tallyspar counts only that one and lists the others separately. If you read `getnep17balances` in your own app, match the hash and never the symbol.

## What the numbers mean

| Reading | How it is checked |
| --- | --- |
| NEO and GAS | Call each native contract’s `balanceOf`. Compare any entries from the [token index](https://developers.neo.org/docs/n3/reference/rpc/getnep17balances) by contract hash. Compare NEO with the account state too. Only an explicit contract result can establish zero. |
| Unclaimed GAS | Read [getunclaimedgas](https://developers.neo.org/docs/n3/reference/rpc/getunclaimedgas) for this address. It grows with every block, so two nodes one block apart differ slightly. Readings within 1% show the lowest one. A wider gap is shown as unknown. |
| Wallet difference | Subtract the amount you typed from the corresponding on-chain balance. A positive result means the wallet shows less. |
| Fee budget | Subtract the quoted total fee, GAS to send and reserve from the GAS balance. A negative remainder is the shortfall. No estimated fee is supplied. |
| Vote | Compare the vote key in NEO account state with the [committee keys](https://developers.neo.org/docs/n3/reference/rpc/getcommittee). An outside candidate and an absent vote are different outcomes. |

NEO uses whole units. One [GAS](https://developers.neo.org/docs/n3/foundation/Native%20tokens) is 100,000,000 atomic units. Calculations use integers. The two extra GAS symbols in the screenshot belong to different contracts. Neither contributes to the native balance.

Automatic mode checks COZ and NSPCC first. A failure or disagreement can trigger a third read from NGD. A conflicting native balance stays unknown even if two nodes outvote one. A missing index entry supplies no number. Open the evidence for individual readings. [Source selection and limits](proof/README.md) explain when entire readings are excluded.

## Evidence and limits

Run `node --test --test-concurrency=1` offline. With the local preview running, open [the browser checks](http://127.0.0.1:4173/tools/browser.html) to repeat the layout and simulated-node tests. The [MainNet capture](proof/mainnet.json) covers 42 distinct public addresses. For 25 addresses both positive native balances matched the index and an independent decoder of raw storage. All captures came from **one endpoint**. The test suite simulates other nodes, outages and conflicting responses. Chrome 159 also ran live checks from the published page against each of the three nodes, and with one of them blocked. See [the live browser check](proof/README.md#live-browser-check).

The app has no analytics, cookies or account history. Nodes can see the queried address and your IP. The site host may log page requests. Your shell may keep command history. Wallet figures and fee inputs stay local.

This checks one N3 MainNet address. It cannot verify ownership, identify the cause of a wallet outage, recover Legacy assets, inspect Neo X, forecast rewards or guarantee a transfer. A single node can be stale. Multiple nodes can share a fault. The symbol warning covers only matching symbols present in returned index rows. It gives no assurance about other tokens.

Tallyspar is an independent community project, unaffiliated with Neo or COZ. [Apache-2.0](LICENSE).

## AI disclosure

AI agents researched the problem, wrote the code and translations, ran tests and reviewed each other’s work. The MainNet replies came from a public RPC node. WebKit rendered the screenshots from the saved example.
