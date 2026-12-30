# A che punto ero? Come metterla online

Servono un account Google per il salvataggio e il tuo account GitHub. Il piano gratuito di Firebase (Spark) non chiede la carta.

## 1. Firebase: progetto

1. Apri https://console.firebase.google.com e crea un nuovo progetto, ad esempio `a-che-punto-ero`. Google Analytics non serve.
2. Nella panoramica del progetto tocca l'icona Web `</>`, dai un nome all'app e registrala. Non attivare Firebase Hosting.
3. Copia il blocco `firebaseConfig = { ... }` che compare. Questi valori sono pubblici per natura: a proteggere i dati sono le regole del passo 3.

## 2. Configurazione

Apri `config.js` e sostituisci `null` con il blocco copiato:

    window.FIREBASE_CONFIG = { apiKey: "...", authDomain: "...", projectId: "...", appId: "..." };

## 3. Firebase: database e regole

1. Menu a sinistra: Databases & Storage > Firestore > Crea database. Lascia l'ID `(default)`, scegli una località europea e la modalità di produzione.
2. Scheda Regole: cancella tutto, incolla il contenuto di `firestore.rules` e tocca Pubblica. Non saltare questo passo.

## 4. Firebase: accesso con Google

1. Menu a sinistra: Security > Authentication > Inizia.
2. Scheda Metodo di accesso (Sign-in method): apri Google, attivalo, scegli l'email di assistenza e salva.
3. Scheda Impostazioni > Domini autorizzati: aggiungi `luigi-malatacca.github.io`.

## 5. GitHub

1. Crea un repository pubblico, ad esempio `a-che-punto-ero`.
2. Add file > Upload files: carica tutti i file di questa cartella.
3. Settings > Pages > Deploy from a branch > `main`, cartella `/ (root)` > Save.
4. Dopo un paio di minuti l'app è su `https://luigi-malatacca.github.io/a-che-punto-ero/`.

## 6. Telefono di Federica

1. Apri l'indirizzo con Chrome ed entra con il suo account Google.
2. Incolla la chiave TMDB: si fa una volta sola e resta nel suo account, non nel repository.
3. Tre puntini in alto a destra > Aggiungi a schermata Home (o Installa app).

I menu di Firebase possono apparire in inglese o con nomi leggermente diversi.

## 7. Avvisi dei nuovi episodi

Ogni mattina GitHub controlla le uscite (`.github/workflows/avvisi.yml`, codice in `avvisi/`). Serve un segreto, da impostare una volta:

1. Firebase: Impostazioni progetto > Account di servizio > Genera nuova chiave privata. Scarica un file JSON.
2. GitHub: Settings > Secrets and variables > Actions > New repository secret. Nome `FIREBASE_SERVICE_ACCOUNT`, valore l'intero contenuto del file.
3. Cancella il file dal telefono o dal computer: dà pieno accesso ai dati.
4. GitHub: Actions > Avvisi nuovi episodi > Run workflow. Poi nell'app: profilo > Attiva gli avvisi.

I registri di Actions sono pubblici: contengono solo numeri, mai titoli o email.
