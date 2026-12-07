# Båtplan Kartplotter

GPS-kartplotter for iPad, laget for en Nordkapp Noblesse 25 med hjemmehavn i Mandal.
Den hører sammen med planleggingsverktøyet Båtplan Mandal og bruker de samme rutene.

**Åpne den:** https://sverrejo-dev.github.io/kartplotter/

> Et hjelpemiddel, ikke godkjent navigasjonsutstyr. Følg sjøkart, sjømerker og godt sjømannskap.
> Ha alltid VHF og redningsvester om bord.

## Slik legger du den på iPad-en

1. Åpne lenken over i **Safari** på iPad-en.
2. Trykk **Del**-knappen (firkant med pil opp) → **Legg til på Hjem-skjerm** → **Legg til**.
3. Åpne **Kartplotter** fra Hjem-skjermen. Nå kjører den i fullskjerm.
4. Trykk **Start kartplotteren** og velg **Tillat** når iPad-en spør om posisjon.
   Velg gjerne «Mens appen er i bruk» og la «Nøyaktig posisjon» være på.
   Startskjermen vises bare første gang. Etter det åpner appen rett i kartet med GPS-en på.

## Før første tur: last ned kart (hjemme på wifi)

Meny → **Offline-kart** → **Last ned** på begge pakkene:

| Pakke | Innhold | Størrelse |
|---|---|---|
| Mandal og nærområdet | Svinør til Høllen, detaljert helt inn til bryggene | ca. 76 MB |
| Kysten Lindesnes–Lillesand | Oversiktskart for lengre turer | ca. 108 MB |

Last ned **inne i appen fra Hjem-skjermen**, ikke i Safari. På iPad har de hver sin lagring.
Kart du ser på underveis lagres også av seg selv. Første gang appen startes, tilbyr den å laste ned Mandal-pakken.
Zoomer du inn forbi det som er lastet ned mens du er uten nett, viser appen et forstørret, grovere kart i stedet for et tomt.

## Bruk i båten

- **Skjermen:** Appen holder iPad-en våken mens den er åpen. GPS-en virker bare med skjermen på.
  Hvis skjermen likevel slukker: Innstillinger → Skjerm og lysstyrke → Autolås → Aldri.
- **Strøm:** Koble iPad-en til 12 V-uttak med USB-lader. GPS og full skjerm bruker mye strøm.
- **Varme:** iPad tåler 0–35 °C. Unngå full sol rett på skjermen en varm sommerdag.
- **Hjemmehavn:** Rutene starter og slutter i Mandalselva. Ligg ved brygga hjemme én gang og velg
  Meny → Innstillinger → «Sett hjemmehavn der båten er nå». Den lagres bare på iPad-en.
- **Naviger:** Meny → Naviger → velg et turmål fra Båtplan, en dag fra en flerdagstur, eller **Hjem til Mandal**.
  Du kan også **holde fingeren på kartet** for avstand, kurs og tid dit, og velge «Naviger hit» (rett linje: sjekk kartet!).
- **Hjem-feltet** nederst viser hvor langt det er hjem. Ett trykk gir rute hjem langs kjent led.
  Øverst til høyre står **«Dra hjem senest»**: når du bør dra for å være i havn før solnedgang ved marsjfart,
  med 15 minutter å gå på. Ti minutter før kommer en påminnelse med pip.
- **Instrumentene:** fart og kurs fra GPS (med kompassretning, f.eks. 208° SSV), «styr»-pila sier hvor mye du skal
  dreie (styrbord/babord), neste punkt, og hvor langt det er igjen til målet med ETA. Kommer du fram etter
  solnedgang, står ETA i rødt. Den oransje streken øverst viser hvor langt du har kommet på ruta.
- **Følg båten og auto-zoom:** Kartet går med båten og ser fremover. **AUTO** mellom + og − zoomer ut i
  marsjfart og inn i havna. Zoomer du selv, slås AUTO av til du trykker på den igjen.
- **Lås mot sjøsprøyt:** Trykk på hengelåsen, så ligger kartet og knappene i ro i regn og sjøsprøyt.
  MOB virker fortsatt. Hold hengelåsen inne i ett sekund for å låse opp.
- **MOB (mann over bord):** Hold inne den røde knappen i ett sekund. Posisjonen lagres i det du trykker.
  Kartplotteren viser avstand og kurs tilbake. Ring 112 eller VHF kanal 16.
- **Ankervakt:** Meny → Ankervakt → «Slipp anker her». Alarm med lyd hvis båten driver ut av sirkelen.
  Appen må være åpen, skjermen på og volumet oppe.
- **Lys:** A betyr automatisk dag og skumring etter sola. Trykk på lys-knappen til månen vises for rødt nattlys
  som bevarer nattsynet. Appen foreslår det når det er mørkt og båten er i fart.
- **Oppdateringer:** Appen henter nye versjoner av seg selv når den åpnes med nett. Er du midt i en tur,
  spør den først. Ruta, sporet og innstillingene tas vare på.
- **Turlogg:** Sporet lagres på iPad-en og kan eksporteres som GPX.
- **Kartlag:** Knappen med to lag (under zoom) åpner kartlag-panelet. Der slår du av og på vind og bølger,
  skipstrafikk, farleder, ferjeruta, turmål og sporet.

## Vind og bølger i kartet

Kartet viser vind og bølger fra MET Norge der du ser. Hver pil viser hvor vinden blåser,
det store tallet er vind i m/s, det lille er bølgehøyden i meter.

- **Farger etter båten:** grønt er fint, gult er krevende (fra 7 m/s eller 0,7 m), rødt er for mye
  (fra 12 m/s eller 1,5 m).
- **Fram i tid:** Trykk på tidsknappen ved forklaringen nede til venstre: Nå, +1, +2, +3 og +6 timer.
  Etter fem minutter går den tilbake til Nå av seg selv.
- **Akkurat nå:** Feltet «Vær her» og Meny → Vær bruker MET sine målinger og værradar (nowcast) der båten er,
  med regn de neste 90 minuttene, f.eks. «Opphold til minst 14:30» eller «Regn om 25 min».
- **Hold fingeren på kartet:** Kortet viser vind og bølger der du trykket.
- Pilene hentes på nytt hvert tiende minutt og lagres på iPad-en, så de siste vises også uten nett.
  Pilene vises ikke når du har zoomet langt ut.

## Skipstrafikk (AIS)

Kartplotteren kan vise skip fra Kystverkets åpne AIS-data: ferjer, hurtigbåter, lasteskip, tankskip,
losbåter, redningsskøyter og fiskebåter over 15 m. Trekanten peker dit skipet går, og streken viser hvor
det er om seks minutter. Runde merker ligger stille. Trykk på et skip for navn, type, fart, mål og
hvor nær det kommer.

**Varsel:** Hvis et skip i fart kan passere nærmere enn 0,2 nm (370 m) innen seks minutter, piper appen
tre ganger og viser et oransje banner. **Vis** zoomer til skipet, **OK** demper varselet for det skipet i ti minutter.
Slå varselet av og på under Meny → Innstillinger.

> Fritidsbåter og seilbåter under 45 m er **ikke** med i de åpne dataene, og heller ikke fiskebåter under 15 m.
> Data kan være noen sekunder til minutter gamle. Hold alltid utkikk.

**Prøv uten oppsett:** Kartlag → Skipstrafikk → **Se demo**. Da kjører båten demoruta, og fire demo-skip
seiler rundt. Losbåten kommer mot deg i leia og gir varsel.

### Oppsett (gratis, ca. 10 minutter, gjøres én gang)

Innloggingen hos BarentsWatch godtar ikke kall rett fra en nettside. Derfor trengs et lite relé:
en gratis Cloudflare Worker som henter skipene og gir dem videre til iPad-en. Koden ligger i
[`relay/ais-relay.js`](relay/ais-relay.js). Stegene står også i appen under Meny → Innstillinger → Skipstrafikk.

1. **BarentsWatch:** Lag en bruker og logg inn på [barentswatch.no/minside](https://www.barentswatch.no/minside/).
   Registrer en ny klient og velg typen **AIS-klient** (ikke API-klient). Lag en hemmelighet til klienten.
   Ta vare på klient-ID-en (ser ut som `epost@eksempel.no:klientnavn`) og hemmeligheten.
2. **Cloudflare:** Lag gratis konto på [dash.cloudflare.com](https://dash.cloudflare.com).
   Velg Workers & Pages → Create → **Worker**, kall den f.eks. `ais-rele` og trykk **Deploy**.
3. Trykk **Edit code**, slett alt som står der og lim inn hele `relay/ais-relay.js`
   (knappen «Kopier koden» i appen kopierer den). Trykk **Deploy**.
4. Gå til workerens **Settings → Variables and Secrets** og legg inn to hemmeligheter (type *Secret*):
   - `BW_ID`: klient-ID-en fra BarentsWatch
   - `BW_SECRET`: hemmeligheten

   Valgfritt: `KEY` (et eget passord; legg da `?k=passordet` bak adressen i appen) og `ORIGIN`
   (`https://sverrejo-dev.github.io`, så svarer reléet bare kartplotteren).
5. Åpne adressen til workeren (f.eks. `https://ais-rele.dittnavn.workers.dev`) i Safari. Står det
   «AIS-reléet virker», limer du adressen inn under Meny → Innstillinger → Skipstrafikk og trykker **Lagre og test**.

Hemmelighetene ligger bare i Cloudflare. Kartplotteren lagrer bare adressen til reléet, på iPad-en.
Gratisnivået i Cloudflare (100 000 kall i døgnet) er langt mer enn appen bruker (ett kall hvert 15. sekund mens kartet er åpent).

Kurs og peilinger er rettvisende. Misvisningen ved Mandal er rundt 3° øst.

## Datakilder

- Sjøkart: © Kartverket (sjokartraster, CC BY 4.0)
- Vær, vind og bølger: © MET Norge (Locationforecast, Nowcast, Oceanforecast, MetAlerts; CC BY 4.0)
- Skipstrafikk: © Kystverket, via BarentsWatch Live AIS (Norsk lisens for offentlige data, NLOD)
- Farleder: © Kystverket
- Ruter og turmål: Båtplan Mandal

## Teknisk

Ren HTML/CSS/JavaScript med Leaflet 1.9.4. Ingen byggesteg.
`sw.js` lagrer app-filene og kartrutene for bruk uten nett. Øk `V` i `sw.js` når app-filene endres,
så henter iPad-en den nye versjonen neste gang appen åpnes med nett.

Demo uten GPS: start-skjermen → «Prøv demo», eller Meny → Innstillinger → Demo. Legg til `?x=10` i adressen for å kjøre demoen ti ganger fortere.

Vind- og bølgepilene kommer fra MET sine åpne API-er rett fra nettleseren (Locationforecast for vind,
Oceanforecast for bølger, Nowcast for «akkurat nå»). Punktene ligger i et fast rutenett som blir grovere
når du zoomer ut, høyst 48 punkter i bildet, og hentes fire om gangen. Punkter på land hentes ikke på nytt før etter en uke.

`relay/ais-relay.js` er en Cloudflare Worker (ES-modul). Den henter innlogging fra `id.barentswatch.no`
og siste posisjon for skipene i et rektangel fra `live.ais.barentswatch.no/v1/latest/combined`, og svarer
med en kort JSON-liste. Åpnet uten `bbox` gjør den en selvtest av innloggingen.
