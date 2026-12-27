// Spustí hlídače proti malému místnímu webu, který se dá schválně rozbít.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HLIDAC = fileURLToPath(new URL('./hlidac.mjs', import.meta.url));

async function prostredi(t) {
  const web = { stav: 200, telo: 'Firemní&nbsp;přeprava s&#160;řidičem', css: 200, prodleva: 0, vypadkuZbyva: Infinity };
  const zpravy = [];
  let githubStav = 201;
  const srv = http.createServer((q, r) => {
    let b = ''; q.on('data', c => b += c); q.on('end', () => {
      if (q.url.startsWith('/repos/')) {
        if (githubStav === 201) zpravy.push({ metoda: q.method, url: q.url, ...JSON.parse(b) });
        r.writeHead(githubStav, { 'content-type': 'application/json' }); return r.end('{"number":7}');
      }
      if (q.url === '/s.css') { r.writeHead(web.css, { 'content-type': 'text/css' }); return r.end('a{}'); }
      if (q.url === '/ok') return r.end('ok');
      const vadny = web.stav !== 200 && web.vypadkuZbyva-- > 0;
      setTimeout(() => { r.writeHead(vadny ? web.stav : 200, { 'content-type': 'text/html' });
        r.end(`<html><head><title>Firemní přeprava s řidičem</title><link rel='stylesheet' href='/s.css'></head><body>${web.telo}</body></html>`); }, web.prodleva);
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const u = `http://127.0.0.1:${srv.address().port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hlidac-'));
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  const cfg = { nazev: 'Test', stranky: [{ nazev: 'Úvod', url: `${u}/`, text: 'Firemní přeprava s řidičem' }], stylyZeStranky: `${u}/`,
    zakazaneTexty: ['Fatal error'], maxSekund: 0.5, casovyLimitSekund: 1, pokusu: 3, pauzaMeziPokusySekund: 0.05, certifikatDniPredem: 14, znakyOchrany: ['One moment, please'], blokaciDoUpozorneni: 2, kontrolniAdresy: [`${u}/ok`] };
  const spust = (uprava = {}) => new Promise(ok => {
    fs.writeFileSync(path.join(dir, 'n.json'), JSON.stringify({ ...cfg, ...uprava }));
    const p = spawn(process.execPath, [HLIDAC], { env: { PATH: process.env.PATH,
      HLIDAC_NASTAVENI: path.join(dir, 'n.json'), HLIDAC_DATA: path.join(dir, 'data'), GITHUB_API_URL: u, GITHUB_TOKEN: 'test', GITHUB_REPOSITORY: 'firma/web', GITHUB_REPOSITORY_OWNER: 'firma' } });
    let v = ''; p.stdout.on('data', c => v += c); p.stderr.on('data', c => v += c);
    p.on('close', kod => ok({ kod, v }));
  });
  return { web, zpravy, spust, github: s => { githubStav = s; } };
}

describe('hlídač', { concurrency: 4 }, () => {
  test('zdravý web nehlásí nic', async t => {
    const e = await prostredi(t); const r = await e.spust();
    assert.equal(r.kod, 0, r.v); assert.equal(e.zpravy.length, 0, r.v); assert.match(r.v, /Vše v pořádku/);
  });
  test('výpadek: jedno upozornění, po obnovení druhé', async t => {
    const e = await prostredi(t); e.web.stav = 500;
    await e.spust(); await e.spust();
    assert.equal(e.zpravy.length, 1); assert.match(e.zpravy[0].body, /@firma[\s\S]*chybu 500/);
    e.web.stav = 200; const r = await e.spust(); await e.spust();
    assert.deepEqual(e.zpravy.map(z => z.metoda), ['POST', 'POST', 'PATCH']);
    assert.match(e.zpravy[1].body, /Problém trval/); assert.equal(e.zpravy[2].state, 'closed'); assert.match(r.v, /33\.33 %/);
  });
  test('jedno zakolísání nespustí poplach', async t => {
    const e = await prostredi(t); e.web.stav = 500; e.web.vypadkuZbyva = 1;
    await e.spust(); assert.equal(e.zpravy.length, 0);
  });
  test('zmizelý text, i když zůstal v titulku', async t => {
    const e = await prostredi(t); e.web.telo = 'nic'; await e.spust(); assert.match(e.zpravy[0].body, /chybí text/);
  });
  test('chybová hláška na stránce', async t => {
    const e = await prostredi(t); e.web.telo += ' Fatal error: x'; await e.spust(); assert.match(e.zpravy[0].body, /chybová hláška/);
  });
  test('ochrana hostingu není výpadek, trvalá blokace se ohlásí', async t => {
    const e = await prostredi(t); const dobry = e.web.telo; e.web.telo = 'One moment, please...';
    const r = await e.spust(); assert.equal(e.zpravy.length, 0); assert.match(r.v, /zablokována/);
    await e.spust(); await e.spust(); assert.equal(e.zpravy.length, 1); assert.match(e.zpravy[0].title, /blokuje/);
    e.web.telo = dobry; const k = await e.spust(); assert.match(k.v, /Dnes \| 100\.00 %/); assert.equal(e.zpravy.at(-1).state, 'closed');
  });
  test('chybějící styly', async t => {
    const e = await prostredi(t); e.web.css = 404; await e.spust(); assert.match(e.zpravy[0].title, /styly/);
  });
  test('pomalý web', async t => {
    const e = await prostredi(t); e.web.prodleva = 700; await e.spust(); assert.match(e.zpravy[0].title, /pomalý/);
  });
  test('server neodpovídá', async t => {
    const e = await prostredi(t); e.web.prodleva = 1500; await e.spust(); assert.match(e.zpravy[0].body, /neodpověděl do 1 s/);
  });
  test('hlídač bez internetu nehlásí výpadek', async t => {
    const e = await prostredi(t); e.web.stav = 500; const r = await e.spust({ kontrolniAdresy: ['http://127.0.0.1:1/'] });
    assert.equal(e.zpravy.length, 0); assert.match(r.v, /nemá připojení/);
  });
  test('neodeslané upozornění se pošle příště', async t => {
    const e = await prostredi(t); e.web.stav = 500; e.github(500);
    assert.equal((await e.spust()).kod, 1); e.github(201); await e.spust(); assert.equal(e.zpravy.length, 1);
  });
});
