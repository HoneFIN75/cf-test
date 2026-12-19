# Turvallisuus

Tarkastus tehdään jokaisessa merkittävässä muutoksessa tällä listalla.
Tila: ✅ kunnossa · ⚠️ tiedossa oleva puute · ➖ ei koske tätä sovellusta.

## Tarkastus 2026-12-19 (versio 0.1.0)

| # | Alue | Vaatimus | Toteutus | Testi | Tila |
|---|---|---|---|---|---|
| 1 | Syötteen validointi | Kaikki tarkistetaan palvelimella; tyyppi, pituus, kielletyt merkit | `validateMessage()`; lisäksi CHECK-rajoitteet tietokannassa | 6 yksikkötestiä + 400-testi | ✅ |
| 2 | SQL-injektio | Vain parametrisoidut kyselyt | `prepare().bind()` kaikissa kyselyissä | `SQL-injektio…` | ✅ |
| 3 | XSS | Kaikki tulostettava data escapoidaan; CSP estää inline-skriptit | `escapeHtml()`; CSP `default-src 'none'` | `XSS…`, `escapeHtml` | ✅ |
| 4 | CSRF | POST vain saman originin lomakkeelta | `Origin` täsmää, tai Origin puuttuu/`null` ja `Sec-Fetch-Site: same-origin` (`same-site` ei kelpaa) | 6 CSRF-testiä | ✅ |
| 5 | Tietoturvaotsakkeet | CSP, nosniff, Referrer-Policy `same-origin`, frame-ancestors, Permissions-Policy, COOP | `SECURITY_HEADERS` kaikkiin vastauksiin, myös virheisiin | `GET /`, 404-testi | ✅ |
| 6 | Pyynnön koko | Rajoitettu | 4 KB, 413 | 413-testi | ✅ |
| 7 | Sisältötyyppi | Vain lomakedata POSTissa | 415 muille | 415-testi | ✅ |
| 8 | Virheilmoitukset | Ei sisäisiä tietoja käyttäjälle | Yleinen 500-viesti, yksityiskohdat lokiin | – | ✅ |
| 9 | Salaisuudet | Ei koodissa eikä repossa | Ei salaisuuksia; `.gitignore` estää `.dev.vars`/`.env` | – | ✅ |
| 10 | Riippuvuudet | Ei tunnettuja haavoittuvuuksia; päivitykset seurannassa | `npm audit` CI:ssä, Dependabot viikoittain | CI | ✅ |
| 11 | Toimitusketju | Asennusskriptit vain hyväksytyille; Actions lukittu SHA:han | `allowScripts` (esbuild, workerd); SHA-pinnaus | – | ✅ |
| 12 | Vähimmät oikeudet | CI vain lukuoikeus | `permissions: contents: read`, `persist-credentials: false` | – | ✅ |
| 13 | Ympäristöjen erotus | Previewt eivät koske tuotantodataan | Erillinen `testi-db-preview` | – | ✅ |
| 14 | Roskaposti / kuormitus | Botit ja massalähetykset estetään | Vain hunajapurkkikenttä | hunajapurkki-testi | ⚠️ |
| 15 | Preview-osoitteet | Ei julkisia, jos sisältävät keskeneräistä | Preview-osoitteet ovat oletuksena julkisia | – | ⚠️ |
| 16 | Henkilötiedot (GDPR) | Käyttäjälle kerrotaan, mitä tallennetaan; poistomahdollisuus | Nimi ja viesti näkyvät julkisesti; ei tietosuojaselostetta eikä poistotoimintoa | – | ⚠️ |
| 17 | Tunnistautuminen | – | Ei kirjautumista eikä ylläpitotoimintoja | – | ➖ |
| 18 | Tiedon sijainti | Data EU:ssa | D1 `jurisdiction: eu` | – | ✅ |

### Tiedossa olevat puutteet ja jatkotoimet

- **#14** Lisää ennen oikeaa käyttöä: Cloudflare Turnstile (bottitarkistus) ja/tai Rate Limiting -sidonta IP-kohtaisesti. Ilmaistason saatavuus tarkistettava.
- **#15** Jos previewt sisältävät jotain ei-julkista: Cloudflare Access previewille.
- **#16** Testikäytössä hyväksyttävä. Oikeassa palvelussa: tietosuojaseloste, säilytysaika ja poistopyyntöjen käsittely.

### Poikkeama 0.1.0: lomake ei toiminut selaimessa

`Referrer-Policy: no-referrer` sai selaimen lähettämään oman sivun lomakkeesta `Origin: null`,
ja CSRF-tarkistus hylkäsi kaikki viestit (403). Testit eivät huomanneet, koska ne asettivat
Origin-otsakkeen itse eivätkä jäljitelleet selaimen käytöstä.
Korjaus 0.1.1: `same-origin`-politiikka ja `Sec-Fetch-Site`-varmistus. Regressiotestit lisätty.
**Opittu:** turvaotsakkeiden ja CSRF-tarkistusten yhteisvaikutus kokeillaan aina oikeassa selaimessa
Preview-osoitteessa ennen yhdistämistä.

## Miten tarkastus tehdään

1. Käy taulukko läpi muutosta vasten. Uusi toiminto → uusi rivi tarvittaessa.
2. Jokaiselle ✅-riville, jossa on testi: varmista, että testi epäonnistuu, jos suojaus poistetaan
   (tehty 0.1.0:ssa escapoinnille ja CSRF:lle).
3. `npm audit --audit-level=moderate` → 0 löydöstä.
4. **Kokeile Preview-osoitteessa oikealla selaimella** jokainen lomake ja toiminto (automaattiset testit eivät näe selaimen omaa käytöstä).
5. Päivitä päivämäärä, versio ja tilat. Kirjaa muutos `CHANGELOG.md`:hen.
