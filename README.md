# Hlídač webu Via Persona

Běží zdarma na GitHubu, nezávisle na vašem počítači i hostingu.

| Co | Jak často | Co pozná |
|---|---|---|
| Rychlá kontrola | každých 5 minut* | výpadek, chybový kód, zmizelý text, chybovou hlášku, pomalou odezvu, chybějící styly, končící certifikát |
| Kontrola vzhledu | každou hodinu* | rozbitý vzhled na počítači i mobilu (úvod, služby, kontakt) |

*GitHub plánované úlohy při vytížení zpožďuje, někdy i o desítky minut.

Problém se hlásí, až když ho potvrdí opakované pokusy. Upozornění přijde e-mailem od GitHubu (založí se „Issue“), po obnovení přijde druhé s délkou výpadku.

## Kde co najdete

- [Aplikace Hlídač](https://stepandre1987-ctrl.github.io/hlidac-webu/) (iPhone: Safari → Sdílet → Přidat na plochu)
- [Stav a dostupnost](https://github.com/stepandre1987-ctrl/hlidac-webu/tree/data-dostupnost)
- [Referenční snímky vzhledu](https://github.com/stepandre1987-ctrl/hlidac-webu/tree/data-vzhled/reference)
- [Hlášené problémy](https://github.com/stepandre1987-ctrl/hlidac-webu/issues?q=is%3Aissue)
- [Průběh kontrol](https://github.com/stepandre1987-ctrl/hlidac-webu/actions)

Aby chodily e-maily, musí být v [nastavení upozornění](https://github.com/settings/notifications) zapnutý e-mail pro „Participating, @mentions and custom“.

## Upravili jste web záměrně?

**Actions → Kontrola vzhledu → Run workflow**, zaškrtněte „Uložit současný vzhled jako správný“.

## Upozornění do mobilu (nepovinné)

Nainstalujte si aplikaci [ntfy](https://ntfy.sh) a přihlaste odběr tématu s dlouhým neuhodnutelným názvem. Stejný název uložte v repozitáři do **Settings → Secrets and variables → Actions** jako `NTFY_TOPIC`. Kdo název zná, může zprávy číst.

## Nastavení

Stránky, hledané texty a limity jsou v `nastaveni.json`. Když na webu změníte některý z hledaných textů, upravte ho i tam.

## Spuštění na počítači

`npm ci`, potom `npm run kontrola`. Vzhled: `HLIDAC_PROHLIZEC=chrome npm run vzhled`. Testy: `npm test`.
