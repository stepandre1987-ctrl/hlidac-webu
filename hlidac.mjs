// Rychlá kontrola: dostupnost, rychlost, text, styly a certifikát.
import tls from 'node:tls';
import fs from 'node:fs';
import { nastaveni as n, cekej, nacti, uloz, vyhodnot, cas, trvani } from './spolecne.mjs';

const HLAVICKY = { 'user-agent': 'Mozilla/5.0 (compatible; HlidacWebu/1.0)' };
const ZNAKY = { nbsp: ' ', amp: '&', quot: '"', lt: '<', gt: '>', ndash: '–', mdash: '—' };
const srovnej = t => t.replace(/\s+/g, ' ').toLowerCase();

function textStranky(html) {
  const telo = html.slice(Math.max(0, html.search(/<body[\s>]/i)));
  return srovnej(telo
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([\da-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (c, j) => ZNAKY[j.toLowerCase()] ?? c));
}

// Ověřovací stránka hostingu proti robotům: web běží, jen hlídače nepustil.
const jeOchrana = html => (n.znakyOchrany ?? []).some(z => html.toLowerCase().includes(z.toLowerCase()));

function ukazka(html) {
  const titulek = html.match(/<title[^>]*>([^<]*)/i)?.[1]?.trim() || 'bez titulku';
  return `odpověď má titulek „${titulek}“, ${html.length} znaků, začátek textu: „${textStranky(html).trim().slice(0, 120)}“`;
}

async function stahni(url) {
  const zacatek = performance.now();
  const r = await fetch(url, { headers: HLAVICKY, signal: AbortSignal.timeout(n.casovyLimitSekund * 1000) });
  const telo = await r.text();
  return { stav: r.status, typ: r.headers.get('content-type') ?? '', telo, ms: performance.now() - zacatek };
}

function chybaSpojeni(e) {
  if (e.name === 'TimeoutError') return `server neodpověděl do ${n.casovyLimitSekund} s`;
  return `spojení selhalo (${e.cause?.code ?? e.cause?.message ?? e.message})`;
}

async function zkontrolujStranku(s) {
  const url = new URL(s.url);
  if (s.obejitCache) url.searchParams.set('hlidac', Date.now());
  try {
    const o = await stahni(url);
    const text = textStranky(o.telo);
    const zakazany = n.zakazaneTexty.find(z => text.includes(srovnej(z)));
    if (!text.includes(srovnej(s.text)) && jeOchrana(o.telo)) return { ...s, blokovano: true, chyba: `hosting hlídače nepustil, ${ukazka(o.telo)}` };
    let chyba;
    if (o.stav !== 200) chyba = `server vrátil chybu ${o.stav}`;
    else if (zakazany) chyba = `na stránce je chybová hláška „${zakazany}“`;
    else if (!text.includes(srovnej(s.text))) chyba = `na stránce chybí text „${s.text}“ (${ukazka(o.telo)})`;
    return { ...s, ms: o.ms, chyba, pomala: !chyba && o.ms > n.maxSekund * 1000, telo: o.telo };
  } catch (e) {
    return { ...s, chyba: chybaSpojeni(e) };
  }
}

// Když se nenačte soubor se stylem, text zůstane, ale stránka se rozsype.
async function zkontrolujStyly(html) {
  const zaklad = new URL(n.stylyZeStranky);
  const adresy = [...html.matchAll(/<link\b[^>]*>/gi)].map(m => m[0])
    .filter(t => /rel=["']?stylesheet/i.test(t))
    .map(t => t.match(/href=["']([^"']+)/i)?.[1]?.replace(/&#0?38;|&amp;/g, '&'))
    .filter(Boolean).map(h => new URL(h, zaklad)).filter(u => u.host === zaklad.host);
  const vadne = [];
  const fronta = [...adresy];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let u; (u = fronta.shift());) {
      try {
        const o = await stahni(u);
        if (o.stav !== 200 || !o.typ.includes('css')) vadne.push(`${u.pathname} (${o.stav})`);
      } catch (e) { vadne.push(`${u.pathname} (${chybaSpojeni(e)})`); }
    }
  }));
  return { pocet: adresy.length, vadne };
}

function certifikatDni(host) {
  return new Promise((ok, chyba) => {
    // Platnost ověřuje už samotné načtení stránek; tady jen čteme datum.
    const s = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false, timeout: 15000 }, () => {
      const c = s.getPeerCertificate(); s.destroy();
      c.valid_to ? ok((new Date(c.valid_to) - Date.now()) / 86400000) : chyba(new Error('certifikát nepřečten'));
    });
    s.on('error', chyba);
    s.on('timeout', () => s.destroy(new Error('certifikát: časový limit')));
  });
}

async function kolo() {
  const stranky = [];
  for (const s of n.stranky) stranky.push(await zkontrolujStranku(s));
  const hlavni = stranky.find(s => s.url === n.stylyZeStranky && s.telo && !s.chyba);
  const styly = hlavni ? await zkontrolujStyly(hlavni.telo) : { pocet: 0, vadne: [] };
  return { stranky, styly };
}
const vPoradku = k => !k.styly.vadne.length && k.stranky.every(s => !s.chyba && !s.pomala);

async function mamInternet() {
  const v = await Promise.allSettled(n.kontrolniAdresy.map(u => fetch(u, { signal: AbortSignal.timeout(10000) })));
  return v.some(x => x.status === 'fulfilled');
}

// Poplach jen tehdy, když stejný problém trvá ve všech pokusech.
const pokusy = [await kolo()];
while (!vPoradku(pokusy.at(-1)) && pokusy.length < n.pokusu) {
  await cekej(n.pauzaMeziPokusySekund);
  pokusy.push(await kolo());
}
if (!vPoradku(pokusy.at(-1)) && !(await mamInternet())) {
  console.log('Hlídač sám nemá připojení k internetu, výsledek se nepočítá.');
  process.exit(0);
}

const posledni = pokusy.at(-1);
if (posledni.stranky.some(s => s.blokovano)) {
  // Nevíme, v jakém stavu web je, takže se kontrola nepočítá. Hlásí se až trvalá blokace.
  const b = nacti('blokace.json', { vRade: 0, celkem: 0 });
  b.vRade++; b.celkem++; b.naposledy = new Date().toISOString();
  uloz('blokace.json', b);
  const popis = posledni.stranky.filter(s => s.blokovano).map(s => `- ${s.nazev}: ${s.chyba}`).join('\n');
  console.log(`Kontrola zablokována (${b.vRade}. v řadě)\n${popis}`);
  if (b.vRade >= n.blokaciDoUpozorneni) await vyhodnot({ blokace: {
    titulek: 'hosting blokuje hlídače, web se teď nehlídá', popis: `${popis}\n\nPožádejte hosting o povolení návštěvníka „HlidacWebu/1.0“.`,
  } }, ['blokace']);
  process.exit();
}
const blokace = nacti('blokace.json', { vRade: 0, celkem: 0 });
blokace.vRade = 0;
uloz('blokace.json', blokace);
const vzdy = test => posledni.stranky.filter((_, i) => pokusy.every(k => test(k.stranky[i])));
const nefunkcni = vzdy(s => s.chyba);
const pomale = vzdy(s => s.pomala);
const styly = pokusy.every(k => k.styly.vadne.length) ? posledni.styly.vadne : [];

const problemy = {};
if (nefunkcni.length) problemy.vypadek = {
  titulek: nefunkcni.length === n.stranky.length ? 'web nefunguje' : 'část webu nefunguje',
  popis: nefunkcni.map(s => `- ${s.nazev}: ${s.chyba} – ${s.url}`).join('\n'),
};
if (pomale.length) problemy.pomaly = {
  titulek: 'web je pomalý',
  popis: pomale.map(s => `- ${s.nazev}: ${(s.ms / 1000).toFixed(1)} s (limit ${n.maxSekund} s) – ${s.url}`).join('\n'),
};
if (styly.length) problemy.styly = {
  titulek: 'nenačítají se styly, vzhled je nejspíš rozbitý',
  popis: styly.slice(0, 15).map(s => `- ${s}`).join('\n'),
};
const hlidaneTypy = ['vypadek', 'pomaly', 'styly', 'blokace'];
let dni;
const adresa = new URL(n.stranky[0].url);
if (adresa.protocol === 'https:') {
  try {
    dni = Math.floor(await certifikatDni(adresa.hostname));
    hlidaneTypy.push('certifikat');
    if (dni < n.certifikatDniPredem) problemy.certifikat = {
      titulek: dni < 0 ? 'certifikát https vypršel' : 'brzy vyprší certifikát https',
      popis: `Zbývá dní: ${dni}. Certifikát se měl obnovit sám, ozvěte se správci hostingu.`,
    };
  } catch (e) { console.log(`Certifikát se nepodařilo přečíst: ${e.message}`); }
}

// Historie po dnech
const den = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
const historie = nacti('historie.json', {});
const d = historie[den] ??= { kontrol: 0, ok: 0, ms: 0, mereni: 0 };
d.kontrol++;
if (!nefunkcni.length) d.ok++;
for (const s of posledni.stranky) if (!s.chyba) { d.ms += Math.round(s.ms); d.mereni++; }
for (const k of Object.keys(historie).sort().slice(0, -400)) delete historie[k];
uloz('historie.json', historie);

const inc = await vyhodnot(problemy, hlidaneTypy);

// Přehled
function obdobi(pocet) {
  const od = new Date(Date.now() - (pocet - 1) * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
  const v = Object.entries(historie).filter(([k]) => k >= od).map(x => x[1]);
  const soucet = p => v.reduce((a, x) => a + x[p], 0);
  return `| ${(100 * soucet('ok') / soucet('kontrol')).toFixed(2)} % | ${soucet('mereni') ? (soucet('ms') / soucet('mereni') / 1000).toFixed(2) + ' s' : '–'} | ${soucet('kontrol')} |`;
}
const otevrene = Object.values(inc.otevrene);
const prehled = `# ${n.nazev}: stav webu

${otevrene.length ? otevrene.map(i => `🔴 **${i.titulek}** od ${cas(i.od)}`).join('\n\n') : '🟢 **Vše v pořádku**'}

Poslední kontrola: ${cas(Date.now())}${dni === undefined ? '' : ` · certifikát platí ještě ${dni} dní`} · styly v pořádku: ${posledni.styly.pocet - posledni.styly.vadne.length} z ${posledni.styly.pocet}

| Období | Dostupnost | Průměrná odezva | Kontrol |
|---|---|---|---|
| Dnes ${obdobi(1)}
| 7 dní ${obdobi(7)}
| 30 dní ${obdobi(30)}

| Stránka | Stav | Odezva |
|---|---|---|
${posledni.stranky.map(s => `| [${s.nazev}](${s.url}) | ${s.chyba ? '🔴 ' + s.chyba : s.pomala ? '🟠 pomalá' : '🟢 v pořádku'} | ${s.ms ? (s.ms / 1000).toFixed(2) + ' s' : '–'} |`).join('\n')}

Kontroly zablokované ochranou hostingu (nepočítají se): ${blokace.celkem}

## Poslední problémy

${inc.uzavrene.length ? inc.uzavrene.slice(0, 20).map(i => `- ${cas(i.od)}: ${i.titulek}, trvání ${trvani(i.do - i.od)}`).join('\n') : 'Zatím žádné.'}
`;
uloz('README.md', prehled);
// Data pro aplikaci (docs/index.html)
uloz('stav.json', { kdy: new Date().toISOString(), certifikatDni: dni ?? null, blokovano: blokace.celkem,
  stranky: posledni.stranky.map(s => ({ nazev: s.nazev, url: s.url, ms: s.ms ? Math.round(s.ms) : null, chyba: s.chyba ?? null, pomala: Boolean(s.pomala) })) });
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, prehled);
console.log(prehled);
