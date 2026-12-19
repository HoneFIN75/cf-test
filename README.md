# cf-test – Vieraskirja

Harjoitusprojekti, jolla opetellaan tekemään Cloudflare-sovellus "kirjan mukaan":
versionhallinta, testit, turvatarkastus, automaattinen julkaisu ja dokumentointi.

| | |
|---|---|
| Tuotanto | https://cf-test.rikman.workers.dev |
| Preview | jokaiselle haaralle oma osoite (näkyy PR:ssä) |
| Alusta | Cloudflare Workers (ilmaistaso) + D1 (SQLite) |
| Tietokannat | `testi-db` (tuotanto), `testi-db-preview` (previewt) – molemmat EU-lainkäyttöalueella |

## Mitä sovellus tekee

Vieraskirja: lomake (nimi + viesti) ja lista 20 viimeisimmästä viestistä.

| Reitti | Metodi | Kuvaus |
|---|---|---|
| `/` | GET | Sivu: lomake ja viestit |
| `/messages` | POST | Tallentaa viestin (lomake), ohjaa takaisin etusivulle (303) |
| `/api/messages` | GET | Viestit JSON-muodossa |
| `/health` | GET | Terveystarkistus `{"status":"ok"}` |
| `/style.css` | GET | Tyylit |

Rajat: nimi 1–50 merkkiä, viesti 1–500 merkkiä, pyyntö enintään 4 KB.

## Tietomalli

`migrations/0001_create_messages.sql`

| Sarake | Tyyppi | Huom. |
|---|---|---|
| id | INTEGER | pääavain |
| name | TEXT | 1–50 merkkiä (CHECK) |
| message | TEXT | 1–500 merkkiä (CHECK) |
| created_at | TEXT | ISO 8601, UTC |

Skeemamuutokset tehdään **aina uutena migraatiotiedostona** (`0002_…sql`), ei muokkaamalla vanhaa.

## Työnkulku

```
haara → push → Cloudflare Preview + GitHub CI (testit, audit) → pull request → tarkistus → merge mainiin → tuotantojulkaisu
```

1. `git switch -c kuvaava-nimi`
2. Muutos + testit → `npm test`
3. Push → PR. CI:n pitää olla vihreä, Preview-linkki tarkistetaan.
4. Merge mainiin → Cloudflare ajaa migraatiot ja julkaisee.

`main`-haaraan ei pushata suoraan (haarasuojaus GitHubissa).

## Paikallinen kehitys

Vaatii Node 22 ja npm 11 (`npm install -g npm@11`).

```sh
npm ci                     # asennus lukitiedoston mukaan
npm test                   # testit (paikallinen D1, ei koske pilveen)
npm run db:migrate:local   # paikallinen kanta wrangler devia varten
npm run dev                # http://localhost:8787
```

## Julkaisu (Cloudflare Workers Builds)

| Asetus | Arvo |
|---|---|
| Production branch | `main` |
| Build command | `npm test` |
| Deploy command | `npm run deploy` (migraatiot → `wrangler deploy`) |
| Preview command | `npm run preview` (preview-kannan migraatiot → `wrangler preview`) |

Jos testi epäonnistuu, julkaisu pysähtyy ja vanha versio jää voimaan.

**Paluu edelliseen versioon:** Cloudflare → Workers & Pages → cf-test → Deployments → aiempi versio → Rollback,
tai GitHubissa *Revert* PR:lle. Huom: rollback ei peru tietokantamigraatioita.

## Dokumentit

- [docs/TURVALLISUUS.md](docs/TURVALLISUUS.md) – turvallisuusvaatimukset ja tarkastuksen tulokset
- [CHANGELOG.md](CHANGELOG.md) – muutosloki
- [CLAUDE.md](CLAUDE.md) – ohjeet tekoälyavustajalle tässä repossa
