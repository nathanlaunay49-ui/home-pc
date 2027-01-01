# HOME PC pour Android

L'application affiche la page servie par le PC et ajoute ce qu'une page web ne sait pas faire :

- micro et mains libres sans avertissement : elle reconnaît le certificat du PC relié, et aucun autre ;
- « Allumer le PC » envoie le signal elle-même, sans autre application ;
- elle s'ouvre quand le PC est éteint, puis se connecte toute seule dès qu'il répond.

L'interface vient toujours du PC : ses mises à jour arrivent sans réinstaller l'application. Il faut Android 10 ou plus récent et HOME PC version 18 ou plus récente.

## Comment c'est fait

- `Ecran.java` : la fenêtre et les autorisations
- `Relais.java` : passage interne au téléphone entre la page et le PC ; il contrôle le certificat et chiffre les échanges
- `Reseau.java` : lecture du certificat pendant la liaison, signal d'allumage
- `accueil.html` : relier et PC éteint ; `greffe.js` : branchements ajoutés à la page du PC
- `essai/` : essai complet dans un téléphone simulé avec le vrai serveur, lancé par GitHub à chaque changement de ce dossier

Le certificat est lu en http pendant la liaison : reliez un appareil seulement sur votre Wi-Fi.
Les fichiers compilés par GitHub ne sont pas signés. La clé de signature n'est pas dans ce dépôt.
