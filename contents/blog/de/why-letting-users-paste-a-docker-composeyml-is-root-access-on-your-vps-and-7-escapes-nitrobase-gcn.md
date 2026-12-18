---
title: "Warum das Einfügen einer docker-compose.yml durch Nutzer Root-Zugriff auf deinem VPS bedeutet (und 7 Ausbruchswege, die Nitrobase blockiert)"
description: "Jede selbst gehostete PaaS führt irgendwann einen Assistenten zum \"Eigene docker-compose.yml einfügen\" ein – und mit KI..."
publishedAt: "2026-12-17"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "security"
  - "devops"
  - "selfhosted"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fmffh0l0hkjvzldbj0s5e.png"
featured: false
draft: false
---

Jede selbst gehostete PaaS führt irgendwann einen Assistenten zum „Eigene `docker-compose.yml` einfügen“ ein – und da KI-Coding-Agents Compose-Dateien im Handumdrehen generieren, deployen heute mehr Entwickler denn je nicht vertrauenswürdiges oder nur teilweise vertrauenswürdiges Compose-YAML auf geteilten VPS-Hosts.

Das Problem: **`docker compose up` auf unvalidiertem YAML auszuführen, kommt der Vergabe von Root-Rechten auf dem Host gleich.**

Die meisten naiven Validatoren lehnen `privileged: true` und `/var/run/docker.sock` ab und haken das Thema damit ab. Das lässt jedoch mindestens **sieben** reale Ausbruchswege sperrangelweit offen.

In **Nitrobase** durchlaufen nicht vertrauenswürdige sowie Template-Compose-Dateien [`src/server/services/templates/compose-policy.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/templates/compose-policy.ts) und [`custom-compose.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/templates/custom-compose.ts) in **zwei Durchläufen**: einmal auf dem transformierten Modell (`raw`) und ein zweites Mal auf der Ausgabe von `docker compose config` (`resolved`), unmittelbar vor `docker compose up`.

Hier sind die 7 subtilen Ausbruchswege, die dieses zweistufige Policy-Gate abfängt.

---

## 1. YAML-`<<`-Merge-Keys und `${ENV}`-Schmuggel

Wenn du eine Compose-YAML-Datei *vor* der Variableninterpolation durch Docker und der Expansion von YAML-Merge-Keys validierst, kann ein Angreifer eine verbotene Einstellung direkt an deinem Parser vorbeischmuggeln:

- `privileged: ${PRIV}` oder `volumes: ["${HOST_DIR}:/mnt"]` im YAML angeben und dann `PRIV=true` oder `HOST_DIR=/var/run/docker.sock` in der `.env` definieren.
- YAML-Merge-Keys (`<<`) im Baum belassen, die `docker compose` später erneut anwendet.

Nitrobase parst YAML mit `{ merge: true, maxAliasCount: 100 }`, lehnt alle verbleibenden `<<`-Keys explizit ab (`assertNoMergeKeys()`), verbietet `${...}`-Interpolation auf sicherheitskritischen Skalarfeldern (`scalar()` + `hasInterpolation()`) und führt `assertSafeCompose()` erneut auf `docker compose config` (`resolved`) aus, sodass sich zwischen Validierung und Ausführung nichts mehr ändern kann.

---

## 2. Versteckte Host-Bind-Mounts in `volumes.<name>.driver_opts.device`

Es reicht nicht aus, `services.*.volumes` auf `/etc` oder `/var/run/docker.sock` zu prüfen. Compose erlaubt es auch, ein benanntes Top-Level-Volume über `driver_opts` direkt an einen beliebigen Host-Pfad zu binden:

```yaml
volumes:
  sneaky:
    driver: local
    driver_opts:
      type: none
      o: bind
      device: /etc/nitrobase
```

`assertSafeCompose()` prüft jeden Top-Level-Pfad unter `volumes.<key>.driver_opts.device` mit exakt denselben Host-Pfad-Prüfungen, die auch für Service-Bind-Mounts verwendet werden.

---

## 3. Mounten des App-Ordners selbst (oder seines übergeordneten Verzeichnisses), um Secrets zu stehlen

Selbst wenn du Bind-Mounts auf „Pfade innerhalb des App-Verzeichnisses“ beschränkst, übergibst du dem Container mit dem Mounten von `appRoot` selbst – oder eines übergeordneten Verzeichnisses wie `/etc/nitrobase` oder `/` – die Dateien `.env`, `custom.env`, `database-links.env`, `docker-compose.yml` sowie die Ownership-Marker des Panels.

Nitrobase erzwingt in `compose-policy.ts` zwei strikte Pfad-Invarianten:

```ts
export const RESERVED_APP_ENTRIES = new Set([
  ".env",
  "custom.env",
  "database-links.env",
  "service-env",
  "docker-compose.yml",
  hiddenFileName("instance"),
  hiddenFileName("networks"),
]);
```

- `assertBindableInApp()` lehnt das Mounten von `appRoot` selbst sowie jeden Pfad ab, dessen erstes Segment in `RESERVED_APP_ENTRIES` enthalten ist.
- `assertNotAboveApp()` lehnt `/` oder jedes übergeordnete Verzeichnis ab, das `appRoot` enthält – **selbst dann**, wenn eine Template-Allowlist versucht hat, dies zu erlauben.

---

## 4. `privileged: true` versteckt in `post_start`- / `pre_stop`-Hooks

Modernes Docker Compose unterstützt Lifecycle-Hooks (`post_start` und `pre_stop`), die ein eigenes `privileged`-Flag mitbringen – völlig unabhängig von `service.privileged`.

```ts
for (const hook of [...listOf(svc.post_start), ...listOf(svc.pre_stop)]) {
  if (isObj(hook) && isTruthy(hook.privileged)) {
    fail("COMPOSE_PRIVILEGED_HOOK", { service: name });
  }
}
```

Nitrobase verwendet außerdem `isTruthy()` entsprechend der Semantik von YAML 1.1 bzw. Compose (`yes`, `on`, `1`, `"true"`) statt eines einfachen JavaScript-`=== true`.

---

## 5. Ausbrüche zur Build-Zeit: `build.ssh`, `build.entitlements`, `build.privileged` und `additional_contexts`

Eine bösartige Compose-Datei muss nicht einmal einen Container starten – der Ausbruch kann bereits während `docker compose build` erfolgen:

- `build.ssh` leitet SSH-Agent-Sockets des Hosts in den Build-Container weiter.
- `build.entitlements` und `build.privileged` gewähren erweiterte BuildKit-Capabilities.
- `build.context: https://...` lädt entfernte Build-Kontexte herunter.
- `build.dockerfile` oder `build.additional_contexts` können auf Pfade außerhalb von `appRoot` zeigen (z. B. `../../etc`).

`checkBuild()` blockiert `build.ssh`, `build.entitlements`, `build.privileged`, Remote-URL-Kontexte, jedes `build.network` außer `default` oder `none` sowie jeden `dockerfile`- oder `additional_contexts`-Pfad, der aus `appRoot` ausbricht.

---

## 6. Namespace- und Volume-Hijacking über benachbarte Container hinweg

Auch ohne Host-Mounts ermöglicht es Compose einem Service, sich mittels `container:<name>` an die Namespaces oder Volumes eines anderen Containers anzuhängen:

- `pid`, `ipc`, `uts`, `userns_mode`, `cgroup` und `network_mode` werden von `namespaceTarget()` geprüft, sodass ein Service weder `host` noch einem externen `container:<id>` außerhalb seiner eigenen App beitreten kann.
- `volumes_from` lehnt explizit `container:`-Referenzen sowie jeden Service-Namen ab, der nicht innerhalb derselben Compose-Datei deklariert ist.
- `extends.file` wird verweigert, damit eine Compose-Datei keine beliebigen YAML-Dateien aus dem Host-Dateisystem einbinden kann.

---

## 7. Control-Plane-Spoofing: Reservierte Labels und geteilte Netzwerke

In einer Multi-App-PaaS *sind* Docker-Labels und -Netzwerke die Control Plane:

- **Label-Spoofing:** Setzt ein nicht vertrauenswürdiger Service die Ownership-Labels `routed`, `app` oder `instance` des Panels, könnten das Monitoring oder Traefik Traffic an ihn leiten oder die Zugehörigkeit falsch zuordnen. `assertSafeCompose()` lehnt jedes reservierte Label-Präfix ab, überprüft die exakten Werte für `app`, `instance` und `routed` bei jedem Service und entfernt zudem reservierte Panel-Labels von Top-Level-Netzwerken.
- **Netzwerk-Schmuggel:** Geteilte Proxy- und Datenbank-Link-Netzwerke (`nitrobase_link_*`) sind reserviert und im Compose-YAML untersagt – selbst wenn sie auf einer Allowlist stehen. Nitrobase hängt Container erst *nach* `up` über `docker network connect` in geteilte Netzwerke ein und verhindert so, dass Compose gefälschte Service-DNS-Aliase in geteilten Netzwerken registriert.
- **Uneingeschränkte `ports`:** Nur explizit in `publishedPorts` freigegebene Ports passieren `checkPorts()` (mit optionaler reiner Loopback-Bindung an `127.0.0.1` für den Zugriff über SSH-Tunnel).

---

## Fazit

Das Sandboxing nutzerseitig bereitgestellter `docker-compose.yml`-Dateien ist ein zweischichtiges Problem:

1. **Zweimal validieren (`raw` + `docker compose config`):** Vertraue niemals allein dem YAML vor der Interpolation.
2. **Standardmäßig über die gesamte Compose-Fläche hinweg verbieten:** Decke `driver_opts.device`, übergeordnete Pfade oberhalb von `appRoot`, Lifecycle-Hooks (`post_start`/`pre_stop`), `build.*`-Felder, `container:`-Namespace-/Volume-Ziele sowie Control-Plane-Labels und -Netzwerke ab.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
