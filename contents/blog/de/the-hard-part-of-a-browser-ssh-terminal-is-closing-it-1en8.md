---
title: "Das Schwierige an einem Browser-SSH-Terminal ist das Schließen"
description: "Ein Browser-Terminal wirkt wie ein unkompliziertes UI-Feature: xterm.js im Browser ..."
publishedAt: "2026-11-22"
author: "nitrobase"
category: "engineering"
tags:
  - "security"
  - "selfhosted"
  - "devops"
  - "websockets"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fuwh7459lzeigmq8cv3jc.png"
featured: false
draft: false
---

Ein Browser-Terminal wirkt wie ein unkompliziertes UI-Feature:

```text
xterm.js in browser  <──WebSocket──>  SSH PTY on VPS
```

Die meisten Tutorials setzen es in fünfzig Zeilen um: WebSocket-Upgrade durchführen, SSH-Client verbinden, stdin in eine Richtung leiten, stdout in die andere.

Das Schwierige ist nicht das Öffnen der Shell.

Das Schwierige ist alles, was passiert, während dieser WebSocket geöffnet bleibt:

- Was passiert, wenn ein anderer Browser-Tab einen WebSocket mit dem Cookie des Benutzers öffnet?
- Was passiert, wenn ein Administrator diesen Benutzer aus dem Team entfernt, während seine bash-Session noch offen ist?
- Was passiert, wenn der Benutzer den Tab schließt, *während* der SSH-Handshake noch läuft?
- Was passiert, wenn jemand einen interaktiven Root-Prompt sechs Stunden lang untätig offen lässt?
- Was passiert, wenn jemand 50 KB Text einfügt oder ein Resize-Frame mit 10.000 Spalten sendet?

Diese Fragen haben den **WebSocket-Terminal-Handler** in Nitrobase geprägt.

Nitrobase ist erst kürzlich gestartet und befindet sich noch in der **Beta**. Eine Host- oder Container-Shell über ein Web-Panel bereitzustellen, birgt reale Betriebsrisiken. Deshalb ist der Terminal-Handler rund um explizite Grenzen konzipiert, statt den WebSocket nur als dünne Pipe zu behandeln.

## Browser erzwingen kein CORS bei WebSocket-Upgrades

Ein standardmäßiger Cross-Origin-`fetch()` wird von Browsern blockiert, sofern der Server nicht explizit über CORS-Header zustimmt.

WebSocket-Upgrades verhalten sich anders. Jede beliebige Drittanbieter-Seite kann Folgendes versuchen:

```js
new WebSocket("wss://your-panel.example.com/api/servers/<id>/terminal");
```

Wenn der Benutzer in deinem Panel angemeldet ist, hängt der Browser das Session-Cookie automatisch an diesen WebSocket-Handshake an. Ohne explizite Origin-Prüfung könnte sich eine bösartige Website im Namen des Benutzers mit dem Shell-Endpunkt deines Panels verbinden – ein Angriff, der als **Cross-Site WebSocket Hijacking (CSWSH)** bekannt ist.

Nitrobase prüft `Origin`, bevor es das Upgrade akzeptiert:

```text
WebSocket upgrade request
        |
        +--> Origin header missing or malformed      --> 403 Forbidden
        |
        +--> Origin host != Host / X-Forwarded-Host  --> 403 Forbidden
        |
        +--> Origin host matches                     --> check cookie + RBAC
```

Browser fügen bei WebSocket-Upgrades immer den `Origin`-Header hinzu, und clientseitiges JavaScript kann ihn nicht fälschen. Der Abgleich von `Origin` mit dem Ziel-`Host` (oder dem vom Proxy weitergeleiteten `X-Forwarded-Host`) unterbindet daher Cross-Site-Upgrades, noch bevor ein Session-Lookup oder eine SSH-Verbindung stattfindet.

## Das Öffnen einer Session ist ein HTTP-Check; sie offen zu halten ist ein Zustandsproblem

Bei normalen HTTP-API-Routen wird das Widerrufen einer Benutzer-Session oder das Ändern ihrer Teamrolle direkt bei der nächsten Anfrage wirksam.

Ein WebSocket-Terminal ist anders. Nach dem Upgrade kann es stundenlang verbunden bleiben, ohne dass eine weitere HTTP-Anfrage abgesetzt wird.

Stell dir ein realistisches Team-Szenario vor:

```text
14:00  User opens a host shell as a Team Operator (allowed)
14:05  Admin removes User from the team (or drops terminal permission)
14:06  Browser WebSocket is STILL connected to bash on the VPS
```

Werden Berechtigungen nur während des `upgrade` geprüft, bleibt diese Shell aktiv, bis der Benutzer den Tab freiwillig schließt.

Nitrobase registriert jeden offenen Terminal-Socket (und jeden Live-SSE-Stream) in einer In-Process-Registry für aktive Verbindungen (`trackLiveConnection`). Jeder erfasste Eintrag speichert `sessionId`, `userId`, die aktive `teamId` sowie die erforderliche Berechtigung (`server.terminal` für Host-Shells, `app.terminal` für Container-Shells):

1. **Sofortige Widerrufs-Hooks:** Beim Abmelden oder Widerrufen einer Session werden passende aktive Verbindungen sofort benachrichtigt.
2. **Periodische Nachvalidierung als Sicherheitsnetz:** Alle 30 Sekunden validiert die Registry aktive Sessions und Teamberechtigungen gebündelt gegen die Datenbank.

Wenn eine Session abläuft oder das Mitglied die Berechtigung `server.terminal` oder `app.terminal` verliert, schreibt Nitrobase ein lokalisiertes Banner direkt in den Terminal-Stream, baut den Remote-PTY/Executor ab und schließt den WebSocket mit benutzerdefinierten Close-Codes (`4403` für geänderten Teamzugriff, `4401` für beendete Session).

## Das Schließen eines Tabs mitten im Handshake führt zu verwaisten Remote-Shells

Der Aufbau einer SSH-Verbindung zu einem entfernten VPS braucht Zeit – Netzwerklatenz, Key-Authentifizierung und das Starten eines PTY auf dem Server laufen alle asynchron ab, nachdem das WebSocket-`open`-Event ausgelöst wurde.

Wenn der Benutzer die Seite neu lädt oder den Browser-Tab 200 Millisekunden nach dem Klick auf „Terminal“ schließt, feuert das WebSocket-`close`-Event, *bevor* `executor.shell()` abgeschlossen ist:

```text
t=0ms    WS open -> start async SSH connect + PTY spawn
t=150ms  User closes tab -> WS close fires (session doesn't exist yet!)
t=400ms  SSH connect finishes -> PTY spawns -> nobody is listening!
```

Ohne explizites Tracking läuft dieser verwaiste `bash`- oder `docker exec -it`-Prozess auf dem verwalteten Server auf unbestimmte Zeit weiter.

Nitrobase setzt beim Auslösen von `close` ein `closed`-Flag im Verbindungszustand und prüft dieses an zwei Kontrollpunkten innerhalb des asynchronen Setup-Pfads:

- direkt nachdem `getExecutor(target.server)` aufgelöst wurde;
- direkt nachdem `executor.shell(...)` aufgelöst wurde.

Wurde `state.closed` während des Wartens auf einen dieser beiden Schritte auf `true` gesetzt, beendet `teardown()` sofort sowohl die Shell-Session als auch den zugrunde liegenden SSH-Executor.

## Eingabe-Frames, Pastes und Resize-Dimensionen sind nicht vertrauenswürdig

Selbst ein authentifizierter Terminal-Benutzer sollte nicht in der Lage sein, einen PTY-Prozess zum Absturz zu bringen oder den Server mit fehlerhaften WebSocket-Frames aufzuhängen.

Nitrobase validiert und begrenzt jedes Frame in `parseTerminalMessage()`:

| Schutzmechanismus | Limit / Verhalten | Zweck |
|---|---|---|
| Eingabelimit pro Frame | `4 KiB` (`4096` UTF-16-Code-Units) | Zu große Frames werden komplett mit einem Hinweis im Terminal verworfen, statt endlos gepuffert zu werden |
| Client-seitiges Paste-Chunking | `chunkTerminalInput()` | Teilt große Pastes in geordnete Frames unter `4 KiB` auf, erhält UTF-16-Surrogatpaare und berücksichtigt JSON-Escape-Expansion (bis zu 6-fach bei Steuerzeichen) |
| Terminal-Resize-Grenzen | `cols`: `10..500`, `rows`: `5..200` | Verhindert, dass negative Werte, `NaN` oder riesige Resize-Payloads den PTY erreichen |
| Idle-Timeout | `TERMINAL_IDLE_TIMEOUT_MS` | Schließt unbeaufsichtigte Shells; wird nur durch echte Eingabe-Frames zurückgesetzt, niemals durch Resize-Events im Hintergrund |

Achte auf diese letzte Unterscheidung: Browserfenster ändern ihre Größe, wenn ein Laptop angedockt wird oder der Bildschirm geteilt wird. Würde der Idle-Timer bei `resize`-Frames zurückgesetzt, könnte ein verlassenes Terminal versehentlich offen bleiben – daher setzt ihn nur interaktive Eingabe zurück.

Wenn ein Benutzer außerdem schon Befehle eintippt, während die SSH-Verbindung noch aufgebaut wird (`t=100ms`), wartet `message` auf `state.ready`, sodass diese ersten Tastenanschläge sauber in die Warteschlange gestellt und zugestellt werden, sobald der PTY bereit ist – oder verworfen werden, falls die Verbindung fehlgeschlagen ist.

## Container-Shells vs. Host-Shells haben getrennte Berechtigungen

Nicht jedes Teammitglied, das einen Anwendungs-Container untersuchen muss, sollte eine Login-Shell auf dem zugrunde liegenden VPS-Host erhalten.

Nitrobase teilt den Terminal-Zugriff in zwei Endpunkte und zwei unterschiedliche RBAC-Berechtigungen auf:

- **`/api/servers/:serverId/terminal` (`server.terminal`):** Öffnet eine Host-Shell auf dem verwalteten VPS.
- **`/api/apps/:appId/terminal?service=...` (`app.terminal`):** Führt einen vertrauenswürdigen `docker exec -it`-Befehl direkt in einem bestimmten Service-Container aus, statt den Benutzer auf den Root-Prompt des VPS zu lassen.

Beide Endpunkte teilen sich exakt dieselbe `createTerminalHandler()`-Grenze, Origin-Prüfungen, Live-Widerrufsverfolgung, den Idle-Timer und den Audit-Trail. Jede Session protokolliert sowohl ein Open-Audit-Event als auch ein Close-Audit-Event mit dem Beendigungsgrund (`closed`, `TERMINAL_IDLE`, `TERMINAL_ACCESS_CHANGED` oder `TERMINAL_SESSION_ENDED`).

## Wovor ein Browser-Terminal dennoch nicht schützt

Ein Terminal-Guard steuert, *wer* über HTTP/WebSocket eine Shell öffnen und offen halten darf.

Sobald ein autorisierter Operator über eine aktive Host-Shell oder Container-Shell verfügt, besitzt er genau die Rechte des zugrunde liegenden SSH- oder Container-Benutzers. Origin-Prüfungen und Live-Widerruf schränken weder ein, welche Befehle ein autorisierter Benutzer innerhalb seiner Session ausführt, noch ersetzen sie Least-Privilege-Container-Benutzer oder das SSH-Key-Management auf Host-Ebene.

## Meine WebSocket-Terminal-Checkliste

Bevor ich eine interaktive Shell in einer Web-Control-Plane ausliefere, überprüfe ich folgende Grenzen:

- [ ] Validiert das WebSocket-Upgrade `Origin` gegen `Host` / `X-Forwarded-Host`?
- [ ] Werden Berechtigungen sowohl beim `upgrade` als auch erneut innerhalb von `open` geprüft?
- [ ] Beendet das Widerrufen einer Session oder das Ändern einer Teamrolle bereits geöffnete Terminals sofort?
- [ ] Räumt ein Verbindungsabbruch während des laufenden SSH-Verbindungsaufbaus den neu gestarteten PTY sauber auf, statt ihn verwaist zurückzulassen?
- [ ] Werden vom Client gesendete `rows` und `cols` auf sinnvolle Ganzzahlgrenzen beschränkt?
- [ ] Sind WebSocket-Eingabe-Frames in der Größe begrenzt, und werden große Pastes clientseitig sicher in Chunks aufgeteilt?
- [ ] Werden inaktive Shells automatisch geschlossen, ohne dass `resize`-Events sie am Leben halten?
- [ ] Werden sowohl der Start als auch das Schließen eines Terminals (inklusive Grund) ins Audit-Log geschrieben?

`xterm.js` an einen SSH-Stream anzubinden liefert dir an einem Nachmittag eine funktionierende Demo. Den Teardown- und Widerrufspfad darum herum zu bauen macht es erst sicher genug für den Produktivbetrieb.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
