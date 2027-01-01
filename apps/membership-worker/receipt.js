/* Receipt signing lives only in the Worker. The client trusts transport
   (HTTPS origin) and the random admin secret; signatures let a future
   stateless verifier validate a receipt without its own token. */
const SECRET = "WORKER_SIGNING_SECRET";

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function signReceipt(env, receipt) {
  const raw = String(env?.[SECRET] ?? "");
  if (!raw) throw new Error("missing signing secret");
  if (
    !receipt?.table ||
    !receipt.status ||
    !Number.isSafeInteger(receipt.verifiedAt)
  )
    throw new Error("invalid receipt");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(raw),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(
      `${receipt.table}.${receipt.status}.${receipt.verifiedAt}`,
    ),
  );
  return {
    table: receipt.table,
    status: receipt.status,
    verifiedAt: receipt.verifiedAt,
    signature: base64Url(new Uint8Array(signed)),
  };
}
