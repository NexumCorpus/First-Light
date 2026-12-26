// Local file identity using a versioned tree of SHA-256 digests.
(() => {
  "use strict";
  const SCHEME = "fl-tree-sha256-v1";
  const CHUNK_BYTES = 4 * 1024 ** 2;
  const MAX_BYTES = 64 * 1024 ** 3;

  async function digest(blob, { signal, onProgress } = {}) {
    const cancelled = () => new DOMException("Fingerprint cancelled.", "AbortError");
    function check() {
      if (signal?.aborted) throw cancelled();
    }
    check();
    if (signal != null && (typeof signal.addEventListener !== "function" ||
        typeof signal.removeEventListener !== "function")) {
      throw new TypeError("Expected an AbortSignal.");
    }
    if (onProgress != null && typeof onProgress !== "function") {
      throw new TypeError("Expected a progress callback.");
    }
    let total, slice;
    try {
      total = blob?.size;
      slice = blob?.slice;
    } catch {
      throw new DOMException("Could not inspect this file.", "NotReadableError");
    }
    if (!Number.isSafeInteger(total) || typeof slice !== "function") {
      throw new TypeError("Expected a Blob with an integer byte length.");
    }
    if (total < 0 || total > MAX_BYTES) throw new RangeError("File size outside the 64 GiB limit.");
    const subtle = globalThis.crypto?.subtle;
    if (typeof subtle?.digest !== "function") {
      throw new DOMException("Web Crypto is required for file identity.", "NotSupportedError");
    }

    function progress(loaded) {
      check();
      try {
        onProgress?.({ loaded, total });
      } catch {
        throw new DOMException("Progress callback failed.", "OperationError");
      }
      check();
    }
    async function sha256(bytes) {
      check();
      let hash;
      try {
        hash = new Uint8Array(await subtle.digest("SHA-256", bytes));
        if (hash.length !== 32) throw new Error();
      } catch {
        throw new DOMException("Could not fingerprint this file.", "OperationError");
      }
      check();
      return hash;
    }

    async function compute() {
      // Hash the exact ASCII ID prefix followed by the ordered raw leaf digests.
      const prefix = [SCHEME, CHUNK_BYTES, total, ""].join(":");
      const header = Uint8Array.from(prefix, c => c.charCodeAt(0));
      const root = new Uint8Array(header.length + 32 * Math.ceil(total / CHUNK_BYTES));
      root.set(header);
      if (total) progress(0);
      for (let start = 0, i = 0; start < total; start += CHUNK_BYTES, i++) {
        const end = Math.min(start + CHUNK_BYTES, total);
        let bytes;
        try {
          const part = slice.call(blob, start, end);
          if (part.size !== end - start) throw new Error();
          bytes = await part.arrayBuffer();
          if (bytes.byteLength !== end - start) throw new Error();
        } catch {
          throw new DOMException("Could not read a file slice.", "NotReadableError");
        }
        check();
        root.set(await sha256(bytes), header.length + 32 * i);
        if (end < total) progress(end);
      }
      const hash = await sha256(root);
      progress(total);
      return prefix + Array.from(hash, b => b.toString(16).padStart(2, "0")).join("");
    }

    // Native reads and digests cannot be interrupted. Reject immediately and
    // stop at the current slice when its pending operation returns.
    if (!signal) return compute();
    let abort;
    const stopped = new Promise((_, reject) => {
      abort = () => reject(cancelled());
      signal.addEventListener("abort", abort, { once: true });
    });
    try {
      return await Promise.race([compute(), stopped]);
    } finally {
      signal.removeEventListener("abort", abort);
    }
  }

  globalThis.PrintIdentity = Object.freeze({ SCHEME, CHUNK_BYTES, MAX_BYTES, digest });
})();
