---
title: "Secrets at Rest zu verschlüsseln ist nicht dasselbe, wie sie geheim zu halten"
description: "Jede Deployment-Plattform fragt früher oder später nach sensiblen Daten. Ein privater SSH-Schlüssel, um einen..."
publishedAt: "2026-11-17"
author: "nitrobase"
category: "engineering"
tags:
  - "security"
  - "selfhosted"
  - "devops"
  - "secrets"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fcmvb9azp9mnfquss1wz1.png"
featured: false
draft: false
---

Jede Deployment-Plattform fragt früher oder später nach sensiblen Daten.

Ein privater SSH-Schlüssel für den Zugriff auf einen Server. Ein Datenbankpasswort. S3-Zugangsdaten für Backups. Ein Git-Token. Ein Application-Secret, das als Umgebungsvariable in einem Container landen muss.

Die einfache Sicherheitsaussage wäre:

> „Alles ist verschlüsselt.“

Dieser Satz klingt beruhigend, lässt aber die Fragen außen vor, auf die es wirklich ankommt:

- Welche Werte können gehasht statt verschlüsselt werden?
- Welche Werte müssen im Klartext wiederhergestellt werden, um ihre Aufgabe zu erfüllen?
- Wo liegt der Verschlüsselungsschlüssel?
- Wer darf einen Wert aufdecken?
- Hinterlässt das Aufdecken einen Audit-Eintrag?
- Kann ein Secret über Build-Argumente oder Logs leaken?
- Was schützt die Verschlüsselung nicht mehr, wenn das Panel kompromittiert wurde?

Diese Fragen haben geprägt, wie ich den **Umgang mit Secrets in Nitrobase** angegangen bin.

Nitrobase ist erst vor Kurzem gestartet und befindet sich noch in der **Beta**. Ich sehe es nicht als Ersatz für einen dedizierten Secrets-Manager, Host-Hardening oder ein Security-Review. Das Ziel ist pragmatischer: die verschiedenen Arten sensibler Daten zu verstehen, mit denen ein Self-Hosted-PaaS umgeht, und zu vermeiden, sie alle als austauschbare Strings in einer Datenbank zu behandeln.

## Mit der Operation beginnen, die das System benötigt

Bevor ich mich zwischen Hashing und Verschlüsselung entscheide, frage ich mich, was Nitrobase später mit dem Wert tun muss.

```text
Does Nitrobase need the original value again?
                  │
          ┌───────┴───────┐
          │               │
         No              Yes
          │               │
          ▼               ▼
        Hash            Encrypt
```

Beispiele machen den Unterschied deutlicher:

| Sensibler Wert | Muss das Original wiederhergestellt werden? | Speicheransatz |
|---|---:|---|
| Benutzerpasswort | Nein | Passwort-Hash |
| API-Token | Nein | Token-Hash; Klartext-Token wird einmalig angezeigt |
| 2FA-Wiederherstellungscode | Nein | Hash; Code ist nur einmalig gültig |
| Privater SSH-Schlüssel | Ja | Verschlüsselt |
| SSH-Passphrase | Ja | Verschlüsselt |
| Secret für das Backup-Ziel | Ja | Verschlüsselt |
| Umgebungs-Secret der Anwendung | Ja | Verschlüsselt |
| TOTP-Seed | Ja | Verschlüsselt |

Wenn Nitrobase nur beantworten muss: „Stimmt dieser übermittelte Wert überein?“, würde das Speichern des Originals ein unnötiges Risiko darstellen.

Muss sich Nitrobase später gegenüber einem VPS authentifizieren oder die Laufzeitumgebung einer Anwendung generieren, reicht ein Einweg-Hash nicht aus. Der ursprüngliche Wert muss wiederherstellbar sein, daher ist eine Verschlüsselung erforderlich.

Sicherheit beginnt damit, gar nicht erst zu speichern, was das System nicht braucht.

## Wiederherstellbare Secrets haben einen unvermeidbaren Klartext-Moment

Nehmen wir einen privaten SSH-Schlüssel als Beispiel.

Nitrobase speichert ihn verschlüsselt in PostgreSQL. Wenn sich ein Job mit dem Server verbindet, muss das Panel ihn entschlüsseln und im Arbeitsspeicher an den SSH-Client übergeben.

```text
Encrypted database value
          │
          ▼
Decrypt inside the running panel
          │
          ▼
Use for one SSH operation
          │
          ▼
Do not return it to the browser or job log
```

Dasselbe Prinzip gilt für Anwendungsvariablen:

```text
Encrypted app environment
          │
          ▼
Render deployment files
          │
          ▼
Transfer to the managed VPS
          │
          ▼
Container receives plaintext at runtime
```

Encryption at Rest schützt die gespeicherte Darstellung. Sie kann einen Wert nicht verschlüsselt halten, während Software diesen Wert aktiv als Passwort oder API-Key verwendet.

Das ist entscheidend für das Bedrohungsmodell:

```text
Stolen database dump without ENCRYPTION_KEY     → encrypted values protected
Backup archive without ENCRYPTION_KEY           → archive unreadable
Read-only user without secret permission        → values hidden
Compromised running panel with key access        → secrets may be exposed
Root access to the managed application server   → runtime secrets may be exposed
```

Die letzten beiden Zeilen sind der Grund, warum „Encrypted at Rest“ niemals als vollständiger Schutz dargestellt werden sollte.

## Ein Installationsschlüssel schützt viele Kategorien von Secrets

Nitrobase leitet Verschlüsselungsschlüssel vom `ENCRYPTION_KEY` der Installation ab und verwendet für gespeicherte Zugangsdaten eine authentifizierte Verschlüsselung.

Zu den verschlüsselten Spalten gehören unter anderem Werte wie:

- private SSH-Schlüssel, Passwörter und Passphrases;
- Umgebungswerte für Anwendungen und eigene Compose-Setups;
- Datenbank- und Link-Zugangsdaten;
- Zugangsdaten für Backup-Ziele;
- Secrets für Benachrichtigungskanäle;
- Git- und Cloud-Verbindungs-Tokens;
- TOTP-Seeds;
- Cloudflare-Tunnel-Connector-Tokens.

Die betriebliche Konsequenz ist einfach:

```text
Nitrobase database + ENCRYPTION_KEY = usable control-plane state
Nitrobase database − ENCRYPTION_KEY = encrypted fields cannot be recovered
```

Der Installer schreibt generierte Secrets in eine Datei mit restriktiven Berechtigungen und weist den Administrator an, eine Kopie außerhalb der Maschine aufzubewahren.

Diese externe Kopie ist keine optionale Wiederherstellungsdokumentation. Sie ist Teil des kryptografischen Systems.

## Der Schlüssel sollte nicht im selben Backup liegen, das er entsperrt

Selbst-Backups von Nitrobase enthalten die Panel-Datenbank einschließlich der verschlüsselten Infrastruktur-Zugangsdaten. Das Archiv selbst wird ebenfalls mit dem Installationsschlüssel verschlüsselt.

Würde man den `ENCRYPTION_KEY` in dieses Archiv packen, könnte sich das Archiv selbst entschlüsseln. Die einzige Kopie neben dem Panel aufzubewahren, führt zum gegenteiligen Problem: Das Backup überlebt, aber niemand kann es öffnen, nachdem der Panel-Server weg ist.

Das Recovery-Kit besteht daher aus zwei getrennten Teilen:

```text
Off-site backup destination
└── nitrobase-backup.tar.gz.enc

Separate password manager / offline record
├── ENCRYPTION_KEY
├── backup destination access
└── recorded SHA-256 checksum
```

Diese Trennung sorgt bei der Wiederherstellung zwar für zusätzlichen Aufwand, verhindert aber, dass das Backup seine eigene Entschlüsselungsmöglichkeit mitbringt.

## Das Aufdecken eines Secrets ist eine Aktion, keine Anzeigeeinstellung

Ein Passwortfeld mit Punkten zu maskieren, ist keine Zugriffskontrolle. Wenn jeder authentifizierte Benutzer auf ein Augensymbol klicken kann, ist der Wert weiterhin für alle zugänglich.

Nitrobase trennt den normalen Lesezugriff vom Zugriff auf Secrets über Team-Berechtigungen. Ein Betrachter kann den Zustand der Infrastruktur einsehen, ohne automatisch Zugangsdaten im Klartext zu erhalten.

Wenn ein autorisierter Benutzer ein gespeichertes Secret explizit aufdeckt:

1. fragt die UI nach einer Bestätigung;
2. prüft der Server die Berechtigung erneut;
3. wird der Klartextwert für diese Aktion zurückgegeben;
4. wird das Aufdecken in das Audit-Log geschrieben.

```text
“Can view the application”
              ≠
“Can reveal its credentials”
```

Der Audit-Eintrag macht die Offenlegung nicht sicher, verwandelt sie aber von einem unsichtbaren UI-Ereignis in eine nachvollziehbare administrative Aktion.

Bei manchen Secrets verzichtet Nitrobase vollständig auf das Aufdecken. Build-Secrets können hinzugefügt, ersetzt oder entfernt werden, werden nach dem Speichern aber nicht wieder angezeigt. API-Tokens und bestimmte generierte Passwörter werden genau einmal angezeigt; danach bleibt nur noch ein Hash oder gar keine wiederverwendbare Kopie übrig.

## Build-Argumente sind kein Ort für Secrets

Container-Builds eröffnen einen weiteren möglichen Leak-Pfad.

Ein Wert, der als normales Build-Argument übergeben wird, kann je nach Verwendung im Dockerfile in der Build-Historie, in Cache-Metadaten oder in einem Image-Layer sichtbar werden.

```dockerfile
# Poor secret boundary
ARG NPM_TOKEN
RUN npm config set //registry.npmjs.org/:_authToken "$NPM_TOKEN"
```

Nitrobase trennt Build-Argumente von Build-Secrets. Build-Secrets werden über den Secret-Mount-Mechanismus von BuildKit übergeben:

```dockerfile
RUN --mount=type=secret,id=NPM_TOKEN \
    NPM_TOKEN="$(cat /run/secrets/NPM_TOKEN)" npm install
```

Die Idee dahinter ist, dass das Secret während des Build-Schritts existiert, ohne zu einem Build-Argument zu werden oder in den finalen Image-Layer kopiert zu werden.

Das setzt weiterhin voraus, dass sich das Dockerfile korrekt verhält. Ein Build-Schritt kann das gemountete Secret absichtlich ausgeben oder kopieren. Die Plattform kann den sichereren Transportweg bereitstellen, aber sie kann nicht vertrauenswürdige Build-Anweisungen nicht ehrlich machen.

## Logs brauchen eine eigene Schutzschicht

Die Verschlüsselung der Datenbank nützt nichts, wenn dieselben Zugangsdaten in einer Job-Fehlermeldung auftauchen.

Operative Befehle schlagen fehl, und externe Tools geben ihre Argumente, URLs oder Antwortdetails oft über stderr aus. Ein Backup-Client gibt möglicherweise einen Endpunkt samt Zugangsdaten aus. Ein SSH-Fehler kann Verbindungsdetails enthalten. Ein fehlgeschlagener Webhook gibt eventuell einen Teil seiner Request-Konfiguration zurück.

Nitrobase behandelt Felder, die wahrscheinlich Secrets enthalten, beim Erstellen von Audit-Metadaten und Fehlerausgaben als sensibel. Services, die Befehle ausführen, schwärzen außerdem bekannte Ziel- und Zugangsdatenwerte, bevor Job-Fehler gespeichert oder angezeigt werden.

Doch das Schwärzen von Logs hat eine wichtige Einschränkung:

> Es ist eine letzte Verteidigungslinie, kein Beweis dafür, dass beliebige Ausgaben frei von Secrets sind.

Eine Anwendung kann ihre eigene Umgebung ausgeben. Ein eigenes Skript kann ein Token per Echo ausgeben. Eine fehlerhaft formatierte Fehlermeldung eines Drittanbieters kann einen Wert in einem unerwarteten Format preisgeben.

Das sicherere Muster lautet:

```text
Do not put the secret in command-line text when avoidable
                     ↓
Use files, stdin, environment, or dedicated secret mounts
                     ↓
Redact known values from captured output
                     ↓
Restrict who can read job logs
```

Jede Schicht geht davon aus, dass die vorherige versagen kann.

## Authentifizierung schützt die Tür zu Secret-Operationen

Die sichere Speicherung von Secrets hilft nicht, wenn sich ein Angreifer einfach als Administrator anmelden kann.

Nitrobase umfasst:

- Passwort-Authentifizierung;
- optionale Zwei-Faktor-Authentifizierung per TOTP;
- einmalig verwendbare, gehashte Wiederherstellungscodes;
- persistenten Rate-Limit-Status für Anmelde- und 2FA-Versuche;
- Team-Rollen und bereichsbezogene Berechtigungen;
- ablaufende API-Tokens mit expliziten Scopes;
- Audit-Einträge für administrative Aktionen.

Diese Maßnahmen reduzieren gängige Risiken auf Kontoebene, ersetzen aber nicht den Betrieb des Panels hinter HTTPS, die Einschränkung der Netzwerk-Exposition, die Wartung des Hosts und den Schutz von Administrator-E-Mail-Konten.

Die Control Plane ist gerade deshalb so wertvoll, weil sie Zugriff auf andere Systeme hält. Sie sollte als privilegierte Infrastruktur behandelt werden, nicht als gewöhnliches Dashboard.

## Schlüsselrotation ist eine Migration, kein einfaches Ersetzen eines Strings

Den `ENCRYPTION_KEY` in einer Umgebungsdatei zu ändern, ohne den vorhandenen Ciphertext zu migrieren, macht gespeicherte Secrets unlesbar.

Eine sichere Rotation erfordert folgende Schritte:

1. Operationen stoppen, die neue Secrets schreiben könnten;
2. jedes verschlüsselte Feld mit dem aktuellen Schlüssel entschlüsseln;
3. es mit dem neuen Schlüssel erneut verschlüsseln;
4. die Installationskonfiguration aktualisieren;
5. den Zugriff auf frühere Schlüssel beibehalten, solange noch alte Backups existieren.

```text
current database secrets      K1 ── migrate ──► K2
old application backups      K1 ──────────────► keep K1 available
new application backups      K2
```

Die Datenbankmigration mag abgeschlossen sein, während der Backup-Lebenszyklus es noch nicht ist. Wird der alte Schlüssel zu früh gelöscht, können Wiederherstellungspunkte unbrauchbar werden, die sich noch innerhalb ihrer Aufbewahrungsfrist befinden.

Aus diesem Grund unterstützt Nitrobase frühere Schlüssel. Ein alter Schlüssel sollte verfügbar bleiben, bis jedes damit erstellte Archiv abgelaufen ist oder ersetzt wurde.

## Wovor dieses Sicherheitsmodell nicht schützt

Es ist sinnvoll, die Grenzen klar zu benennen.

Encryption at Rest schützt Secrets nicht, wenn:

- der laufende Panel-Prozess kompromittiert ist und auf den Schlüssel zugreifen kann;
- ein Angreifer Root-Zugriff auf dem Panel-Host erlangt;
- ein Angreifer Root-Zugriff auf einem verwalteten VPS erlangt und die Laufzeitkonfiguration ausliest;
- eine Anwendung ihr eigenes Secret absichtlich in Logs schreibt;
- ein autorisierter Administrator Zugangsdaten aufdeckt und kopiert;
- ein bösartiges Image die ihm bereitgestellte Umgebung missbraucht.

Nitrobase ist ein System, das Infrastruktur-Zugangsdaten verwenden muss. Es ist kein Zero-Knowledge-Dienst, bei dem der Server arbeiten kann, ohne jemals auf Klartext zuzugreifen.

Das Sicherheitsziel ist daher mehrschichtig aufgebaut:

```text
Minimize what is stored
        ↓
Hash values that need only verification
        ↓
Encrypt values that must be recovered
        ↓
Restrict and audit plaintext access
        ↓
Reduce exposure during build and execution
        ↓
Make key loss and compromise part of recovery planning
```

## Meine Checkliste für den Umgang mit Secrets

- [ ] Muss das System diesen Wert wiederherstellen, oder reicht es, nur einen Hash zu speichern?
- [ ] Wird das Secret verschlüsselt, bevor es in den persistenten Speicher gelangt?
- [ ] Wird der Verschlüsselungsschlüssel außerhalb der Datenbank und der Backups gespeichert?
- [ ] Können Benutzer mit reinem Lesezugriff es sehen oder aufdecken?
- [ ] Wird ein explizites Aufdecken im Audit-Log protokolliert?
- [ ] Kann der Wert in einer Kommandozeile, einem Build-Layer oder einem Job-Log auftauchen?
- [ ] Ist das Laufzeitziel vertrauenswürdig genug, um den Klartext zu empfangen?
- [ ] Lässt sich der Schlüssel rotieren, ohne aufbewahrte Backups ungültig zu machen?
- [ ] Wurde die Wiederherstellung ausschließlich mit dem Backup und dem externen Recovery-Kit getestet?

Diese Checkliste ist für mich nützlicher als die Aussage „Wir verschlüsseln Secrets“, weil sie den Wert durch seinen gesamten Lebenszyklus begleitet.

## Das Problem, das diese Arbeit zu lösen versucht

Ein Self-Hosted-PaaS sitzt zwischen Menschen und Infrastruktur. Um wiederkehrende Arbeit zu reduzieren, erhält es Zugangsdaten, die mächtig genug sind, um Anwendungen zu deployen, auf Server zuzugreifen, Datenbanken wiederherzustellen und das Routing zu ändern.

So zu tun, als würden diese Werte niemals zu Klartext werden, wäre irreführend. Sie ungeschützt zu lassen, weil das Panel sie benötigt, wäre unverantwortlich.

Nitrobase versucht, den pragmatischen Raum zwischen diesen Extremen auszufüllen: hashen, was nicht wiederhergestellt werden muss, verschlüsseln, was wiederhergestellt werden muss, Klartextzugriffe bewusst gestalten, versehentliche Offenlegung reduzieren und dokumentieren, wo der Schutz endet.

Es ist noch in der Beta, und sicherheitskritisches Verhalten braucht die Prüfung durch Umgebungen und Bedrohungsmodelle, die über meine eigenen hinausgehen. Feedback zur Schlüsselhierarchie, zum Modell für das Aufdecken von Secrets, zur Log-Schwärzung und zum Wiederherstellungsprozess ist besonders wertvoll.

Das Prinzip, das ich bewahren möchte, ist einfach:

> Ein Secret ist nicht schon deshalb sicher, weil seine Datenbankspalte verschlüsselt ist. Sein gesamter Weg zählt.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
