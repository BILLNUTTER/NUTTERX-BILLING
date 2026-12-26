// WhatsApp through Baileys: staff link a number once (QR code or pairing code), then the system can message ISPs.
// It needs a host that keeps running. On Vercel it stays off and staff use click-to-chat links instead.
const config = require('./config');
const { WaAuth } = require('./models');

const state = { status: config.whatsapp.enabled ? 'off' : 'unavailable', qr: '', code: '', number: '', error: '' };
if (config.whatsapp.fake) Object.assign(state, { status: 'open', number: '254700000000' }); // test mode
const outbox = []; // only used when WHATSAPP_FAKE=1
let sock = null;
let wanted = null; // { mode: 'qr' | 'code', phone }
let baileys = null;
let retry = null;
let failures = 0;
let starting = false; // two connections with one login make WhatsApp end both ("conflict"), so only one may be created at a time

// Kenyan numbers may be typed as 0712..., 712..., +254712... or 254712...
const digits = (phone) => {
  let n = String(phone || '').replace(/\D/g, '');
  if (n.startsWith('00')) n = n.slice(2);
  if (n.startsWith('0')) n = `254${n.slice(1)}`;
  else if (n.length === 9 && /^[17]/.test(n)) n = `254${n}`;
  return n;
};
const valid = (n) => /^\d{10,15}$/.test(n);
const chatLink = (phone, text) => `https://wa.me/${digits(phone)}?text=${encodeURIComponent(text)}`;

// Login details kept in MongoDB. Writes are queued, and the login stays in memory while the server runs:
// WhatsApp closes the connection right after linking and the new connection must start from the NEW login,
// not from an older copy that the database has not finished saving.
let queue = Promise.resolve();
const later = (job) => { queue = queue.then(job, job).catch((e) => console.error('WhatsApp login save failed:', e.message)); return queue; };
let authMemo = null;
async function mongoAuthState() {
  if (authMemo) return authMemo;
  const { initAuthCreds, BufferJSON, proto } = baileys;
  const read = async (id) => { const d = await WaAuth.findById(id).lean(); return d ? JSON.parse(d.data, BufferJSON.reviver) : null; };
  const write = (id, value) => { const data = JSON.stringify(value, BufferJSON.replacer); return later(() => WaAuth.updateOne({ _id: id }, { $set: { data } }, { upsert: true })); };
  const creds = (await read('creds')) || initAuthCreds();
  authMemo = {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const out = {};
          await Promise.all(ids.map(async (id) => {
            let v = await read(`${type}-${id}`);
            if (type === 'app-state-sync-key' && v) v = proto.Message.AppStateSyncKeyData.fromObject(v);
            out[id] = v;
          }));
          return out;
        },
        set: async (data) => {
          const jobs = [];
          for (const type of Object.keys(data)) for (const id of Object.keys(data[type])) {
            const v = data[type][id];
            jobs.push(v ? write(`${type}-${id}`, v) : later(() => WaAuth.deleteOne({ _id: `${type}-${id}` })));
          }
          await Promise.all(jobs);
        },
      },
    },
    saveCreds: () => write('creds', creds),
  };
  return authMemo;
}

async function start(request) {
  if (!config.whatsapp.enabled) throw Object.assign(new Error('WhatsApp needs a host that keeps running, such as a VPS. It is switched off on Vercel.'), { status: 400 });
  wanted = request || wanted || { mode: 'qr' };
  if (config.whatsapp.fake) { Object.assign(state, { status: 'open', qr: '', code: '', number: '254700000000', error: '' }); return; }
  if (sock || starting) return;
  starting = true;
  clearTimeout(retry);
  try { await connect(); } finally { starting = false; }
}

async function connect() {
  Object.assign(state, { status: 'connecting', qr: '', code: '', error: '' });
  baileys = baileys || (await import('@whiskeysockets/baileys'));
  const QRCode = require('qrcode');
  const { default: makeWASocket, DisconnectReason, fetchLatestBaileysVersion, Browsers, makeCacheableSignalKeyStore } = baileys;
  const logger = require('pino')({ level: 'silent' });
  const { state: auth, saveCreds } = await mongoAuthState();
  // WhatsApp refuses clients that are too old (error 405), so ask for the current web version first
  let version;
  try { ({ version } = await baileys.fetchLatestWaWebVersion()); } catch { try { ({ version } = await fetchLatestBaileysVersion()); } catch { /* the built-in version is used */ } }
  const s = makeWASocket({
    ...(version && { version }), logger, browser: Browsers.macOS('Chrome'), markOnlineOnConnect: false, syncFullHistory: false,
    auth: { creds: auth.creds, keys: makeCacheableSignalKeyStore(auth.keys, logger) },
  });
  sock = s;
  s.ev.on('creds.update', saveCreds);
  let asked = false;
  s.ev.on('connection.update', async (u) => {
    if (s !== sock) return;
    const { connection, lastDisconnect, qr } = u;
    if (u.isNewLogin) Object.assign(state, { status: 'connecting', qr: '', code: '', error: '' }); // linked: WhatsApp now restarts the connection
    if (qr && !s.authState.creds.registered) {
      if (wanted?.mode === 'code' && valid(digits(wanted.phone))) {
        if (!asked) {
          asked = true;
          try { const c = await s.requestPairingCode(digits(wanted.phone)); Object.assign(state, { status: 'code', code: `${c.slice(0, 4)}-${c.slice(4)}`, qr: '' }); }
          catch (e) { asked = false; state.error = `Could not get a pairing code: ${e.message}`; }
        }
      } else { try { Object.assign(state, { status: 'qr', qr: await QRCode.toDataURL(qr, { margin: 1, width: 280 }), code: '' }); } catch { /* next one */ } }
    }
    if (connection === 'open') failures = 0;
    if (connection === 'open') Object.assign(state, { status: 'open', qr: '', code: '', error: '', number: (s.user?.id || '').split(':')[0].split('@')[0] });
    if (connection === 'close') {
      sock = null;
      const code = lastDisconnect?.error?.output?.statusCode;
      const why = lastDisconnect?.error?.message || 'no answer';
      console.log(`WhatsApp connection closed (${code ?? 'no code'}): ${why}`);
      state.lastCode = code ?? 0;
      await queue; // let the new login finish saving before connecting again
      if (code === DisconnectReason.loggedOut) {
        authMemo = null; await WaAuth.deleteMany({});
        Object.assign(state, { status: 'off', qr: '', code: '', number: '', error: 'WhatsApp signed this system out (the device was removed from Linked devices, or the link was refused). Link again.' });
      } else if (code === 401 && /conflict/i.test(why)) {
        // not a removal: the same login is in use somewhere else. Do not wipe it and do not fight for it.
        Object.assign(state, { status: 'off', qr: '', code: '', error: 'This WhatsApp login is being used by another copy of the server. Stop the other copy (another terminal, a second deployment or a restart still running), then press Disconnect and link again.' });
      } else if (code === DisconnectReason.connectionReplaced) {
        Object.assign(state, { status: 'off', qr: '', code: '', error: 'This number was opened on another server, so this one stopped. Link again here if you want it to send from this server.' });
      } else if (code === 403 || code === 402) {
        Object.assign(state, { status: 'off', qr: '', code: '', error: `WhatsApp refused this number (error ${code}). It may be restricted.` });
      } else {
        failures = code === DisconnectReason.restartRequired ? 0 : failures + 1;
        // the first few failures are normal while linking; after that say what is wrong
        Object.assign(state, { status: 'connecting', qr: '', code: '', error: failures >= 3 ? `WhatsApp keeps closing the connection (error ${code ?? 'none'}: ${why}). ${code === 405 ? 'The WhatsApp version is too old: update @whiskeysockets/baileys.' : 'Check that this server can reach WhatsApp.'}` : '' });
        retry = setTimeout(() => start().catch((e) => { state.error = e.message; }), code === DisconnectReason.restartRequired ? 300 : Math.min(60000, 3000 * (failures + 1)));
      }
    }
  });
}

// On a long-running host, pick up an earlier login when the server starts
async function resume() {
  if (!config.whatsapp.enabled || config.whatsapp.fake || sock) return;
  if (await WaAuth.exists({ _id: 'creds' })) {
    const d = await WaAuth.findById('creds').lean();
    if (d && /"registered":true/.test(d.data)) start({ mode: 'qr' }).catch((e) => { state.error = e.message; });
  }
}

async function stop() {
  clearTimeout(retry);
  wanted = null;
  const s = sock; sock = null; authMemo = null;
  try { await s?.logout(); } catch { try { s?.end(); } catch { /* already closed */ } }
  await queue;
  await WaAuth.deleteMany({});
  Object.assign(state, { status: config.whatsapp.enabled ? 'off' : 'unavailable', qr: '', code: '', number: '', error: '' });
}

const ready = () => state.status === 'open';

// Returns true when the message went out, false when WhatsApp is not linked or the number is not on WhatsApp
async function send(phone, text) {
  const n = digits(phone);
  if (!ready() || !valid(n) || (!sock && !config.whatsapp.fake)) return false;
  if (config.whatsapp.fake) { outbox.push({ to: n, text }); return true; }
  try {
    const [hit] = (await sock.onWhatsApp(`${n}@s.whatsapp.net`)) || [];
    if (hit && hit.exists === false) return false;
    await sock.sendMessage(hit?.jid || `${n}@s.whatsapp.net`, { text });
    return true;
  } catch (e) { console.error('WhatsApp send failed:', e.message); return false; }
}

const status = () => ({ ...state, available: config.whatsapp.enabled, fake: config.whatsapp.fake });

module.exports = { start, stop, resume, send, status, ready, digits, valid, chatLink, outbox };
