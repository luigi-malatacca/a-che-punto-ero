import test from 'node:test';
import assert from 'node:assert/strict';
import { novita, daSeguire, messaggio, dedicaDi } from './novita.mjs';
const eps = (s, n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [s + 'x' + (i + 1), 0]));
const tv = x => ({ type: 'tv', id: 1, title: 'A', eps: eps(1, 4), seasons: [{ n: 1, c: 8 }], air: { s: 1, n: 4 }, up: [], ended: false, stop: false, ...x });
const DA = '2026-12-29', A = '2026-12-30';
test('chi seguire', () => {
  assert.ok(daSeguire(tv(), DA));
  assert.ok(daSeguire(tv({ eps: eps(1, 1) }), DA), 'indietro di 3');
  assert.ok(!daSeguire(tv({ eps: eps(1, 1), air: { s: 1, n: 6 } }), DA), 'indietro di 5');
  assert.ok(!daSeguire(tv({ stop: true }), DA)); assert.ok(!daSeguire(tv({ ended: true }), DA));
  assert.ok(!daSeguire(tv({ eps: {} }), DA), 'mai iniziata e già uscita');
  assert.ok(daSeguire(tv({ eps: {}, air: { s: 0, n: 0 } }), DA), 'deve debuttare');
  assert.ok(daSeguire(tv({ air: { s: 1, n: 8 }, up: [5, 6, 7, 8].map(e => ({ s: 1, e, d: A })) }), DA), 'dati aggiornati oggi, stagione intera');
  assert.ok(daSeguire({ type: 'movie', id: 2, seen: null, rel: A }, DA)); assert.ok(!daSeguire({ type: 'movie', id: 2, seen: 0, rel: A }, DA)); assert.ok(!daSeguire({ type: 'movie', id: 2, seen: null, rel: '2020-01-01' }, DA));
});
const api = r => async p => { if (!(p in r)) throw new Error(p); return r[p]; };
test('episodio di oggi, contato per posizione', async () => {
  const l = Array.from({ length: 8 }, (_, i) => ({ episode_number: 501 + i, name: 'N' + (i + 1), air_date: i < 4 ? '2026-12-01' : i === 4 ? A : '2027-01-06' }));
  const r = await novita([tv()], api({ '/tv/1': { name: 'Serie', last_episode_to_air: { season_number: 1, air_date: '2026-12-01' }, next_episode_to_air: { season_number: 1, air_date: A } }, '/tv/1/season/1': { episodes: l } }), DA, A);
  assert.deepEqual(r.out, [{ k: 'tv_1', titolo: 'Serie', s: 1, da: 5, a: 5, n: 1, nome: 'N5' }]);
  assert.deepEqual(messaggio(r.out), { title: 'Serie', body: 'Nuovo episodio: S1 E5, «N5»', apri: 'tv_1', tag: 'novita' });
});
test('già visto, niente di nuovo, errori', async () => {
  const x = { '/tv/1': { name: 'S', next_episode_to_air: { season_number: 1, air_date: A } }, '/tv/1/season/1': { episodes: Array(5).fill({ air_date: A, name: '' }) } };
  assert.equal((await novita([tv({ eps: eps(1, 5), air: { s: 1, n: 5 } })], api(x), DA, A)).out.length, 0);
  const r = await novita([tv()], api({}), DA, A); assert.equal(r.errori, 1); assert.equal(messaggio(r.out), null);
});
test('più novità insieme', () => {
  const m = messaggio([{ k: 'tv_1', titolo: 'A', s: 2, da: 1, a: 8, n: 8 }, { k: 'movie_2', titolo: 'B', film: true }]);
  assert.equal(m.title, '2 novità da vedere'); assert.equal(m.body, 'A (S2 E1–8), B (il film è uscito)'); assert.equal(m.apri, 'cal');
});
test('giorni speciali', () => {
  assert.equal(dedicaDi('2026-12-31').apri, 'dedica-anno'); assert.equal(dedicaDi('2027-11-23').apri, 'dedica-compleanno'); assert.equal(dedicaDi('2026-12-30'), null);
});
