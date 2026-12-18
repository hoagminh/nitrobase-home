---
title: "TRAEFIK DEFAULT CERT n'est pas un message d'erreur : diagnostiquer le DNS et le TLS sur un VPS"
description: "Presque toute personne ayant déjà auto-hébergé une application derrière Traefik a déjà vu le même écran dans son navigateur..."
publishedAt: "2026-11-24"
author: "nitrobase"
category: "engineering"
tags:
  - "devops"
  - "selfhosted"
  - "networking"
  - "tls"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Fx37p6kqx1rz9k7d621au.png"
featured: false
draft: false
---

Presque toute personne ayant déjà auto-hébergé une application derrière Traefik a déjà vu le même écran dans son navigateur :

```text
Your connection is not private
NET::ERR_CERT_AUTHORITY_INVALID
Issuer: TRAEFIK DEFAULT CERT
```

Le navigateur vous indique que le certificat n'est pas fiable. Il ne vous explique pas *pourquoi* Let's Encrypt n'a pas réussi à en émettre un.

Peut-être que le domaine n'a pas encore d'enregistrement DNS. Peut-être que l'enregistrement `A` pointe vers le bon VPS, tandis qu'un enregistrement `AAAA` oublié pointe encore vers un ancien serveur. Peut-être que le port `443` est bloqué par un pare-feu. Peut-être que le domaine passe par un Cloudflare Tunnel, où un enregistrement `A` n'a aucun sens. Ou peut-être que le certificat a bien été émis, mais par l'autorité de certification de staging de Let's Encrypt.

Lorsqu'on se contente d'afficher un badge rouge générique « Échec HTTPS », tous ces problèmes semblent identiques.

C'est précisément ce problème que résout le **diagnostic de domaine et TLS** dans Nitrobase.

Nitrobase vient tout juste d'être lancé et est encore en **Bêta**. Son registre de vérificateurs de domaine ne remplace pas un monitoring externe complet de disponibilité, et il ne peut pas corriger les enregistrements DNS chez votre bureau d'enregistrement. Son rôle est plus ciblé : sonder l'état réel du DNS et du TLS afin qu'un auto-hébergeur puisse voir en quelques secondes *quelle couche* pose problème au lieu de deviner.

## Séparer le DNS, le Tunnel et le TLS en vérifications indépendantes

Une route de domaine dans Nitrobase passe par un petit registre de vérificateurs (`dns`, `tunnel`, `cert`), où chaque vérificateur indique s'il s'applique ou non à une route donnée :

| Vérificateur | Quand il s'exécute | Ce qu'il vérifie |
|---|---|---|
| `dns` | Routes publiques du VPS (`!viaTunnel`) | Résout les enregistrements `A` (IPv4) et `AAAA` (IPv6) et les compare aux IP publiques du serveur |
| `tunnel` | Routes Cloudflare Tunnel (`viaTunnel`) | Rapporte l'état en direct du connecteur `cloudflared` au lieu d'attendre un enregistrement `A` du VPS |
| `cert` | Toute route avec HTTPS activé | Effectue un handshake TLS en direct sur le port `443` et inspecte le certificat du pair |

Cette séparation via `appliesTo` évite une fausse alerte fréquente. Un domaine routé via Cloudflare Tunnel utilise un CNAME vers la périphérie (edge) de Cloudflare : il ne pointera jamais vers l'IP publique du VPS. Exécuter une vérification classique d'enregistrement `A` sur un nom d'hôte en tunnel afficherait en permanence une fausse erreur de « non-concordance DNS » ; Nitrobase remplace donc la vérification `dns` par `tunnel` (`connected`, `connecting`, `failing`, `stopped`).

## Le piège de l'enregistrement `AAAA` obsolète (`dns_partial`)

L'un des échecs Let's Encrypt les plus sournois survient lors de la migration d'un domaine d'un ancien hébergeur vers un nouveau VPS.

Vous mettez à jour l'enregistrement `A` avec la nouvelle adresse IPv4. Vous exécutez `ping app.example.com` depuis votre ordinateur portable et vous voyez la nouvelle IP. Tout semble correct — et pourtant l'émission du certificat ACME continue d'échouer.

Le coupable est souvent un ancien enregistrement `AAAA` (IPv6) oublié chez le registrar. Let's Encrypt privilégie l'IPv6 lorsqu'un enregistrement `AAAA` existe : le challenge HTTP-01 atteint alors l'ancien serveur pendant que votre `ping` IPv4 atteint le nouveau.

Nitrobase résout IPv4 et IPv6 en parallèle (`dns.resolve4` et `dns.resolve6`) et compare *chaque* adresse renvoyée aux IP publiques connues du VPS :

```text
Resolved DNS records vs. VPS public IPs:
  - 0 records returned            -> error:   dns_no_record
  - All records match server IPs  -> ok:      dns_ok
  - Some match, some don't        -> warning: dns_partial  (classic stale AAAA / old IP!)
  - None match server IPs         -> error:   dns_mismatch (shows resolved vs. expected)
```

Remonter `dns_partial` avec à la fois la liste résolue et le sous-ensemble correspondant transforme un mystère de trente minutes en une correction de dix secondes.

## Pourquoi la sonde TLS utilise délibérément `rejectUnauthorized: false`

Si vous testez HTTPS avec un `fetch("https://app.example.com")` standard ou un `tls.connect()` strict, Node lève une erreur de handshake opaque dès qu'un certificat est auto-signé ou expiré. Vous apprenez que le TLS a échoué, mais vous perdez l'accès au certificat lui-même.

Le `certChecker` de Nitrobase ouvre un socket `tls.connect()` brut sur le port `443` avec le SNI (`servername`) défini sur le nom d'hôte et `rejectUnauthorized: false` — strictement pour inspecter le certificat en lecture seule, jamais pour envoyer des requêtes applicatives ou des identifiants :

```text
tls.connect({ host, port: 443, servername, rejectUnauthorized: false })
        |
        v
Read socket.getPeerCertificate() + socket.authorized
        |
        +--> validTo < now                           -> error:   cert_expired
        +--> !authorized && /TRAEFIK DEFAULT CERT/   -> error:   cert_default
        +--> !authorized (other issuer/error)        -> error:   cert_untrusted
        +--> /STAGING|Fake LE/i.test(issuer)         -> warning: cert_staging
        +--> expires within warningDays              -> warning: cert_expiring
        +--> authorized & healthy                    -> ok:      cert_ok
```

Cette simple distinction entre `cert_default` et `cert_untrusted` fait gagner un temps précieux :

- **`cert_default` (`TRAEFIK DEFAULT CERT`) :** Traefik est joignable sur le port `443`, ce qui signifie que votre pare-feu et votre routage fonctionnent — ACME n'a simplement pas encore terminé d'émettre (ou n'a pas pu valider) le certificat Let's Encrypt.
- **`cert_untrusted` :** Autre chose a répondu sur le port `443` (un proxy mal configuré, un certificat d'origine auto-signé ou un mauvais hôte).
- **`cert_unreachable` :** La connexion TCP/TLS a expiré ou a été entièrement refusée — vérifiez les règles de pare-feu sur le port `443` ou assurez-vous que Traefik est bien démarré.
- **`cert_staging` :** HTTPS semble fonctionner dans certains outils, mais le certificat provient de l'autorité de staging de Let's Encrypt (`Fake LE`) et les navigateurs le rejetteront.
- **`cert_expiring` :** Le certificat est valide aujourd'hui, mais approche de sa date d'expiration — ce qui vous avertit à l'avance si le renouvellement automatique a cessé de fonctionner.

## Tester un vrai HTTPS avant d'acheter un domaine

Parfois, vous souhaitez simplement déployer une application sur un VPS tout neuf et vérifier le bon fonctionnement du HTTPS de bout en bout sans passer d'abord par un bureau d'enregistrement.

Nitrobase prend en charge des fournisseurs DNS wildcard sans configuration (`sslip.io` pour IPv4/IPv6 et `nip.io` pour IPv4), transformant automatiquement une IP de serveur comme `203.0.113.10` en un nom d'hôte résolvable (`my-app.203-0-113-10.sslip.io`). En combinant cela avec une vraie adresse e-mail ACME (`ACME_EMAIL`, avec repli sur l'e-mail du compte administrateur plutôt que sur des domaines fictifs comme `example.com` que Let's Encrypt rejette), vous pouvez tester immédiatement de vrais certificats TLS sur un serveur flambant neuf.

## Ce que les vérifications de domaine ne peuvent toujours pas voir

La propagation DNS est mondiale et mise en cache par les résolveurs récursifs. Une vérification exécutée depuis le plan de contrôle de Nitrobase voit ce que *son* résolveur voit — votre FAI local ou les serveurs de validation multi-perspectives de Let's Encrypt peuvent encore conserver un enregistrement en cache pendant quelques minutes.

De même, `certChecker` vérifie le certificat présenté sur le port `443`, et non si le conteneur applicatif derrière Traefik renvoie bien un code HTTP `200` (ce qui relève des health checks applicatifs).

## Ma checklist quand HTTPS refuse de s'émettre sur un VPS

- [ ] Les enregistrements `A` *et* `AAAA` pointent-ils tous les deux exclusivement vers ce VPS (aucun enregistrement IPv6 résiduel) ?
- [ ] Le domaine est-il routé via Cloudflare Tunnel plutôt que par des ports publics directs ?
- [ ] Le port `443` (et le port `80` pour les challenges HTTP-01) est-il ouvert sur l'hôte et dans le pare-feu cloud ?
- [ ] Traefik renvoie-t-il `TRAEFIK DEFAULT CERT` (ACME en attente ou en échec), ou un autre service répond-il ?
- [ ] Le compte ACME est-il configuré avec une véritable adresse e-mail (et non une adresse fictive) ?
- [ ] Le certificat émis provient-il bien de l'environnement de production de Let's Encrypt plutôt que du staging `Fake LE` ?
- [ ] Remarquerez-vous *avant* l'expiration si le renouvellement échoue dans 60 jours ?

De bons diagnostics ne rendent pas le TLS magique. Ils remplacent simplement « connexion non privée » par la raison exacte afin que vous sachiez quel écran ouvrir ensuite.

Code source de Nitrobase : [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
