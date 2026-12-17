---
title: Exercices de restauration (Restore Drills)
description: Vérifiez que vos sauvegardes d'applications et de bases de données se restaurent réellement en les testant dans une copie jetable isolée.
---

Une archive de sauvegarde dont la somme de contrôle est valide peut malgré tout échouer lors d'une vraie restauration. Les **Restore Drills** (introduits dans Nitrobase v0.3.0) comblent cet écart en restaurant réellement une sauvegarde dans une copie jetable masquée, en comparant les données restaurées avec l'archive, puis en supprimant automatiquement la copie.

## Verify Archive vs. Restore Drill

- **Verify Archive :** Télécharge l'archive `.tar.zst` et vérifie son empreinte SHA-256 ainsi que chaque membre par rapport à `manifest.json`. Cela prouve que le fichier est intact, pas qu'il se restaure correctement.
- **Restore Drill :** Suit le même chemin de restauration que *Restore as a new app* dans une copie jetable masquée sur le serveur de l'application (ou un autre serveur prêt de votre choix), compare les fichiers et le contenu de la base avec l'archive, enregistre les contrôles détaillés puis supprime la copie.

## Déroulement d'un Restore Drill

1. **Vérification de l'espace disque :** Avant de télécharger l'archive, Nitrobase vérifie que le serveur cible dispose d'assez d'espace libre pour l'archive, les fichiers extraits et la copie restaurée (`BACKUP_DRILL_SPACE_FACTOR`, `4` par défaut, plus `BACKUP_DRILL_HEADROOM_MB`, `1024` MiB par défaut), puis revérifie avec les tailles réelles après extraction.
2. **Copie jetable isolée :** Marquée comme application de drill, la copie reste masquée des listes et des scans, ne verrouille qu'elle-même (les autres tâches du serveur continuent) et compte dans les limites du serveur pendant son exécution.
3. **Démarrage base de données uniquement :** Seul le service de base de données — ainsi que les services déclarés dans `depends_on` — démarre. Les services web, workers et crons **ne démarrent jamais** : aucun e-mail ni webhook n'est envoyé, et l'application en production n'est ni arrêtée, ni verrouillée, ni modifiée.
4. **Contrôles de comparaison :**
   - **Volumes & dossiers montés :** Compare le nombre de fichiers et la taille totale en octets de chaque volume et dossier sauvegardé.
   - **PostgreSQL :** Compare le nombre exact de lignes de chaque table présente dans le dump SQL.
   - **MySQL / MariaDB :** Vérifie que chaque table du dump existe et que les tables remplies par le dump contiennent des lignes.
   - **SQLite, Redis/Valkey, MongoDB :** Restaurés et chargés, signalés comme *loaded, not compared* (la comparaison ligne par ligne n'est pas encore implémentée pour ces moteurs).
5. **Nettoyage automatique & balayage :** La copie jetable est supprimée dès la fin des contrôles — y compris en cas d'échec ou d'annulation. Un balayage en arrière-plan supprime toute copie résiduelle après un redémarrage inattendu. Si une copie ne peut pas être supprimée, le drill est marqué **failed** et déclenche une alerte.

:::caution[Tâches internes à la base & limites]
- **Planificateurs internes :** Les tâches stockées dans la base (`pg_cron`, événements MySQL) sont restaurées avec le dump et peuvent s'exécuter pendant le drill — planifiez les drills en heures creuses.
- **Volumes externes :** Les sauvegardes contenant des volumes Docker `external` sont refusées pour les restore drills (ainsi que pour *Restore as a new app*).
- **Démarrage applicatif :** Les restore drills vérifient la restauration et l'intégrité des données ; ils ne démarrent pas encore les conteneurs web ni ne testent les routes HTTP.
:::

## Drills manuels & planifiés

- **À la demande :** Ouvrez l'onglet **Backups** d'une application (ou **Data → Backups**), ouvrez le menu d'une sauvegarde et sélectionnez **Run restore drill** (avec choix optionnel d'un autre serveur prêt ; les sauvegardes en dossier serveur s'exécutent sur le serveur qui détient ce dossier).
- **Planifiés :** Activez une planification de drill avec la planification de sauvegarde de l'application. Les drills planifiés ne s'exécutent que lorsque les sauvegardes planifiées sont activées, au maximum une fois par `BACKUP_DRILL_MIN_INTERVAL_MINUTES` (`1440` minutes / 1 jour par défaut). Si Nitrobase était hors ligne, `BACKUP_DRILL_CATCH_UP` (`true` par défaut) rattrape un drill manqué au démarrage.
- **Résultats & alertes :** Chaque drill conserve son statut (`passed`, `warning` / *passed with warnings*, `failed` ou `cancelled`) et jusqu'à `BACKUP_DRILL_MAX_CHECKS` (`500`) contrôles individuels. `backup.drill_failed` notifie par défaut — y compris lorsqu'un drill planifié est refusé — tandis que `backup.drill_passed` est activable en option.

## Permissions, API REST & MCP

Les restore drills disposent de leur propre permission, `backup.drill` (qui requiert `backup.view`, `app.view` et `app.deploy` ; les bases autonomes requièrent en plus `database.manage`). Elle est incluse dans le rôle **Developer** et le préréglage **AI agent (operator)**, tout en maintenant `backup.restore` hors de l'API.

- `POST /api/v1/backups/{backupId}/drills` (`start_backup_drill`) — Lance un drill (`{ serverId? }`) ; retourne `{ drillId, deploymentId }`.
- `GET /api/v1/apps/{appId}/drills` (`list_backup_drills`) — Liste les restore drills d'une application et leurs résumés.
- `GET /api/v1/drills/{drillId}` (`get_backup_drill`) — Consulte le détail de tous les contrôles d'un drill (`archive`, `volume`, `path`, `database`, `table`, `cleanup`).

## Variables d'environnement

| Variable | Défaut | Description |
| :--- | :--- | :--- |
| `BACKUP_DRILL_MIN_INTERVAL_MINUTES` | `1440` | Intervalle minimal (minutes) entre deux restore drills planifiés (1 jour). |
| `BACKUP_DRILL_SPACE_FACTOR` | `4` | Espace disque libre requis en multiple de la taille de l'archive avant téléchargement. |
| `BACKUP_DRILL_HEADROOM_MB` | `1024` | Marge d'espace disque libre (MiB) conservée après les besoins du drill. |
| `BACKUP_DRILL_MAX_CHECKS` | `500` | Nombre maximal de contrôles individuels stockés par drill. |
| `BACKUP_DRILL_CATCH_UP` | `true` | Rattrape au démarrage un drill planifié manqué pendant une indisponibilité. |
