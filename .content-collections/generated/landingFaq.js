
export default {
  "en": {
    "faqItems": [
      {
        "id": "faq-1",
        "question": "What is Nitrobase and how is it licensed?",
        "answer": "Nitrobase is a fair-source (FSL-1.1-ALv2, converting automatically to Apache 2.0 two years after each release), self-hosted PaaS and BaaS control panel. You can use, modify, and self-host it freely for personal, company, or client projects. It ships first-class templates for Supabase, Appwrite, PocketBase, standalone databases (PostgreSQL, MySQL, MariaDB, Valkey, MongoDB), n8n, Plausible, Umami, and RustFS, alongside Git deployments (Dockerfile, Railpack, Static), Custom Compose, REST API, and an MCP server for AI agents."
      },
      {
        "id": "faq-2",
        "question": "What operating systems, VPS providers, and specs are required?",
        "answer": "The VPS install script and guided server bootstrap support Ubuntu and Debian (amd64 or arm64) from any provider (Hetzner, DigitalOcean, Vultr, Linode, AWS, GCP, OVH, bare-metal, etc.), and the official Docker installer image (ghcr.io/aydengroup/nitrobase-installer:latest) runs on any OS with Docker. The panel and its Postgres use ~300 MB RAM and 1 GB disk; we recommend at least 2 GB RAM and 5 GB free disk (a full Supabase stack uses 1–1.5 GB RAM; add a 2 GB swap file on small VPS nodes)."
      },
      {
        "id": "faq-3",
        "question": "What is included in the self-hosted Supabase template?",
        "answer": "Nitrobase deploys tested monthly supabase/supabase releases (v1.YY.MM) with PostgreSQL + pgvector, Supavisor pooler, Kong Gateway, GoTrue Auth, PostgREST, Realtime, Storage, Edge Functions, and Studio. Every demo secret is replaced with generated credentials—including asymmetric ES256 API keys on v1.26.04+—and the built-in Supabase plugin adds Edge Function management, encrypted function secrets, an audited SQL runner, and storage metadata repair."
      },
      {
        "id": "faq-4",
        "question": "How does Cloud Sync work with Supabase Cloud and Appwrite Cloud?",
        "answer": "Nitrobase supports one-off import (cloud to self-hosted) and export (self-hosted to an empty cloud project) for both Supabase Cloud and Appwrite Cloud. For Supabase, it connects over TLS verify-full to copy your database, storage files via rclone, edge functions, and pg_cron jobs (paused by default so old URLs are not called). For Appwrite, it preserves your Project ID and copies users, teams, databases, storage, function settings, and platforms."
      },
      {
        "id": "faq-5",
        "question": "How does Nitrobase secure secrets, Compose files, and backups?",
        "answer": "All stored secrets (SSH keys, app env vars, database passwords, destination keys) are encrypted at rest using authenticated AES-256-GCM with HKDF-SHA256 (Format v3) and support atomic ENCRYPTION_KEY rotation with ENCRYPTION_KEY_PREVIOUS fallback. Every Compose file passes strict security checks (no host escapes, privileged containers, or reserved labels/networks). App backups (.tar.zst with encrypted env.enc) and OpenSSL AES-256-CBC self-backups upload via rclone to S3, R2, B2, or a local folder, protected by a one-time SETUP_TOKEN, 2FA, RBAC, and Split-Brain Guard."
      },
      {
        "id": "faq-6",
        "question": "Can I publish apps without opening ports 80 and 443?",
        "answer": "Yes. Nitrobase natively supports Cloudflare Tunnel using only the tunnel connector token—never calling the Cloudflare API. Tunnel traffic is isolated on a private Docker network (nitrobase-tunnel, 172.31.254.0/29) routed to Traefik's private entrypoint (http://nitrobase-traefik:8081). With Tunnel-Only mode enabled, ports 80 and 443 can stay completely blocked on your VPS firewall."
      },
      {
        "id": "faq-7",
        "question": "How does moving an app between servers work?",
        "answer": "Under App → Settings → Move to another server, Nitrobase takes a consistent backup on the source server, restores the app with the same app ID, data, and environment on the target server, waits for full health and stability verification, and only then removes the old copy. Free *.sslip.io domains follow automatically (custom domains list the exact DNS records to update), and any failure deletes the target copy and restarts the original app untouched."
      },
      {
        "id": "faq-8",
        "question": "Can AI coding agents like Claude Code or Cursor manage Nitrobase?",
        "answer": "Yes. Nitrobase exposes a stateless Streamable HTTP MCP server at /api/mcp authenticated with scoped nbk_... bearer tokens. Every non-streaming /api/v1 operation is automatically exposed as an MCP tool with read-only/destructive safety hints, dedicated AI agent (read-only) and AI agent (operator) token presets, copyable Claude Code & Cursor snippets in Settings → API tokens, rate limiting, and full audit logging tagged channel: mcp."
      },
      {
        "id": "faq-9",
        "question": "What is the difference between Verify Archive and a Restore Drill?",
        "answer": "Verify Archive downloads a backup and checks its SHA-256 hash and every member against manifest.json—proving the file is intact, not that it actually restores. A Restore Drill (run on demand or on a schedule) restores the backup into a hidden throwaway copy, starts only the database service (never web, worker, or cron services, so your live app is untouched and sends no emails or webhooks), compares volume/folder file counts and bytes plus Postgres table row counts (and MySQL/MariaDB table checks), then removes the copy automatically and alerts you on backup.drill_failed."
      }
    ]
  },
  "vi": {
    "faqItems": [
      {
        "id": "faq-1",
        "question": "Nitrobase là gì và sử dụng giấy phép nào?",
        "answer": "Nitrobase là bảng điều khiển PaaS & BaaS tự lưu trữ theo mô hình fair source (FSL-1.1-ALv2, tự động chuyển sang Apache 2.0 sau 2 năm kể từ mỗi bản phát hành). Bạn được tự do sử dụng, chỉnh sửa và tự lưu trữ cho dự án cá nhân, công ty hoặc khách hàng. Hệ thống tích hợp sẵn template cho Supabase, Appwrite, PocketBase, cơ sở dữ liệu độc lập (PostgreSQL, MySQL, MariaDB, Valkey, MongoDB), n8n, Plausible, Umami và RustFS, cùng triển khai Git (Dockerfile, Railpack, Static), Custom Compose, REST API và máy chủ MCP cho AI agent."
      },
      {
        "id": "faq-2",
        "question": "Yêu cầu hệ điều hành, nhà cung cấp VPS và cấu hình phần cứng là gì?",
        "answer": "Script cài đặt VPS và trình khởi tạo hỗ trợ Ubuntu và Debian (amd64 hoặc arm64) trên mọi nhà cung cấp (Hetzner, DigitalOcean, Vultr, Linode, AWS, GCP, OVH, máy chủ vật lý...), còn Docker installer image chính thức (ghcr.io/aydengroup/nitrobase-installer:latest) chạy trên mọi hệ điều hành có Docker. Bản thân panel và Postgres chỉ dùng ~300 MB RAM và 1 GB đĩa; khuyến nghị tối thiểu 2 GB RAM và 5 GB đĩa trống (một cụm Supabase đầy đủ dùng 1–1,5 GB RAM; nên thêm 2 GB swap trên VPS nhỏ)."
      },
      {
        "id": "faq-3",
        "question": "Template Supabase tự lưu trữ bao gồm những gì?",
        "answer": "Nitrobase triển khai các bản phát hành hàng tháng đã kiểm thử của supabase/supabase (v1.YY.MM) gồm PostgreSQL + pgvector, Supavisor, Kong Gateway, GoTrue Auth, PostgREST, Realtime, Storage, Edge Functions và Studio. Mọi khóa mẫu đều được thay bằng bí mật tự sinh — gồm cả khóa bất đối xứng ES256 từ v1.26.04+ — và plugin Supabase tích hợp cho phép quản lý Edge Functions, bí mật function mã hóa, chạy SQL có kiểm toán và sửa siêu dữ liệu Storage."
      },
      {
        "id": "faq-4",
        "question": "Tính năng Cloud Sync với Supabase Cloud và Appwrite Cloud hoạt động ra sao?",
        "answer": "Nitrobase hỗ trợ nhập (từ cloud về self-hosted) và xuất (từ self-hosted lên dự án cloud trống) cho cả Supabase Cloud lẫn Appwrite Cloud. Với Supabase, hệ thống kết nối qua TLS verify-full để sao chép cơ sở dữ liệu, tệp Storage bằng rclone, Edge Functions và tác vụ pg_cron (mặc định tạm dừng để tránh gọi nhầm địa chỉ cũ). Với Appwrite, hệ thống giữ nguyên Project ID và sao chép người dùng, đội ngũ, database, storage, cấu hình function và platforms."
      },
      {
        "id": "faq-5",
        "question": "Nitrobase bảo vệ bí mật, file Compose và bản sao lưu như thế nào?",
        "answer": "Mọi bí mật lưu trữ (khóa SSH, biến môi trường, mật khẩu DB, khóa kho sao lưu) đều được mã hóa xác thực AES-256-GCM với HKDF-SHA256 (Format v3) và hỗ trợ xoay khóa ENCRYPTION_KEY kèm dự phòng ENCRYPTION_KEY_PREVIOUS. Mọi file Compose đều đi qua chính sách bảo mật nghiêm ngặt (chặn thoát thư mục, container privileged và nhãn/mạng dành riêng). Bản sao lưu app (.tar.zst chứa env.enc mã hóa) và tự sao lưu OpenSSL AES-256-CBC tải qua rclone lên S3, R2, B2 hoặc thư mục máy chủ, bảo vệ bởi SETUP_TOKEN dùng một lần, 2FA, RBAC và cơ chế chống Split-Brain."
      },
      {
        "id": "faq-6",
        "question": "Tôi có thể xuất bản ứng dụng mà không cần mở cổng 80 và 443 không?",
        "answer": "Có. Nitrobase tích hợp sẵn Cloudflare Tunnel chỉ cần token kết nối — không bao giờ gọi API Cloudflare. Lưu lượng tunnel được cô lập trên mạng Docker riêng (nitrobase-tunnel, 172.31.254.0/29) trỏ tới cổng riêng của Traefik (http://nitrobase-traefik:8081). Khi bật chế độ Tunnel-Only, bạn có thể khóa hoàn toàn cổng 80 và 443 trên tường lửa VPS."
      },
      {
        "id": "faq-7",
        "question": "Quy trình di chuyển ứng dụng giữa các máy chủ diễn ra như thế nào?",
        "answer": "Tại App → Settings → Move to another server, Nitrobase tạo bản sao lưu nhất quán trên máy chủ nguồn, khôi phục lên máy chủ đích với cùng App ID, dữ liệu và biến môi trường, chờ kiểm tra sức khỏe và độ ổn định hoàn tất rồi mới gỡ bản cũ. Tên miền miễn phí *.sslip.io tự cập nhật theo máy mới (tên miền riêng hiển thị chính xác bản ghi DNS cần đổi), và nếu có lỗi, hệ thống xóa bản đích và khởi động lại app gốc nguyên vẹn."
      },
      {
        "id": "faq-8",
        "question": "Các AI coding agent như Claude Code hay Cursor có thể điều khiển Nitrobase không?",
        "answer": "Có. Nitrobase tích hợp sẵn máy chủ MCP Streamable HTTP stateless tại /api/mcp xác thực bằng Bearer token nbk_... phân quyền. Mọi endpoint /api/v1 (trừ stream SSE) đều tự động thành công cụ MCP có nhãn an toàn read-only/destructive, kèm preset AI agent (read-only) và AI agent (operator), đoạn cấu hình sao chép nhanh cho Claude Code & Cursor trong Settings → API tokens, rate limit và nhật ký kiểm toán gắn nhãn channel: mcp."
      },
      {
        "id": "faq-9",
        "question": "Verify Archive khác gì với Restore Drill (Diễn tập khôi phục)?",
        "answer": "Verify Archive tải bản sao lưu về và kiểm tra mã băm SHA-256 cùng từng tệp theo manifest.json — chỉ chứng minh tệp không hỏng chứ chưa chứng minh khôi phục được. Restore Drill (chạy thủ công hoặc theo lịch) khôi phục thực sự vào một bản sao tạm ẩn, chỉ khởi động dịch vụ database (không chạy web, worker hay cron nên ứng dụng thật hoàn toàn không bị ảnh hưởng và không gửi nhầm email/webhook), đối chiếu số tệp/byte của volume và thư mục cùng số dòng bảng Postgres (và kiểm tra bảng MySQL/MariaDB), sau đó tự dọn sạch bản sao và cảnh báo qua sự kiện backup.drill_failed."
      }
    ]
  },
  "de": {
    "faqItems": [
      {
        "id": "faq-1",
        "question": "Was ist Nitrobase und unter welcher Lizenz steht es?",
        "answer": "Nitrobase ist ein selbst gehostetes Fair-Source-PaaS- und BaaS-Control-Panel (FSL-1.1-ALv2, das zwei Jahre nach jedem Release automatisch in Apache 2.0 übergeht). Sie können es für persönliche, geschäftliche oder Kundenprojekte frei nutzen, anpassen und selbst hosten. Es bietet erstklassige Vorlagen für Supabase, Appwrite, PocketBase, eigenständige Datenbanken (PostgreSQL, MySQL, MariaDB, Valkey, MongoDB), n8n, Plausible, Umami und RustFS sowie Git-Deployments (Dockerfile, Railpack, Static), Custom Compose, eine REST-API und einen MCP-Server für KI-Agenten."
      },
      {
        "id": "faq-2",
        "question": "Welche Betriebssysteme, VPS-Anbieter und Hardware-Specs werden benötigt?",
        "answer": "Das VPS-Installationsskript und der geführte Server-Bootstrap unterstützen Ubuntu und Debian (amd64 oder arm64) bei jedem Anbieter (Hetzner, DigitalOcean, Vultr, Linode, AWS, GCP, OVH, Bare-Metal usw.), und das offizielle Docker-Installer-Image (ghcr.io/aydengroup/nitrobase-installer:latest) läuft auf jedem OS mit Docker. Das Panel und sein Postgres benötigen ca. 300 MB RAM und 1 GB Speicherplatz; wir empfehlen mindestens 2 GB RAM und 5 GB freien Speicher (ein voller Supabase-Stack nutzt 1–1,5 GB RAM; auf kleinen VPS-Nodes empfiehlt sich eine 2-GB-Swap-Datei)."
      },
      {
        "id": "faq-3",
        "question": "Was ist in der selbst gehosteten Supabase-Vorlage enthalten?",
        "answer": "Nitrobase stellt getestete monatliche supabase/supabase-Releases (v1.YY.MM) mit PostgreSQL + pgvector, Supavisor Pooler, Kong Gateway, GoTrue Auth, PostgREST, Realtime, Storage, Edge Functions und Studio bereit. Jedes Demo-Secret wird durch generierte Zugangsdaten ersetzt – einschließlich asymmetrischer ES256-API-Schlüssel ab v1.26.04+ – und das integrierte Supabase-Plugin bietet Edge-Function-Verwaltung, verschlüsselte Function-Secrets, einen auditierten SQL-Runner und Storage-Metadaten-Reparatur."
      },
      {
        "id": "faq-4",
        "question": "Wie funktioniert Cloud Sync mit Supabase Cloud und Appwrite Cloud?",
        "answer": "Nitrobase unterstützt den einmaligen Import (Cloud zu Self-Hosted) und Export (Self-Hosted in ein leeres Cloud-Projekt) sowohl für Supabase Cloud als auch für Appwrite Cloud. Bei Supabase verbindet es sich per TLS verify-full, um Datenbank, Storage-Dateien über rclone, Edge Functions und pg_cron-Jobs (standardmäßig pausiert, damit keine alten URLs aufgerufen werden) zu kopieren. Bei Appwrite bleibt Ihre Project-ID erhalten und Benutzer, Teams, Datenbanken, Storage, Function-Einstellungen und Plattformen werden übertragen."
      },
      {
        "id": "faq-5",
        "question": "Wie schützt Nitrobase Secrets, Compose-Dateien und Backups?",
        "answer": "Alle gespeicherten Secrets (SSH-Schlüssel, App-Umgebungsvariablen, Datenbankpasswörter, Zielschlüssel) werden im Ruhezustand mit authentifiziertem AES-256-GCM und HKDF-SHA256 (Format v3) verschlüsselt und unterstützen atomare ENCRYPTION_KEY-Rotation mit ENCRYPTION_KEY_PREVIOUS-Fallback. Jede Compose-Datei durchläuft strenge Sicherheitsprüfungen (keine Host-Escapes, keine privilegierten Container, keine reservierten Labels/Netzwerke). App-Backups (.tar.zst mit verschlüsselter env.enc) und OpenSSL-AES-256-CBC-Selbstsicherungen werden per rclone nach S3, R2, B2 oder lokal hochgeladen – geschützt durch einmaliges SETUP_TOKEN, 2FA, RBAC und Split-Brain Guard."
      },
      {
        "id": "faq-6",
        "question": "Kann ich Apps veröffentlichen, ohne die Ports 80 und 443 zu öffnen?",
        "answer": "Ja. Nitrobase unterstützt Cloudflare Tunnel nativ allein über das Tunnel-Connector-Token – ohne jemals die Cloudflare-API aufzurufen. Der Tunnel-Datenverkehr wird in einem privaten Docker-Netzwerk (nitrobase-tunnel, 172.31.254.0/29) isoliert und zum privaten Traefik-Entrypoint (http://nitrobase-traefik:8081) geleitet. Mit aktiviertem Tunnel-Only-Modus können Ports 80 und 443 in Ihrer VPS-Firewall komplett geschlossen bleiben."
      },
      {
        "id": "faq-7",
        "question": "Wie funktioniert das Verschieben einer App zwischen Servern?",
        "answer": "Unter App → Settings → Move to another server erstellt Nitrobase ein konsistentes Backup auf dem Quellserver, stellt die App mit derselben App-ID, denselben Daten und Umgebungsvariablen auf dem Zielserver wieder her, wartet auf vollständige Health- und Stabilitätsprüfungen und entfernt erst danach die alte Kopie. Kostenlose *.sslip.io-Domains folgen automatisch (benutzerdefinierte Domains zeigen die exakten DNS-Einträge an), und bei jedem Fehler wird die Zielkopie gelöscht und die Original-App unberührt neu gestartet."
      },
      {
        "id": "faq-8",
        "question": "Können KI-Coding-Agenten wie Claude Code oder Cursor Nitrobase steuern?",
        "answer": "Ja. Nitrobase stellt einen zustandslosen Streamable-HTTP-MCP-Server unter /api/mcp bereit, der mit berechtigungsbegrenzten nbk_...-Bearer-Tokens authentifiziert wird. Jeder nicht-streamende /api/v1-Endpunkt wird automatisch als MCP-Tool mit Read-only-/Destructive-Sicherheitshinweisen bereitgestellt – inklusive dedizierter AI-Agent-(Read-only)- und AI-Agent-(Operator)-Token-Presets, kopierbarer Claude-Code- & Cursor-Snippets unter Settings → API tokens, Rate-Limiting und vollständigem Audit-Logging mit dem Tag channel: mcp."
      },
      {
        "id": "faq-9",
        "question": "Was ist der Unterschied zwischen Verify Archive und einem Restore Drill?",
        "answer": "Verify Archive lädt ein Backup herunter und prüft SHA-256 sowie alle Bestandteile gegen manifest.json – das beweist nur die Dateiintegrität, nicht die Wiederherstellbarkeit. Ein Restore Drill (manuell oder geplant) stellt das Backup in eine versteckte Wegwerf-Kopie wieder her, startet nur den Datenbankdienst (niemals Web-, Worker- oder Cron-Dienste, sodass die Live-App unberührt bleibt und keine E-Mails/Webhooks sendet), vergleicht Datei- und Bytezahlen von Volumes/Ordnern sowie Postgres-Zeilenzahlen (und MySQL/MariaDB-Tabellen), löscht die Kopie danach automatisch und benachrichtigt bei backup.drill_failed."
      }
    ]
  },
  "fr": {
    "faqItems": [
      {
        "id": "faq-1",
        "question": "Qu'est-ce que Nitrobase et quelle est sa licence ?",
        "answer": "Nitrobase est un panneau de contrôle PaaS et BaaS auto-hébergé en fair-source (FSL-1.1-ALv2, converti automatiquement en Apache 2.0 deux ans après chaque version). Vous pouvez l'utiliser, le modifier et l'auto-héberger librement pour des projets personnels, d'entreprise ou clients. Il inclut des modèles de premier ordre pour Supabase, Appwrite, PocketBase, des bases autonomes (PostgreSQL, MySQL, MariaDB, Valkey, MongoDB), n8n, Plausible, Umami et RustFS, ainsi que les déploiements Git (Dockerfile, Railpack, Static), Custom Compose, une API REST et un serveur MCP pour les agents IA."
      },
      {
        "id": "faq-2",
        "question": "Quels systèmes, fournisseurs VPS et configurations matérielles sont requis ?",
        "answer": "Le script d'installation VPS et l'amorçage guidé prennent en charge Ubuntu et Debian (amd64 ou arm64) chez tout fournisseur (Hetzner, DigitalOcean, Vultr, Linode, AWS, GCP, OVH, bare-metal, etc.), et l'image Docker officielle (ghcr.io/aydengroup/nitrobase-installer:latest) fonctionne sur tout OS équipé de Docker. Le panneau et son Postgres utilisent environ 300 Mo de RAM et 1 Go de disque ; nous recommandons au moins 2 Go de RAM et 5 Go d'espace libre (une stack Supabase complète consomme 1 à 1,5 Go de RAM ; ajoutez un fichier swap de 2 Go sur les petits VPS)."
      },
      {
        "id": "faq-3",
        "question": "Qu'inclut le modèle Supabase auto-hébergé ?",
        "answer": "Nitrobase déploie les versions mensuelles testées de supabase/supabase (v1.YY.MM) avec PostgreSQL + pgvector, le pooler Supavisor, Kong Gateway, GoTrue Auth, PostgREST, Realtime, Storage, Edge Functions et Studio. Chaque secret de démo est remplacé par des identifiants générés — y compris des clés API asymétriques ES256 à partir de v1.26.04+ — et le plugin Supabase intégré ajoute la gestion des Edge Functions, les secrets de fonction chiffrés, un exécuteur SQL audité et la réparation des métadonnées Storage."
      },
      {
        "id": "faq-4",
        "question": "Comment fonctionne Cloud Sync avec Supabase Cloud et Appwrite Cloud ?",
        "answer": "Nitrobase prend en charge l'importation ponctuelle (du cloud vers l'auto-hébergé) et l'exportation (de l'auto-hébergé vers un projet cloud vide) pour Supabase Cloud et Appwrite Cloud. Pour Supabase, il se connecte en TLS verify-full pour copier la base de données, les fichiers Storage via rclone, les Edge Functions et les tâches pg_cron (mises en pause par défaut pour éviter d'appeler les anciennes URL). Pour Appwrite, il conserve votre Project ID et copie utilisateurs, équipes, bases de données, stockage, paramètres de fonctions et plateformes."
      },
      {
        "id": "faq-5",
        "question": "Comment Nitrobase sécurise-t-il les secrets, fichiers Compose et sauvegardes ?",
        "answer": "Tous les secrets stockés (clés SSH, variables d'environnement, mots de passe de BDD, clés de destination) sont chiffrés au repos via AES-256-GCM authentifié avec HKDF-SHA256 (Format v3) et prennent en charge la rotation atomique de ENCRYPTION_KEY avec repli ENCRYPTION_KEY_PREVIOUS. Chaque fichier Compose passe des contrôles de sécurité stricts (aucun échappement hôte, conteneur privilégié ni label/réseau réservé). Les sauvegardes d'apps (.tar.zst avec env.enc chiffré) et les auto-sauvegardes OpenSSL AES-256-CBC sont envoyées via rclone vers S3, R2, B2 ou un dossier local, protégées par SETUP_TOKEN à usage unique, 2FA, RBAC et Split-Brain Guard."
      },
      {
        "id": "faq-6",
        "question": "Puis-je publier des applications sans ouvrir les ports 80 et 443 ?",
        "answer": "Oui. Nitrobase prend en charge nativement Cloudflare Tunnel en utilisant uniquement le jeton du connecteur — sans jamais appeler l'API Cloudflare. Le trafic du tunnel est isolé sur un réseau Docker privé (nitrobase-tunnel, 172.31.254.0/29) routé vers le point d'entrée privé de Traefik (http://nitrobase-traefik:8081). Avec le mode Tunnel-Only activé, les ports 80 et 443 peuvent rester totalement fermés sur le pare-feu de votre VPS."
      },
      {
        "id": "faq-7",
        "question": "Comment fonctionne le déplacement d'une application entre serveurs ?",
        "answer": "Dans App → Settings → Move to another server, Nitrobase effectue une sauvegarde cohérente sur le serveur source, restaure l'application avec le même App ID, les mêmes données et variables d'environnement sur le serveur cible, attend la vérification complète de santé et de stabilité, puis supprime seulement ensuite l'ancienne copie. Les domaines gratuits *.sslip.io suivent automatiquement (les domaines personnalisés affichent les enregistrements DNS exacts à mettre à jour), et tout échec supprime la copie cible et redémarre l'application d'origine intacte."
      },
      {
        "id": "faq-8",
        "question": "Les agents de code IA comme Claude Code ou Cursor peuvent-ils piloter Nitrobase ?",
        "answer": "Oui. Nitrobase expose un serveur MCP Streamable HTTP sans état sur /api/mcp authentifié par des jetons Bearer nbk_... à portée limitée. Chaque opération /api/v1 non-streaming est automatiquement exposée comme outil MCP avec des indications de sécurité lecture seule/destructrice, des préréglages de jetons AI agent (read-only) et AI agent (operator), des extraits prêts à copier pour Claude Code & Cursor dans Settings → API tokens, une limitation de débit et une journalisation d'audit complète étiquetée channel: mcp."
      },
      {
        "id": "faq-9",
        "question": "Quelle est la différence entre Verify Archive et un Restore Drill ?",
        "answer": "Verify Archive télécharge une sauvegarde et vérifie son empreinte SHA-256 ainsi que chaque fichier par rapport à manifest.json — ce qui prouve l'intégrité du fichier, pas sa capacité à être restauré. Un Restore Drill (à la demande ou planifié) restaure réellement la sauvegarde dans une copie jetable masquée, démarre uniquement le service de base de données (jamais le web, les workers ni les crons, laissant l'application intacte sans envoyer d'e-mails ni de webhooks), compare le nombre de fichiers/octets des volumes et dossiers ainsi que les lignes des tables Postgres (et les tables MySQL/MariaDB), puis supprime la copie et alerte en cas de backup.drill_failed."
      }
    ]
  },
  "zh": {
    "faqItems": [
      {
        "id": "faq-1",
        "question": "什么是 Nitrobase？它采用什么开源许可协议？",
        "answer": "Nitrobase 是一款采用 Fair-Source 协议（FSL-1.1-ALv2，每个版本发布满两年后自动转为 Apache 2.0）的自托管 PaaS 与 BaaS 控制面板。您可以免费用于个人、公司或客户项目，自由修改与自托管。内置一等支持的 Supabase、Appwrite、PocketBase、独立数据库（PostgreSQL、MySQL、MariaDB、Valkey、MongoDB）、n8n、Plausible、Umami 与 RustFS 模板，同时支持 Git 部署（Dockerfile、Railpack、Static）、Custom Compose、REST API 以及面向 AI Agents 的 MCP Server。"
      },
      {
        "id": "faq-2",
        "question": "需要什么操作系统、VPS 服务商和硬件配置？",
        "answer": "VPS 安装脚本与引导式服务器初始化支持任意服务商（Hetzner、DigitalOcean、Vultr、Linode、AWS、GCP、OVH、裸金属服务器等）上的 Ubuntu 与 Debian（amd64 或 arm64）；官方 Docker 安装镜像（ghcr.io/aydengroup/nitrobase-installer:latest）可在任何已安装 Docker 的系统上运行。面板本身及其 Postgres 仅占用约 300 MB 内存与 1 GB 磁盘；建议至少 2 GB 内存和 5 GB 可用磁盘空间（完整 Supabase 栈约占 1–1.5 GB 内存，小配置 VPS 建议额外配置 2 GB Swap）。"
      },
      {
        "id": "faq-3",
        "question": "自托管 Supabase 模板包含哪些组件？",
        "answer": "Nitrobase 部署经测试的 supabase/supabase 月度发行版（v1.YY.MM），包含 PostgreSQL + pgvector、Supavisor 连接池、Kong Gateway、GoTrue Auth、PostgREST、Realtime、Storage、Edge Functions 与 Studio。所有默认演示密钥都会自动替换为随机高强度凭据（v1.26.04+ 支持非对称 ES256 API 密钥），内置 Supabase 插件还提供 Edge Functions 管理、加密函数密钥、带审计日志的 SQL 执行器与 Storage 元数据修复功能。"
      },
      {
        "id": "faq-4",
        "question": "Supabase Cloud 和 Appwrite Cloud 的 Cloud Sync 如何工作？",
        "answer": "Nitrobase 支持针对 Supabase Cloud 和 Appwrite Cloud 的一次性导入（云端迁移至自托管）与导出（自托管迁移至空白云端项目）。对于 Supabase，系统通过 TLS verify-full 连接迁移数据库，通过 rclone 同步 Storage 文件，并复制 Edge Functions 与 pg_cron 定时任务（默认暂停以避免误触旧地址）。对于 Appwrite，系统保留原有 Project ID，完整迁移用户、团队、数据库、存储、函数配置与平台设置。"
      },
      {
        "id": "faq-5",
        "question": "Nitrobase 如何保障密钥、Compose 文件与备份的安全性？",
        "answer": "所有存储的敏感凭据（SSH 密钥、应用环境变量、数据库密码、备份目标密钥）均使用带认证的 AES-256-GCM + HKDF-SHA256（Format v3）静态加密，支持原子化 ENCRYPTION_KEY 轮换及 ENCRYPTION_KEY_PREVIOUS 回退。每个 Compose 文件都会经过严格安全校验（禁止宿主机逃逸、特权容器以及保留标签/网络）。应用备份（含加密 env.enc 的 .tar.zst）和 OpenSSL AES-256-CBC 面板自备份可通过 rclone 上传至 S3、R2、B2 或本地目录，并由一次性 SETUP_TOKEN、2FA、RBAC 与 Split-Brain Guard 多重防护。"
      },
      {
        "id": "faq-6",
        "question": "可以不开放 80 和 443 端口就发布应用吗？",
        "answer": "可以。Nitrobase 原生支持 Cloudflare Tunnel，仅需填写 Tunnel 连接器 Token，绝不调用 Cloudflare API。隧道流量被隔离在私有 Docker 网络（nitrobase-tunnel，172.31.254.0/29）中，并路由至 Traefik 的私有入口（http://nitrobase-traefik:8081）。开启 Tunnel-Only 模式后，您可以在 VPS 防火墙上完全关闭 80 和 443 端口。"
      },
      {
        "id": "faq-7",
        "question": "如何在不同服务器之间迁移应用？",
        "answer": "在 App → Settings → Move to another server 中，Nitrobase 会先在源服务器创建一致性备份，再以相同的 App ID、数据和环境变量恢复到目标服务器，等待完整健康检查与稳定性验证通过后才移除旧副本。免费的 *.sslip.io 域名会自动跟随切换（自定义域名会列出需更新的精确 DNS 记录）；一旦发生任何异常，系统将清理目标副本并无损重启原应用。"
      },
      {
        "id": "faq-8",
        "question": "Claude Code 或 Cursor 等 AI 编程代理可以管理 Nitrobase 吗？",
        "answer": "可以。Nitrobase 在 /api/mcp 暴露无状态的 Streamable HTTP MCP Server，使用细粒度权限的 nbk_... Bearer Token 进行认证。所有非流式 /api/v1 接口都会自动映射为带只读/破坏性安全提示的 MCP 工具，内置 AI agent (read-only) 与 AI agent (operator) 预设模板，可在 Settings → API tokens 一键复制 Claude Code 与 Cursor 配置片段，同时支持限流与标记为 channel: mcp 的完整审计日志。"
      },
      {
        "id": "faq-9",
        "question": "Verify Archive 与 Restore Drill（恢复演练）有什么区别？",
        "answer": "Verify Archive 会下载备份归档并校验其 SHA-256 哈希及 manifest.json 中的每个文件条目，仅证明归档文件未损坏，并不能保证实际可恢复。而 Restore Drill（可手动触发或按计划自动执行）会将备份真实恢复到一个隐藏的临时副本中，仅启动数据库服务（不启动 Web、Worker 或 Cron 服务，确保线上应用不受影响且不会误发邮件或 Webhook），比对数据卷/目录的文件数与字节数以及 Postgres 表行数（及 MySQL/MariaDB 表检查），完成后自动销毁临时副本并在失败时触发 backup.drill_failed 告警。"
      }
    ]
  }
}