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

Kurs og peilinger er rettvisende. Misvisningen ved Mandal er rundt 3° øst.

## Datakilder

- Sjøkart: © Kartverket (sjokartraster, CC BY 4.0)
- Vær, vind og bølger: © MET Norge (Locationforecast, Oceanforecast, MetAlerts)
- Farleder: © Kystverket
- Ruter og turmål: Båtplan Mandal

## Teknisk

Ren HTML/CSS/JavaScript med Leaflet 1.9.4. Ingen byggesteg.
`sw.js` lagrer app-filene og kartrutene for bruk uten nett. Øk `V` i `sw.js` når app-filene endres,
så henter iPad-en den nye versjonen neste gang appen åpnes med nett.

Demo uten GPS: start-skjermen → «Prøv demo», eller Meny → Innstillinger → Demo. Legg til `?x=10` i adressen for å kjøre demoen ti ganger fortere.
