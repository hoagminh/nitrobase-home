---
title: "AWS SigV4 & binärsicheres Multipart ohne Abhängigkeiten in ~200 Zeilen TypeScript"
description: "@aws-sdk/client-s3 in eine selbstgehostete Control Plane einzubinden, nur um eine S3-Bucket-Verbindung zu prüfen, ist..."
publishedAt: "2026-12-15"
author: "nitrobase"
category: "engineering"
tags:
  - "typescript"
  - "node"
  - "security"
  - "architecture"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Flg5w4xh877bn1frc35pk.png"
featured: false
draft: false
---

`@aws-sdk/client-s3` in eine selbstgehostete Control Plane einzubinden, nur um eine S3-Bucket-Verbindung zu prüfen, ist eine dieser Dependency-Entscheidungen, die einen still und leise Megabytes an `node_modules`, langsamere Docker-Builds und transitives Supply-Chain-Rauschen kosten.

In **Nitrobase** laufen Massentransfers von Objekten bereits über `rclone`. Alles, was die Node.js-Control-Plane selbst erledigen muss, ist:

1. Einen `ListBuckets`-Request ohne Body zu signieren, um einen S3-kompatiblen Endpunkt zu testen (AWS S3, Cloudflare R2, MinIO, Backblaze B2).
2. Binärsichere `multipart/form-data`-Payloads für die Kommunikation mit Cloud-Sync-APIs (wie Appwrite-Exports und Storage) zu erstellen und zu parsen.

Statt ein SDK zu installieren, implementiert Nitrobase beides in zwei kleinen Modulen ohne externe Abhängigkeiten – allein mit `node:crypto` und `Buffer`:

- [`src/server/services/cloud-sync/sigv4.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/cloud-sync/sigv4.ts) (**97 Zeilen**)
- [`src/server/services/cloud-sync/multipart.ts`](https://github.com/AydenGroup/nitrobase/blob/main/src/server/services/cloud-sync/multipart.ts) (**112 Zeilen**)

Hier sind die subtilen Edge-Cases, an denen „einfache“, selbstgeschriebene HTTP-Protokolle in der Produktion scheitern – und wie diese ~200 Zeilen sie sauber abfangen.

---

## 1. AWS SigV4 in 97 Zeilen (`sigv4.ts`)

AWS Signature Version 4 ist konzeptionell unkompliziert – den kanonischen Request hashen, ein `StringToSign` erstellen, in 4 Schritten einen HMAC-SHA256-Signaturschlüssel ableiten und den `Authorization`-Header anhängen –, aber zwei Details bringen fast jede erste Implementierung zu Fall:

### Falle A: `encodeURIComponent` ist nicht RFC-3986-konform

JavaScripts `encodeURIComponent` lässt `!`, `'`, `(`, `)` und `*` unkodiert. AWS SigV4 verlangt für Pfadsegmente und Query-Parameter striktes Percent-Encoding nach RFC 3986; andernfalls schlagen Signaturen bei Keys oder Parametern mit diesen Zeichen mit `SignatureDoesNotMatch` fehl:

```ts
const encode = (value: string) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
```

Query-Parameter werden einzeln kodiert und deterministisch nach Key sortiert – und bei doppelten Keys zusätzlich nach Wert –, bevor sie mit `&` zusammengefügt werden.

### Falle B: Ableitung des Signaturschlüssels und testbare Zeitgeber

`signS3Request()` leitet den Signaturschlüssel über vier verkettete HMAC-SHA256-Schritte ab (`AWS4${secretAccessKey}` -> `day` -> `region` -> `"s3"` -> `"aws4_request"`), signiert `host`, `x-amz-content-sha256` (den SHA-256-Hash von `""` bei `GET`/`HEAD`-Requests ohne Body) sowie `x-amz-date` und akzeptiert einen optionalen Parameter `now?: Date`, damit Unit-Tests exakte Signaturen prüfen können, ohne das globale `Date` zu mocken:

```ts
const signingKey = hmac(
  hmac(
    hmac(hmac(`AWS4${input.secretAccessKey}`, day), input.region),
    service,
  ),
  "aws4_request",
);
```

Und da `ListBuckets` die einzige S3-XML-Antwort ist, die Nitrobase in diesem Pfad liest, extrahiert `parseBucketNames()` `<Bucket>...<Name>...</Name></Bucket>` in 5 Zeilen – ganz ohne XML-Parser-Abhängigkeit.

---

## 2. Binärsicheres `multipart/form-data` nach RFC 7578 in 112 Zeilen (`multipart.ts`)

Bei der Migration oder dem Export von Daten aus Cloud-Anbietern muss man oft sowohl `multipart/form-data`-Requests **senden** als auch Multipart-HTTP-Responses mit beliebigen binären Blobs **parsen**.

### Falle A: String-Konkatenation beschädigt binäre Teile

Einen `Buffer` in einen UTF-8-String umzuwandeln, um `--boundary`-Header anzuhängen, beschädigt stillschweigend Nicht-UTF-8-Bytes (`0xFF`, Tarballs, verschlüsselte Archive, Bilder). `buildMultipart()` behält alles in `Buffer`-Chunks und setzt sie mit `Buffer.concat(chunks)` zusammen:

- **Strikte Boundary-Validierung:** Lehnt Boundaries außerhalb des in RFC 7578 erlaubten Zeichensatzes und einer Länge von 1–70 Bytes ab (`/^[A-Za-z0-9'()+_,./:=?-]{1,70}$/`).
- **Schutz vor Header-Injection (`quoteParam`):** Entfernt `\r` und `\n` und escaped `"` sowie `\` innerhalb der `Content-Disposition`-Parameter `name` und `filename`, sodass nicht vertrauenswürdige Dateinamen keine zusätzlichen Header einschleusen können.

### Falle B: Multipart-Bodies direkt über `Buffer`-Offsets parsen

`parseMultipart(body: Buffer, boundary: string)` durchsucht rohe `Buffer`-Offsets mit `body.indexOf(delimiter)`, statt die gesamte Payload als Text zu dekodieren:

1. Sucht `--${boundary}` und beendet das Parsing sauber, sobald direkt nach dem Delimiter `--` folgt.
2. Schneidet Header zwischen `\r\n` und `\r\n\r\n` aus, dekodiert ausschließlich den Header-Block als UTF-8 und wandelt Header-Keys in Kleinbuchstaben um.
3. Sucht die nächste `\r\n--${boundary}`-Markierung und gibt `body.subarray(headerEnd + 4, next)` als Zero-Copy-`Buffer`-Slice für die Part-Payload zurück.
4. Extrahiert sowohl in Anführungszeichen gesetzte (`name="foo\"bar"`) als auch unquotierte (`name=foo`) `Content-Disposition`-Parameter über `dispositionParam()`.

---

## Warum es sich lohnt, dies klein zu halten

Nicht jedes Protokoll braucht einen 20 MB großen Dependency-Baum:

- **Keine externen Laufzeit-Abhängigkeiten** in beiden Dateien (nur `node:crypto` + `Buffer`).
- **Deterministische Unit-Tests** durch injizierbares `now?: Date` in `signS3Request()` und reine `Buffer`-Round-Trips (`buildMultipart` -> `parseMultipart`).
- **Klare Abgrenzung der Zuständigkeiten:** Node.js übernimmt leichtgewichtige Control-Plane-Prüfungen und API-Framing; `rclone` übernimmt schwere Streaming-Transfers.

Nitrobase-Quellcode: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
