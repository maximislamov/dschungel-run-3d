# Dschungel Run 3D

Ein 3D-Endlosläufer für iPhone, iPad und Desktop im Browser – im Stil von Temple Run und Subway Surfers: Du rennst automatisch durch den Dschungel, wechselst die Spur, springst über Baumstämme und rutschst unter Tore. Es braucht keine externen Dienste (keine CDNs, Schriften oder Tracking), alle Texte sind auf Deutsch.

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
  - Die Wisch-Schwelle passt sich der Displaygröße an (~22 px auf dem iPhone, ~30 px auf dem iPad); kurze, schnelle Flicks zählen ebenso. Ein Tippen ohne Wischbewegung löst im Lauf nichts aus, und mehrere Finger gleichzeitig sind kein Problem.
  - Ein Sprung, der kurz vor der Landung kommt, wird vorgemerkt (~0,16 s Puffer) und springt direkt nach dem Aufsetzen. Spurwechsel sind tolerant: ein Wechsel mitten im Wechsel wird direkt auf die nächste Spur angenommen.
- **Tastatur** (Desktop): Pfeiltasten oder WASD (runter = rutschen), `Leertaste` = springen, `Esc`/`P` = Pause.
- **Pause-Knopf** oben rechts: Weiter (mit 3-2-1-Countdown), Ton an/aus, Menü. Das Spiel pausiert sich von selbst, wenn die App in den Hintergrund geht, der Tab den Fokus verliert oder das Gerät gedreht wird.
- Beim ersten Start erscheint eine kurze Wisch-Anleitung; im ersten Lauf zeigen Hinweise die nächsten Hindernisse an (bis ~450 m oder 8 Hinweise).

## Spielprinzip

- **Drei Spuren**, Starttempo ~10 m/s, das Tempo steigt bis ~26 m/s.
- **Hindernisse**: *Baumstamm* (LOW) – springen; *Tor* (HIGH) – rutschen, Springen trifft; *Totem* (BLOCK) – Spur wechseln. Wer zu spät in ein Totem wechselt, prallt kurz zurück (kein Absturz).
- **Strecke**: Der Generator baut musterbasierte Reihen, die mit der Distanz immer kniffliger werden – neue Muster schalten sich nacheinander frei. Regelmäßige ruhige Strecken mit extra Münzen inklusive. Der Kurs bleibt immer passierbar; das beweist eine Bot-Simulation über viele Seeds und Zehntausende Meter in den Tests.
- **Münzen** liegen auf Linien, Zickzack-Pfaden, Bögen über Baumstämmen und unter Toren – nie in einem Hindernis. Score = Distanz in Metern + Münzen.
- **Power-ups** (selten: das erste nach ~170–260 m, danach etwa alle 480–780 m): *Magnet* (sammelt alle Münzen), *Schild* (zerschmettert das Hindernis mit Trümmern und gibt ~1,2 s Unverwundbarkeit), *Doppelte Münzen* (2×). Basis 8 s, +3 s je Upgrade-Stufe (max. 5).
- **Absturz**: „Autsch!“ mit einem Tipp zum Hindernis, das den Lauf beendet hat, dazu Distanz, Münzen, Punkte und Highscore („Neuer Rekord!“). **Weiterlaufen** kostet 200 Münzen (verdoppelt sich je Nutzung: 200, dann 400 – max. 2×) und räumt die Strecke vor dir für die ganze Unverwundbarkeits-Distanz frei; Power-ups dort bleiben liegen.
- **Zwischenspeichern**: Die Münzen des laufenden Laufs werden sofort ins Guthaben gebucht, wenn die App in den Hintergrund geht (iOS beendet Hintergrund-Tabs dann oft und der Ertrag ginge verloren). Der Highscore zählt weiterhin die ganze Runde.
- **Shop**: Skins (Entdecker gratis; Äffchen 500, Frosch 1.000, Tigerkind 2.000, Pirat 3.500, Ninja 5.000, Roboter 8.000, Goldener Entdecker 15.000), Upgrades für die drei Power-ups (je Stufe 300 / 700 / 1.500 / 3.000 / 6.000) und zwei kaufbare Welten (*Abenddämmerung* 3.000, *Tempelruinen* 7.500) mit eigenem Himmel, Licht und Dekoration. Alles zusammen ~80.000 Münzen.

Der Spielstand speichert sich automatisch unter `localStorage` (`jungleRun3d.v1`): Münzen, Highscore, gekaufte/angelegte Skins, Upgrade-Stufen, Welten, Ton und Tutorial-Status. Ein beschädigter Stand wird unter `jungleRun3d.v1_backup` gesichert und es wird frisch begonnen.

## Auf iPhone/iPad

- Die Anzeige füllt den ganzen Bildschirm (`viewport-fit=cover`); Menüs und HUD liegen in den **Safe Areas** (Notch/Dynamic Island, Home-Indikator).
- **Hoch- und Querformat** werden unterstützt; nach dem Drehen pausiert das Spiel, bis du per „Weiter“ fortmachst.
- Alle Knöpfe sind mindestens ~44 px groß; Zoomen, Scrollen und Textmarkieren sind im Spiel deaktiviert.
- **„Zum Home-Bildschirm“** öffnet das Spiel als eigenständige Web-App im Vollbildmodus.
- Der Spielstand liegt nur auf dem jeweiligen Gerät (iPhone und iPad zählen getrennt). Auch Safari und das Home-Bildschirm-Symbol haben getrennte Spielstände – am besten immer übers Symbol starten: Dort bleibt der Spielstand erhalten, während Safari die Daten einer Website löschen kann, die rund eine Woche (7 Tage Safari-Nutzung) nicht geöffnet wurde.

## Audio

Alle Klänge und die Dschungel-Atmosphäre (Wind, Insekten, Vögel – je nach Welt anders) werden in Echtzeit synthetisiert, es gibt keine Audiodateien. Der Audio-Context wird erst nach der ersten Berührung erstellt (iOS-Anforderung) und nutzt wo möglich die „ambient“-Audio-Session, damit deine Musik weiterläuft. Der Stummschalter sitzt im Menü und im Pause-Menü und wird gespeichert. Hinweis: Ein iPhone im Stummmodus (Seitenmute) spielt auch das Spiel stumm.

## Tests

- <http://localhost:8140/tests.html> – Logik-Tests (`logic.js`): Spurwechsel, Sprung-/Rutsch-Zeiten und Hitboxen, alle Kollisionsregeln, Schild, Power-up-Dauern, Tempo, Generator (nie 3 BLOCKs, immer passierbar – per Bot-Simulation über viele Seeds und ~200.000 m), Münzen ohne Hindernis-Überlappung, Shop-Käufe, Revive samt Bank-Buchungen, Speichern/Laden und defekte Stände. Letzter Stand: **347 bestanden, 0 fehlgeschlagen**.
- <http://localhost:8140/uitest.html> – UI-Tests in iframes: Start ohne Fehler, Menü-Elemente im Viewport, Lauf per simulierter Wisch-Gesten, Pause/Countdown, Absturz → Game Over → Revive/Nochmal, Shop (Skin kaufen/anlegen, Upgrade, Welt freischalten), Speichern/Laden, defekter Stand, Layouts auf 390×844, 844×390, 375×667, 667×375, 820×1180 und 1180×820, beide Welten im Gameplay, Münzen-Banking im Hintergrund, keine externen Requests. Sie nutzen eigene Test-Speicherschlüssel, löschen diese am Ende und lassen den echten Spielstand unverändert. Letzter Stand: **318 bestanden, 0 fehlgeschlagen**.

Beide Seiten zeigen am Ende `RESULT: X passed, Y failed` (auch im Fenstertitel).

### Testhilfen (URL-Parameter)

Spiel (`index.html`):

- `?nosave=1` – nicht speichern
- `?key=<name>` – eigener Test-Spielstand
- `?seed=<n>` – determinierter Kurs
- `?coins=<n>` – Startguthaben
- `?autostart=1` – direkt in den Lauf
- `?world=<id>` – Welt wählen/freischalten (`dschungel`, `abend`, `tempel`)
- `?shop=1` – Shop öffnen, `?over=1` – Game-Over-Zustand
- `?lq=1` – reduzierte Darstellungsqualität (schnellere Tests)
- `?norender=1` – Welt-Rendering aus (nur Logik)

3D-Welt (`world.js`, in der Spiel-URL):

- `?wdemo=1` – alle Hindernisarten und Power-ups direkt voraus
- `?wpose=jump|slide|dead` – Pose erzwingen
- `?wskin=<id>` – Skin erzwingen, `?wlineup=1` – alle Skins nebeneinander
- `?wstats=1` – Render-Statistik im Fenstertitel
- `?wscene=high|pass|shield` – feste Testszene (Lauf eingefroren); `?wcam=side` – Seitenansicht, `?wt=<s>` – Effekt-Alter beim Einfrieren (Standard 0,24 s), `?wkind=low|high|block` – Hindernisart für `wscene=shield`

Screenshot-Helfer `shot.html` (zeigt das Spiel in einem iframe mit exakter Größe):
`shot.html?w=390&h=844&notch=1&src=<url-kodierte Spiel-URL>&do=<Aktion>&adv=<s>&delay=<ms>&kind=<low|high|block>`

- `w`, `h` – Viewport in CSS-Pixeln; `notch=1` simuliert die iPhone-Safe-Areas (oder `sat`, `sar`, `sab`, `sal` in px)
- `do` – Aktion nach dem Laden: `pause`, `count`, `tut`, `power`, `upgrades`, `worlds`, `buy`, `toast`, `over`, `run`, `hint`
- `adv` – Sekunden Spielzeit unverwundbar vorspulen; `delay` – ms bis zur Aktion
- `kind` – nur bei `do=over`: Absturzart für den Tipp im Game-Over-Screen
- `m=1` – Layout-Maße als `pre#measure` ablegen (für `--dump-dom`)

## Datenschutz

Das Spiel sendet keine Daten. Der Spielstand liegt nur im `localStorage` dieses Browsers, und es werden keine externen Ressourcen (Schriften, CDNs, Tracking) geladen. Beim Online-Spielen lädt der Browser nur die Spieldateien von GitHub Pages. Der Sound wird synthetisiert (WebAudio), es gibt keine Audiodateien.

## Lizenz-Hinweis

Die 3D-Darstellung nutzt [three.js](https://threejs.org/) (r160, MIT-Lizenz), lokal in `vendor/`. Der Lizenztext liegt in `vendor/THREE-LICENSE.txt`.
