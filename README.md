# Dschungel Run 3D

Ein 3D-Endlosläufer für iPhone, iPad und Desktop im Browser – im Stil von Temple Run und Subway Surfers: Du rennst automatisch durch den Dschungel, wechselst die Spur, springst über Baumstämme und Krokodile, rutschst unter Toren, Flugzeugen und Adlern durch und weichst Totems und Nashörnern aus. Im Menü wählst du den Modus *Normal* (ohne Blut) oder *Brutal* (die Tiere fressen dich). Es braucht keine externen Dienste (keine CDNs, Schriften oder Tracking), alle Texte sind auf Deutsch.

## Online spielen

<https://maximislamov.github.io/dschungel-run-3d/>

Auf dem iPhone/iPad in Safari öffnen und über *Teilen* → **„Zum Home-Bildschirm“** hinzufügen – dann startet das Spiel wie eine App im Vollbild (mehr unter „Auf iPhone/iPad“). Zum Laden braucht es Internet, danach läuft das Spiel ohne weitere Verbindung.

## Lokal starten

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1            # Port 8140
powershell -ExecutionPolicy Bypass -File serve.ps1 -Port 8141 # anderer Port
```

Dann im Browser öffnen: <http://localhost:8140/>

Der Server liefert nur die Spieldateien aus (feste Liste, nur GET/HEAD). Es ist keine Installation nötig – eine einzige HTML-Datei mit ES-Modulen.

## Bedienung

- **Wischen** (Touch oder Maus): Die Aktion löst schon während der Bewegung aus – den Finger musst du nicht abheben. Links/rechts = Spur wechseln, hoch = springen, runter = rutschen. Runterwischen in der Luft = schneller Sturz (landet im Rutschen), hochwischen beim Rutschen = Absprung.
  - Jede Berührung löst **genau eine** Aktion aus – auch wenn der Finger beim Wischen seitlich abdriftet, zählt nur die erste Auslösung (Hochwischen = nur Sprung). Aktionen kombinieren – z. B. springen und dann in der Luft die Spur wechseln – geht mit zwei getrennten Wischen: Finger abheben und neu wischen. Ein Spurwechsel mitten im Spurwechsel funktioniert ebenfalls, aber nur als neuer Wisch.
  - Die Wisch-Schwelle passt sich der Displaygröße an (~22 px auf dem iPhone, ~30 px auf dem iPad); kurze, schnelle Flicks zählen ebenso. Ein Tippen ohne Wischbewegung löst im Lauf nichts aus, und mehrere Finger gleichzeitig sind kein Problem.
  - Ein Sprung, der kurz vor der Landung kommt, wird vorgemerkt (~0,16 s Puffer) und springt direkt nach dem Aufsetzen.
- **Tastatur** (Desktop): Pfeiltasten oder WASD (runter = rutschen), `Leertaste` = springen, `Esc`/`P` = Pause.
- **Pause-Knopf** oben rechts: Weiter (mit 3-2-1-Countdown), Ton an/aus, Menü. Das Spiel pausiert sich von selbst, wenn die App in den Hintergrund geht, der Tab den Fokus verliert oder das Gerät gedreht wird. Während der Absturz-Szene gibt es keine Pause; geht die App dann in den Hintergrund, endet die Szene sofort im Game Over (Münzen und Highscore sind gebucht).
- Beim ersten Start erscheint eine kurze Wisch-Anleitung; im ersten Lauf zeigen Hinweise die nächsten Hindernisse an (bis ~450 m oder 8 Hinweise).

## Spielprinzip

- **Drei Spuren**, Starttempo ~10 m/s. Das Tempo steigt bis ~2.560 m linear auf 26 m/s und wächst danach immer langsamer weiter – einer weichen Kurve folgend, die sich 42 m/s annähert, aber nie ganz erreicht (kein harter Stopp).
- **Hindernisse**: drei Arten mit je eigener Regel – die Tiere sind Varianten davon (gleiche Regel, gleiche Hitbox):
  - **LOW** – springen: *Baumstamm* oder *Krokodil*
  - **HIGH** – rutschen (Springen trifft): *Tor*, *Flugzeug* oder *Adler*
  - **BLOCK** – Spur wechseln: *Totem* oder *Nashorn*. Wer zu spät hineinwechselt, prallt kurz zurück (kein Absturz).
  - Die Tiere kommen ab 60 m dazu (davor nur Baumstamm, Tor und Totem) – in beiden Modi. Ungefähre Anteile: Krokodil 40 % der LOW, Flugzeug und Adler je 25 % der HIGH, Nashorn 40 % der BLOCK; welches Hindernis ein Tier wird, legt der Seed fest. Flugzeuge und Adler kündigen sich ~25 m vorher an (Motorbrummen bzw. Schrei).
- **Strecke**: Der Generator baut musterbasierte Reihen, die mit der Distanz immer kniffliger werden – neue Muster schalten sich nacheinander frei. Ab 2.000 m werden Slalom und kombinierte Hindernisse immer häufiger, die Pausen kürzer. Für einen erzwungenen Wechsel über zwei Spuren bleiben mindestens 1,1 Sekunden. Regelmäßige ruhige Strecken mit extra Münzen inklusive. Der Kurs bleibt immer passierbar; Bot-Tests prüfen die Strecke auf verschiedenen Routen bis 25 km.
- **Münzen** liegen auf Linien, Zickzack-Pfaden, Bögen über Baumstämmen und unter Toren – nie in einem Hindernis. Score = Distanz in Metern + Münzen.
- **Power-ups** (selten: das erste nach ~170–260 m, danach etwa alle 480–780 m): *Magnet* (sammelt alle Münzen), *Schild* (zerschmettert das Hindernis mit Trümmern und gibt ~1,2 s Unverwundbarkeit), *Doppelte Münzen* (2×). Basis 8 s, +3 s je Upgrade-Stufe (max. 5).
- **Absturz**: „Autsch!“ (im Modus Brutal je nach Tier „Gefressen!“, „Erwischt!“, „Weggeschleppt!“, „Aufgespießt!“ oder „Verschlungen!“) mit einem Tipp zum Hindernis, das den Lauf beendet hat (z. B. „Über Krokodile springst du – nach oben wischen.“), dazu Distanz, Münzen, Punkte und Highscore („Neuer Rekord!“). **Weiterlaufen** kostet 300 Münzen (verdoppelt sich je Nutzung: 300, dann 600 – max. 2×) und räumt die Strecke vor dir für die ganze Unverwundbarkeits-Distanz frei; Power-ups dort bleiben liegen.
- **Zwischenspeichern**: Die Münzen des laufenden Laufs werden sofort ins Guthaben gebucht, wenn die App in den Hintergrund geht (iOS beendet Hintergrund-Tabs dann oft und der Ertrag ginge verloren). Der Highscore zählt weiterhin die ganze Runde.
- **Shop**: Skins (Entdecker gratis; Äffchen 1.000, Frosch 2.000, Tigerkind 4.000, Pirat 7.000, Ninja 10.000, Roboter 16.000, Goldener Entdecker 30.000), Upgrades für die drei Power-ups (je Stufe 600 / 1.400 / 3.000 / 6.000 / 12.000) und zwei kaufbare Welten (*Abenddämmerung* 6.000, *Tempelruinen* 15.000) mit eigenem Himmel, Licht und Dekoration. Alles zusammen ~160.000 Münzen.

Der Spielstand speichert sich automatisch unter `localStorage` (`jungleRun3d.v1`): Münzen, Highscore, gekaufte/angelegte Skins, Upgrade-Stufen, Welten, Ton, Modus (Normal/Brutal) und Tutorial-Status. Ein beschädigter Stand wird unter `jungleRun3d.v1_backup` gesichert und es wird frisch begonnen.

## Modus: Normal oder Brutal

Im Startmenü sitzt unter Highscore und Münzen der Schalter **Modus: Normal | Brutal**. Standard ist *Normal*, die Wahl wird gespeichert. Die Tiere erscheinen in beiden Modi mit denselben Regeln – es ändert sich nur, was beim Absturz passiert:

- **Normal** (ohne Blut): Ein Treffer wirft dich nur um, wie bisher – kein Blut, niemand wird gefressen. Das Tier reagiert kurz: Das Krokodil schnappt zu, das Nashorn wirft den Kopf hoch und schnaubt, der Adler rammt dich und fliegt über dich hinweg, das Flugzeug zieht hoch und kurvt davon, beim Totem blitzen die Augen und es bebt. Nach ~0,85 s kommt der Game-Over-Screen.
- **Brutal** (mit Blut): Jeder Treffer wird zum Angriff, die Szene dauert ~1,9 s:
  - *Krokodil*: Die Kiefer schnappen zu, es zerrt dich ins Maul – Todesrolle, letzter Happen, Blutlache.
  - *Adler*: packt dich mit den Krallen und trägt dich in den Himmel davon, Blut tropft.
  - *Flugzeug*: Der Propeller erwischt dich, Blut spritzt, du wirst im Salto weggeschleudert; das Flugzeug wackelt und raucht.
  - *Nashorn*: rammt dich, spießt dich mit dem Horn auf und schleudert dich hoch – danach schnaubt und stampft es.
  - *Totem*: Das Maul öffnet sich weit, du fliegst hinein, es schlägt zu und Blut spritzt heraus.
  - *Baumstamm* und *Tor*: Blutspritzer beim Aufprall.
  - Dazu rote Blutspritzer über dem Bildschirm und ein eigener Game-Over-Titel je Tier. Alles im stilisierten Low-Poly-Look, ohne Zerstückelung.

## Auf iPhone/iPad

- Die Anzeige füllt den ganzen Bildschirm (`viewport-fit=cover`); Menüs und HUD liegen in den **Safe Areas** (Notch/Dynamic Island, Home-Indikator).
- **Hoch- und Querformat** werden unterstützt; nach dem Drehen pausiert das Spiel, bis du per „Weiter“ fortmachst.
- Alle Knöpfe sind mindestens ~44 px groß; Zoomen, Scrollen und Textmarkieren sind im Spiel deaktiviert.
- **„Zum Home-Bildschirm“** öffnet das Spiel als eigenständige Web-App im Vollbildmodus.
- Der Spielstand liegt nur auf dem jeweiligen Gerät (iPhone und iPad zählen getrennt). Auch Safari und das Home-Bildschirm-Symbol haben getrennte Spielstände – am besten immer übers Symbol starten: Dort bleibt der Spielstand erhalten, während Safari die Daten einer Website löschen kann, die rund eine Woche (7 Tage Safari-Nutzung) nicht geöffnet wurde.

## Audio

Alle Klänge und die Dschungel-Atmosphäre (Wind, Insekten, Vögel – je nach Welt anders) werden in Echtzeit synthetisiert, es gibt keine Audiodateien. Der Audio-Context wird erst nach der ersten Berührung erstellt (iOS-Anforderung) und nutzt wo möglich die „ambient“-Audio-Session, damit deine Musik weiterläuft. Der Stummschalter sitzt im Menü und im Pause-Menü und wird gespeichert. Hinweis: Ein iPhone im Stummmodus (Seitenmute) spielt auch das Spiel stumm.

Die Tiere haben eigene Klänge:

- **Absturz im Modus Normal**: der gewohnte Aufprall plus ein kurzer Tier-Ruf – das Krokodil faucht und schnappt zu, das Nashorn schnaubt und stampft, der Adler schreit, der Flugzeugmotor rauscht vorbei, das Totem mahlt wie Stein. Baumstamm und Tor klingen wie bisher.
- **Absturz im Modus Brutal**: dazu ein knackiger Biss und ein nasses Klatschen, grob im Takt der Angriffs-Szene (z. B. beim Totem erst das Mahlen, dann das Zuschnappen).
- **Anflug-Warnung**: Kommt ein Flugzeug oder Adler in ~25 m Entfernung (egal auf welcher Spur), brummt kurz ein Motor bzw. ertönt ein Schrei – je Hindernis einmal, leise und von links/rechts je nach Spur.

## Tests

- <http://localhost:8140/tests.html> – Logik-Tests (`logic.js`): Spurwechsel, Sprung-/Rutsch-Zeiten und Hitboxen, alle Kollisionsregeln, Schild, Power-up-Dauern, Tempo, Generator (nie 3 BLOCKs, immer passierbar – per Bot-Simulation über viele Seeds und Routen bis 25 km bei bis zu 42 m/s), Münzen ohne Hindernis-Überlappung, Shop-Käufe, Revive samt Bank-Buchungen, Speichern/Laden und defekte Stände, Tier-Varianten (deterministisch je Seed, erst ab 60 m, Anteile, Vorgabe über `o.variant`, Absturz-/Schild-Ereignisse mit Variante) und der Modus Normal/Brutal im Spielstand. Letzter Stand: **400 bestanden, 0 fehlgeschlagen**.
- <http://localhost:8140/uitest.html> – UI-Tests in iframes: Start ohne Fehler, Menü-Elemente im Viewport, Lauf per simulierter Wisch-Gesten, Pause/Countdown, Absturz → Game Over → Revive/Nochmal, Shop (Skin kaufen/anlegen, Upgrade, Welt freischalten), Speichern/Laden, defekter Stand, Layouts auf 390×844, 844×390, 375×667, 667×375, 820×1180 und 1180×820, beide Welten im Gameplay, Münzen-Banking im Hintergrund, keine externen Requests. Dazu Tiere und Modus: Menü-Schalter Normal/Brutal (gespeichert, `?brutal=`), Absturz an jedem Tier in beiden Modi (Titel, Tipp, Blut-Overlay nur in Brutal, Absturz-Szene ~0,85 s bzw. ~1,9 s), Pause/Hintergrund während der Absturz-Szene, Anflug-Klänge, Schild-Bruch am Tier, Tier-Hinweise im ersten Lauf und das Brutal-Game-Over in allen Layouts. Sie nutzen eigene Test-Speicherschlüssel, löschen diese am Ende und lassen den echten Spielstand unverändert. Letzter Stand: **464 bestanden, 0 fehlgeschlagen**.

Beide Seiten zeigen am Ende `RESULT: X passed, Y failed` (auch im Fenstertitel).

### Testhilfen (URL-Parameter)

Spiel (`index.html`):

- `?nosave=1` – nicht speichern
- `?key=<name>` – eigener Test-Spielstand
- `?seed=<n>` – determinierter Kurs
- `?coins=<n>` – Startguthaben
- `?brutal=1` / `?brutal=0` – Modus Brutal bzw. Normal erzwingen (ohne Parameter gilt die gespeicherte Wahl)
- `?autostart=1` – direkt in den Lauf
- `?world=<id>` – Welt wählen/freischalten (`dschungel`, `abend`, `tempel`)
- `?shop=1` – Shop öffnen, `?over=1` – Game-Over-Zustand
- `?lq=1` – reduzierte Darstellungsqualität (schnellere Tests)
- `?norender=1` – Welt-Rendering aus (nur Logik)

3D-Welt (`world.js`, in der Spiel-URL):

- `?wdemo=1` – alle Hindernisarten und Power-ups direkt voraus; `?wzoo=1` – alle 7 Varianten (Baumstamm, Krokodil, Tor, Flugzeug, Adler, Totem, Nashorn) voraus, unverwundbar
- `?wattack=<log|croc|gate|plane|eagle|totem|rhino>` – Absturz in diese Variante erzwingen (mit `shot.html` `do=run&adv=<s>`: Absturz ~0,23 s nach Beginn des Vorspulens, also `adv` = 0,23 + gewünschte Ablaufzeit)
- `?wpose=jump|slide|dead` – Pose erzwingen
- `?wskin=<id>` – Skin erzwingen, `?wlineup=1` – alle Skins nebeneinander
- `?wstats=1` – Render-Statistik im Fenstertitel
- `?wscene=high|pass|shield` – feste Testszene (Lauf eingefroren); `?wcam=side` – Seitenansicht, `?wt=<s>` – Effekt-Alter beim Einfrieren (Standard 0,24 s), `?wkind=low|high|block` oder `croc|eagle|plane|rhino` – Hindernis für `wscene=shield`

Screenshot-Helfer `shot.html` (zeigt das Spiel in einem iframe mit exakter Größe):
`shot.html?w=390&h=844&notch=1&src=<url-kodierte Spiel-URL>&do=<Aktion>&adv=<s>&delay=<ms>&kind=<low|high|block>&variant=<Variante>&brutal=<0|1>`

- `w`, `h` – Viewport in CSS-Pixeln; `notch=1` simuliert die iPhone-Safe-Areas (oder `sat`, `sar`, `sab`, `sal` in px)
- `do` – Aktion nach dem Laden: `pause`, `count`, `tut`, `power`, `upgrades`, `worlds`, `buy`, `toast`, `over`, `run`, `hint`, `blood` (Blut-Overlay stehend über dem Bild), `crash` (echter Absturz in die Variante aus `variant`, Standard `croc`; Bild nach `dt` Sekunden Absturz-Szene eingefroren, in Brutal mit stehendem Blut-Overlay)
- `adv` – Sekunden Spielzeit unverwundbar vorspulen; `delay` – ms bis zur Aktion
- `kind` – nur bei `do=over`: Absturzart für den Tipp im Game-Over-Screen
- `variant` – bei `do=over`/`do=crash`/`do=hint`: `croc`, `plane`, `eagle`, `rhino`, `totem`, `log`, `gate` (bei `over` geht es vor `kind`: Titel/Tipp je Tier; bei `hint` steht das Hindernis 9 m voraus und der Hinweis nennt das Tier)
- `brutal=1|0` – Modus vorgeben (hängt `brutal=` an die Spiel-URL, s. o.)
- `dt` – nur bei `do=crash`: Sekunden seit dem Absturz beim Einfrieren (Standard 0,5); `bt` – ms Animationszeit des Blut-Overlays beim Einfrieren (Standard 300); `freeze=1` – Spiel-Loop nach der Aktion anhalten
- `m=1` – Layout-Maße als `pre#measure` ablegen (für `--dump-dom`)

## Datenschutz

Das Spiel sendet keine Daten. Der Spielstand liegt nur im `localStorage` dieses Browsers, und es werden keine externen Ressourcen (Schriften, CDNs, Tracking) geladen. Beim Online-Spielen lädt der Browser nur die Spieldateien von GitHub Pages. Der Sound wird synthetisiert (WebAudio), es gibt keine Audiodateien.

## Lizenz-Hinweis

Die 3D-Darstellung nutzt [three.js](https://threejs.org/) (r160, MIT-Lizenz), lokal in `vendor/`. Der Lizenztext liegt in `vendor/THREE-LICENSE.txt`.
