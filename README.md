# Nuxt Minimal Starter

## Convention de styles

Utiliser les classes utilitaires **Tailwind CSS** directement dans les templates Vue. Ne pas ajouter de blocs `<style>` ou `<style scoped>` dans les pages et composants.

Les variantes Tailwind gèrent le responsive et les états interactifs (`sm:`, `focus-visible:`, `has-[]`, etc.). Pour les besoins spécifiques, utiliser les valeurs et sélecteurs arbitraires de Tailwind plutôt que du CSS dans un bloc `<style>`.

## Rappels personnels

La page `/rappels` utilise des données persistantes. Chaque rappel appartient uniquement à son créateur, même si plusieurs utilisateurs possèdent l’animal. Les animaux proposés et les rappels affichés sont limités aux animaux auxquels l’utilisateur a encore accès. La suppression d’un utilisateur ou d’un animal supprime ses rappels et leurs envois associés.

- `GET /api/reminders` : rappels personnels et animaux accessibles.
- `POST /api/reminders` : création ; `PUT /api/reminders/:id` : modification complète.
- `POST /api/reminders/:id/cancel` : annulation conservée dans l’historique.
- `DELETE /api/reminders/:id` : suppression définitive.

Les trois listes (« À venir », « Passés », « Tous ») sont paginées côté serveur. `GET /api/reminders` accepte `page` (1 par défaut), `pageSize` (20 par défaut, de 1 à 100), `tab` (`upcoming` par défaut, `past` ou `all`) et `search` (200 caractères maximum, recherche sur le titre, les notes et le nom de l’animal). La réponse comprend `pagination` (`page`, `pageSize`, `total`, `totalPages`) et les statistiques globales `stats` (`upcoming`, `week`, `past`), indépendantes de la recherche et de la pagination. Une page au-delà des résultats est ramenée à la dernière page disponible.

L’interface propose 10, 20, 50 ou 100 éléments par page. L’onglet, la recherche, la page et la taille choisie sont conservés dans l’URL. Un changement d’onglet, de recherche ou de taille ramène à la première page.

Les écritures prennent un titre, un identifiant d’animal sous forme de chaîne, une date ISO avec décalage UTC, le fuseau IANA de l’appareil (`timeZone`), les notes, les délais `noticeMinutes` (1440, 60, 15 ou 0) et les canaux `push` / `email`. Le destinataire est toujours déduit de la session. Les dates sont enregistrées en UTC ; les e-mails et push affichent le fuseau enregistré. « La veille » correspond à 24 heures avant l’instant du rendez-vous, y compris lors d’un changement d’heure.

### Déploiement et fonctionnement

Appliquer `npx prisma migrate deploy`, générer le client avec `npx prisma generate`, puis reconstruire et redémarrer Nuxt. Le plugin `server/plugins/reminders.ts` traite la file au démarrage puis toutes les 30 secondes. Il nécessite un serveur Node permanent ; un hébergement à la demande ne garantit pas les échéances. Aucun nouveau cron externe n’est nécessaire sur le déploiement Node du projet. `REMINDERS_WORKER_ENABLED=false` suspend le traitement.

Les envois réutilisent les clés VAPID et la configuration SMTP/Resend existantes, notamment `MAIL_FROM` et `CLIENT_URL`. Les push nécessitent un appareil abonné. Les e-mails nécessitent une adresse vérifiée et `wantsRemindersMails=true` ; le consentement aux communications commerciales n’intervient pas. Les interrupteurs globaux `push-notifications` et `email-notifications` sont vérifiés avant l’envoi. Un canal indisponible est enregistré comme `skipped`, sans renvoi automatique après réactivation.

Seuls les délais encore futurs lors de la création ou modification sont programmés ; si tous sont déjà dépassés, choisir « À l’heure du rendez-vous ». Une modification invalide les alertes en attente et crée une nouvelle révision du planning. L’annulation et la suppression arrêtent les envois en attente. Pendant un envoi déjà réservé, ces opérations retournent 409 et peuvent être réessayées. Les notifications déjà acceptées par un fournisseur ne peuvent pas être rappelées.

Le journal `ReminderDelivery` distingue `pending`, `sending`, `accepted`, `partial`, `failed`, `skipped`, `cancelled` et `unknown`. La réservation est atomique entre plusieurs instances du serveur. Aucun renvoi automatique n’est effectué après un échec ou un résultat incertain ; un envoi interrompu reste `unknown` après 15 minutes. `accepted` confirme l’acceptation par le fournisseur, pas la réception sur l’appareil. Après une interruption du serveur, les alertes échues sont traitées tant que le rendez-vous est à venir ; les alertes à l’heure exacte bénéficient d’une tolérance de 5 minutes. Les autres alertes trop tardives sont ignorées.

Vérifications automatisées : `npm run test:reminders` (validation, droits, planning, concurrence et résultats d’envoi avec fournisseurs simulés).

### Feature flag des rappels personnels

La clé `personal-reminders`, disponible dans **Administration → Fonctionnalités**, contrôle la vue `/rappels`, toutes ses API et les envois programmés. La migration crée ce flag activé par défaut sans écraser un choix existant. Une clé absente, désactivée, planifiée dans le futur ou impossible à vérifier désactive la fonctionnalité.

Lorsque le flag est désactivé, la navigation masque « Rappels » après rechargement ou changement de route, l’accès direct à la page redirige vers l’accueil et les cinq routes API répondent 503 après authentification (`PERSONAL_REMINDERS_DISABLED`). Le worker conserve la file en attente et revérifie le flag avant chaque envoi. Les rappels et leurs préférences restent stockés ; ils redeviennent accessibles à la réactivation. Les alertes encore pertinentes reprennent selon les règles d’expiration ci-dessus. Un envoi déjà en cours peut terminer. Les rappels de médicaments et les communications administrateur conservent leurs propres réglages.

Look at the [Nuxt documentation](https://nuxt.com/docs/getting-started/introduction) to learn more.

## Setup

Depuis la racine du dépôt, utiliser Node.js 24 et npm 11.21.3 (`packageManager`).
Le fichier de référence est `package-lock.json` (format 3), suivi par Git.

```bash
npm install --global npm@11.21.3
npm ci
```

`npm ci` vérifie la cohérence du manifeste et installe les versions verrouillées.
Pour modifier volontairement les dépendances, utiliser npm puis contrôler le diff
`package.json` / `package-lock.json`. Ne pas créer un second lockfile.

## Development Server

```bash
npm run dev
```

## Production

```bash
npm run build
npm run preview
```

Audit et limites de reproductibilité : [rapport du 01/01/2027](docs/audits/2027-01-01/README.md).

Check out the [deployment documentation](https://nuxt.com/docs/getting-started/deployment) for more information.

## Notifications push

Les rappels push sont activables par appareil dans **Paramètres → Mon compte** et indépendants des e-mails. Sur iPhone/iPad, utiliser iOS/iPadOS 16.4 ou ultérieur et ajouter la PWA à l’écran d’accueil avant de l’ouvrir depuis son icône. HTTPS est requis hors localhost.

### Configuration et déploiement

1. Installer les dépendances (`npm ci`), puis générer une paire de clés avec `npx web-push generate-vapid-keys`. Conserver cette paire : la remplacer invalide les abonnements existants.
2. Configurer `NUXT_PUBLIC_VAPID_PUBLIC_KEY`, `NUXT_VAPID_PRIVATE_KEY` et `NUXT_VAPID_SUBJECT` (une adresse `mailto:` réelle) dans l’environnement Nuxt. La clé publique doit aussi être disponible au build pour les sorties prérendues. Ne jamais exposer la clé privée au client. Utiliser des paires distinctes en validation et en production.
3. Appliquer la migration avec `npx prisma migrate deploy`, générer Prisma et déployer le build Nuxt. Transmettre les variables au conteneur de l’application dans la configuration Docker du VPS.
4. Conserver l’appel serveur existant à `GET /api/medications/notifications`, avec l’en-tête `x-cron-secret` correspondant à `CRON_SECRET`. Planifier un appel quotidien sur le VPS ; les push partent lors de cet appel, sans ordonnanceur dans le navigateur. Les échéances sont calculées par propriétaire selon ses alertes personnelles (J−7 par défaut), puis quotidiennement en cas de retard.
5. Sur l’environnement HTTPS de validation, mettre à jour une PWA déjà installée, activer les notifications, envoyer un test puis vérifier la réception PWA fermée et l’ouverture de `/medicaments`. Répéter sur Android et iPhone avant production.

### Interrupteur global des notifications push

Dans **Administration → Fonctionnalités**, la clé `push-notifications` contrôle les notifications push. La migration crée cette fonctionnalité activée pour conserver le comportement existant, sans écraser un choix déjà enregistré. La date d’activation planifiée du service de fonctionnalités est respectée.

La désactivation masque le réglage après rechargement des paramètres et bloque immédiatement côté serveur les nouveaux abonnements, les tests et les prochains envois push. Si la clé est absente ou sa vérification échoue, aucun push n’est envoyé. Le cron continue les rappels par e-mail. Les abonnements sont conservés pour une réactivation ultérieure ; leur suppression et la déconnexion restent possibles. Les notifications déjà transmises au fournisseur peuvent encore arriver.

### Interrupteur global des rappels par e-mail

La clé `email-notifications`, disponible dans **Administration → Fonctionnalités**, contrôle les rappels de médicaments et les rappels personnels par e-mail. La migration la crée activée sans écraser un choix existant. Une clé absente, désactivée, planifiée dans le futur ou impossible à vérifier bloque les rappels.

La désactivation masque le réglage e-mail après rechargement des paramètres, empêche une nouvelle activation individuelle et arrête le cron avant le prochain destinataire. Les push continuent selon leur propre fonctionnalité. Les préférences individuelles sont conservées pour une réactivation ultérieure, et un utilisateur peut toujours se désabonner via l’API. Les e-mails d’authentification, de réinitialisation du mot de passe et de sécurité ne sont pas concernés. Un e-mail déjà transmis au fournisseur peut encore être livré.

### Envoyer une notification depuis le serveur

Depuis une route API, un utilitaire ou une tâche serveur :

```ts
import { sendUserPush } from "~~/server/utils/push";

const results = await sendUserPush(userId, {
  title: "PetCare — Suivi du poids",
  body: "Une nouvelle pesée est disponible.",
  url: "/poids",
});
```

`sendUserPush` cible tous les appareils abonnés de cet utilisateur et retourne un résultat par abonnement (`accepted`, `expired` ou `failed`). Sans appareil abonné, le résultat est un tableau vide. La fonctionnalité `push-notifications` est toujours vérifiée ; sa désactivation produit une erreur 503. Les échecs d’un appareil ne bloquent pas les autres et les abonnements expirés sont supprimés.

Pour diffuser à tous les utilisateurs ayant des appareils abonnés :

```ts
import { sendAllUsersPush } from "~~/server/utils/push";

const results = await sendAllUsersPush({
  title: "PetCare — Nouveautés",
  body: "Découvrez les dernières améliorations de l’application.",
  url: "/",
});
```

La diffusion parcourt les abonnements par lots de 100 et retourne les mêmes résultats par appareil. Plusieurs appareils d’un même utilisateur reçoivent chacun la notification. Les appareils expirés sont supprimés sans interrompre les autres envois ; l’interrupteur `push-notifications` peut arrêter une diffusion en cours. Utiliser une tâche serveur pour les diffusions longues et une route réservée aux administrateurs si un déclenchement HTTP est ajouté. Chaque appel est une nouvelle diffusion : aucun renvoi automatique ni déduplication n’est ajouté.

Pour un seul appareil, utiliser `sendPush(subscription, { title, body, url })`. Le titre par défaut est `PetCare`, et la destination par défaut est `/`. Seuls les chemins internes sont acceptés, avec leurs paramètres et fragments ; une destination externe revient à la page par défaut. Les anciens appels `sendPush(subscription, "message")` restent compatibles et ouvrent `/medicaments`.

Ces fonctions sont réservées au serveur, où se trouve la clé VAPID privée. Depuis un composant Vue, appeler une route métier authentifiée qui déduit le destinataire de la session ou vérifie ses droits ; ne pas exposer une route permettant d’envoyer librement à un identifiant utilisateur. La déduplication quotidienne reste propre aux rappels de médicaments ; les appels génériques ne sont pas dédupliqués automatiquement.

Après modification du service worker, reconstruire et redéployer la PWA pour activer les nouvelles destinations. Les anciens messages sans URL continuent d’ouvrir `/medicaments`. Les notifications de test ouvrent `/parametres`.

### Comportement et diagnostic

- Un abonnement actif vaut activation des rappels sur cet appareil. La désactivation et la déconnexion retirent cet abonnement côté serveur. Si ce retrait échoue, la déconnexion est interrompue : réessayer avec une connexion réseau pour ne pas laisser l’ancien compte associé. Les notifications déjà transmises peuvent encore être affichées.
- Les abonnements d’un compte sont supprimés avec celui-ci. Un endpoint associé à un autre compte est refusé : se reconnecter à l’ancien compte et désactiver les notifications avant d’activer le nouveau.
- Un journal `PushDelivery` réserve atomiquement un envoi par abonnement, animal et journée en `Europe/Paris`, avec les identifiants des médicaments concernés. `accepted` signifie accepté par le service push, sans preuve de réception sur le téléphone. `failed` indique un échec ; `pending` peut indiquer une interruption du processus. Aucun nouvel essai automatique le même jour afin d’éviter des notifications en double après une réponse réseau ambiguë.
- La réponse du cron indique pourquoi aucun push ne part : `disabled` (fonctionnalité coupée), `no_due_medications` (aucun médicament éligible), `no_subscriptions` (aucun appareil abonné), `already_processed_today` (rappel déjà réservé aujourd’hui, quel que soit son résultat) ou `subscription_removed` (abonnement retiré pendant le traitement). Le canal e-mail indique également `disabled` lorsqu’un rappel éligible est bloqué par sa fonctionnalité. Pour tester plusieurs fois sans relancer les rappels quotidiens, utiliser le bouton de test push dans les paramètres.
- Les réponses 404/410 suppriment l’abonnement expiré et ses journaux. Réactiver les notifications depuis les paramètres. Les autres échecs n’interrompent pas les e-mails ni les autres appareils. Les tests sont limités à un par minute et par abonnement, avec un compte à rebours visible et un en-tête `Retry-After` sur les réponses 429. Un échec du fournisseur lors du test retourne une erreur 502 explicite.
- Le bouton **Vérifier l’affichage** demande une notification locale via le service worker, sans contacter le service push. Si elle reste invisible, vérifier les réglages de notifications du navigateur et du système (bannières, mode Ne pas déranger et restrictions pendant le partage d’écran). Si elle apparaît mais pas le test push, vérifier la réception push et le service worker.
- Si aucune notification n’arrive : vérifier les variables VAPID, l’installation iOS, les autorisations du système et du navigateur, la connectivité et les journaux `PushDelivery`. La livraison immédiate n’est pas garantie ; le TTL d’envoi est d’une heure.
- Le serveur accepte uniquement les endpoints HTTPS des services push connus (Google, Mozilla, Apple et Windows). Ajouter explicitement un fournisseur si un navigateur utilise un autre service.

### Vérifications fonctionnelles

Vérifier e-mail seul, push seul, les deux et aucun ; deux appareils sur le même compte ; refus puis réactivation système ; désactivation ; déconnexion et changement de compte ; suppression de compte ; endpoint expiré ; échec d’un fournisseur ; appels concurrents du cron ; alertes personnelles, retards et journée parisienne. Les tests automatisés push se lancent avec `npm run test:push`.

### Alertes personnelles des médicaments

Dans l’édition d’un médicament, **Mes alertes avant la prise** permet à chaque propriétaire d’ajouter ou de supprimer des délais en jours. Le jour 0 correspond au jour de la prise. Les réglages s’appliquent aux push et aux e-mails, selon les canaux activés pour ce propriétaire.

Sans configuration enregistrée, le délai est J−7. Une liste enregistrée remplace entièrement ce défaut : `[14, 1]` signifie J−14 et J−1, sans J−7 implicite ; une liste vide désactive les alertes anticipées. Les rappels quotidiens de retard restent actifs. Les dates sont comparées en jours calendaires Europe/Paris. Les prises et la fréquence du traitement restent communes à l’animal ; **Fait aujourd’hui** conserve les préférences personnelles.

Appliquer la migration `20261220120000_add_personal_medication_reminders` avant de démarrer la nouvelle version serveur (`npx prisma migrate deploy`), puis régénérer le client Prisma lors du build. Les données existantes utilisent J−7 sans création préalable de préférences.

### Interrupteur de personnalisation des alertes

Dans **Administration → Fonctionnalités**, la clé `medication-reminder-customization` contrôle les alertes personnelles. La migration la crée activée sans écraser un choix existant. Désactivée, absente ou impossible à vérifier, elle masque l’édition des alertes et leurs badges après rechargement, bloque leur modification côté serveur et fait utiliser J−7 puis les retards quotidiens par le cron, pour les push et les e-mails. Les préférences restent stockées pour une réactivation. L’édition du médicament et **Fait aujourd’hui** restent disponibles. La date d’activation planifiée du flag est respectée ; un envoi déjà sélectionné par un cron en cours peut encore partir selon les délais précédents.

### Communications administrateur

La page **Administration → Communications** utilise les comptes réels. Appliquer `npx prisma migrate deploy` avant de démarrer la nouvelle version, puis `npx prisma generate` lors du build. La migration `20261224120000_admin_communications` ajoute les communications, leur file d’envoi et la préférence email dédiée.

Les emails de communication nécessitent une adresse vérifiée et l’activation explicite de **Recevoir les nouveautés et communications PetCare par email**, dans les paramètres du compte. Cette préférence est désactivée par défaut pour les comptes existants et futurs ; les rappels de médicaments restent indépendants. Les push utilisent les abonnements existants. Les comptes bannis sont exclus. Les flags `email-notifications` et `push-notifications`, ainsi que les configurations SMTP/Resend et VAPID existantes, s’appliquent aux envois.

La confirmation sauvegarde atomiquement une communication et ses destinataires en base. L’audience « tous » est figée au moment de la confirmation, y compris pour un envoi programmé ; les préférences et la présence du compte sont revérifiées juste avant chaque envoi. Un identifiant de requête unique protège les nouvelles tentatives HTTP contre les doublons. Les brouillons peuvent être repris et mis à jour ; un brouillon déjà soumis ne peut pas être envoyé une seconde fois.

Un worker Nitro traite la file toutes les 15 secondes sur le serveur Node/Docker, par lots de 50 destinataires/canaux. Il nécessite un processus serveur actif : après une interruption, les envois en attente reprennent au redémarrage, même si leur date est dépassée. Les réservations atomiques évitent que plusieurs instances traitent la même livraison. Une livraison interrompue en cours devient « indéterminée » après 15 minutes ; aucun renvoi automatique n’est effectué, afin d’éviter les doublons après une acceptation fournisseur suivie d’une interruption.

L’historique présente les 100 dernières communications et compte les résultats par utilisateur et par canal. « Accepté » signifie accepté par le fournisseur, sans garantie de réception ou de lecture. Pour un utilisateur avec plusieurs appareils push, un échec sur un appareil fait apparaître le canal en échec, même si un autre appareil a reçu le message. « Ignoré » signifie compte supprimé/banni, préférence email inactive, adresse non vérifiée ou absence d’appareil actif. Les échecs ne sont pas relancés automatiquement.

Vérifications automatisées : `npm run test:communications` et `npm run test:push`. En local avec `MAIL_TRANSPORT=smtp`, les emails passent par MailHog. Pour valider manuellement, commencer par un destinataire volontaire avec un seul canal, puis vérifier l’historique et MailHog avant une diffusion globale.

## Partage des rappels personnalisés

Sur `/rappels`, le créateur sélectionne explicitement les autres propriétaires autorisés de l’animal. Les destinataires consultent le même rappel en lecture seule et reçoivent les alertes selon les canaux du rappel et leurs préférences existantes. Aucun statut « réalisé » ni rappel récurrent n’est ajouté. L’ajout de destinataires est réservé aux rappels à venir et non annulés ; leur retrait reste possible dans l’historique.

Les API de création et modification acceptent `recipientIds`. À la création, son absence crée un rappel privé ; à la modification, son absence conserve les destinataires. Un changement d’animal exige une sélection explicite, éventuellement vide. Les réponses exposent `creator`, `isShared`, `canManage` et, pour le créateur uniquement, `recipients`. `GET /api/pets/:id/owners?forSharing=true` fournit uniquement les identifiants et noms des autres propriétaires autorisés.

Les alertes sont suivies par rappel, révision, destinataire, délai et canal. Un changement de partage seul ne reprogramme pas les autres participants. Un retrait puis ajout ne renvoie pas les alertes déjà traitées. Le retrait d’accès à l’animal supprime les partages et annule les alertes en attente de la personne concernée ; un nouvel accès à l’animal ne restaure pas les anciens partages. Les échecs d’envoi restent sans relance automatique, comme auparavant.

Lors d’un nouveau partage, une notification est mise en file dans la même transaction et traitée par le worker existant (cycle de 30 secondes). Le destinataire reçoit « X a partagé un rappel pour votre animal Y » en push si un appareil est abonné. Si les push sont désactivés ou qu’aucun abonnement actif ne subsiste, un e-mail reprend le modèle des rappels personnels, sous réserve d’une adresse vérifiée, des préférences e-mail et du canal activé. Une modification ordinaire ne renvoie pas cette annonce ; un retrait puis un nouveau partage explicite en crée une nouvelle. Les partages révoqués ou annulés avant traitement ne notifient pas. Aucun repli par e-mail après un échec push ambigu, pour éviter deux notifications.

### Déploiement

Arrêter les instances de l’application et leurs workers, appliquer `npx prisma migrate deploy`, puis démarrer la nouvelle version avec le client généré par `npx prisma generate`. La migration `20261231130000_share_personal_reminders` conserve les rappels existants privés et affecte leurs notifications existantes au créateur, sans changer leurs états. La migration `20261231140000_add_reminder_share_notifications` ajoute le suivi des annonces de partage ; les partages déjà présents sont marqués comme ignorés pour ne pas envoyer d’annonce rétroactive. Ne pas faire tourner un ancien worker pendant ou après ces migrations. Vérifier ensuite un rappel privé et un rappel partagé avec deux comptes.

### Tests

`npm run test:reminders` couvre les règles métier et la programmation des alertes. Le test MySQL vérifie aussi la migration avec des données existantes, les permissions, les workers concurrents et la révocation. Il crée puis supprime sa propre base dans un serveur de test jetable :

```sh
npx prisma generate
docker compose -p petcare-reminders-test -f tests/fixtures/reminders.mysql.compose.yml up -d --wait
docker compose -p petcare-reminders-test -f tests/fixtures/reminders.mysql.compose.yml port db 3306
# Remplacer PORT par le port local affiché ci-dessus.
REMINDER_TEST_MYSQL_PORT=PORT node --test tests/reminders.mysql.test.mjs
docker compose -p petcare-reminders-test -f tests/fixtures/reminders.mysql.compose.yml down
```

Sans `REMINDER_TEST_MYSQL_PORT`, le test d’intégration est ignoré. La fixture utilise un mot de passe réservé aux tests et un stockage temporaire en mémoire, sans volume de la base du projet.

## Gabarit des e-mails

Tous les e-mails HTML de PetCare utilisent `emailCard` dans `server/mails/email-card.ts` : carte de 640 px maximum, header turquoise, footer et bouton optionnel. Les modèles de rappels, communications, sécurité du compte et feedback gardent leur contenu spécifique. Le feedback conserve également sa version texte et son adresse de réponse.

Pour ajouter un e-mail, appeler `emailCard({ title, heading, bodyRows, footerHtml, action })`. Seuls `title` et `bodyRows` sont obligatoires. `bodyRows` contient des lignes `<tr>` générées par le modèle, et `footerHtml` son contenu de pied de page ; ces emplacements acceptent du HTML de confiance. Toujours échapper les données variables avec `escapeEmailHtml` avant de les insérer. Le titre et le libellé du bouton sont échappés automatiquement. `emailUrl` construit les liens HTTP(S) ; une URL de bouton invalide masque le bouton et son lien de secours.

Vérifications : `npm run test:emails`. Ces tests couvrent les différents modèles, les liens d’authentification, les données HTML et le feedback texte/HTML.
