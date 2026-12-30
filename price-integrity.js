// Validate the identity and completeness of lazy price histories before caching them.
(function attachPriceIntegrity(root) {
  async function verifyPrice(company, expected, requireManifest = true) {
    const prices = company?.daily;
    const days = Object.keys(prices ?? {}).sort();
    if (!days.length || days.some(day => !/^\d{4}-\d\d-\d\d$/.test(day) ||
      !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day ||
      !Number.isFinite(prices[day]) || prices[day] <= 0)) throw Error("Invalid adjusted prices");
    if (days.at(-1) !== company.verifiedCloseDate) throw Error("Unverified closing date");
    if (!expected && !requireManifest) return;
    if (!expected || days.length !== expected.count || days[0] !== expected.first ||
      days.at(-1) !== expected.last || company.verifiedCloseDate !== expected.verifiedCloseDate) {
      throw Error("Stale or truncated history");
    }
    if (!globalThis.crypto?.subtle) {
      // Plain HTTP development servers may have no Web Crypto. Use the full asset.
      if (requireManifest) throw Error("Cannot verify price shard");
      return;
    }
    const bytes = new TextEncoder().encode(JSON.stringify(company));
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const hash = Array.from(digest, n => n.toString(16).padStart(2, "0")).join("");
    if (hash !== expected.sha256) throw Error("Wrong company or version");
  }
  if (typeof module !== "undefined") module.exports = { verifyPrice };
  else root.PriceIntegrity = { verifyPrice };
})(globalThis);
