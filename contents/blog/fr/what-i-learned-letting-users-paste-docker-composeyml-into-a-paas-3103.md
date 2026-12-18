---
title: "Ce que j'ai appris en laissant les utilisateurs coller un docker-compose.yml dans un PaaS"
description: "Prendre en charge des fichiers Docker Compose personnalisés semblait simple au premier abord : laisser l'utilisateur coller un..."
publishedAt: "2026-11-12"
author: "nitrobase"
category: "engineering"
tags:
  - "docker"
  - "selfhosted"
  - "devops"
  - "security"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Ftrofaslqzhflg25uk97q.png"
featured: false
draft: false
---

Prendre en charge des fichiers Docker Compose personnalisés semblait simple quand j'y ai pensé pour la première fois :

1. laisser l'utilisateur coller un `docker-compose.yml` ;
2. l'enregistrer sur le VPS ;
3. exécuter `docker compose up -d` ;
4. fêter ça. 🎉

Le problème, c'est qu'un fichier Compose n'est pas qu'une simple liste de conteneurs.

Il peut monter le système de fichiers de l'hôte, rejoindre le réseau de l'hôte, accéder à des périphériques, ajouter des capacités Linux, réutiliser le réseau d'une autre application, publier des ports arbitraires ou monter le socket Docker — ce qui revient concrètement à prendre le contrôle de l'hôte Docker.

Le véritable flux de travail ne peut donc pas être celui-ci :

```text
Compose file ──────────────────────────► Docker daemon
```

Il faut une frontière au milieu :

```text
Compose file
     │
     ▼
┌──────────────────────────────┐
│ Parse → Normalize → Inspect  │
│ Transform → Resolve → Check  │
└──────────────────────────────┘
     │                    │
     │ accepted           └────► refused with a reason
     ▼
Docker daemon
```

C'est précisément le problème auquel répond la **politique de sécurité Compose** dans Nitrobase.

Nitrobase vient tout juste d'être lancé et est encore en **Bêta**. Cette politique n'est pas un bac à sable pour conteneurs et ne rend pas des images arbitraires dignes de confiance. Son rôle, plus ciblé, est d'empêcher qu'un fichier Compose collé ou issu d'une source externe ne franchisse discrètement les frontières d'infrastructure que Nitrobase est censé protéger.

## Le fichier d'apparence innocente

Prenons cette application simplifiée :

```yaml
services:
  web:
    image: example/app:latest
    ports:
      - "8080:8080"
    volumes:
      - ./data:/app/data
```

Elle comporte un service, un port public et un répertoire de données local. Rien de surprenant ici.

Comparons maintenant avec ceci :

```yaml
services:
  web:
    image: example/app:latest
    privileged: true
    network_mode: host
    volumes:
      - /:/host
      - /var/run/docker.sock:/var/run/docker.sock
```

Les deux fichiers sont des fichiers Compose valides. Leurs conséquences sont totalement différentes.

Le second service peut voir le système de fichiers de l'hôte, communiquer directement avec Docker, contourner l'isolation réseau normale et s'exécuter avec des privilèges élevés. Si une plateforme traite ces deux fichiers comme des entrées tout aussi banales, elle délègue la sécurité du serveur au premier fichier Compose venu.

## Ma règle de base : aucune exception pour le Compose personnalisé

Nitrobase prend en charge deux grandes sources de fichiers Compose :

- des modèles d'applications maintenus ;
- un fichier personnalisé collé par le propriétaire du serveur.

Les modèles maintenus peuvent parfois nécessiter une permission élevée. Lorsque c'est le cas, cette permission doit être explicitement déclarée dans le modèle, accompagnée d'une justification, affichée sous forme d'avertissement et confirmée avant le déploiement.

Le Compose personnalisé est différent. Il ne bénéficie d'aucune liste blanche cachée.

La section de sécurité reste vide, de sorte que les capacités suivantes sont refusées :

| Capacité Compose | Pourquoi elle nécessite un contrôle strict |
|---|---|
| `privileged: true` | Supprime une grande partie de la frontière d'isolation du conteneur |
| Montage du socket Docker | Donne au conteneur le contrôle du démon Docker |
| `network_mode: host` | Contourne le réseau isolé de l'application |
| Espaces de noms PID/IPC/UTS de l'hôte | Expose l'état des processus ou des espaces de noms au niveau de l'hôte |
| `cap_add` et `devices` | Ajoute des capacités noyau ou un accès direct aux périphériques |
| Chemins hôtes hors du dossier de l'application | Permet à une application de lire ou modifier des données de l'hôte qui ne lui appartiennent pas |
| Réseaux et volumes externes | Peut franchir les frontières de propriété entre applications |

C'est volontairement restrictif. Un PaaS ne peut pas promettre l'isolation des applications tout en acceptant silencieusement une configuration qui la supprime.

## Les ports publiés sont transformés, pas copiés

Un fichier Compose collé peut contenir :

```yaml
ports:
  - "8080:8080"
```

Nitrobase supprime les ports publiés ordinaires du fichier Compose généré pour l'application. Le trafic HTTP est routé via Traefik en utilisant le service et le port de conteneur sélectionnés lors de la configuration.

```text
Internet
   │
   ▼
Traefik :443
   │  route: app.example.com
   ▼
web:8080 on a private Docker network
```

Cela évite d'ouvrir pour chaque application un point d'entrée public indépendant à côté de la route gérée par le domaine.

Lorsqu'une application a réellement besoin d'un port TCP brut — par exemple pour une connexion à une base de données —, ce port doit être déclaré et activé explicitement. Nitrobase vérifie alors les ports réservés, les ports déjà utilisés par une autre application et les ports déjà en écoute sur le serveur.

La distinction est utile :

```text
“The Compose file contains a port”
                 ≠
“That port should be exposed on the public host”
```

## Les chemins relatifs doivent rester relatifs à l'application

Les montages bind relatifs sont pratiques :

```yaml
volumes:
  - ./config:/app/config:ro
  - ./data:/app/data
```

Nitrobase ancre ces chemins à l'intérieur du dossier propre à l'application. Tout chemin qui s'en échappe avec `..` est rejeté.

```yaml
# refused
volumes:
  - ../../another-app/data:/app/data
```

La vérification doit aussi tenir compte des liens symboliques. Un chemin peut donner l'impression de rester dans le répertoire de l'application alors qu'un lien symbolique sur l'hôte pointe ailleurs.

C'est pourquoi Nitrobase vérifie la politique à deux reprises :

1. sur le modèle Compose source avant le déploiement ;
2. sur le modèle entièrement résolu par `docker compose config --format json`, puis en vérifiant les sources des montages bind sur le serveur.

```text
./data ──► /opt/apps/my-app/data          ✅
./data ──► symlink ──► /etc               ❌
```

Une simple inspection textuelle ne suffit pas lorsque le chemin final dépend du système de fichiers cible.

## Les labels réservés n'appartiennent pas à l'application

Le routage Traefik repose sur les labels Docker. Si des applications personnalisées pouvaient définir les mêmes labels réservés que ceux utilisés par Nitrobase, elles pourraient interférer avec le routage destiné à une autre application.

Pour cette raison, les labels relevant d'espaces de noms réservés comme `traefik.*` et `com.docker.*` sont supprimés. Nitrobase génère sa propre configuration de routage à partir des domaines définis dans le panneau.

```yaml
labels:
  # removed from custom Compose
  - traefik.http.routers.catch-all.rule=HostRegexp(`{host:.+}`)
```

L'application garde le contrôle de ses propres labels applicatifs. Elle ne contrôle pas le plan de routage de la plateforme.

## Pourquoi vérifier le YAML une seule fois ne suffit pas

Compose prend en charge l'interpolation de variables d'environnement, plusieurs syntaxes pour un même paramètre et une étape de résolution qui modifie la structure du document.

Par exemple :

```yaml
volumes:
  - ${DATA_PATH}:/app/data
```

La sécurité de ce montage dépend de la valeur de `DATA_PATH`, et non du texte visible à côté de `volumes`.

Une vérification fiable doit donc examiner à la fois l'intention et le résultat :

```text
Raw YAML
   │
   ├─► reject unsafe fields and interpolation locations
   │
   ▼
Resolved Compose model
   │
   ├─► verify the final networks, mounts, namespaces and ports
   │
   ▼
Host filesystem checks
```

Nitrobase réexécute la politique au moment du déploiement sur le modèle JSON résolu par Docker Compose. Cette seconde passe n'est pas redondante : elle détecte ce que la première représentation ne rend pas toujours évident.

## La politique apporte aussi de petits ajustements opérationnels

La sécurité ne consiste pas uniquement à bloquer des privilèges dangereux.

Si un service de longue durée n'a pas de politique de redémarrage, Nitrobase en ajoute une afin que le conteneur redémarre après un redémarrage du VPS. Un service ponctuel de migration ou d'initialisation doit déclarer explicitement :

```yaml
restart: "no"
```

Sans cela, un conteneur d'initialisation censé ne s'exécuter qu'une seule fois risquerait d'être relancé en boucle.

L'aperçu du déploiement signale les transformations effectuées, comme les ports supprimés, les labels réservés retirés ou l'ajout d'une politique de redémarrage. Je veux que ces modifications soient visibles plutôt que de réécrire silencieusement l'infrastructure de l'utilisateur.

## Ce que la politique ne peut pas garantir

Cette frontière est importante, mais elle a ses limites.

Un fichier Compose accepté peut toujours déployer :

- une image présentant une vulnérabilité logicielle ;
- une application qui divulgue ses propres secrets ;
- une base de données configurée avec un mot de passe faible ;
- un service qui consomme trop de CPU ;
- une image dont le point d'entrée télécharge et exécute du code non fiable.

La politique contrôle la façon dont les conteneurs interagissent avec l'hôte et la plateforme. Elle ne prouve pas que le logiciel exécuté à l'intérieur de ces conteneurs est sûr.

```text
Compose policy protects the infrastructure boundary.
Image trust protects the software supply chain.
Application security protects the data and users.
```

Il s'agit de couches complémentaires, pas de garanties interchangeables.

## Ma liste de contrôle avant d'accepter un Compose personnalisé

Lorsque je passe ce flux de travail en revue, voici les questions auxquelles je reviens toujours :

- Le service peut-il monter le socket Docker ?
- Un chemin de montage bind peut-il s'échapper du dossier de l'application ?
- Peut-il rejoindre le réseau de l'hôte ou celui d'une autre application ?
- Peut-il publier un port sans décision explicite ?
- Peut-il outrepasser les labels de routage de la plateforme ?
- L'interpolation peut-elle masquer la valeur finale d'un champ sensible pour la sécurité ?
- Le modèle Compose résolu est-il vérifié à nouveau avant l'exécution ?
- Les transformations automatiques sont-elles affichées à l'utilisateur ?

Cette liste de contrôle est moins enthousiasmante qu'un bouton de déploiement en un clic, mais c'est elle qui rend ce bouton possible.

## Le problème que cette fonctionnalité cherche à résoudre

La prise en charge du Compose personnalisé est précieuse car elle permet aux utilisateurs d'apporter des applications qui ne sont pas encore disponibles sous forme de modèles. Mais la flexibilité sans frontière transforme le VPS en un shell root partagé exprimé en YAML.

La politique de Nitrobase tente de préserver les deux aspects :

```text
Bring your own application     ✅
Bring arbitrary host control   ❌
```

Elle fait toujours partie de Nitrobase Bêta. Compose couvre une large surface, Docker évolue, et des fichiers inhabituels rencontrés en conditions réelles continueront de révéler des cas nécessitant des messages d'erreur plus clairs ou des vérifications supplémentaires.

Le principe, lui, ne devrait pas changer :

> Une plateforme de déploiement doit comprendre l'infrastructure qu'elle s'apprête à exécuter — et non se contenter de la transmettre à Docker en croisant les doigts.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
