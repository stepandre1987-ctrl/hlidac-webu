// Společné funkce: nastavení, ukládání stavu, incidenty a upozornění.
import fs from 'node:fs';
import path from 'node:path';

export const nastaveni = JSON.parse(fs.readFileSync(process.env.HLIDAC_NASTAVENI ?? new URL('./nastaveni.json', import.meta.url), 'utf8'));
export const DATA = process.env.HLIDAC_DATA ?? 'data';
fs.mkdirSync(DATA, { recursive: true });

export const cekej = s => new Promise(r => setTimeout(r, s * 1000));

export function nacti(soubor, vychozi) {
  const p = path.join(DATA, soubor);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : vychozi;
}
export function uloz(soubor, obsah) {
  const p = path.join(DATA, soubor);
  fs.writeFileSync(p + '.tmp', typeof obsah === 'string' ? obsah : JSON.stringify(obsah, null, 1));
  fs.renameSync(p + '.tmp', p);
}

export const cas = d => new Date(d).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague', dateStyle: 'medium', timeStyle: 'short' });
export function trvani(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} h ${m % 60} min`;
  return `${Math.floor(m / 1440)} d ${Math.floor(m % 1440 / 60)} h`;
}

async function github(cesta, metoda, telo) {
  const zaklad = process.env.GITHUB_API_URL ?? 'https://api.github.com';
  const r = await fetch(`${zaklad}/repos/${process.env.GITHUB_REPOSITORY}${cesta}`, {
    method: metoda, body: JSON.stringify(telo), signal: AbortSignal.timeout(20000),
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'content-type': 'application/json' },
  });
  if (!r.ok) throw new Error(`GitHub ${metoda} ${cesta}: ${r.status} ${await r.text()}`);
  return r.json();
}

// Volitelné upozornění do mobilu přes aplikaci ntfy.
async function mobil(titulek, text, priorita) {
  if (!process.env.NTFY_TOPIC) return;
  const r = await fetch(process.env.NTFY_SERVER || 'https://ntfy.sh', {
    method: 'POST', signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ topic: process.env.NTFY_TOPIC, title: titulek, message: text, priority: priorita }),
  });
  if (!r.ok) throw new Error(`ntfy: ${r.status}`);
}

/**
 * Porovná aktuální problémy ({ typ: { titulek, popis } }) s otevřenými incidenty,
 * pošle upozornění na nové i vyřešené. `typy` jsou typy, za které volající odpovídá.
 * Neodeslané upozornění se zkusí znovu při dalším běhu.
 */
export async function vyhodnot(problemy, typy) {
  const inc = nacti('incidenty.json', { otevrene: {}, uzavrene: [] });
  const ted = Date.now();
  const chyby = [];
  const kanal = async (i, klic, akce) => {
    if (i.odeslano[klic]) return;
    try { await akce(); i.odeslano[klic] = true; } catch (e) { chyby.push(e.message); }
  };
  const naGithubu = Boolean(process.env.GITHUB_TOKEN && process.env.GITHUB_REPOSITORY);

  for (const typ of typy) {
    if (problemy[typ] && !inc.otevrene[typ]) inc.otevrene[typ] = { typ, od: ted, ...problemy[typ], odeslano: {} };
    const i = inc.otevrene[typ];
    if (i && !problemy[typ]) { i.do = ted; inc.uzavrene.unshift(i); delete inc.otevrene[typ]; }
  }
  const vlastni = [...Object.values(inc.otevrene), ...inc.uzavrene.slice(0, 20)].filter(i => typy.includes(i.typ));
  for (const i of vlastni) {
    const titulek = `${nastaveni.nazev}: ${i.titulek}`;
    const text = `Začátek: ${cas(i.od)}\n\n${i.popis}`;
    if (!i.odeslano.vypis) console.log(`🔴 ${titulek}\n${text}`);
    i.odeslano.vypis = true;
    if (naGithubu) await kanal(i, 'issue', async () => {
      const x = await github('/issues', 'POST', { title: `🔴 ${titulek}`, body: `@${process.env.GITHUB_REPOSITORY_OWNER} ${text}` });
      i.issue = x.number;
    });
    await kanal(i, 'mobil', () => mobil(`🔴 ${titulek}`, text, 5));
    if (!i.do) continue;
    const konec = `Vyřešeno ${cas(i.do)}. Problém trval ${trvani(i.do - i.od)}.`;
    if (!i.odeslano.konec) console.log(`🟢 ${titulek}\n${konec}`);
    i.odeslano.konec = true;
    if (i.issue) {
      await kanal(i, 'issueKomentar', () => github(`/issues/${i.issue}/comments`, 'POST', { body: `🟢 @${process.env.GITHUB_REPOSITORY_OWNER} ${konec}` }));
      await kanal(i, 'issueZavreno', () => github(`/issues/${i.issue}`, 'PATCH', { state: 'closed' }));
    }
    await kanal(i, 'mobilKonec', () => mobil(`🟢 ${titulek}`, konec, 3));
  }
  inc.uzavrene = inc.uzavrene.slice(0, 200);
  uloz('incidenty.json', inc);
  if (chyby.length) { console.error('Upozornění se nepodařilo odeslat:\n' + chyby.join('\n')); process.exitCode = 1; }
  return inc;
}
