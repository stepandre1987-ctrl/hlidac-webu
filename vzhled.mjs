// Obrazová kontrola: vyfotí stránky v prohlížeči a porovná je s referenčními snímky.
// "node vzhled.mjs --nova-reference" uloží současný vzhled jako správný.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { nastaveni, DATA, cekej, nacti, uloz, vyhodnot } from './spolecne.mjs';

const v = nastaveni.vzhled;
// Zvyšte při změně způsobu focení, staré snímky by nešly porovnat.
const VERZE_FOCENI = 2;
const novaReference = process.argv.includes('--nova-reference') || process.env.NOVA_REFERENCE === 'true'
  || nacti('verze.json', 1) !== VERZE_FOCENI;
for (const s of ['reference', 'rozdily']) fs.mkdirSync(path.join(DATA, s), { recursive: true });

// Zastaví animace a zakryje části, které se mění samy (místo na stránce zůstane).
const STYL = `*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}
.elementor-invisible{visibility:visible!important}
${v.skryt.join(',')}{visibility:hidden!important}${v.skryt.map(s => `${s} *`).join(',')}{visibility:hidden!important}`;

const prohlizec = await chromium.launch({ channel: process.env.HLIDAC_PROHLIZEC || undefined });

async function vyfot(stranka, zarizeni) {
  const kontext = await prohlizec.newContext({
    viewport: { width: zarizeni.sirka, height: zarizeni.vyska }, reducedMotion: 'reduce', locale: 'cs-CZ', timezoneId: 'Europe/Prague',
  });
  try {
    const p = await kontext.newPage();
    await p.route(u => v.blokovat.some(b => u.href.includes(b)), r => r.abort());
    const odpoved = await p.goto(stranka.url, { waitUntil: 'load', timeout: 45000 });
    // Ověřovací nebo chybová stránka se nesmí porovnávat ani uložit jako reference.
    const obsah = (await p.evaluate(() => document.body.textContent)).replace(/\s+/g, ' ').toLowerCase();
    if (odpoved?.status() !== 200 || !obsah.includes(stranka.text.toLowerCase())) throw new Error(`stránka nemá očekávaný obsah (kód ${odpoved?.status()}, titulek „${await p.title()}“)`);
    await p.addStyleTag({ content: STYL });
    // Projede stránku, aby se dočetly obrázky načítané až při posunu.
    await p.evaluate(async () => {
      for (let y = 0; y < document.documentElement.scrollHeight; y += 500) { scrollTo(0, y); await new Promise(r => setTimeout(r, 80)); }
      scrollTo(0, 0);
      await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 5000))]);
    });
    // Počká na stažení a dekódování obrázků, včetně těch na pozadí.
    await p.evaluate(async () => {
      const pozadi = [...document.querySelectorAll('body *')].flatMap(e =>
        [...getComputedStyle(e).backgroundImage.matchAll(/url\("([^"]+)"\)/g)].map(m => Object.assign(new Image(), { src: m[1] })));
      const obrazky = [...document.images];
      obrazky.forEach(i => { i.loading = 'eager'; });
      await Promise.race([
        Promise.allSettled([...obrazky, ...pozadi].map(i => i.decode())),
        new Promise(r => setTimeout(r, 15000)),
      ]);
    });
    // Fotí, dokud nejsou dva snímky po sobě stejné, jinak by zachytil nedokreslenou stránku.
    let minuly;
    for (let i = 0; i < 6; i++) {
      await p.waitForTimeout(700);
      const snimek = await p.screenshot({ fullPage: true, timeout: 45000 });
      if (minuly && porovnej(minuly, snimek).procent < 0.02) return snimek;
      minuly = snimek;
    }
    return minuly;
  } finally { await kontext.close(); }
}

function porovnej(a, b) {
  const A = PNG.sync.read(a), B = PNG.sync.read(b);
  const width = Math.max(A.width, B.width), height = Math.max(A.height, B.height);
  const platno = o => { const x = new PNG({ width, height }); x.data.fill(0); PNG.bitblt(o, x, 0, 0, o.width, o.height, 0, 0); return x; };
  const rozdil = new PNG({ width, height });
  const bodu = pixelmatch(platno(A).data, platno(B).data, rozdil.data, width, height, { threshold: 0.2 });
  return { procent: 100 * bodu / (width * height), obrazek: PNG.sync.write(rozdil) };
}

async function zkontroluj(stranka, zarizeni) {
  const id = `${stranka.id}-${zarizeni.id}`;
  const ref = path.join(DATA, 'reference', `${id}.png`);
  const nazev = `${stranka.nazev} (${zarizeni.id === 'mobil' ? 'mobil' : 'počítač'})`;
  for (let pokus = 1; ; pokus++) {
    try {
      const snimek = await vyfot(stranka, zarizeni);
      if (novaReference || !fs.existsSync(ref)) {
        fs.writeFileSync(ref, snimek);
        return { id, nazev, procent: 0, reference: true };
      }
      const { procent, obrazek } = porovnej(fs.readFileSync(ref), snimek);
      const vadna = procent > v.maxRozdilProcent;
      if (!vadna || pokus === 2) {
        for (const [druh, data] of [['ted', snimek], ['rozdil', obrazek]]) {
          const f = path.join(DATA, 'rozdily', `${id}-${druh}.png`);
          vadna ? fs.writeFileSync(f, data) : fs.rmSync(f, { force: true });
        }
        return { id, nazev, procent, vadna };
      }
    } catch (e) {
      // Nedostupnost hlásí rychlá kontrola, tady se jen nic nevyhodnotí.
      if (pokus === 2) return { id, nazev, chyba: e.message.split('\n')[0] };
    }
    await cekej(nastaveni.pauzaMeziPokusySekund);
  }
}

const ukoly = v.stranky.flatMap(s => v.zarizeni.map(z => [s, z]));
const vysledky = [];
await Promise.all(Array.from({ length: 2 }, async () => {
  for (let u; (u = ukoly.shift());) vysledky.push(await zkontroluj(...u));
}));
await prohlizec.close();
vysledky.sort((a, b) => a.id.localeCompare(b.id));

for (const r of vysledky) console.log(r.chyba ? `⚪ ${r.nazev}: nevyhodnoceno, ${r.chyba}` : r.reference ? `📷 ${r.nazev}: uložen referenční snímek` : `${r.vadna ? '🔴' : '🟢'} ${r.nazev}: rozdíl ${r.procent.toFixed(2)} %`);

const vadne = vysledky.filter(r => r.vadna);
// Bez úplného výsledku neuzavírat otevřený incident.
if (vadne.length || vysledky.every(r => !r.chyba)) {
  const repo = process.env.GITHUB_REPOSITORY && `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${process.env.GITHUB_REPOSITORY}`;
  const odkaz = id => repo ? ` – [jak vypadá teď](${repo}/blob/data-vzhled/rozdily/${id}-ted.png), [co se změnilo](${repo}/blob/data-vzhled/rozdily/${id}-rozdil.png)` : '';
  await vyhodnot(vadne.length ? { vzhled: {
    titulek: 'změnil se vzhled webu',
    popis: vadne.map(r => `- ${r.nazev}: jinak je ${r.procent.toFixed(1)} % obrazu${odkaz(r.id)}`).join('\n')
      + `\n\nPokud jste web upravovali záměrně, potvrďte nový vzhled${repo ? ` [zde](${repo}/actions/workflows/vzhled.yml)` : ''}: Run workflow, zaškrtnout „Uložit současný vzhled jako správný“.`,
  } } : {}, ['vzhled']);
}
if (vysledky.every(r => !r.chyba)) uloz('verze.json', VERZE_FOCENI);
uloz('vzhled.json', { kdy: new Date().toISOString(), vysledky });
