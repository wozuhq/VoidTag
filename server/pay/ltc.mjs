/* Litecoin, read-only.

   This module never holds a key and never signs anything. It answers two
   questions: how many litoshis a euro price is worth right now, and what has
   arrived at the shop address. The decision to mint a licence lives in the
   route layer, where the order table is — this file has no database handle on
   purpose, so it cannot approve anything by accident.

   Data comes from a public Esplora instance. No API key, no account, no cost.
   Every call has a deadline through `safeFetch`'s second argument. */

import { safeFetch } from '../security.mjs';

export const SATS = 100_000_000;

/* A payment of a few euros does not justify waiting for a block. One
   confirmation keeps it honest; the amount match is what identifies the order,
   and an unconfirmed transaction that pays the exact unique amount can only
   have been sent by the buyer. Set LTC_MIN_CONFIRMATIONS=0 to accept mempool
   only, 2 to be stricter. */
const MIN_CONFIRMATIONS = Math.max(0, Number(process.env.LTC_MIN_CONFIRMATIONS ?? 1));

/* Rate cache. CoinGecko allows a handful of calls a minute; the shop needs one
   every five minutes at most. A failed refresh keeps the last good number —
   showing a stale rate is better than refusing to sell. */
const RATE_TTL_MS = 5 * 60_000;
const RATE_FALLBACK = Number(process.env.LTC_RATE_FALLBACK || 40);

export function createLitecoin({
  address = process.env.LTC_ADDRESS || 'ltc1qkxchgksvwr8w3h9n5s3lglakevzwlkfz8ygev3',
  explorer = process.env.LTC_EXPLORER || 'https://litecoinspace.org/api',
  rateUrl = process.env.LTC_RATE_URL || 'https://api.coingecko.com/api/v3/simple/price?ids=litecoin&vs_currencies=eur',
} = {}) {
  let cachedRate = 0;
  let cachedAt = 0;
  let lastError = null;

  async function refreshRate() {
    const res = await safeFetch(rateUrl, { headers: { Accept: 'application/json' } }, 8000);
    if (!res.ok) throw new Error(`rate ${res.status}`);
    const body = await res.json();
    const value = Number(body?.litecoin?.eur);
    if (!Number.isFinite(value) || value <= 0) throw new Error('rate malformed');
    return value;
  }

  /* Always returns a positive number: cache, then network, then the constant.
     The caller never has to handle an unknown price, which is what would
     otherwise become a zero-amount invoice. */
  async function eurPerLtc() {
    const now = Date.now();
    if (cachedRate && now - cachedAt < RATE_TTL_MS) return cachedRate;
    try {
      cachedRate = await refreshRate();
      cachedAt = now;
      lastError = null;
    } catch (err) {
      lastError = err.message;
      if (!cachedRate) cachedRate = RATE_FALLBACK;
    }
    return cachedRate;
  }

  async function satsForCents(cents) {
    const rate = await eurPerLtc();
    const sats = Math.round(((Number(cents) || 0) / 100 / rate) * SATS);
    return Math.max(1, sats);
  }

  /* Recent transactions paying the shop address, newest first. Unconfirmed
     ones are included by the explorer with `status.confirmed === false`; they
     still carry the value, which is all the matcher needs. */
  async function incoming() {
    const url = `${explorer}/address/${encodeURIComponent(address)}/txs`;
    const res = await safeFetch(url, { headers: { Accept: 'application/json' } }, 10_000);
    if (!res.ok) throw new Error(`explorer ${res.status}`);

    const txs = await res.json();
    if (!Array.isArray(txs)) throw new Error('explorer payload is not a list');

    const out = [];
    for (const tx of txs) {
      if (!tx || !tx.txid || !Array.isArray(tx.vout)) continue;

      let paid = 0;
      for (const v of tx.vout) {
        if (v && v.scriptpubkey_address === address) paid += Number(v.value) || 0;
      }
      if (paid <= 0) continue;

      const height = tx.status?.block_height ?? null;
      out.push({
        txid: String(tx.txid),
        sats: paid,
        confirmed: Boolean(tx.status?.confirmed),
        height,
        block_time: tx.status?.block_time ?? null,
      });
    }
    return out;
  }

  /* One transaction, read from chain, with every output kept. The caller needs
     to tell "no such transaction" from "this transaction paid somebody else",
     because the two mean different things to a buyer who mistyped a txid. */
  async function transaction(txid) {
    if (!/^[0-9a-f]{64}$/i.test(String(txid || ''))) return null;
    const res = await safeFetch(`${explorer}/tx/${txid}`, { headers: { Accept: 'application/json' } }, 10_000);
    if (res.status === 404) return { txid: String(txid).toLowerCase(), found: false, sats: 0, outputs: [] };
    if (!res.ok) throw new Error(`explorer ${res.status}`);

    const tx = await res.json();
    const outputs = (tx?.vout || []).map(v => ({
      address: v?.scriptpubkey_address || null,
      sats: Number(v?.value) || 0,
    }));

    return {
      txid: String(tx.txid || txid).toLowerCase(),
      found: true,
      sats: outputs.reduce((n, o) => (o.address === address ? n + o.sats : n), 0),
      outputs,
      confirmed: Boolean(tx.status?.confirmed),
      height: tx.status?.block_height ?? null,
      block_time: tx.status?.block_time ?? null,
    };
  }

  /* The whole verdict for a manual payment, in one place, so the site and the
     bot cannot disagree. Every branch is derived from chain data — a caller can
     supply a txid, never a result. */
  async function verify({ txid, expectedSats, minConfirmations = MIN_CONFIRMATIONS }) {
    let tx;
    try {
      tx = await transaction(txid);
    } catch (err) {
      return { state: 'explorer_down', detail: err.message };
    }
    if (!tx) return { state: 'bad_txid' };
    if (!tx.found) return { state: 'not_found' };
    if (tx.sats <= 0) return { state: 'wrong_address', tx };
    if (!matches(expectedSats, tx.sats)) {
      return { state: 'amount_mismatch', tx, expected_sats: Number(expectedSats), got_sats: tx.sats };
    }

    const confirms = tx.confirmed ? 1 : 0;
    if (confirms < minConfirmations) return { state: 'awaiting_confirmations', tx, confirms };
    return { state: 'paid', tx, confirms };
  }

  /* An amount identifies an order. A payer who rounds the display to four
     decimals lands within a few thousand litoshis of the invoice, so the
     tolerance is wide enough to forgive that and narrow enough that two
     different tiers can never collide — the smallest gap between two plans is
     about 100 000 litoshis at any believable rate. */
  function matches(paySats, incomingSats) {
    return Math.abs(Number(paySats) - Number(incomingSats)) <= 2000;
  }

  function settlement(tx) {
    if (!tx) return 'unknown';
    if (tx.confirmed && (tx.height ?? 0) > 0) return 'confirmed';
    return 'mempool';
  }

  return {
    address,
    explorer,
    minConfirmations: MIN_CONFIRMATIONS,
    eurPerLtc,
    satsForCents,
    incoming,
    transaction,
    verify,
    matches,
    settlement,
    status: () => ({ address, explorer, rate: cachedRate, rate_error: lastError, min_confirmations: MIN_CONFIRMATIONS }),
  };
}
