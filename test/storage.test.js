// Independent audit. Deliberately do not import the wallet checker or its codecs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const { cases, committee, roster } = JSON.parse(
  readFileSync(new URL('../proof/mainnet.json', import.meta.url), 'utf8')
);
const NEO = '0xef4073a0f2b305a38ec4050e4d3d28bc40ea63f5';
const GAS = '0xd2a4cff31913016155e38e474a2c06d08be276cf';

// Reverse the lookup: reconstruct an N3 address from the invocation argument.
function addressOf(scriptBytes) {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const sha = bytes => createHash('sha256').update(bytes).digest();
  const payload = Buffer.concat([Buffer.of(0x35), scriptBytes]);
  const checked = Buffer.concat([payload, sha(sha(payload)).subarray(0, 4)]);
  let n = BigInt('0x' + checked.toString('hex'));
  let address = '';
  for (; n; n /= 58n) address = alphabet[Number(n % 58n)] + address;
  return address;
}

function result(record, method, params) {
  assert.equal(record.net, 'n3-main');
  assert.deepEqual(record.request, { method, params });
  const { response } = record;
  if (response.error) {
    assert.equal(response.result, undefined);
    // Only this specific missing-key response is expected in the captures.
    assert.equal(method, 'getstorage');
    assert.equal(response.error.code, -104);
    return undefined;
  }
  assert.ok(response.result != null);
  return response.result;
}

function invoke(record, contract, method, args) {
  const vm = result(record, 'invokefunction', [contract, method, args]);
  assert.equal(vm.state, 'HALT');
  assert.equal(vm.stack.length, 1);
  return vm.stack[0];
}

function decimal(value) {
  assert.match(value, /^(0|[1-9][0-9]*)$/);
  return BigInt(value);
}

// Read only the two native account structures in these captures. Each size
// fits in one byte. NeoVM stores signed little-endian integers. A present
// Integer with length 0 encodes zero, unlike an absent storage key.
// https://github.com/neo-project/neo/blob/master-n3/src/Neo/SmartContract/BinarySerializer.cs
function decodeAccount(base64, contract) {
  const buf = Buffer.from(base64, 'base64');
  assert.equal(buf.toString('base64'), base64);
  let i = 0;
  const byte = () => buf.readUInt8(i++);
  function field(tag, limit) {
    assert.equal(byte(), tag);
    const len = byte();
    assert.ok(len <= limit && i + len <= buf.length);
    const data = buf.subarray(i, i + len);
    i += len;
    return data;
  }
  function integer() {
    const data = field(0x21, 32);
    assert.ok(!data.length || data.at(-1) < 128, 'negative native account field');
    return data.reduceRight((v, b) => v * 256n + BigInt(b), 0n);
  }
  assert.equal(byte(), 0x41); // Struct
  assert.equal(byte(), contract === NEO ? 4 : 1);
  const balance = integer();
  const fields = [balance];
  if (contract === NEO) {
    const height = integer();
    let vote = null;
    if (buf[i] === 0) {
      byte(); // Any
    } else {
      const key = field(0x28, 33);
      assert.equal(key.length, 33);
      vote = key.toString('base64');
    }
    fields.push(height, vote, integer());
  }
  assert.equal(i, buf.length);
  return fields;
}

function stateFields(state, args) {
  const account = invoke(state, NEO, 'getAccountState', args);
  if (account.type === 'Any') return undefined;
  assert.equal(account.type, 'Struct');
  assert.equal(account.value.length, 4);
  return account.value.map(({ type, value }, i) => {
    if (i === 2) {
      if (type === 'Any') return null;
      assert.equal(type, 'ByteString');
      return value;
    }
    assert.equal(type, 'Integer');
    return decimal(value);
  });
}

test('mainnet committee RPC and NEO native call agree on all 21 keys', () => {
  const keys = result(committee, 'getcommittee', []);
  assert.equal(new Set(keys).size, 21);
  const members = invoke(roster, NEO, 'getCommittee', []);
  assert.equal(members.type, 'Array');
  assert.equal(members.value.length, 21);
  const nativeKeys = members.value.map(({ type, value }) => {
    assert.equal(type, 'ByteString');
    const hex = Buffer.from(value, 'base64').toString('hex');
    assert.match(hex, /^0[23][0-9a-f]{64}$/);
    return hex;
  });
  assert.deepEqual(nativeKeys, keys);
});

test('mainnet native balances match raw storage, token index and NEO account state', t => {
  assert.equal(cases.length, 42);
  assert.equal(new Set(cases.map(c => c.address)).size, cases.length);
  const checked = { NEO: 0, GAS: 0, both: 0, missingStorage: 0 };
  for (const c of cases) {
    const hash = c.neo.request.params[2][0].value;
    assert.match(hash, /^0x[0-9a-f]{40}$/);
    const bytes = Buffer.from(hash.slice(2), 'hex').reverse();
    assert.equal(addressOf(bytes), c.address);
    // Native/FungibleToken.cs uses Prefix_Account = 20 for either token.
    const key = Buffer.concat([Buffer.of(0x14), bytes]).toString('base64');
    const args = [{ type: 'Hash160', value: hash }];
    const index = result(c.index, 'getnep17balances', [c.address]);
    assert.equal(index.address, c.address);
    const state = stateFields(c.state, args);

    let positive = 0;
    for (const [symbol, contract, call, storage] of [
      ['NEO', NEO, c.neo, c.storeNeo],
      ['GAS', GAS, c.gas, c.storeGas]
    ]) {
      const label = c.address + ' ' + symbol;
      const invocation = invoke(call, contract, 'balanceOf', args);
      assert.equal(invocation.type, 'Integer');
      const balance = decimal(invocation.value);
      const entries = index.balance.filter(row => row.assethash === contract);
      assert.ok(entries.length <= 1, label);
      if (entries.length) assert.equal(decimal(entries[0].amount), balance, label);
      if (contract === NEO && state) assert.equal(state[0], balance, label);

      const raw = result(storage, 'getstorage', [contract, key]);
      if (raw === undefined) {
        checked.missingStorage++;
        continue; // No independent storage observation.
      }
      const fields = decodeAccount(raw, contract);
      assert.equal(fields[0], balance, label);
      if (contract === NEO) assert.deepEqual(fields, state, label);
      if (balance > 0n && entries.length) {
        checked[symbol]++;
        positive++;
      }
    }
    if (positive === 2) checked.both++;
  }
  t.diagnostic(JSON.stringify(checked));
  // Pin coverage so losing a usable observation fails the replay.
  assert.deepEqual(checked, { NEO: 25, GAS: 40, both: 25, missingStorage: 19 });
});
