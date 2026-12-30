/* Eseguito ogni mattina da GitHub Actions (.github/workflows/avvisi.yml).
   Attenzione: i registri del repository sono pubblici. Qui si scrivono solo numeri,
   mai titoli, email o altri dati delle persone. */
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import * as webpush from 'web-push';
import { novita, messaggio } from './novita.mjs';

const SITO = 'https://luigi-malatacca.github.io/a-che-punto-ero/';
const PERSONE_MAX = 20, TELEFONI_MAX = 5;
// solo i servizi di avvisi dei browser: nient'altro può essere contattato
const AMMESSI = /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\//;
const prova = process.env.PROVA === 'true';

if (!process.env.FIREBASE_SERVICE_ACCOUNT) { console.error('Manca il segreto FIREBASE_SERVICE_ACCOUNT.'); process.exit(1); }
let conto;
try { conto = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT); if (!conto.private_key) throw 0; }
catch { console.error('Il segreto FIREBASE_SERVICE_ACCOUNT non è il file JSON intero di Firebase.'); process.exit(1); }

const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
const giorniFa = n => { const d = new Date(oggi + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

initializeApp({ credential: cert(conto) });
const db = getFirestore();

// chiavi degli avvisi: create la prima volta, la parte privata resta leggibile solo da qui
const ref = db.doc('server/vapid');
let chiavi = (await ref.get()).data();
if (!chiavi) { { const v = await webpush.generateVAPIDKeys(); chiavi = { publicKey: v.publicKey, privateKey: v.privateKey }; } await ref.create(chiavi); console.log('Chiavi degli avvisi create.'); }
await webpush.setVapidDetails(SITO, chiavi.publicKey, chiavi.privateKey);

function tmdb(chiave) {
  return async percorso => {
    const u = new URL('https://api.themoviedb.org/3' + percorso); u.searchParams.set('language', 'it-IT');
    const lunga = chiave.length > 40; if (!lunga) u.searchParams.set('api_key', chiave);
    const r = await fetch(u, { headers: lunga ? { Authorization: 'Bearer ' + chiave } : {}, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('TMDB ' + r.status);
    return r.json();
  };
}

const persone = (await db.collection('users').listDocuments()).slice(0, PERSONE_MAX);
let inviati = 0, guasti = 0, n = 0;
for (const p of persone) {
  n++;
  try {
    const stato = p.collection('meta').doc('push'), s = (await stato.get()).data() || {};
    if (s.vapid !== chiavi.publicKey) await stato.set({ vapid: chiavi.publicKey }, { merge: true });
    const telefoni = (await p.collection('devices').limit(TELEFONI_MAX).get()).docs;
    if (!telefoni.length) { console.log(`Persona ${n}: nessun telefono con avvisi.`); continue; }
    let msg, segna = false;
    if (prova) msg = { title: 'Avvisi collegati', body: 'Da domani ti avviso quando esce un nuovo episodio.', apri: 'cal', tag: 'prova' };
    else {
      const ultimo = s.last || giorniFa(1);
      if (ultimo >= oggi) { console.log(`Persona ${n}: già avvisata oggi.`); continue; }
      const chiave = ((await p.collection('meta').doc('settings').get()).data() || {}).key;
      if (typeof chiave !== 'string' || !chiave) { console.log(`Persona ${n}: catalogo non collegato.`); continue; }
      const titoli = (await p.collection('titles').get()).docs.map(d => d.data());
      const da = ultimo > giorniFa(3) ? ultimo : giorniFa(3);
      const r = await novita(titoli, tmdb(chiave), da, oggi);
      console.log(`Persona ${n}: ${r.totale} titoli, ${r.out.length} novità, ${r.errori} controlli non riusciti.`);
      if (r.errori && !r.out.length && r.errori > 5) { guasti++; continue; } // riprova al prossimo giro
      msg = messaggio(r.out); segna = true;
    }
    let ok = !msg;
    if (msg) for (const t of telefoni) {
      let sub; try { sub = JSON.parse(t.data().sub); } catch { }
      if (!sub || !AMMESSI.test(sub.endpoint || '')) { await t.ref.delete(); continue; }
      try { await webpush.sendNotification(sub, JSON.stringify(msg), { TTL: 60 * 60 * 20, urgency: 'normal' }); inviati++; ok = true; }
      catch (e) { if (e.statusCode === 404 || e.statusCode === 410) await t.ref.delete(); else { guasti++; console.log(`Persona ${n}: invio non riuscito (${e.statusCode || 'rete'}).`); } }
    }
    if (segna && ok) await stato.set({ last: oggi }, { merge: true });
  } catch (e) { guasti++; console.log(`Persona ${n}: errore ${e.code || e.name || ''}.`); }
}
console.log(`Fatto: ${persone.length} persone, ${inviati} avvisi inviati, ${guasti} problemi.`);
process.exit(guasti && !inviati ? 1 : 0);
