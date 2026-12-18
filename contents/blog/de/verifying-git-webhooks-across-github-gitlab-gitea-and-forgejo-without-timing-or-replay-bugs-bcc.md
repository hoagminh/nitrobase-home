---
title: "Git-Webhooks über GitHub, GitLab, Gitea und Forgejo ohne Timing- oder Replay-Bugs verifizieren"
description: "\"Push-to-Deploy\" über mehrere Git-Hosts hinweg zu unterstützen, klingt nach einem Wochenend-Feature: POST..."
publishedAt: "2026-12-03"
author: "nitrobase"
category: "engineering"
tags:
  - "security"
  - "git"
  - "devops"
  - "typescript"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fa5nvu14j6ilj3bekqu7q.png"
featured: false
draft: false
---

„Push-to-Deploy“ über mehrere Git-Hosts hinweg zu unterstützen, klingt nach einem Wochenend-Feature: `POST /api/webhooks/:id` bereitstellen, einen Signatur-Header prüfen, den JSON-Body parsen und einen Build anstoßen.

Doch dann häufen sich die Edge Cases:

- Gitea und Forgejo senden zusätzlich zu ihren eigenen Headern `X-GitHub-Event`-Header – prüft man GitHub zuerst, schlägt die Signaturverifizierung für Gitea fehl.
- GitLab signiert Payloads überhaupt nicht mit HMAC, sondern sendet das rohe Shared Secret in `X-Gitlab-Token`, wodurch ein naiver `===`- oder Längenvergleich Secret-Bytes und -Länge über Timing-Unterschiede preisgibt.
- Wer sofort `401` zurückgibt, wenn eine Webhook-ID nicht existiert, ermöglicht es Angreifern, gültige Hook-URLs anhand der Antwortlatenz zu enumerieren.
- Retries der Anbieter oder abgefangene Payloads können doppelte Builds auslösen, wenn Delivery-IDs und Zeitstempel nicht sauber geprüft werden.

Genau darum geht es beim Design der **Git-Push-Webhook-Verifizierung** in Nitrobase (`services/git/webhooks.ts` und `features/git/webhook.server.ts`).

Nitrobase ist erst kürzlich gestartet und befindet sich noch in der **Beta**. Die Webhook-Pipeline ersetzt keine vollständige WAF und kein API-Gateway und bleibt für eine selbstgehostete Control Plane bewusst schlank. Ihr Ziel ist enger gefasst: Push-Events von GitHub, GitLab, Gitea, Forgejo und eigenen CI-Skripten sauber zu verifizieren – ohne Timing-Leaks, Replay-Bugs oder Build-Stürme.

## 1. Die Reihenfolge beim Provider-Matching ist entscheidend (Gitea sendet `X-GitHub-*`-Header)

Jeder Git-Host signiert und formatiert Push-Webhooks etwas anders:

| Provider | Erkennungs-Header | Auth-Mechanismus | Replay-ID-Header |
|---|---|---|---|
| **Gitea / Forgejo** | `X-Gitea-Event` oder `X-Forgejo-Event` | Roher Hex-HMAC-SHA256 des Bodys (`X-Forgejo-Signature` / `X-Gitea-Signature`) | `X-Forgejo-Delivery` / `X-Gitea-Delivery` |
| **GitLab** | `X-Gitlab-Event` | Rohes Shared Secret (`X-Gitlab-Token`) | `X-Gitlab-Event-UUID` / `Idempotency-Key` |
| **GitHub** | `X-GitHub-Event` (und *nicht* Gitea/Forgejo) | `sha256=<hex>` HMAC-SHA256 des Bodys (`X-Hub-Signature-256`) | `X-GitHub-Delivery` |
| **Generisches HMAC (CI/Skripte)** | `X-Nitrobase-Signature` | `sha256=<hex>` = `HMAC-SHA256(secret, "<timestamp>.<body>")` + Zeitstempel-Fenster | `X-Nitrobase-Delivery` |

Da Gitea und Forgejo aus Gründen der Abwärtskompatibilität `X-GitHub-Event` mitsenden, wertet Nitrobase die Provider in einer strikten Spezifitätsreihenfolge (`[gitea, gitlab, github, generic]`) aus und schließt Gitea-/Forgejo-Header in `github.matches` explizit aus. Ohne diese Reihenfolge würde ein gültiger Forgejo-Webhook an den GitHub-Verifier geleitet und abgelehnt, weil seiner Signatur das Präfix `sha256=` fehlt.

## 2. Vergleich in konstanter Zeit ohne Längen-Leaks

`crypto.timingSafeEqual(a, b)` in Node wirft einen `RangeError`, wenn die beiden Buffer unterschiedlich lang sind. Ein häufiger Workaround sieht so aus:

```ts
if (a.length !== b.length) return false; // Leaks expected secret length!
return timingSafeEqual(Buffer.from(a), Buffer.from(b));
```

Bei GitLabs `X-Gitlab-Token` (wo der Header *selbst* das Shared Secret ist) oder bei fehlerhaft formatierten Signatur-Headern verrät ein vorzeitiger Abbruch bei abweichender Länge Informationen über die Secret-Länge.

`safeEqual(a, b)` in Nitrobase hasht **beide** Strings vor dem Vergleich in 32 Byte lange SHA-256-Digests fester Länge:

```ts
export function safeEqual(a: string, b: string): boolean {
	const left = createHash("sha256").update(a, "utf8").digest();
	const right = createHash("sha256").update(b, "utf8").digest();
	return timingSafeEqual(left, right) && a.length === b.length;
}
```

Beide Eingaben durchlaufen immer einen Digest-Vergleich fester Länge – unabhängig davon, wie kurz oder lang der Header des Angreifers ist.

## 3. Timing-Oracles bei unbekannten Webhook-URLs schließen

Selbst mit Signaturprüfungen in konstanter Zeit kann ein Endpunkt verraten, welche Webhook-IDs existieren, wenn ungültige URLs vorzeitig abbrechen:

```text
POST /api/webhooks/<hookId>
        │
        ├── Rate limit: per-IP bucket (only when IP known) + per-hook bucket
        ├── Body cap: readBody(request, WEBHOOK_MAX_BODY_BYTES) -> 413 if oversized
        │
        ├── Unknown hookId OR unknown provider?
        │     ├─ Run dummy DB lookup (apps.id = NO_APP)
        │     ├─ Run dummy provider.verify() with randomBytes(32) secret
        │     └─ Return 401
        │
        └── Known hookId + bad signature?
              ├─ Fire rejected(...) log ASYNCHRONOUSLY (never await before response!)
              └─ Return identical 401
```

Drei kleine Details halten diese Grenze dicht:

1. **Opake Hook-IDs:** `webhookId` ist ein zufälliges 24-Byte-`base64url`-Token (`32` Zeichen), das niemals von `app.id` abgeleitet wird, und Secrets bestehen aus 32 zufälligen Bytes, die verschlüsselt gespeichert werden (encrypted at rest).
2. **Gleicher Aufwand bei Fehltreffern:** Ist eine `hookId` unbekannt oder fehlt ein erkannter Provider-Header, führt Nitrobase dennoch eine Datenbankabfrage sowie eine echte HMAC-Verifizierung gegen ein zufälliges 32-Byte-Secret aus, bevor `401` zurückgegeben wird.
3. **Asynchrones Rejection-Logging:** Schlägt bei einem *echten* Hook die Signaturverifizierung fehl, läuft das Protokollieren des abgelehnten Versuchs als Fire-and-Forget (`void rejected(...)`), sodass ein gültiger Hook mit falscher Signatur genauso schnell antwortet wie ein nicht existierender Hook.

Beachte außerdem ein Detail beim Rate-Limiter: Nitrobase führt getrennte Buckets für `byIp` und `byHook`. Liefern Proxy-Header keine Client-IP (`ip === null`), wird **nur** `byHook` angewendet – es werden also niemals alle Absender in einen gemeinsamen `"unknown"`-IP-Bucket geworfen, den ein einzelner gesprächiger Caller für alle anderen erschöpfen könnte.

## 4. Replay-Schutz, Zeitstempel-Abweichung und Build-Coalescing

Eine bestandene Signaturverifizierung beweist nur, dass der Absender das Secret zu *irgendeinem* Zeitpunkt kannte. Bevor ein Docker-Build in die Queue gestellt wird, prüft `handleGitWebhook` drei weitere Dinge:

- **Signierte Zeitstempel-Toleranz (Generisches HMAC):** Der Zeitstempel wird direkt in den signierten Buffer konkateniert (`"<timestamp>.<body>"`), und die Abweichung (`Math.abs(now / 1000 - timestamp) > toleranceSeconds`) wird *nach* der Signaturverifizierung geprüft, sodass unsignierte Requests die Serverzeit nicht aushorchen können.
- **Zweistufige Delivery-Deduplizierung:** Jede verifizierte Delivery-ID wird gegen einen In-Memory-Cache (`seenDelivery`) geprüft und durch einen partiellen Unique-Index in Postgres auf `(app_id, provider, delivery_id) WHERE delivery_id IS NOT NULL` abgesichert. Wiederholte (Replayed oder Retried) Deliveries geben `202 { ok: true, status: "duplicate" }` zurück, ohne einen zweiten Build auszulösen.
- **Branch-/Lösch-Filterung und Coalescing:** Events ohne Push, Tag-Pushes (`!ref.startsWith("refs/heads/")`), Branch-Löschungen (`deleted: true` oder ein `after`-SHA aus 40 Nullen) sowie Pushes auf andere Branches werden als `ignored` erfasst. Treffen für den überwachten Branch mehrere Pushes schnell hintereinander ein, fasst `enqueueBuild` sie zusammen (Coalescing), sodass überholte Deliveries keine redundanten Builds aufstauen.

## Wovor die Webhook-Verifizierung weiterhin nicht schützt

Signatur- und Delivery-ID-Prüfung bestätigen, dass der Git-Host eine bestimmte Push-Payload genau einmal gesendet hat. Sie prüfen jedoch keine GPG-Commit-Signaturen, hindern keinen kompromittierten Entwickler-Account daran, Schadcode in den überwachten Branch zu pushen, und verhindern auch keinen fehlenden `X-GitHub-Delivery`-Header bei eigenen Skripten, die `X-Nitrobase-Delivery` weglassen (wobei Generisches HMAC Replays dennoch über sein signiertes Zeitstempel-Fenster begrenzt).

## Meine Checkliste für Git-Push-Webhook-Endpunkte

- Die rohen Body-Bytes einlesen (mit striktem Byte-Limit) und den HMAC gegen den rohen Buffer verifizieren – niemals gegen neu serialisiertes JSON
- Gitea-/Forgejo-Header *vor* GitHub prüfen, damit Kompatibilitäts-Header die Verifizierung nicht fehlleiten
- Secrets und Signaturen in konstanter Zeit über SHA-256-Digests fester Länge vergleichen, damit niemals Längeninformationen leaken
- Bei unbekannten Hook-IDs gleichwertige DB- und HMAC-Arbeit ausführen und Ablehnungen asynchron protokollieren, um Timing-Oracles zu vermeiden
- Niemals auf einen gemeinsamen `"unknown"`-IP-Rate-Limit-Bucket zurückfallen, wenn Proxy-IP-Header fehlen
- Provider-Delivery-IDs in Postgres deduplizieren (partieller Unique-Index) und schnell aufeinanderfolgende Pushes vor dem Build zusammenfassen

Die meisten Webhook-Bugs sind auf dem Happy Path unsichtbar. Wer Header-Eigenheiten, Vergleiche in konstanter Zeit, Timing-Parität und Replay-Deduplizierung von Anfang an sauber behandelt, hält Push-to-Deploy selbst am öffentlichen Internet angenehm unspektakulär.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
