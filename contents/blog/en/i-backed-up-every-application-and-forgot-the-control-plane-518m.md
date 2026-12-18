---
title: "I Backed Up Every Application and Forgot the Control Plane"
description: "I used to think my recovery plan was complete because every application had a backup.  The database..."
publishedAt: "2026-11-13"
author: "nitrobase"
category: "engineering"
tags:
  - "selfhosted"
  - "devops"
  - "backups"
  - "disasterrecovery"
coverImage: "https://media2.dev.to/dynamic/image/width=1000,height=420,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Farticles%2Ff8t0xvkqi7g3obmeieuh.png"
featured: false
draft: false
---

I used to think my recovery plan was complete because every application had a backup.

The database dumps were stored off-site. Volumes were archived. Retention rules were configured. I could point to a list of successful backup jobs and feel reasonably safe.

Then I asked a different question:

> What happens if the machine running the management panel disappears?

The applications may still be running on their VPSs, but the panel contains the map that explains how everything fits together:

- which servers exist and how to reach them;
- encrypted SSH keys and credentials;
- application environment variables;
- domains and routes;
- backup destinations and schedules;
- monitoring and notification settings;
- team membership and permissions;
- job and audit history.

Losing an application is one kind of failure. Losing the system that knows how every application is managed is another.

This is the problem behind **Nitrobase self-backup and control-plane recovery**.

Nitrobase has only recently launched and is still in **Beta**. The recovery workflow does not remove the need to test backups or document infrastructure. Its goal is narrower: make the panel itself a recoverable component rather than an undocumented single point of failure.

## Two different things need protection

An application backup and a control-plane backup answer different questions.

| Backup | The question it answers |
|---|---|
| Application backup | Can I recover this application's data and configuration? |
| Nitrobase self-backup | Can I recover the panel that knows about all servers and applications? |

The relationship looks like this:

```text
â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Nitrobase panel â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚ Servers Â· Apps Â· Secrets Â· Domains Â· Schedules      â”‚
â”‚ Monitoring Â· Teams Â· Jobs Â· Backup destinations     â”‚
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                         â”‚ manages
             â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
             â–¼                       â–¼
      Application VPS A       Application VPS B
      database + volumes      database + volumes
             â”‚                       â”‚
             â–¼                       â–¼
        app backup A             app backup B

             Panel state â”€â”€â”€â”€â”€â–º self-backup
```

If I keep only the two application backups, I still have the data. What I lose is the operational state required to manage it in the same way.

## What goes into the self-backup?

Nitrobase stores its desired state in PostgreSQL. The self-backup creates:

1. a `pg_dump` of the panel database;
2. a manifest describing the archive;
3. a compressed tar archive;
4. encryption of that archive using `ENCRYPTION_KEY`.

```text
PostgreSQL + manifest
          â”‚
          â–¼
      tar.gz archive
          â”‚
          â–¼  encrypt with ENCRYPTION_KEY
   *.tar.gz.enc + SHA-256 checksum
```

The encrypted file can be stored in the same backup destinations used by application backups, including S3-compatible storage, Cloudflare R2, Backblaze B2, or a server folder.

For disaster recovery, off-site storage matters. A backup located only on the failed panel server is not a recovery plan for that server.

## The backup file is deliberately not enough

The panel database contains encrypted SSH credentials, application secrets, and destination credentials. Nitrobase encrypts those values at rest using `ENCRYPTION_KEY`, and the self-backup archive is also protected by that key.

This creates an important recovery rule:

```text
encrypted backup + encryption key = recoverable state
encrypted backup âˆ’ encryption key = unreadable archive
```

The key must not be stored only on the same machine as the backup source.

My minimum recovery kit therefore contains:

- the latest encrypted self-backup;
- its SHA-256 checksum;
- the corresponding `ENCRYPTION_KEY`;
- the installation instructions or release version;
- access to the backup destination;
- a separate way to access the managed VPSs if recovery fails.

The self-backup protects the database. A separate copy of the key protects the ability to read it.

## A recovery timeline

Imagine the VPS running Nitrobase becomes unavailable, while the application servers remain online.

The recovery path is:

```text
Panel VPS fails
      â”‚
      â–¼
Install a fresh Nitrobase instance
      â”‚
      â–¼
Choose â€œRestore from a backupâ€ during setup
      â”‚
      â–¼
Upload archive + checksum + old ENCRYPTION_KEY
      â”‚
      â–¼
Verify â†’ decrypt â†’ import â†’ migrate â†’ re-encrypt
      â”‚
      â–¼
Restored panel starts PAUSED
      â”‚
      â–¼
Stop the old panel permanently, verify the new one
      â”‚
      â–¼
Confirm â€œThis database was moved â€” resume hereâ€
```

The restore process verifies the checksum before trusting the archive. It loads the SQL through an unprivileged database role, applies the migrations required by the installed Nitrobase version, and re-encrypts stored secrets for the new installation's key.

That last step is useful: restoring the old state does not require the new panel to continue using the old encryption key forever. The old key can be used to unlock the backup, then the imported secrets can be protected with the new installation's key.

## Why does the restored panel start paused?

This was the part of the design I initially underestimated.

A control panel is not only a database viewer. It actively runs jobs:

- scheduled backups;
- monitoring checks;
- automatic updates;
- deployment and recovery jobs;
- notification delivery.

If the original panel is still alive and a restored copy starts running the same schedules, two control planes may act on the same servers.

```text
                 â”Œâ”€â”€â”€â”€â–º backup job
Old panel â”€â”€â”€â”€â”€â”€â”€â”¤
                 â””â”€â”€â”€â”€â–º deploy/update
                         â–²
                         â”‚ same VPS
                 â”Œâ”€â”€â”€â”€â–º deploy/update
New panel â”€â”€â”€â”€â”€â”€â”€â”¤
                 â””â”€â”€â”€â”€â–º monitoring repair
```

This is a split-brain problem. Even if both panels contain identical data, their in-memory locks and schedulers are independent.

Nitrobase stores an instance identifier in the database and keeps a matching marker in the panel's data volume. After restoring the database on another machine, the identifiers do not match. The new panel therefore starts in a paused state:

- no scheduled jobs;
- no monitoring actions;
- no new deployment jobs;
- no attempt to manage the connected servers.

Only after the administrator stops the original installation and explicitly confirms the move does the restored panel resume control.

The pause is not an inconvenience in the recovery flow. It is the safety boundary that prevents recovery itself from creating a second incident.

## What happens to the running applications?

The applications live on their managed VPSs, not inside the Nitrobase panel container.

If only the panel server fails, existing application containers can continue running. What stops temporarily is centralized management, monitoring, and scheduled operations.

```text
Panel unavailable      âŒ deploys, schedules, monitoring
Application VPS        âœ… existing containers may keep running
Public application     âœ… remains available if its own server is healthy
```

This separation buys time, but it should not create complacency. A missed backup window, an unreported disk alert, or an application failure will remain unnoticed until the panel returns or another monitoring system detects it.

## Key rotation adds one more responsibility

Encryption keys should be rotatable, but old backups remain encrypted with the key that existed when they were created.

Suppose the key changes from `K1` to `K2`:

```text
older backups â”€â”€ encrypted with K1
new panel data â”€ encrypted with K2
newer backups â”€â”€ encrypted with K2
```

Deleting `K1` immediately makes the older recovery points unreadable.

Nitrobase supports previous encryption keys so old application archives and self-backups can still be decrypted during the retention period. The old key should remain available until every backup created with it has expired or been replaced.

Rotation therefore has two completion conditions:

1. current secrets have been re-encrypted successfully;
2. every retained backup is either readable with an available previous key or has aged out.

Changing a key is an event. Finishing a key rotation is a lifecycle.

## Backing up before upgrading the backup manager

Nitrobase also requires a self-backup before upgrading its own panel.

The upgrade sequence is:

```text
wait for active jobs
        â†“
mandatory self-backup
        â†“
pull and start the new panel version
        â†“
health check
   â†™          â†˜
healthy      failed
keep it      return to previous image
```

Returning to the previous image does not necessarily reverse a database migration. That is why the pre-upgrade self-backup remains necessary even when the container image can be rolled back.

Application version rollback and database recovery are different tools. The same is true for the control plane itself.

## A backup is not verified until recovery has been rehearsed

A green â€œbackup completedâ€ badge proves that a file was written. It does not prove that I possess the key, can access the destination from a new machine, understand the takeover step, or can restore within an acceptable time.

My practical test looks like this:

1. create a manual self-backup;
2. download the encrypted archive and record its checksum;
3. verify that the encryption key exists outside the panel server;
4. install a temporary Nitrobase instance;
5. restore the archive without resuming server control;
6. confirm that servers, applications, domains, and schedules are present;
7. remove the temporary recovery instance.

The paused state makes this kind of inspection safer because the restored panel does not immediately begin operating the real infrastructure.

## The problem this feature is trying to solve

Self-hosting often concentrates knowledge in a collection of files, secrets, and one administrator's memory. A management panel makes that knowledge easier to use, but it also becomes state that needs its own recovery path.

The Nitrobase self-backup is meant to preserve that operational map. The checksum detects a damaged or incorrect archive. Encryption protects the stored credentials. The separate key requirement prevents the archive from becoming a plaintext bundle of infrastructure secrets. The paused restore prevents two panels from managing the same servers.

None of those mechanisms replaces a recovery rehearsal.

But together they answer the question I had originally forgotten to ask:

> If the tool responsible for restoring everything else disappears, how do I restore the tool?

Nitrobase source code: [https://github.com/AydenGroup/nitrobase](https://github.com/AydenGroup/nitrobase)
