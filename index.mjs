/* VOIDTAG Discord bot.

   The bot owns no state and touches no database. Every read and every write
   goes through the shop API with a shared secret, so the site and the bot can
   never disagree about who owns a key or whether an order is paid.

   Commands
     /site                    the shop link and the invite
     /plan                    live prices from the database
     /key                     the caller's own licence
     /verify                  one button, one role — no scanning, no mass DMs
     /ping                    API reachability

     /genkey  user plan       owner: mint a key, bound at birth
     /orders  [limit]         owner: pending Litecoin invoices
     /confirm ref [txid]      owner: settle an order against the chain
     /revoke  key [reason]    owner: kill a key everywhere
     /stats                   owner: keys, orders, engine

   Run with:  npm start      (node --env-file=.env index.mjs)
*/

import http from 'node:http';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  MessageFlags,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder,
} from 'discord.js';

const {
  DISCORD_BOT_TOKEN,
  BOT_API_SECRET,
  API_BASE = 'http://localhost:8787',
  DISCORD_GUILD_ID,
  VERIFY_ROLE_ID,
  OWNER_ID,
} = process.env;

const API = API_BASE.replace(/\/+$/, '');
const OWNER = String(OWNER_ID || '').trim();
const VERIFY_ROLE = String(VERIFY_ROLE_ID || '').trim();

/* ------------------------------------------------------------------ checks */
const missing = [];
if (!DISCORD_BOT_TOKEN) missing.push('DISCORD_BOT_TOKEN');
if (!BOT_API_SECRET) missing.push('BOT_API_SECRET');
if (missing.length) {
  console.error(`[bot] missing env: ${missing.join(', ')}`);
  console.error('[bot] copy .env.example to .env and fill it.');
  process.exit(1);
}

const PLANS = ['free', 'day', 'week', 'month', 'lifetime'];
const isOwner = id => Boolean(OWNER) && String(id) === OWNER;

/* ------------------------------------------------------------------- api */
/* One door to the shop. A non-2xx answer is turned into the error code the
   server sent, because "ALREADY_CLAIMED" is a sentence a buyer can act on and
   "HTTP 409" is not. */
async function shop(path, { method = 'GET', body } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);

  let res;
  try {
    res = await fetch(API + path, {
      method,
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        'x-bot-secret': BOT_API_SECRET,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    clearTimeout(timer);
    throw Object.assign(new Error(err.name === 'AbortError' ? 'API_TIMEOUT' : 'API_UNREACHABLE'), {
      code: err.name === 'AbortError' ? 'API_TIMEOUT' : 'API_UNREACHABLE',
    });
  }
  clearTimeout(timer);

  let data = null;
  try { data = await res.json(); } catch (_) { data = null; }

  if (!res.ok) {
    throw Object.assign(new Error((data && data.error) || `HTTP_${res.status}`), {
      code: (data && data.error) || `HTTP_${res.status}`,
      status: res.status,
      data,
    });
  }
  return data;
}

/* ------------------------------------------------------------------ format */
const eur = cents => (Number(cents || 0) / 100).toFixed(2).replace('.', ',') + ' €';
const ltc = sats => (Number(sats || 0) / 1e8).toFixed(8) + ' Ł';
const when = iso => (iso ? `<t:${Math.floor(Date.parse(iso) / 1000)}:R>` : '—');
const card = (title, colour = 0x8B7CF6) => new EmbedBuilder().setColor(colour).setTitle(title);
const cut = (s, n = 1000) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));

/* Failure text. The bot never invents a success. */
const ERRORS = {
  BOT_DISABLED: 'The site has no BOT_API_SECRET set — the bot is switched off server side.',
  BOT_UNAUTHORISED: 'The shared secret does not match. Check BOT_API_SECRET on both sides.',
  API_UNREACHABLE: 'The shop API is not answering. Is the server running?',
  API_TIMEOUT: 'The shop API took too long to answer.',
  UNKNOWN_PLAN: 'No such plan.',
  BAD_USER: 'That is not a Discord id.',
  BAD_KEY: 'That is not a key.',
  BAD_REF: 'That is not an order reference.',
  NO_SUCH_ORDER: 'No order with that reference.',
  NO_SUCH_KEY: 'No key with that value.',
  ALREADY_CLAIMED: 'That account already claimed its free key.',
  NOT_PENDING: 'That order is not pending any more.',
  TX_NOT_TO_OUR_ADDRESS: 'That transaction does not pay the shop address.',
  AMOUNT_MISMATCH: 'That transaction paid a different amount than the invoice.',
  TXID_REUSED: 'That transaction already settled another order.',
  UNCONFIRMED: 'That transaction is not confirmed yet.',
};

function explain(err) {
  const known = ERRORS[err.code];
  if (known) return known;
  if (err.code && err.code.startsWith('HTTP_')) return `The API refused the call (${err.code}).`;
  return cut(err.message || 'unknown error', 200);
}

/* ----------------------------------------------------------------- commands */
const commands = [
  new SlashCommandBuilder()
    .setName('site')
    .setDescription('Shop link and Discord invite'),

  new SlashCommandBuilder()
    .setName('plan')
    .setDescription('Live prices'),

  new SlashCommandBuilder()
    .setName('key')
    .setDescription('Your licence key and its state'),

  new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Check that the shop API is alive'),

  new SlashCommandBuilder()
    .setName('verify')
    .setDescription('Post the verification button')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName('genkey')
    .setDescription('Owner: mint a key for an account')
    .addStringOption(o => o.setName('user').setDescription('Discord id').setRequired(true))
    .addStringOption(o => o
      .setName('plan')
      .setDescription('Tier')
      .setRequired(true)
      .addChoices(...PLANS.map(p => ({ name: p, value: p })))),

  new SlashCommandBuilder()
    .setName('orders')
    .setDescription('Owner: pending invoices')
    .addIntegerOption(o => o
      .setName('limit')
      .setDescription('How many to show (default 10)')
      .setMinValue(1)
      .setMaxValue(25)),

  new SlashCommandBuilder()
    .setName('confirm')
    .setDescription('Owner: settle an order against the chain')
    .addStringOption(o => o.setName('ref').setDescription('Order reference, VT-XXXXXXXX').setRequired(true))
    .addStringOption(o => o.setName('txid').setDescription('Transaction id — optional, the address is swept without it')),

  new SlashCommandBuilder()
    .setName('revoke')
    .setDescription('Owner: revoke a key everywhere')
    .addStringOption(o => o.setName('key').setDescription('VT-XXXX-XXXX-XXXX').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('Why (kept in the audit row)')),

  new SlashCommandBuilder()
    .setName('stats')
    .setDescription('Owner: keys, orders and engine'),
].map(c => c.toJSON());

/* ------------------------------------------------------------------- client */
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

async function reply(interaction, payload) {
  if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
  return interaction.reply(Object.assign({ flags: MessageFlags.Ephemeral }, payload));
}

/* The one place a command answers. Every branch is a network call that can
   fail, so a thrown error becomes a sentence and never a stack trace in chat. */
client.on(Events.InteractionCreate, async interaction => {
  try {
    if (interaction.isButton()) return await onButton(interaction);
    if (!interaction.isChatInputCommand()) return;

    /* /verify posts a message other people have to press, so it cannot be
       deferred ephemeral like the rest. */
    if (interaction.commandName === 'verify') return await cmdVerify(interaction);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    switch (interaction.commandName) {
      case 'site':    return await cmdSite(interaction);
      case 'plan':    return await cmdPlan(interaction);
      case 'key':     return await cmdKey(interaction);
      case 'ping':    return await cmdPing(interaction);
      case 'genkey':  return await cmdGenkey(interaction);
      case 'orders':  return await cmdOrders(interaction);
      case 'confirm': return await cmdConfirm(interaction);
      case 'revoke':  return await cmdRevoke(interaction);
      case 'stats':   return await cmdStats(interaction);
      default:        return await reply(interaction, { content: 'Unknown command.' });
    }
  } catch (err) {
    console.error('[bot]', interaction.commandName || interaction.customId, err.message);
    try {
      await reply(interaction, { content: explain(err) });
    } catch (_) { /* interaction already gone */ }
  }
});

/* ------------------------------------------------------------------ public */
async function cmdSite(interaction) {
  const j = await shop('/api/bot/site');
  return reply(interaction, {
    embeds: [card('VOIDTAG')
      .setDescription(`**Shop** — ${j.url}\n**Discord** — ${j.invite}`)
      .setFooter({ text: 'Proxies are yours. The engine brings the lanes.' })],
  });
}

async function cmdPlan(interaction) {
  const j = await shop('/api/plans');
  const rows = (j.plans || []).map(p => {
    const price = p.price_cents === 0 ? 'free' : eur(p.price_cents);
    const lanes = `${p.max_lanes} lanes · ${p.max_checks_per_day ?? '—'} checks/day`;
    const life = p.duration_secs ? `${Math.round(p.duration_secs / 86400)} d` : 'never expires';
    return `**${p.label}** — ${price}\n\`${lanes} · ${life}\``;
  });
  return reply(interaction, {
    embeds: [card('Plans').setDescription(rows.join('\n\n') || 'No plans.')],
  });
}

async function cmdKey(interaction) {
  const j = await shop(`/api/bot/license?discord_id=${encodeURIComponent(interaction.user.id)}`);
  if (!j.license) {
    return reply(interaction, {
      embeds: [card('No active key', 0xF2B45C)
        .setDescription(`Nothing active on <@${interaction.user.id}>. Open the shop and pick a tier — or claim the free one.`)],
    });
  }
  const l = j.license;
  return reply(interaction, {
    embeds: [card('Your key')
      .setDescription('```\n' + l.key + '\n```\nOnly you can see this message.')
      .addFields(
        { name: 'Plan', value: String(l.plan_id), inline: true },
        { name: 'Lanes', value: String(l.max_lanes ?? '—'), inline: true },
        { name: 'Expires', value: l.expires_at ? when(l.expires_at) : 'never', inline: true },
        { name: 'Checks today', value: `${l.checks_today ?? 0}${l.max_checks_per_day ? ' / ' + l.max_checks_per_day : ''}`, inline: true },
      )],
  });
}

async function cmdPing(interaction) {
  const t = Date.now();
  const j = await shop('/api/bot/ping');
  const ms = Date.now() - t;
  return reply(interaction, {
    embeds: [card('API up', 0x5FD08A).setDescription(`\`${j.service}\` answered in **${ms} ms** — ${j.time}`)],
  });
}

async function cmdVerify(interaction) {
  if (!VERIFY_ROLE) {
    return reply(interaction, { content: 'VERIFY_ROLE_ID is not set — verification is off.' });
  }
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('vt:verify')
      .setLabel('Verify')
      .setStyle(ButtonStyle.Primary),
  );
  return interaction.reply({
    embeds: [card('Verification')
      .setDescription('Press the button below to receive the member role. One click, nothing else.')],
    components: [row],
  });
}

/* The button is the whole verification: no account scraping, no mass DMs, no
   API abuse. Discord already knows who pressed it. */
async function onButton(interaction) {
  if (interaction.customId !== 'vt:verify') return;
  if (!VERIFY_ROLE) {
    return interaction.reply({ content: 'Verification is off.', flags: MessageFlags.Ephemeral });
  }
  const member = interaction.member;
  if (!member) {
    return interaction.reply({ content: 'Only members of the server can verify.', flags: MessageFlags.Ephemeral });
  }
  if (member.roles.cache.has(VERIFY_ROLE)) {
    return interaction.reply({ content: 'You already have the role.', flags: MessageFlags.Ephemeral });
  }
  await member.roles.add(VERIFY_ROLE, 'Verified via button');
  return interaction.reply({ content: 'Verified. Welcome in.', flags: MessageFlags.Ephemeral });
}

/* ------------------------------------------------------------------- owner */
function ownerOnly(interaction) {
  if (isOwner(interaction.user.id)) return true;
  reply(interaction, { content: 'That command belongs to the owner.' });
  return false;
}

async function cmdGenkey(interaction) {
  if (!ownerOnly(interaction)) return;
  const user = interaction.options.getString('user', true).trim();
  const plan = interaction.options.getString('plan', true);

  if (!/^\d{5,32}$/.test(user)) return reply(interaction, { content: 'That is not a Discord id.' });

  const j = await shop('/api/bot/genkey', { method: 'POST', body: { discord_id: user, plan } });
  return reply(interaction, {
    embeds: [card('Key issued', 0x5FD08A)
      .setDescription('```\n' + j.key + '\n```')
      .addFields(
        { name: 'Account', value: `<@${user}>`, inline: true },
        { name: 'Plan', value: `${j.plan_label} (${j.plan_id})`, inline: true },
        { name: 'Expires', value: j.expires_at ? when(j.expires_at) : 'never', inline: true },
      )
      .setFooter({ text: 'Bound to that account at birth. It shows up in their vault too.' })],
  });
}

async function cmdOrders(interaction) {
  if (!ownerOnly(interaction)) return;
  const limit = interaction.options.getInteger('limit') || 10;
  const j = await shop('/api/bot/orders');
  const rows = (j.orders || []).slice(0, limit);

  if (!rows.length) {
    return reply(interaction, {
      embeds: [card('No pending orders').setDescription(`Watching \`${j.address}\`.`)],
    });
  }

  const lines = rows.map(o => {
    const seen = o.confirms > 0 ? '✅ confirmed' : o.seen_at ? '👀 seen in mempool' : '⏳ waiting';
    return `**${o.ref}** · ${o.plan_id} · ${eur(Math.round(o.eur * 100))}\n` +
      `\`${ltc(o.sats)}\` · <@${o.discord_id}> · ${seen}\n` +
      `created ${when(o.created_at)} · expires ${when(o.expires_at)}`;
  });

  return reply(interaction, {
    embeds: [card('Pending invoices')
      .setDescription(cut(lines.join('\n\n'), 3800))
      .setFooter({ text: `${j.orders.length} open · /confirm ref [txid] to settle one` })],
  });
}

async function cmdConfirm(interaction) {
  if (!ownerOnly(interaction)) return;
  const ref = interaction.options.getString('ref', true).trim().toUpperCase();
  const txid = interaction.options.getString('txid') || '';

  const body = { ref };
  if (txid.trim()) body.txid = txid.trim();

  const j = await shop('/api/bot/order/confirm', { method: 'POST', body });

  if (j.ok === false) {
    return reply(interaction, {
      embeds: [card('Nothing to settle yet', 0xF2B45C)
        .setDescription(`**${ref}** is still \`${j.status}\`. The explorer is swept every minute and the invoice polls every five seconds — nothing matching on chain so far.`)],
    });
  }

  return reply(interaction, {
    embeds: [card('Order settled', 0x5FD08A)
      .setDescription(j.key
        ? '```\n' + j.key + '\n```\nKey minted and bound to the buyer.'
        : `**${ref}** approved.`)
      .addFields({ name: 'Reference', value: ref, inline: true })],
  });
}

async function cmdRevoke(interaction) {
  if (!ownerOnly(interaction)) return;
  const key = interaction.options.getString('key', true).trim();
  const reason = interaction.options.getString('reason') || 'bot';

  const j = await shop('/api/bot/revoke', { method: 'POST', body: { key, reason } });
  return reply(interaction, {
    embeds: [card('Key revoked', 0xF0738A)
      .setDescription(`\`${j.revoked || key}\` no longer opens anything.`)],
  });
}

async function cmdStats(interaction) {
  if (!ownerOnly(interaction)) return;
  const s = await shop('/api/bot/stats');
  return reply(interaction, {
    embeds: [card('Shop')
      .addFields(
        { name: 'Keys', value: String(s.keys), inline: true },
        { name: 'Checks', value: String(s.checks), inline: true },
        { name: 'Hits', value: String(s.hits), inline: true },
        { name: 'Jobs', value: String(s.jobs), inline: true },
        { name: 'Lanes', value: String(s.lanes), inline: true },
        { name: 'Checks/s', value: String(s.cps), inline: true },
      )],
  });
}

/* -------------------------------------------------------------------- boot */
client.once(Events.ClientReady, async c => {
  console.log(`[bot] ${c.user.tag} — ${c.guilds.cache.size} guild(s)`);

  const rest = new REST({ version: '10' }).setToken(DISCORD_BOT_TOKEN);
  try {
    if (DISCORD_GUILD_ID) {
      await rest.put(Routes.applicationGuildCommands(c.user.id, DISCORD_GUILD_ID), { body: commands });
      console.log(`[bot] ${commands.length} commands registered on guild ${DISCORD_GUILD_ID} (instant)`);
    } else {
      await rest.put(Routes.applicationCommands(c.user.id), { body: commands });
      console.log(`[bot] ${commands.length} global commands registered (up to 1 h to appear)`);
    }
  } catch (err) {
    console.error('[bot] command registration failed:', err.message);
  }
});

client.on(Events.Error, err => console.error('[bot] gateway:', err.message));

process.on('SIGINT', () => { console.log('[bot] shutting down'); client.destroy(); process.exit(0); });
process.on('SIGTERM', () => { console.log('[bot] shutting down'); client.destroy(); process.exit(0); });
process.on('unhandledRejection', err => console.error('[bot] unhandled:', err && err.message));

/* On a free PaaS (Render etc.) the bot has to look like a web service or the
   instance never stays up. With PORT set — and only then — a tiny 200 answers
   the pinger; locally the bot opens no port at all. */
if (process.env.PORT) {
  const port = Number(process.env.PORT) || 3000;
  http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('voidtag bot ok');
  }).listen(port, () => console.log(`[bot] health on :${port}`));
}

client.login(DISCORD_BOT_TOKEN);
