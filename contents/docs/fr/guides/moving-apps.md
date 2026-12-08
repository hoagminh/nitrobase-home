---
title: Déplacer des applications entre serveurs
description: Migrer des applications actives et des bases de données autonomes entre serveurs gérés avec vérification et retour arrière automatiques.
---

Besoin de passer à un VPS plus puissant, de changer de région ou de fournisseur d'hébergement ? Nitrobase peut déplacer n'importe quelle application déployée ou base de données autonome d'un serveur à un autre (permission `app.move`) avec un retour arrière automatique en cas d'échec.

## Comment fonctionne le déplacement d'une application

Ouvrez **Application → Paramètres → Déplacer vers un autre serveur**, sélectionnez le serveur cible prêt (ainsi qu'une destination de stockage hors site si nécessaire pour transférer l'archive de sauvegarde), puis lancez la tâche de déplacement :

1. **Vérification préalable et sauvegarde :** Nitrobase vérifie que le serveur cible est prêt et effectue une sauvegarde complète et cohérente de l'application (dump de base de données + volumes + `.env` chiffré + commit/version épinglé) sur le serveur source.
2. **Restauration sur la cible :** Restaure l'application sur le serveur cible avec **le même ID d'application, les mêmes données et les mêmes variables d'environnement**.
3. **Vérification de l'état de santé :** Démarre les conteneurs sur le serveur cible et attend que tous les contrôles de santé et de stabilité réussissent.
4. **Bascule et nettoyage :** Ce n'est qu'après confirmation que l'instance cible est saine que Nitrobase supprime l'ancienne copie du serveur source.

## Sécurité en cas d'échec

Si une étape échoue avant la bascule, Nitrobase supprime la copie partielle sur le serveur cible et redémarre l'application d'origine sur le serveur source sans la modifier.

## Domaines et DNS après le déplacement

- **Domaines gratuits `*.sslip.io` :** Mis à jour automatiquement pour pointer vers l'adresse IP du serveur cible.
- **Domaines personnalisés :** Le journal de la tâche de déplacement répertorie les enregistrements DNS exacts (A/CNAME) que vous devez mettre à jour chez votre fournisseur DNS pour pointer vers la nouvelle IP du serveur.
