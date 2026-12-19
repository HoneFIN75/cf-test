# Ohjeet tekoälyavustajalle (cf-test)

Vastaa suomeksi. Älä keksi, älä oleta: tarkista Cloudflaren ohjeista (docs-työkalu) ja koodista.

## Säännöt
- Älä koskaan pushaa `main`-haaraan. Tee haara, push, ja pyydä käyttäjää avaamaan PR.
- Jokaiseen muutokseen: testi, joka epäonnistuu ilman muutosta ja menee läpi sen kanssa.
- Aja ennen pushia: `npm test` ja `npm audit --audit-level=moderate`. Molempien oltava puhtaita.
- Päivitä samassa muutoksessa: `CHANGELOG.md` (kohta *Julkaisematon*), tarvittaessa `README.md` ja `docs/TURVALLISUUS.md`.
- Tietokantaskeema: uusi tiedosto `migrations/000N_kuvaus.sql`. Älä muokkaa ajettuja migraatioita.
  Migraation on toimittava myös, kun vanha koodiversio on vielä käynnissä (lisää, älä poista/nimeä uudelleen samassa julkaisussa).
- Käyttäjän syöte: validoi palvelimella, SQL vain `prepare().bind()`, HTML vain `escapeHtml()`-kautta.
- Ei salaisuuksia koodiin tai `wrangler.jsonc`:hen. Salaisuudet: `wrangler secret put` (ja previewille erikseen).
- Uusi riippuvuus vain perustellusta syystä; kirjaa syy PR:ään. Asennusskriptit hyväksytään `allowScripts`-listaan vain tunnetuille paketeille.
- Älä poista Cloudflare-resursseja (Worker, D1) ilman käyttäjän erillistä lupaa.

## Hyödyllistä
- Tuotanto: https://cf-test.rikman.workers.dev, kanta `testi-db`
- Previewt: kanta `testi-db-preview` (`wrangler.preview-migrations.jsonc`)
- Riippuvuuksien lisäys/päivitys: käytä npm 11:tä (`npx npm@11 i …`). npm 10:n `npm install` kaatuu tämän riippuvuuspuun kanssa; `npm ci` toimii molemmilla.
