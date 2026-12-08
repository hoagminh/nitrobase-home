---
title: API-Authentifizierung
description: "Erstellen persönlicher und Team-API-Tokens (nbk_...), Berechtigungsvorlagen, Ablaufzeiten und Rate-Limits für REST und MCP."
---

Nitrobase stellt eine teambasierte REST-API unter `/api/v1` und einen Model Context Protocol (MCP)-Server unter `/api/mcp` bereit. Beide verwenden dieselben Bearer-API-Tokens mit dem Präfix `nbk_`.

## API-Token erstellen

1. Navigieren Sie zu **Settings → API tokens**.
2. Klicken Sie auf **Create token** (persönliche Tokens handeln innerhalb Ihrer Berechtigungen; Team-Tokens erfordern `tokens.manage`).
3. Wählen Sie eine **Vorlage (Preset)** oder einzelne Berechtigungen aus und legen Sie ein Ablaufdatum fest (maximale Lebensdauer `API_TOKEN_MAX_TTL_DAYS`, standardmäßig `365` Tage):
   - **Read-only:** Listet Server, Apps, Jobs, Backups und Metriken auf; ändert nichts.
   - **Deployer (CI):** `app.deploy` (plus implizierte Leseansichten) – stellt Apps bereit, führt Redeploys und Neustarts durch und verfolgt Jobs.
   - **Backups operator:** `backup.create` (plus implizierte Leseansichten) – löst Backups aus und listet sie auf.
   - **Admin:** Alle Team-Berechtigungen, die Sie besitzen.
   - **AI agent (read-only):** `server.view`, `app.view`, `backup.view`, `monitoring.view` – jedes schreibgeschützte MCP-Tool außer `preflight_app` (das `app.deploy` erfordert).
   - **AI agent (operator):** Schreibgeschützte Agent-Berechtigungen plus `app.deploy` und `backup.create` – liest alles, erstellt, deployt, startet, stoppt, startet neu und sichert Apps.
4. Kopieren Sie das generierte Token (`nbk_...`). Tokens werden nur **einmal** angezeigt und ausschließlich als kryptografischer Hash gespeichert.

## Anfragen authentifizieren

Senden Sie das Token im `Authorization`-Header:

```bash
curl -H "Authorization: Bearer nbk_your_token_here" \
  https://panel.example.com/api/v1/apps
```

## Rate-Limiting & Auditing

- **Rate-Limit:** `120` Anfragen pro Minute pro Token (oder pro Client-IP vor der Authentifizierung), konfigurierbar über `API_RATE_LIMIT` und `API_RATE_WINDOW_MS`. Bei Überschreitung wird HTTP `429` zurückgegeben.
- **Audit-Log:** Jeder REST- und MCP-Aufruf wird im Audit-Log des Teams protokolliert (MCP-Aufrufe sind mit `channel: mcp` markiert).
- **Statuscodes:** `401` (fehlendes, ungültiges, widerrufenes oder abgelaufenes Token), `403` (Token besitzt nicht die erforderliche Berechtigung), `404` (Ressource im Team des Tokens nicht gefunden), `429` (Rate-Limit überschritten).
