# Cubicle Chaos

<img src="assets/logo.png" width="520" alt="Cubicle Chaos">

Ein physikbasiertes Slapstick-Multiplayer-Spiel in der Ich-Perspektive für das lokale Netzwerk.
Zwei bis zwölf Kolleginnen und Kollegen jagen sich durch ein Bürohochhaus, ein Schulhaus, eine
Raumstation und eine Baustelle: mit
Faustwerfer, Taser, Konfettikanone, Hühnerschleuder, Bananenschalen und allem, was nicht festgeschraubt ist.

Keine Konten, keine Cloud, keine Installation für Mitspielende: Eine Person startet den Server,
alle anderen öffnen eine Adresse im Browser.

## Schnellstart

Voraussetzung (nur auf dem Host-Rechner): [Node.js](https://nodejs.org) ab Version 20.

```bash
npm install      # einmalig, braucht Internet
npm start        # baut das Spiel, startet den Server und öffnet den Browser
```

Alternativ per Doppelklick: `start.cmd` (Windows) oder `./start.sh` (macOS/Linux).

Der Server zeigt zwei Adressen:

```
Du (Host):   http://localhost:3000
Freunde:     http://192.168.1.23:3000
```

1. Du öffnest die erste Adresse, gibst deinen Namen ein.
2. Alle anderen im selben LAN/WLAN öffnen die zweite.
3. In der Lobby wählt jede Person eine Figur und zwei Gadgets. Du lässt «Party» stehen und startest,
   oder stellst unter «Eigenes Match» alles selbst ein.

Nach `npm install` läuft alles ohne Internet.

### Optionen

| Aufruf | Wirkung |
| --- | --- |
| `npm run serve` | startet den bereits gebauten Server ohne neu zu bauen |
| `node dist/server.mjs --port 8080` | anderer Port (auch Umgebungsvariable `PORT`) |
| `node dist/server.mjs --no-open` | Browser nicht automatisch öffnen |
| `node dist/server.mjs --no-firewall` | unter Windows den Port nicht automatisch freigeben |
| `node dist/server.mjs --balance datei.json` | eigene Balance-Datei |
| `node dist/server.mjs --allow-duplicates` | mehrere Spieler pro Gerät (zum Ausprobieren) |

Ist der Port belegt, nimmt der Server den nächsten freien.

### Server-Protokoll

Im Terminal steht, wer wann kommt und geht: Seitenaufrufe, Beitritte (Name, IP-Adresse, Browser und
System, benutzte Server-Adresse mit Netzwerkkarte), Wiederverbindungen, Trennungen mit Grund und
Dauer, Abweisungen, Rauswürfe und Sperren, Host-Wechsel sowie Start und Ende von Matches.

```
  16:42:03    Seite aufgerufen   10.0.0.23 · Edge 142 auf Windows · über 10.0.0.5:3000 (WLAN)
  16:42:09  + Kaffee-Karin       beigetreten · 10.0.0.23 · Edge 142 auf Windows · über 10.0.0.5:3000 (WLAN) · 2/12 Spieler
  16:50:11  - Kaffee-Karin       getrennt: Seite geschlossen oder neu geladen · war 8 min verbunden
```

Erscheint bei jemandem, der nicht draufkommt, nicht einmal «Seite aufgerufen», liegt es am Netz
oder an der Firewall und nicht am Spiel. Gespeichert wird das Protokoll nirgends.

Der Ordner `dist/` ist nach `npm run build` eigenständig: Er lässt sich auf einen anderen Rechner
kopieren und dort mit `node server.mjs` starten, ohne `npm install`.

### Wenn die anderen nicht draufkommen

- **Windows:** Beim Start prüft der Server, ob sein Port schon freigegeben ist (auch durch eine
  von Hand angelegte Regel). Wenn ja, passiert nichts weiter. Wenn nicht, legt er **einmalig** die
  Regel «Cubicle Chaos (Port 3000)» an; dafür erscheint eine Adminabfrage. Wer sie ablehnt, kann
  trotzdem spielen, aber andere kommen meist nicht drauf. Die Regel erlaubt nur `node.exe`, nur
  diesen Port und nur das eigene Subnetz. Abschalten mit `--no-firewall`. An Schul- oder
  Firmennetzen vorher klären, ob das erlaubt ist.
- Die Freigabe **bleibt bestehen**, auch wenn der Server nicht läuft. Wer sie nicht mehr will,
  löscht sie von Hand: `wf.msc` → «Eingehende Regeln» → Einträge «Cubicle Chaos».
- Hat jemand eine frühere Firewall-Abfrage zu Node.js mit «Abbrechen» beantwortet, gibt es eine
  Sperrregel, die Vorrang hat. Sie muss in der Windows-Firewall von Hand gelöscht werden.
- Auf Firmenrechnern kann die Firewall eingehende Verbindungen zentral sperren. Dann braucht es
  eine Freigabe durch die IT oder einen anderen Host-Rechner.
- Gäste-WLANs trennen Geräte oft voneinander («Client Isolation»).
- Alle müssen im selben Netz sein. Zeigt der Server mehrere Adressen (z. B. VPN), die anderen
  ausprobieren.

Der Server ist für vertrauenswürdige lokale Netze gedacht: Wer die Adresse erreicht, kann
beitreten. Nicht ins Internet freigeben.

## Spielen

### Party oder eigenes Match

- **Party** (Voreinstellung): ein Klick, danach wechseln Modus und Karte von selbst. Nach jeder Runde
  stimmen alle aus drei Vorschlägen ab (Tasten `1`, `2`, `3`); bei Gleichstand oder Schweigen
  entscheidet das Los. Haben alle Menschen gewählt, geht es sofort weiter. Wer am Ende am meisten
  Runden gewonnen hat, ist Büro-Champion (bei Gleichstand zählen die Punkte). Einstellbar sind nur
  die Anzahl Runden (2 bis 12), Bots und Bot-Stärke; Rundenereignisse und Glückskisten sind an.
- **Eigenes Match:** Modus, Karte, Ereignisse, Kisten, Runden und Rundenzeit frei wählbar.

Vor jeder Runde erklärt eine kurze Karte in einem Satz, was zu tun ist.

### Steuerung

| Taste | Aktion |
| --- | --- |
| `W A S D` / Pfeiltasten | Laufen |
| `Shift` | Sprinten |
| `Leertaste` | Springen; als Ragdoll hämmern, um schneller aufzustehen |
| `C` / `Ctrl` | Ducken, aus dem Sprint heraus rutschen |
| Linke Maustaste | Gadget benutzen; Gegenstand in der Hand aufladen und werfen |
| Rechte Maustaste / `F` | Schubsen |
| `E` | Gegenstand greifen oder fallen lassen |
| `1`, `2`, `Q`, Mausrad | Gadget wechseln; während der Abstimmung wählen `1`–`3` |
| `3`, `4`, `5` | Emotes: Tanzen, Winken, Auslachen |
| `Tab` | Punktestand |
| `Enter` | Chat: Nachricht schreiben, senden |
| `Esc` | Menü; schliesst auch die Chatzeile |

`C` ist zum Ducken empfohlen: `Ctrl + W` schliesst in manchen Browsern den Tab.

### Figuren

Acht Typen stehen zur Wahl: Chefin, Abteilungsleiter, IT-Nerd, Praktikantin, Lehrerin, Hauswart,
Pausenaufsicht und Büroroboter. Sie unterscheiden sich nur im Aussehen. Das Oberteil trägt die
eigene Spielerfarbe. Wer eine Runde gewinnt, jubelt.

### Nerven statt Lebenspunkte

Treffer kosten Nerven. Je weniger du hast, desto weiter fliegst du. Wer keine Nerven mehr hat,
ist raus; wer aus dem Fenster, in den Liftschacht oder von der Dachterrasse fliegt, sofort.
Kaffeetassen geben Nerven zurück.

Auch wer sich an Orte ausserhalb der Arena mogelt (Dach, Aussensimse), ist raus: Es erscheint
«Zurück in die Arena!», nach 1,5 Sekunden ist Schluss.

Gegen Dauerbetäubung: Ragdolls sind zeitlich begrenzt, nach dem Aufstehen ist man kurz geschützt
(kein neues Ragdoll, weniger Rückstoss), und frisch am Platz ist man kurz unverwundbar, bis man
selbst angreift.

### Gadgets (zwei pro Person)

| Gadget | Kann | Gegenmittel / Nachteil |
| --- | --- | --- |
| Faustwerfer | schleudert Leute durch den Raum | sichtbares Projektil: ausweichen oder wegpusten |
| Taser | katapultiert an die Decke | kurze Reichweite, hörbares Aufladen, lange Abklingzeit |
| Laubbläser | pustet Leute, Möbel und Projektile weg, lässt dich kurz schweben | kein Schaden, überhitzt |
| Feuerlöscher | Stoss nach vorn, Rückstoss für Raketensprünge | drei Ladungen, kurze Reichweite |
| Bananenschale | lässt Rennende ausrutschen | drüberspringen oder geduckt schleichen |
| Sprungkissen | Abkürzung, Falle, Katapult | gut sichtbar, nur eines |
| Pümpel-Harpune | zieht dich an Wände oder andere zu dir | muss genau treffen |
| Gravi-Sauger | greift Möbel aus der Distanz und feuert sie ab | ohne Gegenstand wirkungslos |
| Versetzungsstempel | tauscht Platz und Schwung mit der getroffenen Person, auch im freien Fall | sichtbares Projektil, kein Schaden |
| Quietschhammer | wirft alles um, was nah davorsteht | nur Nahkampf, holt hörbar aus |
| Leimtube | klebrige Pfütze: kaum Tempo, kein Sprung | gut sichtbar, klebt alle fest, auch dich und dein Team |
| Konfettikanone | fegt alles davor weg, der Rückstoss taugt für Raketensprünge | nur aus der Nähe, lange Nachladezeit, wirft auch dich zurück |
| Tortenwerfer | Torte im Bogen: haut um und klatscht Sahne vor die Augen | ausweichen oder wegpusten |
| Hühnerschleuder | Gummihuhn, das von Wänden abprallt: auch um die Ecke | gut hör- und sichtbar, ausweichen oder wegpusten |

Dazu immer die Hände: greifen, werfen, schubsen. Gewicht und Tempo eines Gegenstands bestimmen die
Wirkung. Gasflaschen explodieren, der Wasserspender hinterlässt eine rutschige Pfütze, Glas bricht.

Beim Laufen haben die Schuhe Halt: Wer die Taste loslässt, steht fast sofort. Geschlittert wird nur
noch mit Absicht (Slide), nach einem Treffer oder auf gebohnertem Boden (`movement.grip` in
`config/balance.json`).

### Glückskisten

Die gelben Fragezeichen-Würfel sind ein Glücksspiel: Beim Aufsammeln rattert kurz eine Anzeige,
dann gilt für einige Sekunden ein zufälliger Effekt. Etwa zwei von drei Kisten sind gut.

| Gut | Wirkung | Fies | Wirkung |
| --- | --- | --- | --- |
| Standfest | wenig Rückstoss, kein Umfallen | Gummibeine | langsam |
| Schnellfeuer | Gadgets laden rasch, kein Überhitzen | Federleicht | Treffer schleudern weiter |
| Zielhilfe | Gadgets lenken leicht aufs Ziel | Ladehemmung | Gadgets laden zäh |
| Unantastbar (selten) | Treffer prallen ab, Abstürzen geht trotzdem | Verdreht | Lauftasten vertauscht |
| Turbo | schneller | | |
| Sprungfedern | höher springen | | |

Wer schon einen Effekt hat und eine neue Kiste nimmt, ersetzt ihn. Beim Ausscheiden verfällt er.
Andere erkennen Effekte am farbigen Ring und an der Raute über dem Kopf. In der Lobby lassen sich
die Kisten abschalten; Dauer, Stärke und Häufigkeit stehen unter `powerups` in
`config/balance.json` (`weight: 0` entfernt einen Effekt).

### Karten und Rundenereignisse

- **Etage 42:** Grossraumbüro mit Galerien, Liftschacht und Dachterrasse.
- **Schulhaus:** Turnhalle mit nie fertig gebautem Hallenbad und Trampolinen, Schulzimmer, Mensa,
  Pausenbalkon.
- **Raumstation:** Filiale im Orbit mit Reaktor, Laufsteg, vier Modulen und drei **Luftschleusen**.
  Alle paar Sekunden heult die Sirene, eine Schleuse geht auf und saugt Leute und Möbel ins All.
  Rettung: wegsprinten oder hinter eine Wand oder einen Pfeiler. Hineinschubsen zählt. Werte unter
  `airlock` in `config/balance.json`.
- **Baustelle:** offener Platz mit Baugrube, Containern und Gerüsten auf zwei Etagen. Ein **Kran**
  schwingt eine schwere Last quer über die Mitte und fegt weg, was im Weg steht. Man sieht sie
  kommen; wer jemanden hineinschubst, bekommt den Rauswurf gutgeschrieben. Werte unter `crane` in
  `config/balance.json`.

Voreinstellung ist «Wechsel» (jede Runde die nächste Karte); wählbar sind auch eine feste Karte oder
Zufall. Sind **Rundenereignisse** an (Voreinstellung), bringt jede Runde eines davon:
Mondschwerkraft, Bananenregen, frisch gebohnerten Boden, Espresso für alle (schneller),
Gummiball-Büro (Treffer schleudern weiter), dicke Köpfe (reine Optik) oder Stromausfall mit
Taschenlampen.

### Serien und Emotes

Wer als Erste oder Erster trifft, zweimal kurz hintereinander, drei- oder fünfmal in Folge, sich
rächt oder eine fremde Serie beendet, wird gross angesagt. Die **Ansagerstimme** nutzt nur
deutsche Stimmen, die auf dem Gerät selbst laufen (kein Name geht an einen Online-Dienst); gibt es
keine, bleibt es bei Schrift und Fanfare. Abschaltbar im Menü.

Emotes (`3`, `4`, `5`) zeigen die eigene Figur kurz von vorne. Laufen, Angreifen oder ein Treffer
brechen sie ab, man ist dabei also verwundbar.

### Modi

- **Free for All:** mehrere Runden auf Zeit. Rauswurf 1 Punkt, Ring-out 2, Eigentor −1.
- **Last Man Standing:** ein Leben pro Runde. Läuft die Zeit ab, ertönt der Feueralarm: Nerven
  sinken, Rückstoss steigt. Es gewinnt, wer zuerst die eingestellten Rundensiege hat
  (höchstens doppelt so viele Runden, danach zählen die Punkte).
- **Abteilungskampf:** Rot gegen Blau ohne Eigenbeschuss; Schüsse gehen durch Teammitglieder
  hindurch. Punkte wie im Free for All, aber pro Team gezählt. In der Lobby wählt jede Person ein
  Wunschteam oder «Egal»; das Oberteil zeigt die Teamfarbe.
- **Goldene Tasse:** Wer die goldene Tasse in der Kartenmitte aufhebt, bekommt pro Sekunde einen
  Punkt, ist aber etwas langsamer. Ein harter Treffer oder Umfallen schlägt sie weg. Liegt sie
  acht Sekunden herum oder fliegt aus dem Gebäude, steht sie wieder in der Mitte (Werte unter
  `mug` in `config/balance.json`).
- **Chefsessel:** Wer allein beim goldenen Sessel steht, sammelt laufend Punkte. Sind zwei oder
  mehr im Kreis, zählt nichts. Der Sessel zieht regelmässig um (`chair`).
- **Deadline:** Eine Person hat die tickende Deadline und ist etwas schneller. Berühren oder
  Treffen gibt sie weiter. Bei null scheidet aus, wer sie hat, alle anderen bekommen einen Punkt.
  Sich vorher rauswerfen zu lassen hilft nicht: Sie springt mit laufender Zeit weiter (`deadline`).
- **Büroball:** Rot gegen Blau, ein riesiger Ball, zwei Tore. Greifen kann man ihn nicht, aber alles,
  was drückt, bewegt ihn: Schubsen, Faustwerfer, Laubbläser, Hammer und mehr. Ein Tor zählt fürs
  Team; wer den Ball zuletzt fürs eigene Team berührt hat, bekommt 3 Punkte. Fliegt der Ball aus
  der Arena oder liegt er fest, kommt er zurück in die Mitte (`ball`).
- **Karriereleiter** (Gun Game): Alle starten mit demselben Werkzeug. Jedes K.O. befördert eine
  Stufe: Faustwerfer, Konfettikanone, Taser, Hühnerschleuder, Quietschhammer, Tortenwerfer,
  Pümpel-Harpune, Gravi-Sauger, Bananenschale. Wer die letzte Stufe schafft, gewinnt die Runde; nach Ablauf der Zeit zählt die
  höchste Stufe. Wer mit blossen Händen (Schubsen oder Grätsche) erledigt wird, rutscht eine
  Stufe zurück. Werkzeuge machen hier doppelten Schaden (`ladder`; die Reihenfolge steht als
  `LADDER` in `src/shared/content.ts`).
- **Werkzeugwechsel:** Free for All, aber alle haben dasselbe Werkzeug, und alle 20 Sekunden wird
  es für alle gleichzeitig getauscht (`shuffle`).

In diesen beiden Modi gibt der Modus das Werkzeug vor; die eigene Auswahl aus der Lobby gilt in
den anderen Modi weiter.

### Poltergeist

Wer in Last Man Standing oder Deadline ausgeschieden ist, schaut nicht nur zu: Mit der rechten
Maustaste (oder `F`) lässt sich alle paar Sekunden eine Banane über der beobachteten Person
abwerfen. Die linke Maustaste wechselt zur nächsten Person (Werte unter `haunt`).

Bots (drei Stärken) füllen leere Plätze oder dienen zum Üben allein.

### Chat

In der Lobby steht der Chat unter der Spielerliste, im Match öffnet `Enter` eine Zeile am linken
Rand (`Enter` sendet, `Esc` bricht ab). Wer später dazukommt, sieht die letzten 20 Nachrichten.
Höchstens 140 Zeichen und fünf Nachrichten in acht Sekunden. Nachrichten bleiben nur im Speicher
und erscheinen nicht im Server-Protokoll.

### Moderation durch den Host

Der Host hat in der Lobby und während des Matches im Menü (`Esc`) diese Knöpfe pro Person:

- **Killen** (nur im laufenden Match): schaltet die Person sofort aus. Niemand erhält oder verliert
  Punkte. Im Free for All steigt sie nach kurzer Zeit wieder ein, im Last Man Standing ist die Runde
  für sie vorbei.
- **Kicken:** entfernt die Person (auch Bots). Sie darf wieder beitreten.
- **Bannen:** sperrt ihr Gerät, bis der Server beendet wird. **Entsperren** hebt das auf.

Den Server-Rechner und das eigene Gerät kann man nicht bannen. Die Sperre hängt an der IP-Adresse;
wer eine neue bekommt (anderes WLAN, Hotspot), kommt wieder rein.

### Anti-Cheat

Der Server rechnet Bewegung, Treffer, Abklingzeiten und Tempo selbst. Ein veränderter Client kann
also nur bei dem lügen, was er schickt. Geprüft wird ausschliesslich, was das echte Spiel **nie**
tut; wie gut jemand zielt, wird nicht bewertet.

| Versuch | Folge |
|---|---|
| Unmögliche oder kaputte Daten, endloses Umschalten in der Lobby | wird verworfen, bei Häufung entfernt |
| Zu viele Eingaben (Speedhack) | bringt kein Tempo, nach rund 30 s entfernt |
| Nachrichtenflut | entfernt |
| Sprung-Makro zum schnelleren Aufstehen | zählt nicht schneller als ein flinker Daumen |
| Treffer weit in der Vergangenheit (Lag-Trick) | wird auf die übliche Verzögerung begrenzt |
| Seite neu laden, um dem K.O. zu entgehen | zählt trotzdem als K.O. |

Wer entfernt wird, steht im Terminal, und der Host sieht eine Zeile im Chat. Die Person darf wieder
beitreten; wer es übertreibt, den sperrt der Host mit **Bannen**. Wer am Server-Rechner spielt, wird
nur vermerkt.

**Nicht erkannt** werden Aimbots und Wallhacks.

### Lobby und Verbindung

Jedes Gerät kann nur **einmal** mitspielen, erkannt an seiner IP-Adresse. Ein zweiter Browser oder
ein privates Fenster wird abgewiesen; öffnet derselbe Browser das Spiel in einem neuen Tab, wandert
der Platz dorthin. Geräte, die sich eine Adresse teilen (etwa hinter einem eigenen Router), zählen
als eines. Zum Testen allein: `npm start -- --allow-duplicates`.

Host ist, wer auf dem Server-Rechner spielt (sonst die Person, die am längsten verbunden ist).
Wer die Seite neu lädt oder kurz die Verbindung verliert, bekommt innerhalb von 90 Sekunden
seinen Platz samt Punktestand zurück. Nachzügler steigen ins laufende Match ein.

## Balancing

Alle Werte (Bewegung, Kampf, Gadgets, Möbel, Rundenregeln) stehen in
[`config/balance.json`](config/balance.json). Ändern, Server neu starten, fertig. Unbekannte
Schlüssel oder falsche Typen werden beim Start gemeldet und ignoriert.

## Architektur

```
src/shared/    von Client und Server genutzt
  movement.ts    deterministische Spielerbewegung (Vorhersage = Serverrechnung)
  events.ts      Rundenereignisse
  powerups.ts    Effekte der Glückskisten
  world.ts       statische Kollision (Boxen, Glas) und Raycasts
  protocol.ts    alle Netzwerknachrichten
  content.ts     Namen, Farben und Kollisionsformen von Gadgets und Gegenständen
  maps/          Arenen als Daten
src/server/    autoritative Simulation
  server.ts      HTTP (statische Dateien) und WebSocket
  room.ts        Lobby, Host, Reconnect, Bots
  game/          Physik (Rapier), Kampf, Hände, Gegenstände, gadgets/, modes/, Bots
src/client/    Darstellung und Eingabe (Three.js)
  session.ts     Spielschleife, Vorhersage, Ereignisse
  replica.ts     Abgleich mit dem Server und Interpolation
  render/        Level, Schattierung, Oberflächen, Stadtbild, Figuren, Modelle, Effekte, Waffenansicht
config/        balance.json
assets/        Logo, Icons, Töne und models.bin (importierte Modelle)
tools/         Asset-Import
tests/         Simulation, Vorhersage, Netzwerk
```

**Netzwerk.** Der Server rechnet mit 60 Hz und sendet 30 Schnappschüsse pro Sekunde (JSON über
WebSocket; Gegenstände nur, wenn sie sich ändern). Der Client schickt ausschliesslich Eingaben.

- Die eigene Figur wird sofort lokal bewegt und mit dem Server abgeglichen.
- Andere Figuren und Gegenstände werden leicht verzögert (85 ms) interpoliert.
- Treffer werden mit der Welt geprüft, die der Schütze gesehen hat (Lag-Kompensation, max. 300 ms).

**Physik.** Möbel und Ragdoll-Körper simuliert nur der Server (Rapier). Die schlackernden Glieder
sind reine Darstellung im Browser und beeinflussen das Spiel nicht. Spielerbewegung ist ein eigener,
kleiner Controller in `shared/movement.ts`, damit Client und Server exakt gleich rechnen.

## Erweitern

**Neues Gadget**

1. ID, Name und Beschreibung in `src/shared/content.ts`.
2. Werte unter `gadgets` in `config/balance.json`.
3. Verhalten in `src/server/game/gadgets/<name>.ts` (Interface `GadgetBehaviour`) und in
   `gadgets/index.ts` registrieren.
4. Modell in `src/client/render/models.ts` (`gadgetModel`), bei Bedarf Effekt und Ton in
   `session.ts` und `audio.ts`.

**Neue Map:** Datei in `src/shared/maps/` mit dem `MapBuilder` anlegen (Boxen, Glas, Möbel, Spawns,
Sprungkissen, Kaffee, Glückskisten, Wegpunkte für Bots, erlaubte Zonen mit `m.zone(…)`) und in
`maps/index.ts` eintragen. `m.furniture(…)` setzt eine Kollisionsbox, die als Möbelmodell gezeichnet
wird, `m.model(…)` reine Deko, `m.window(…)` unzerbrechliche Scheiben und `m.airlock(…)` eine
Schleuse. Jede Karte braucht Spielfeld und Tore für Büroball (`m.ballField(…)`); `swing` hängt eine
Kranlast auf. Für die Lobby kommt ein Knopf in `index.html` dazu.
`tests/arena.test.ts` prüft jede Karte (Spawns frei, Wegpunkte erreichbar, Möbel stabil).

**Neuer Glückskisten-Effekt:** Eintrag in `src/shared/powerups.ts`, Werte unter `powerups.effects` in
`balance.json`; was nicht nur Tempo, Sprung, Rückstoss oder Abklingzeit ändert, braucht Logik in
`server/game/powerups.ts`.

**Logo:** `node tools/make-logo.mjs` zeichnet `assets/logo.svg`, `assets/logo-wide.svg` (Kopfzeile,
Menü, Siegerbildschirm) und `assets/icon.svg` (Browser-Tab). `assets/logo.png` (README),
`favicon.ico` und `apple-touch-icon.png` sind Abbilder davon und müssen bei Änderungen neu
erzeugt werden. In den Arenen hängt das Logo als Plakat (`m.logo(…)` in der Kartendatei).

**Neuer Modus:** `GameMode` in `src/server/game/modes/` implementieren, in `modes/index.ts`
registrieren, `MODE_IDS`, `MODE_NAMES` und `ROUND_TIME` in `protocol.ts` ergänzen und in der Lobby
sowie auf der Erklärkarte (`index.html`, `ui.ts`) anbieten. Die Party-Abstimmung nimmt ihn dann
von selbst auf.

**Neuer Gegenstand:** Typ und Kollisionsform in `content.ts`, Masse unter `props` in
`balance.json`, Modell in `models.ts`.

## Entwicklung

```bash
npm run dev         # baut bei Änderungen neu und startet den Server neu
npm run typecheck
npm test            # Gadgets, Umgebung, ganze Bot-Matches, Party, Vorhersage unter Latenz, Netzwerk
```

## Assets

Wer was gemacht hat, steht in [CREDITS.md](CREDITS.md); im Spiel führen die Links «Credits» auf der
Startseite und im Menü dorthin. **Namensnennung ist Pflicht:** Viele Büroartikel aus «The Office
Pack» (über [Poly Pizza](https://poly.pizza)) stehen unter CC BY 3.0. Wird ein Modell ergänzt, gehört
es in diese Datei. Alles andere ist CC0.

Die Körper der Gadgets stammen aus Kenneys [Blaster Kit](https://kenney.nl/assets/blaster-kit), die
Teile der Baustelle aus dem
[Low Poly Construction Pack](https://ankersassets.itch.io/low-poly-construction-pack) von Anker’s
Assets, die Konsolen der Raumstation aus Kenneys
[Space Station Kit](https://kenney.nl/assets/space-station-kit) und die Schulmöbel aus dem
[Furniture Kit von Kenney](https://kenney.nl/assets/furniture-kit) (CC0, bezogen über OpenGameArt).
Die Figuren sind
[Mini Characters von Kenney](https://kenney.nl/assets/mini-characters) (CC0, bezogen über
OpenGameArt). Die Stadt vor den Fenstern stammt aus Kenneys
[City Kit Commercial](https://kenney.nl/assets/city-kit-commercial) und
[City Kit Suburban](https://kenney.nl/assets/city-kit-suburban) (CC0, bezogen über OpenGameArt).
Arenen, übrige Modelle, Oberflächen, Plakate und Effekte entstehen im Code. Die Blaster dienen nur
als Spielzeugkörper mit eigenen Aufsätzen; es gibt weder Patronen noch Gewalt.

### Ton und Musik

Boings, Zaps und Quietscher entstehen im Code. Aufpralle, Schritte, Klicks und Fanfaren sind
Aufnahmen von Kenney, die Musik stammt aus dem
[Music Loop Bundle](https://tallbeard.itch.io/music-loop-bundle) von Abstraction (alles CC0, in
`assets/audio/`). Lässt sich eine Datei nicht laden, bleibt es beim erzeugten Ton. Die Musik hat im
Menü einen eigenen Regler; in der Lobby schaltet der Knopf 🎵 sie aus. Welche Töne wann laufen, steht
in `src/client/sounds.ts`.

`tools/import-assets.mjs` wandelt die ausgewählten Modelle in `assets/models.bin` um (Dreiecke mit
Vertexfarben, passend skaliert). Das Spiel braucht nur diese Datei. Neu erzeugen, nachdem die
Auswahl im Skript geändert wurde:

```bash
# entpackte Ordner; bei den Mini Characters der Unterordner "Models/GLB format"
node tools/import-assets.mjs <Office Pack> <Blaster Kit> <Furniture Kit> <Mini Characters> <City Kit Commercial> <City Kit Suburban> <Construction Pack> <Space Station Kit>
node tools/import-audio.mjs <Impact Sounds> <Interface Sounds> <Music Jingles> <Digital Audio> <Chiptune-Loops>
```

Schriften: [Lilita One](https://fonts.google.com/specimen/Lilita+One) und [Nunito](https://fonts.google.com/specimen/Nunito) (beide SIL Open Font License), lokal mitgeliefert.
