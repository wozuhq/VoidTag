/* VOIDTAG — scan engine.
   A job is a set of lanes walking one handle space through the client's own
   proxy pool. Everything the interface shows is produced here: the stream, the
   hits table, the counters, the pool grid.

   Two rules the code holds to without exception:
     1. A handle is only reported OPEN when Discord answered `taken:false`.
     2. A check is only counted contraband-free against the licence's daily cap
        after the request actually left the socket.

   State lives in memory; the durable parts — job row, counters, hits, the daily
   counter on the licence — are written to the same SQLite file the bot reads. */

import crypto from 'node:crypto';
import { parsePool, probe } from './net.mjs';
import { attempt } from './discord.mjs';
import {
  CATEGORIES, isValidCategory, randomHandle, handleAt, spaceOf, isDeliverable,
} from './gen.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);

export function createEngine({ db, env }) {
  const maxLanesCap = Math.max(1, Number(env.engineMaxLanes || 512));
  const defaultTimeout = Math.max(2000, Number(env.engineTimeoutMs || 12000));
  const probeConcurrency = Math.max(1, Number(env.engineProbeConcurrency || 24));
  const allowDirect = Boolean(env.engineAllowDirect);

  const jobs = new Map();

  const Q = {
    licenseGet: db.prepare('SELECT * FROM licenses WHERE id = ?'),
    licenseDay: db.prepare('UPDATE licenses SET checks_today = ?, day_key = ? WHERE id = ?'),
    planGet: db.prepare('SELECT * FROM plans WHERE id = ?'),
    jobNew: db.prepare(`
      INSERT INTO scan_jobs (id, license_id, discord_id, preset, mode, lanes, cursor, status, counters)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'running', '{}')`),
    jobUpdate: db.prepare(`
      UPDATE scan_jobs SET status = ?, counters = ?, cursor = ?, updated_at = ?, stopped_at = ?
      WHERE id = ?`),
    jobGet: db.prepare('SELECT * FROM scan_jobs WHERE id = ?'),
    jobLive: db.prepare("SELECT * FROM scan_jobs WHERE discord_id = ? AND status IN ('running','paused')"),
    hitsAdd: db.prepare("INSERT OR IGNORE INTO hits (username, preset, found_by) VALUES (?, ?, ?)"),
    hitsList: db.prepare('SELECT username, preset, checked_at FROM hits ORDER BY checked_at DESC LIMIT ?'),
    hitsAll: db.prepare('SELECT username, preset, checked_at FROM hits ORDER BY checked_at ASC'),
  };

  /* ------------------------------------------------------------- helpers */

  function emit(job, payload) {
    const line = 'data: ' + JSON.stringify(payload) + '\n\n';
    for (const res of job.subs) {
      try { res.write(line); } catch (_) { job.subs.delete(res); }
    }
  }

  function counters(job) {
    return {
      checked: job.checked,
      open: job.open,
      taken: job.taken,
      invalid: job.invalid,
      rate: job.rate,
      errors: job.errors,
      cps: job.cps(),
      budget: job.budget,
      remaining: Math.max(0, job.budget - job.checked),
    };
  }

  let statClock = 0;
  let saveClock = 0;

  function pushStat(job, force = false) {
    const now = Date.now();
    if (!force && now - (job.statAt || 0) < 220) return;
    job.statAt = now;
    emit(job, { t: 'stat', ...counters(job), mode: job.mode, lanes: job.lanes });
    if (force || now - (job.saveAt || 0) > 4000) {
      job.saveAt = now;
      save(job);
    }
  }

  function save(job) {
    try {
      Q.jobUpdate.run(job.status, JSON.stringify(counters(job)),
        JSON.stringify({ ci: job.ci, i: job.i }), new Date().toISOString(),
        job.status === 'running' || job.status === 'paused' ? null : new Date().toISOString(),
        job.id);
      Q.licenseDay.run(job.checkedToday, today(), job.licenseId);
    } catch (err) {
      console.warn('[engine] save', err.message);
    }
  }

  function poolSnapshot(job) {
    return job.pool.map(p => ({
      label: p.p.label,
      state: p.dead ? 'dead' : p.bannedUntil > Date.now() ? 'banned' : p.ok ? 'alive' : 'unknown',
      latency_ms: p.latency,
      checks: p.checks,
      fails: p.fails,
    }));
  }

  function pushPool(job) {
    emit(job, { t: 'pool', proxies: poolSnapshot(job), alive: job.pool.filter(p => p.ok && !p.dead).length, total: job.pool.length });
  }

  function finish(job, reason) {
    if (job.halt) return;
    job.halt = true;
    job.status = reason === 'stopped' ? 'stopped' : 'done';
    job.reason = reason;
    job.cpsStop();
    save(job);
    pushStat(job, true);
    emit(job, { t: 'state', status: job.status, reason, job: job.id });
    const note = {
      cap: 'Daily check limit reached for this licence.',
      no_proxy: 'No proxy left that can reach Discord.',
      exhausted: 'Every selected category has been walked.',
      stopped: 'Stopped.',
      error: 'Stopped after an internal error.',
    }[reason] || reason;
    log(job, 'engine', note, 'v-invalid');
  }

  function log(job, name, extra, cls) {
    emit(job, { t: 'log', name, extra: extra || '', cls: cls || 'v-invalid', at: Date.now() });
  }

  /* --------------------------------------------------------- proxy pick */

  function pick(job) {
    const now = Date.now();
    let best = null;
    for (let k = 0; k < job.pool.length; k++) {
      const p = job.pool[(job.rr + k) % job.pool.length];
      if (p.dead) continue;
      if (p.bannedUntil > now) continue;
      best = p;
      job.rr = (job.rr + k + 1) % job.pool.length;
      break;
    }
    return best;
  }

  function allGone(job) {
    const now = Date.now();
    return job.pool.every(p => p.dead || (p.bannedUntil > now));
  }

  /* A rate limit is a wait, not a failure: the lane sleeps until the proxy's
     window reopens instead of burning the job. Only a pool where every proxy is
     actually dead ends the run. */
  function allDead(job) {
    return job.pool.length > 0 && job.pool.every(p => p.dead);
  }

  function nextWait(job) {
    const now = Date.now();
    let soonest = Infinity;
    for (const p of job.pool) if (!p.dead && p.bannedUntil > now) soonest = Math.min(soonest, p.bannedUntil);
    return soonest === Infinity ? 250 : Math.max(80, Math.min(2000, soonest - now));
  }

  /* ---------------------------------------------------------- generation */

  function makeNext(job) {
    const seen = new Set();
    let attempts = 0;

    return function next() {
      if (job.mode === 'random') {
        for (;;) {
          const cat = job.cats[crypto.randomInt(0, job.cats.length)];
          const handle = randomHandle(cat);
          if (!isDeliverable(handle)) continue;
          /* A repeat run of 3n cannot collide, but 24h of randomness finally
             will. Skipping a seen handle is cheaper than re-checking it. */
          if (seen.has(handle) && attempts++ < 64) continue;
          seen.add(handle);
          if (seen.size > 100000) seen.clear();
          attempts = 0;
          return { cat, handle };
        }
      }

      for (let guard = 0; guard <= job.cats.length; guard++) {
        const cat = job.cats[job.ci % job.cats.length];
        const size = spaceOf(cat);
        if (job.i < size) {
          const handle = handleAt(cat, job.i);
          job.i += 1;
          if (isDeliverable(handle)) return { cat, handle };
          continue;
        }
        job.ci = (job.ci + 1) % job.cats.length;
        job.i = 0;
        if (job.ci === 0) { job.exhausted = true; return null; }
      }
      job.exhausted = true;
      return null;
    };
  }

  /* --------------------------------------------------------------- lanes */

  async function lane(job) {
    while (!job.halt) {
      if (job.status === 'paused') { await sleep(160); continue; }
      if (job.checkedToday >= job.budget) { finish(job, 'cap'); return; }

      const px = pick(job);
      if (!px) {
        if (allDead(job)) { finish(job, 'no_proxy'); return; }
        const wait = nextWait(job);
        if (!job.waitLogged || Date.now() - job.waitLogged > 30000) {
          job.waitLogged = Date.now();
          const soon = Math.min(...job.pool.filter(p => !p.dead && p.bannedUntil > Date.now()).map(p => p.bannedUntil));
          log(job, 'pool', Number.isFinite(soon)
            ? 'all lanes rate-limited — next window in ' + Math.max(1, Math.round((soon - Date.now()) / 1000)) + 's'
            : 'waiting on pool', 'v-rate');
        }
        await sleep(wait);
        continue;
      }

      const pickNext = job.next();
      if (!pickNext) { finish(job, 'exhausted'); return; }

      const { cat, handle } = pickNext;
      const started = Date.now();
      const r = await attempt(px.p, handle, { timeoutMs: job.timeoutMs });
      px.checks += 1;
      px.latency = Date.now() - started;

      switch (r.verdict) {
        case 'OPEN': {
          job.open += 1;
          job.checked += 1;
          job.checkedToday += 1;
          px.ok = true;
          px.fails = 0;
          const ins = Q.hitsAdd.run(handle, cat, job.discordId);
          if (ins.changes) {
            emit(job, { t: 'hit', handle, cat, at: Date.now() });
            log(job, handle, 'OPEN', 'v-open');
          }
          break;
        }
        case 'TAKEN':
          job.taken += 1; job.checked += 1; job.checkedToday += 1;
          px.ok = true; px.fails = 0;
          break;
        case 'INVALID':
          job.invalid += 1; job.checked += 1; job.checkedToday += 1;
          px.ok = true; px.fails = 0;
          break;
        case 'RATE_LIMIT': {
          job.rate += 1;
          const until = Date.now() + Math.round((r.retry_after || 1) * 1000);
          px.bannedUntil = until;
          log(job, px.p.label, 'rate ' + Math.round(r.retry_after || 1) + 's', 'v-rate');
          break;
        }
        case 'CF_BLOCK':
          job.rate += 1;
          px.bannedUntil = Date.now() + Math.max(30, (r.retry_after || 60)) * 1000;
          px.fails += 1;
          if (px.fails >= 3) px.dead = true;
          log(job, px.p.label, 'challenge', 'v-rate');
          break;
        case 'PROXY_ERR':
          job.errors += 1;
          px.fails += 1;
          px.ok = false;
          if (px.fails >= 4) px.dead = true;
          log(job, px.p.label, 'proxy error', 'v-taken');
          break;
        default:
          job.errors += 1;
          px.fails += 1;
          px.ok = false;
          if (px.fails >= 4) px.dead = true;
          log(job, px.p.label, (r.reason || 'upstream'), 'v-taken');
          break;
      }

      pushStat(job);
    }
  }

  /* -------------------------------------------------------------- public */

  function cpsOf(job) {
    const dt = (Date.now() - job.startedAt) / 1000;
    return dt > 0.5 ? Math.round((job.checked / dt) * 10) / 10 : 0;
  }

  function buildJob({ user, license, plan, categories, mode, lanes, poolText }) {
    const cats = [...new Set((categories || []).filter(c => typeof c === 'string'))]
      .filter(isValidCategory);
    if (!cats.length) throw Object.assign(new Error('PICK_CATEGORY'), { status: 400, code: 'PICK_CATEGORY' });

    const { proxies, rejected } = parsePool(poolText || '', { max: 5000 });
    if (!proxies.length && !allowDirect) {
      throw Object.assign(new Error('NO_PROXY'), {
        status: 400, code: 'NO_PROXY',
        detail: rejected.length ? rejected.slice(0, 3) : undefined,
      });
    }

    const laneCap = Math.min(plan.max_lanes || 16, maxLanesCap);
    const wantLanes = Math.max(1, Math.min(Number(lanes) || 1, laneCap));
    const usable = proxies.length || 1;

    const budget = Math.max(0, Number(plan.max_checks_per_day) || 0);

    const job = {
      id: 'job_' + crypto.randomBytes(8).toString('hex'),
      licenseId: license.id,
      discordId: user.discord_id,
      planId: plan.id,
      cats,
      mode: mode === 'sequential' ? 'sequential' : 'random',
      lanes: Math.min(wantLanes, Math.max(1, usable)),
      rc: Math.min(wantLanes, Math.max(1, usable)),
      timeoutMs: defaultTimeout,
      startedAt: Date.now(),
      status: 'running',
      halt: false,
      exhausted: false,
      ci: 0,
      i: 0,
      rr: 0,
      checked: 0,
      open: 0,
      taken: 0,
      invalid: 0,
      rate: 0,
      errors: 0,
      checkedToday: Number(license.checks_today) || 0,
      budget,
      subs: new Set(),
      cps: () => cpsOf(job),
      cpsStop: () => {},
    };

    if (allowDirect && !proxies.length) {
      /* Local smoke test only: one synthetic lane that talks to Discord from
         this machine's own address. Off unless the operator asks for it. */
      proxies.push({ scheme: 'direct', host: '127.0.0.1', port: 0, label: 'direct', direct: true });
    }

    job.pool = proxies.map(p => ({
      p, checks: 0, fails: 0, ok: false, dead: false, bannedUntil: 0, latency: null,
    }));

    job.next = makeNext(job);
    return job;
  }

  function start({ user, license, categories, mode, lanes, poolText }) {
    const plan = Q.planGet.get(license.plan_id);
    if (!plan) throw Object.assign(new Error('NO_PLAN'), { status: 409, code: 'NO_PLAN' });

    const running = Q.jobLive.get(user.discord_id);
    if (running) {
      const live = jobs.get(running.id);
      if (live) {
        throw Object.assign(new Error('JOB_RUNNING'), { status: 409, code: 'JOB_RUNNING', job: running.id });
      }
      /* The row survived a restart; nothing is driving it, so close it here
         instead of refusing the new run forever. */
      Q.jobUpdate.run('stopped', running.counters, running.cursor,
        new Date().toISOString(), new Date().toISOString(), running.id);
    }

    if ((Number(license.checks_today) || 0) >= (Number(plan.max_checks_per_day) || 0)) {
      throw Object.assign(new Error('DAILY_CAP'), {
        status: 429, code: 'DAILY_CAP',
        reset_at: new Date(Date.UTC(
          new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1,
        )).toISOString(),
      });
    }

    const job = buildJob({ user, license, plan, categories, mode, lanes, poolText });

    Q.jobNew.run(job.id, job.licenseId, job.discordId, job.cats.join(','), job.mode, job.lanes,
      JSON.stringify({ ci: job.ci, i: job.i }));

    jobs.set(job.id, job);

    log(job, 'engine', `${job.mode} · ${job.cats.length} cat · ${job.lanes} lanes`, 'v-open');
    log(job, 'pool', `${job.pool.length} proxies loaded`, 'v-open');
    pushPool(job);
    emit(job, { t: 'state', status: 'running', job: job.id });
    pushStat(job, true);

    /* Lanes are independent. One proxy dying takes down one lane, not the run. */
    const laneCount = Math.min(job.lanes, job.pool.length);
    for (let n = 0; n < laneCount; n++) {
      lane(job).catch(err => {
        console.warn('[engine] lane', err.message);
        job.errors += 1;
        finish(job, 'error');
      });
    }

    return { job_id: job.id, lanes: laneCount, budget: job.budget, checked_today: job.checkedToday };
  }

  function get(user, id) {
    const job = jobs.get(String(id || ''));
    if (!job || job.discordId !== user.discord_id) return null;
    return job;
  }

  /* The live job for this account, if any: lets a reloaded tab re-attach to the
     stream instead of orphaning a run that is still burning proxies. */
  function live(user) {
    const job = [...jobs.values()].find(j => j.discordId === user.discord_id && !j.halt);
    if (!job) return null;
    return { id: job.id, status: job.status, ...counters(job) };
  }

  function stop(user, id) {
    const job = get(user, id) || [...jobs.values()].find(j => j.discordId === user.discord_id && !j.halt);
    if (!job) return { ok: true, status: 'stopped' };
    if (job.halt) return { ok: true, status: job.status, job: job.id, ...counters(job) };
    job.status = 'stopped';
    finish(job, 'stopped');
    return { ok: true, status: 'stopped', job: job.id, ...counters(job) };
  }

  function setStatus(user, id, status) {
    const job = get(user, id) || [...jobs.values()].find(j => j.discordId === user.discord_id && !j.halt);
    if (!job) throw Object.assign(new Error('NO_JOB'), { status: 404, code: 'NO_JOB' });
    if (job.halt) return { ok: true, status: job.status };
    job.status = status;
    save(job);
    emit(job, { t: 'state', status, job: job.id });
    return { ok: true, status, job: job.id, ...counters(job) };
  }

  function subscribe(user, id, res) {
    const job = get(user, id) || [...jobs.values()].find(j => j.discordId === user.discord_id && !j.halt);
    if (!job) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'NO_JOB' }));
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    res.write('data: ' + JSON.stringify({
      t: 'hello', job: job.id, status: job.status, mode: job.mode,
      lanes: job.lanes, cats: job.cats, ...counters(job),
    }) + '\n\n');
    res.write('data: ' + JSON.stringify({
      t: 'pool', proxies: poolSnapshot(job),
      alive: job.pool.filter(p => p.ok && !p.dead).length, total: job.pool.length,
    }) + '\n\n');

    job.subs.add(res);
    const beat = setInterval(() => {
      try { res.write(': ping\n\n'); } catch (_) { /* closed */ }
    }, 25000);
    beat.unref?.();

    const drop = () => { clearInterval(beat); job.subs.delete(res); };
    res.on('close', drop);
    res.on('error', drop);
  }

  /* Pool test: every proxy against the real destination, bounded concurrency,
     results reported per line. A proxy that cannot complete TLS to Discord is
     marked dead, not "unknown". */
  async function testPool(list, { timeoutMs = 9000 } = {}) {
    const { proxies, rejected } = parsePool(list || '', { max: 2000 });
    if (!proxies.length) {
      throw Object.assign(new Error('NO_PROXY'), { status: 400, code: 'NO_PROXY', rejected: rejected.slice(0, 5) });
    }

    const results = new Array(proxies.length);
    let next = 0;
    const runners = Array.from({ length: Math.min(probeConcurrency, proxies.length) }, async () => {
      for (;;) {
        const i = next++;
        if (i >= proxies.length) return;
        const r = await probe(proxies[i], { timeoutMs });
        results[i] = { label: proxies[i].label, state: r.ok ? 'alive' : 'dead', ...r };
      }
    });
    await Promise.all(runners);

    return {
      total: proxies.length,
      alive: results.filter(r => r.ok).length,
      dead: results.filter(r => !r.ok).length,
      rejected: rejected.slice(0, 20),
      proxies: results,
    };
  }

  function hits({ limit = 200, exportAll = false, allowExport = false } = {}) {
    if (exportAll && !allowExport) {
      throw Object.assign(new Error('EXPORT_LOCKED'), { status: 402, code: 'EXPORT_LOCKED' });
    }
    return exportAll ? Q.hitsAll.all() : Q.hitsList.all(limit);
  }

  function status() {
    const live = [...jobs.values()].filter(j => !j.halt);
    const now = Date.now();
    const cps = live.reduce((n, j) => {
      const dt = (now - j.startedAt) / 1000;
      return dt > 1 ? n + j.checked / dt : n;
    }, 0);
    return {
      enabled: true,
      jobs: live.length,
      lanes: live.reduce((n, j) => n + j.lanes, 0),
      checked: live.reduce((n, j) => n + j.checked, 0),
      cps: Math.round(cps * 10) / 10,
      categories: CATEGORIES.length,
      direct: allowDirect,
    };
  }

  /* Leftovers from a previous process are marked stopped once, at boot: a row
     that says 'running' with no driver is a lie the interface would repeat. */
  (function reconcile() {
    try {
      const stale = db.prepare("SELECT id FROM scan_jobs WHERE status = 'running'").all();
      for (const row of stale) {
        db.prepare("UPDATE scan_jobs SET status = 'stopped', stopped_at = ? WHERE id = ?")
          .run(new Date().toISOString(), row.id);
      }
      if (stale.length) console.log(`[engine] closed ${stale.length} orphaned job(s)`);
    } catch (err) {
      console.warn('[engine] reconcile', err.message);
    }
  })();

  return { start, stop, pause: (u, i) => setStatus(u, i, 'paused'), resume: (u, i) => setStatus(u, i, 'running'), get, live, subscribe, testPool, hits, status, counters };
}
