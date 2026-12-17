# Forsikringsbarometeret – GitHub Pages

Dette er en publiserbar Q2/Q3-visning med en **ekstern kalenderstatus** (`data/live.json`) og en automatisert publiseringsjobb.

## Oppsett
1. Opprett et GitHub-repositorium og last opp **innholdet** i denne mappen til `main`.
2. Under **Settings → Pages → Build and deployment**, velg **GitHub Actions**.
3. Kjør **Actions → Kontroller og publiser kalender → Run workflow**.
4. Åpne GitHub Pages-adressen etter vellykket publisering.

## Oppdateringsregler
- Kalenderen leses ved åpning og hvert femte minutt. Nedtellingen oppdateres hvert minutt.
- Workflow kjører fire ganger daglig og ved endringer i `main`.
- `data/calendar.json` inneholder kildebelagte kalenderdatoer. **Datoer oppdateres ikke automatisk fra nettstedene i denne versjonen**; ustrukturert tekst kan gi feil dato.
- `data/locks.json` er et revisjonsspor for kvartalslås. For å låse et kvartal kreves `reviewed: true`, `locked_at` og en offisiell `source_url`. Når Q3 låses, vises Q4 automatisk hvis Q4-dato finnes.
- Datoens passering er aldri i seg selv nok til å låse et kvartal.
- Manglende rapportdato vises som «Dato ikke bekreftet».

## Kritisk begrensning
**Dette er en fungerende automatisk kalender-/publiseringsarkitektur, ikke full automatisk innhenting av finansielle nøkkeltall.** Selskapenes PDF/XLSX-rapporter trenger egne testede kildeadaptere, validering av periode, valuta, Norge-segment og Storebrand konsern-ROE. Uten disse skal tall ikke auto-låses eller publiseres som kontrollerte.

Workflowens regelmessige kjøring alene oppdager heller ikke nye kalenderdatoer; nye datoer må legges inn i `calendar.json` fra bekreftet kilde. GitHub Pages kan være offentlig tilgjengelig; bruk ikke løsningen til konfidensielle tall uten tilgangskontroll.

Test: `python -m unittest discover -s tests -v`

## Kvalitetsstatus
Visningen har et tydelig datastatusfelt. Q3 er ikke komplett og alle KPI-er er ikke ferdig kildeverifisert. Automatisk finansiell rapporttolkning er ikke implementert.

## Investeringsportefølje på selskapssidene

`data/investment_portfolios.json` er et separat, periodisert register over rapporterte investeringsporteføljer. Kildegrunnlaget er offisielle kvartalsrapporter, investor­presentasjoner og årsrapporter. Hver rad angir selskap, juridisk omfang, valuta, rapporteringskvartal, originalkilde og eventuelle isolerte kvartalsavkastninger. Beløp lagres i millioner lokal valuta; andeler beregnes fra beløp eller oppgis som rapportert prosent. Ulike rapporteringsgrunnlag (APM, balansekategorier, ubrutt hedgeandel) merkes i panelene.

Ved ny rapport: legg til en ny perioderad fra originalrapporten, med kilde til tabell/note, eventuelt rapportert match/fri og avkastning. Oppdater ikke gammel rad til ny dato. Uspesifiserte aktivaklasser skal ikke gjettes. Avkastning HIÅ skal ikke føres som isolert kvartal. Der ny fordeling mangler, vises siste tidligere fordeling med faktisk dato; avkastning vises kun for valgt kvartal. Registeret er foreløpig manuelt kildeavstemt og holdes separat fra automatiske KPI-importer. Det er ikke en automatisk parser for investeringsnoter.

Valider med `python -m unittest discover -s tests -p 'test_investment_portfolios.py' -v` (inkluderer Node-rendererens regresjonstester).

### Automatisk investeringsportefølje

Samme finansworkflow (`.github/workflows/update.yml`) kjører `scripts/import_investment_portfolios.py` etter godkjent kvartalsimport, validerer sum og perioder, og overfører JSON i den låste finanspubliseringen. Kildene er rapporter med verifisert issuer/periodetilhørighet fra finansimporten eller de offisielle datterselskapsarkivene. Etterstående perioder importeres bare dersom de er eksplisitt identifisert; ukjent rapportformat logges og siste kildebelagte fordeling beholdes datomerket. Isolerte avkastningstall og eksplisitte sammenligningskolonner beholdes separat fra beholdningen på balansedatoen; prosentavkastning beregnes ikke fra kvartalsinntekt og sluttbalanse. Ved nye rapportformater kan tilpasning være nødvendig.

`python scripts/import_investment_portfolios.py --replay` er en skrivebeskyttet gjennomgang av Q3 2026-kildene. `python -m unittest discover -s tests -p 'test_investment_portfolio_import.py'` tester de ni issuer-layoutene, avvisning av feil periode og sum, og kvartalsrullering.
