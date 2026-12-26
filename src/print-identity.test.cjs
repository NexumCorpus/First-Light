"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash, webcrypto } = require("node:crypto");
const { Blob, File } = require("node:buffer");
const { getEventListeners } = require("node:events");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

const code = readFileSync(join(__dirname, "print-identity.js"), "utf8");
require("./print-identity.js");
const identity = globalThis.PrintIdentity;
const chunk = 4194304;
const limit = 68719476736;
const secret = "private-file-name.mov";

function sandbox(crypto) {
  // Classic script, no Node imports or DOM, no access to network or storage.
  const scope = { crypto, DOMException };
  runInNewContext(code, scope);
  return scope.PrintIdentity;
}

function reference(bytes) {
  // Independent Node streaming API. Feed the root incrementally.
  const prefix = "fl-tree-sha256-v1:4194304:" + bytes.length + ":";
  const root = createHash("sha256").update(prefix, "ascii");
  for (let i = 0; i < bytes.length; i += chunk) {
    root.update(createHash("sha256").update(bytes.subarray(i, i + chunk)).digest());
  }
  return prefix + root.digest("hex");
}

function rejected(promise, name) {
  return assert.rejects(promise, error => {
    assert.equal(error.name, name);
    assert.equal(String(error).includes(secret), false);
    return true;
  });
}

test("frozen classic-script API and fixed independent reference vectors", async () => {
  assert.ok(Object.isFrozen(identity));
  assert.equal(identity.SCHEME, "fl-tree-sha256-v1");
  assert.equal(identity.CHUNK_BYTES, chunk);
  assert.equal(identity.MAX_BYTES, limit);
  const a = Buffer.alloc(chunk, 97);
  const cases = [
    [Buffer.alloc(0), "ece6f8964ece71a83c2b086c8104f2abe85a89e9fa4699be46abb4764042fd3b"],
    [Buffer.from("abc"), "1a813a83d91791db8d61caecbc0d029c714a83ea8cda76de9050ccde98123836"],
    [a, "bc9d59201ad5c5bd36fd9d6a1ebef06c6861dfb3f39a226cba224af61dc9f71d"],
    [Buffer.concat([a, Buffer.alloc(chunk, 98), Buffer.from("end")]),
      "fa2065553b19e179ca5c6e57af9286c43313dcd63d299aec1cf276e285441daa"],
  ];
  for (const [bytes, hex] of cases) {
    const id = await identity.digest(new Blob([bytes]));
    assert.equal(id, reference(bytes));
    assert.equal(id, "fl-tree-sha256-v1:4194304:" + bytes.length + ":" + hex);
    assert.equal(JSON.parse(JSON.stringify(id)), id);
  }
});

test("identical bytes survive rename, reordered chunks and a middle edit change identity", async () => {
  const a = Buffer.alloc(chunk, 1), b = Buffer.alloc(chunk, 2), c = Buffer.alloc(chunk, 3);
  const original = new File([a, b, c], secret, { type: "video/mp4", lastModified: 1 });
  const renamed = new File([a, b, c], "other.webm", { type: "video/webm", lastModified: 2 });
  const id = await identity.digest(original);
  assert.equal(id, await identity.digest(renamed));
  assert.notEqual(id, await identity.digest(new Blob([b, a, c])));
  b[chunk / 2] ^= 1;
  assert.notEqual(id, await identity.digest(new Blob([a, b, c])));
  assert.notEqual(id, await identity.digest(new Blob([original, new Uint8Array(1)])));
});

test("sequential exact slices, private progress and completion after root hash", async () => {
  const bytes = Buffer.alloc(chunk + 13, 171);
  const events = [];
  const stub = {
    size: bytes.length,
    get name() { throw new Error(secret); },
    arrayBuffer() { assert.fail("whole file was requested"); },
    slice(start, end) {
      events.push(["slice", start, end]);
      return new Blob([bytes.subarray(start, end)]);
    },
  };
  const api = sandbox({ subtle: {
    async digest(algorithm, data) {
      assert.equal(algorithm, "SHA-256");
      events.push(["hash", data.byteLength]);
      return webcrypto.subtle.digest(algorithm, data);
    },
  } });
  const controller = new AbortController();
  const id = await api.digest(stub, {
    signal: controller.signal,
    onProgress(event) {
      assert.deepEqual(Object.keys(event).sort(), ["loaded", "total"]);
      events.push(["progress", event.loaded, event.total]);
    },
  });
  assert.equal(id, reference(bytes));
  assert.deepEqual(events, [
    ["progress", 0, bytes.length], ["slice", 0, chunk], ["hash", chunk],
    ["progress", chunk, bytes.length], ["slice", chunk, bytes.length], ["hash", 13],
    ["hash", "fl-tree-sha256-v1:4194304:4194317:".length + 2 * 32],
    ["progress", bytes.length, bytes.length],
  ]);
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
  const empty = [];
  await identity.digest(new Blob(), { onProgress: p => empty.push(p) });
  assert.deepEqual(empty, [{ loaded: 0, total: 0 }]);
});

test("exact 64 GiB logical limit uses 16,384 bounded slices and a bounded root", async () => {
  // Synthetic boundary exercise only. Reuse one buffer and stub the digest.
  const oneSlice = new ArrayBuffer(chunk), leaf = new ArrayBuffer(32);
  let reads = 0, hashes = 0, rootBytes = 0;
  const api = sandbox({ subtle: {
    async digest(algorithm, input) {
      if (input === oneSlice) hashes++;
      else rootBytes = input.byteLength;
      return leaf;
    },
  } });
  await api.digest({
    size: limit,
    slice(start, end) {
      assert.equal(start, reads * chunk);
      assert.equal(end - start, chunk);
      assert.equal(reads, hashes);
      reads++;
      return { size: chunk, arrayBuffer: async () => oneSlice };
    },
  });
  assert.equal(reads, 16384);
  assert.equal(hashes, reads);
  assert.equal(rootBytes, 16384 * 32 + "fl-tree-sha256-v1:4194304:68719476736:".length);
});

test("invalid sizes, oversize inputs and unsupported crypto fail before reading", async () => {
  let reads = 0;
  const blob = { size: limit + 1, slice() { reads++; } };
  for (const size of [-1, limit + 1]) await rejected(identity.digest({ ...blob, size }), "RangeError");
  for (const size of [NaN, Infinity, 0.5, "1", 2 ** 54]) {
    await rejected(identity.digest({ ...blob, size }), "TypeError");
  }
  await rejected(identity.digest(null), "TypeError");
  await rejected(identity.digest(new Blob(), { signal: {} }), "TypeError");
  await rejected(identity.digest(new Blob(), { onProgress: true }), "TypeError");
  for (const platform of [undefined, {}, { subtle: {} }]) {
    await rejected(sandbox(platform).digest({ ...blob, size: 1 }), "NotSupportedError");
  }
  assert.equal(reads, 0);
});

test("abort before reading or on progress never starts the next slice", async () => {
  for (const at of [-1, 0, chunk]) {
    const ctrl = new AbortController();
    const event = [];
    let reads = 0;
    if (at === -1) ctrl.abort(new Error(secret));
    const blob = {
      size: chunk + 1,
      slice() { reads++; return new Blob([new Uint8Array(chunk)]); },
    };
    await rejected(identity.digest(blob, {
      signal: ctrl.signal,
      onProgress({ loaded }) {
        event.push(loaded);
        if (loaded === at) ctrl.abort(new Error(secret));
      },
    }), "AbortError");
    assert.equal(reads, at === chunk ? 1 : 0);
    assert.deepEqual(event, at === chunk ? [0, chunk] : at === 0 ? [0] : []);
    assert.equal(getEventListeners(ctrl.signal, "abort").length, 0);
  }
});

test("abort promptly during a pending read, leaf hash or root hash", { timeout: 3000 }, async () => {
  for (const phase of ["read", "leaf", "root"]) {
    const ctrl = new AbortController();
    let unblock, entered;
    const started = new Promise(resolve => { entered = resolve; });
    const wait = new Promise(resolve => { unblock = resolve; });
    const pause = async step => {
      if (phase === step) { entered(); await wait; }
    };
    const progress = [];
    let hashes = 0;
    const api = sandbox({ subtle: {
      async digest() { await pause(++hashes === 1 ? "leaf" : "root"); return new ArrayBuffer(32); },
    } });
    const result = api.digest({
      size: 1,
      slice() {
        return { size: 1, async arrayBuffer() { await pause("read"); return new ArrayBuffer(1); } };
      },
    }, { signal: ctrl.signal, onProgress: p => progress.push(p.loaded) });
    await started;
    ctrl.abort(new Error(secret));
    await rejected(result, "AbortError");
    assert.equal(getEventListeners(ctrl.signal, "abort").length, 0);
    unblock();
    await new Promise(setImmediate);
    assert.deepEqual(progress, [0]);
    assert.equal(hashes, { read: 0, leaf: 1, root: 2 }[phase]);
  }
});

test("short reads and platform failures produce no ID and redact details", async () => {
  const fail = () => { throw new Error(secret); };
  for (const blob of [
    { get size() { return fail(); } },
    { size: 4, slice: fail },
    { size: 4, slice: () => ({ size: 4, arrayBuffer: fail }) },
    { size: 4, slice: () => ({ size: 4, arrayBuffer: async () => new ArrayBuffer(2) }) },
    { size: 4, slice: () => new Blob(["short"]) },
  ]) await rejected(identity.digest(blob), "NotReadableError");
  for (const digest of [fail, async () => new ArrayBuffer(31)]) {
    await rejected(sandbox({ subtle: { digest } }).digest(new Blob(["x"])), "OperationError");
  }
  await rejected(identity.digest(new Blob(["x"]), { onProgress: fail }), "OperationError");
});
