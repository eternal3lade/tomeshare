// Only the synchronous subset used by @tomeshare/core IDs.
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex } from "@noble/hashes/utils";
export function createHash(algorithm) {
  if (algorithm !== "sha256") throw new Error("Unsupported hash");
  const hash = sha256.create();
  return {
    update(data) {
      hash.update(data);
      return this;
    },
    digest(format) {
      if (format !== "hex") throw new Error("Unsupported digest");
      return bytesToHex(hash.digest());
    },
  };
}
