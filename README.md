# Hlídač webu Via Persona

Běží zdarma na GitHubu, nezávisle na vašem počítači i hostingu.

| Co | Jak často | Co pozná |
|---|---|---|
| Rychlá kontrola | každých 5 minut* | výpadek, chybový kód, zmizelý text, chybovou hlášku, pomalou odezvu, chybějící styly, končící certifikát |
| Kontrola vzhledu | každou hodinu* | rozbitý vzhled na počítači i mobilu (úvod, služby, kontakt) |

*GitHub plánované úlohy při vytížení zpožďuje, někdy i o desítky minut.

Problém se hlásí, až když ho potvrdí opakované pokusy. Upozornění přijde e-mailem od GitHubu (založí se „Issue“), po obnovení přijde druhé s délkou výpadku.

## Zprovoznění

1. Na [github.com](https://github.com) si založte bezplatný účet a nový repozitář `hlidac-webu`. Zvolte **Public**: veřejné repozitáře mají běh zdarma bez limitu, u soukromých by při tomto tempu bezplatné minuty nestačily. Veřejně bude vidět jen tento kód a historie dostupnosti webu.
2. Nahrajte do něj tuto složku včetně skryté složky `.github`, bez `node_modules` a `data`.
3. V záložce **Actions** úlohy povolte, pokud o to GitHub požádá. Otevřete **Hlídač webu** a pak **Kontrola vzhledu** a u obou jednou klikněte na **Run workflow**.
4. V repozitáři nahoře zkontrolujte **Watch → All Activity** a v nastavení účtu **Notifications**, že je zapnutý e-mail.
5. Ve větvi `data-vzhled`, složce `reference`, si prohlédněte snímky. S nimi se bude web porovnávat.

## Přehled dostupnosti

Větev `data-dostupnost`: stav, dostupnost za den, 7 a 30 dní a seznam výpadků.

## Upravili jste web záměrně?

**Actions → Kontrola vzhledu → Run workflow**, zaškrtněte „Uložit současný vzhled jako správný“.

## Upozornění do mobilu (nepovinné)

Nainstalujte si aplikaci [ntfy](https://ntfy.sh) a přihlaste odběr tématu s dlouhým neuhodnutelným názvem. Stejný název uložte v repozitáři do **Settings → Secrets and variables → Actions** jako `NTFY_TOPIC`. Kdo název zná, může zprávy číst.

## Nastavení

Stránky, hledané texty a limity jsou v `nastaveni.json`. Když na webu změníte některý z hledaných textů, upravte ho i tam.

## Spuštění na počítači

`npm ci`, potom `npm run kontrola`. Vzhled: `HLIDAC_PROHLIZEC=chrome npm run vzhled`. Testy: `npm test`.
