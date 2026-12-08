---
title: Automatische Updates & Rollback
description: Geplante Update-Prüfungen für Vorlagen, Datenbanken und Git-Apps; Backup-First-Updates; Wartungsfenster und Rollback-Modi.
---

Nitrobase überwacht versionierte Apps (Marketplace-Vorlagen, eigenständige Datenbanken und Git-Branches) auf neuere Releases und bietet Ein-Klick- oder automatische Backup-First-Updates mit Rollback-Schutz.

## Update-Prüfungen

- Geplant über `APP_UPDATE_CHECK_CRON` (Standard `41 */6 * * *`, alle 6 Stunden), wenn `APP_UPDATE_CHECK_ENABLED=true` gesetzt ist.
- Prüfungen von Git-Branch-Tips können unabhängig mit `APP_UPDATE_CHECK_GIT=true` umgeschaltet werden.
- Verfügbare Updates erscheinen mit einem **Update verfügbar**-Badge auf dem Dashboard, in der Seitenleiste und in der App-Liste und lösen das Benachrichtigungsereignis `app.update_available` aus.
- Massenupdates ermöglichen es Ihnen, bis zu `50` Apps (`APP_UPDATE_BATCH_MAX`) in einem einzigen Batch zu aktualisieren.

## Sichere Update-Pipeline

Wenn ein Update ausgeführt wird:

1. **Backup vor dem Update:** Standardmäßig aktiviert (bei automatischen Updates obligatorisch). Erstellt ein vollständiges Backup, bevor die App geändert wird.
2. **Neue Version bereitstellen:** Löst das neue Release bzw. den neuen Commit auf, rendert aktualisierte Konfigurationen/Overlays, lädt oder baut Images und startet Dienste neu.
3. **Bereitschafts- & Stabilitätsprüfung:** Wartet auf HTTP-Health-Probes und stellt sicher, dass jeder Container über `APP_READY_STABLE_MS` (Standard `20s`, `3` aufeinanderfolgende Stichproben) ohne Neustarts bereit bleibt und `APP_DEPLOY_RESTART_LIMIT` (Standard `6` Neustarts) nicht erreicht.
4. **Automatisches Rollback bei Fehler:** Das Verhalten wird durch die `[updates].rollback`-Richtlinie der Vorlage oder Datenbank-Engine bestimmt:
   - `redeploy` (Standard): Stellt die zuvor angepinnte Version bzw. den Commit erneut bereit (Daten bleiben unberührt).
   - `restore`: Stellt das Backup vor dem Update wieder her (wird verwendet, wenn eine neue Version Datendateien irreversibel migriert, wie bei Vorwärts-Upgrades von MariaDB oder Valkey). Wurde kein Backup erstellt, wird auf `manual` zurückgegriffen, sodass niemals alte Binaries gegen migrierte Daten gestartet werden.
   - `manual`: Überlässt die App dem Eingreifen des Betreibers und sendet `app.update_failed`.

## Automatische Updates & Wartungsfenster

Unter der **Update-Richtlinie** einer App (Berechtigung `app.update_policy.manage`) können Sie festlegen, dass **Patch**- oder **Minor**-Semver-Releases automatisch angewendet werden (Nicht-Semver-Versionen werden niemals automatisch angewendet):

- Automatische Updates erstellen immer zuerst ein Backup.
- Neue automatische Updates starten nur innerhalb des konfigurierten Wartungsfensters: `APP_AUTO_UPDATE_CRON` (Standard `0 3 * * *`, täglich um 03:00 Uhr) für `APP_AUTO_UPDATE_WINDOW_MINUTES` (Standard `120` Minuten).
