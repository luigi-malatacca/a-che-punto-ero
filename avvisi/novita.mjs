/* Che cosa è uscito tra "da" (escluso) e "a" (incluso) per i titoli di una persona.
   api(percorso) restituisce la risposta di TMDB. */
const MANCANTI_MAX = 3; // avvisa anche chi è indietro di pochi episodi

const giorno = d => /^\d{4}-\d\d-\d\d$/.test(d || '');

function mancanti(t, da) {
  // episodi usciti fino a "da" e non ancora visti, dai dati salvati dall'app
  let n = 0;
  for (const s of t.seasons || []) {
    let usciti = t.ended || !t.air ? s.c : s.n < t.air.s ? s.c : s.n === t.air.s ? t.air.n : 0;
    for (const u of t.up || []) if (u.s === s.n) usciti = u.d <= da ? Math.max(usciti, u.e) : Math.min(usciti, u.e - 1);
    for (let e = 1; e <= Math.min(usciti, s.c); e++) if (!((s.n + 'x' + e) in t.eps)) n++;
  }
  return n;
}

export function daSeguire(t, da) {
  if (!t || !Number.isInteger(t.id)) return false;
  if (t.type === 'movie') return t.seen == null && (!giorno(t.rel) || t.rel > da);
  if (t.type !== 'tv' || !t.eps || t.stop || t.ended) return false;
  const visti = Object.keys(t.eps).length;
  if (!visti) return !(t.air && t.air.n > 0) || (t.up || []).some(u => u.s === 1 && u.e === 1 && u.d > da); // attende il debutto
  return mancanti(t, da) <= MANCANTI_MAX;
}

export async function novita(titoli, api, da, a) {
  const out = [], coda = titoli.filter(t => daSeguire(t, da));
  let errori = 0;
  const lavora = async () => {
    for (let t; (t = coda.shift());) {
      try {
        const k = t.type + '_' + t.id;
        const x = await api('/' + t.type + '/' + t.id);
        if (t.type === 'movie') {
          if (giorno(x.release_date) && x.release_date > da && x.release_date <= a) out.push({ k, film: true, titolo: x.title || t.title });
          continue;
        }
        const st = new Set();
        for (const e of [x.last_episode_to_air, x.next_episode_to_air]) if (e && e.season_number > 0 && e.air_date > da && e.air_date <= a) st.add(e.season_number);
        for (const s of st) {
          const l = (await api('/tv/' + t.id + '/season/' + s)).episodes || [];
          const nuovi = l.map((e, i) => ({ e: i + 1, nome: e.name || '', d: e.air_date })).filter(e => giorno(e.d) && e.d > da && e.d <= a && !((s + 'x' + e.e) in t.eps));
          if (nuovi.length) out.push({ k, titolo: x.name || t.title, s, da: nuovi[0].e, a: nuovi[nuovi.length - 1].e, n: nuovi.length, nome: nuovi[0].nome });
        }
      } catch (e) { errori++; }
    }
  };
  await Promise.all([lavora(), lavora(), lavora(), lavora()]);
  out.sort((p, q) => p.titolo.localeCompare(q.titolo, 'it'));
  return { out, errori, totale: titoli.length };
}

const ep = x => x.film ? 'il film è uscito' : 'S' + x.s + ' E' + x.da + (x.n > 1 ? '–' + x.a : '');

export function messaggio(l) {
  if (!l.length) return null;
  if (l.length === 1) {
    const x = l[0];
    return { title: x.titolo, body: x.film ? 'È uscito il film che aspettavi.' : x.n > 1 ? x.n + ' nuovi episodi: ' + ep(x) : 'Nuovo episodio: ' + ep(x) + (x.nome && !/^(episodio|episode) \d+$/i.test(x.nome) ? ', «' + x.nome + '»' : ''), apri: x.k, tag: 'novita' };
  }
  const v = l.slice(0, 6).map(x => x.titolo + ' (' + ep(x) + ')').join(', ');
  return { title: l.length + ' novità da vedere', body: v + (l.length > 6 ? ' e altre ' + (l.length - 6) : ''), apri: 'cal', tag: 'novita' };
}

/* giorni speciali: un invito ad aprire l'app, senza svelare la dedica */
const SPECIALI = { '11-23': 'compleanno', '12-28': 'anniversario', '12-31': 'anno' };
export function dedicaDi(oggi) {
  const k = SPECIALI[oggi.slice(5)];
  return k ? { title: 'C\'è qualcosa per te', body: 'Tocca il segnalibro.', apri: 'dedica-' + k, tag: 'dedica' } : null;
}
