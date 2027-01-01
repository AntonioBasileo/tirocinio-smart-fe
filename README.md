# tirocinio-smart-fe

Front end di TirocinioSmart, per la gestione dei tirocini di un ente: ogni installazione ha il proprio nome, logo
e colore, le proprie regole e il proprio back end. Angular 22, componenti standalone, signal forms, CSS semplice.

## Requisiti

Node.js 26, la versione in `.nvmrc`, e npm. Angular 22 supporta anche Node.js `^22.22.3` e `^24.15.0`.

## Comandi

```bash
npm ci --ignore-scripts  # installa le dipendenze senza eseguire script di installazione
npm run demo             # http://localhost:4200 con dati finti, senza back end
npm start                # http://localhost:4200, con /api inoltrato al back end (proxy.conf.json)
npm run build            # build di produzione in dist/
npm test                 # test unitari (Vitest)
```

Nella demo si sceglie il ruolo (tirocinante, tutor promotore, tutor ospitante o admin; sul telefono da un menu a tendina): email e
password si compilano e si entra premendo «Accedi». «Primo accesso» apre la pagina già compilata con un account
di prova, la cui password provvisoria è `demo-provvisoria`. I dati stanno in memoria: ricaricando la pagina
tornano quelli iniziali.

## Ruoli e percorso

- **Tirocinante:** chiede un'offerta e compila il registro delle presenze.
- **Tutor ospitante:** lavora per un soggetto ospitante; pubblica le offerte, accetta o rifiuta le richieste e
  approva le giornate.
- **Tutor promotore:** segue i tirocinanti, attiva il tirocinio dopo il sì del tutor ospitante e può compilare il
  registro al loro posto.
- **Admin:** crea gli account e i soggetti ospitanti e sceglie regole e funzioni.

Flusso, permessi e pagine per ruolo sono in `src/app/core/permissions.ts`.

## Account e password

Gli account li crea solo un amministratore, e l'applicazione non invia email. Il sistema genera una password
provvisoria, mostrata una sola volta, che al primo accesso va sostituita con una propria: dalla pagina di accesso
con «Primo accesso», oppure accedendo con quella provvisoria. Chi l'ha dimenticata la chiede di nuovo a un
amministratore.

L'amministratore cerca un utente per nome, cognome, email o codice identificativo.

## Regole e funzioni

L'amministratore le sceglie nella pagina «Impostazioni» (`/impostazioni`); valgono per tutta l'installazione e
niente di ciò che è già stato scritto si cancella.

- Funzioni che si possono spegnere: feedback, proposte di offerte, offerte suggerite dall'IA.
- Regole: codice identificativo obbligatorio, massimo di ore al giorno, registrazioni di sabato e domenica,
  giorni a disposizione per inserire una giornata.

Senza impostazioni tutto è acceso e non ci sono limiti. Il front end le legge da `GET /api/app-config`, pubblico;
le regole le applica il back end.

## Nome, logo e colore dell'ente

L'immagine è unica per tutti: ciò che distingue un'installazione sta in tre file serviti sotto `/branding/`.

| File        | Contenuto                                          | Se manca                        |
| ----------- | -------------------------------------------------- | ------------------------------- |
| `ente.json` | `{ "name": "Nome dell'ente", "color": "#0e5a5c" }` | nessun nome, colori di partenza |
| `logo.png`  | logo, mostrato accanto al nome                     | quello neutro dell'immagine     |
| `icon.png`  | icona della scheda e del telefono                  | quella dell'applicazione        |

- I valori di partenza sono in `public/branding/`. Con il nome vuoto non si vedono né nome né logo.
- Il nome ha al massimo 100 caratteri. Il colore si scrive `#rrggbb`; se è chiaro viene scurito quanto serve
  perché il testo resti leggibile. Errori e avvisi non cambiano colore.
- Solo PNG; i file dell’ente devono stare in tutto sotto 200 KB.

In Kubernetes i file vanno in una ConfigMap montata come cartella su `/srv/ente/branding`, senza `subPath` (così
gli aggiornamenti arrivano) e con `optional: true`:

```yaml
volumeMounts:
  - name: ente
    mountPath: /srv/ente/branding
    readOnly: true
volumes:
  - name: ente
    configMap:
      name: tirocinio-ente
      optional: true
```

In `/srv/ente/branding` va montata solo una ConfigMap: nginx segue i collegamenti simbolici, come richiede la
ConfigMap stessa, quindi chi controlla un volume di altro tipo potrebbe rendere pubblici file del contenitore.

## Grafica

- Colori, misure e stili comuni sono in `src/theme.css`; `src/styles.css` carica i caratteri e il tema.
- Titoli in Source Serif 4, testo in Inter, serviti dall'applicazione (nessuna CDN). Le licenze OFL sono in
  `public/licenses` e finiscono nella build.
- I pulsanti si fanno con `appButton` e `appIconButton` (`src/app/shared/button.ts`), salvo la crocetta che
  toglie una skill; le icone con `app-icon`.

## Struttura

- `src/styles.css` e `src/theme.css`: caratteri, token grafici e stili comuni
- `src/app/core`: accesso OAuth2, sessione, permessi, regole e funzioni, ente, richieste al back end, notifiche
- `src/app/layout`: barra e menu (a scomparsa fino a 900 px di larghezza), avviso delle notifiche e cambio password
- `src/app/shared`: componenti e funzioni riusabili
- `src/app/features`: le pagine, caricate solo quando servono
- `src/demo`: back end finto, incluso solo nella configurazione `demo`

## Accesso e pubblicazione

L'accesso usa OAuth2 (Authorization Code con PKCE, client pubblico `tirocinio-smart-fe`) e richiede `https`
oppure `localhost`. Per `npm start` il back end deve avere registrato il redirect
`http://localhost:4200/auth/callback`.

Il front end sta sulla stessa origine delle API (`/api`), in HTTPS, e ogni rotta rinvia a `index.html`. Le
intestazioni delle pagine sono queste: le prime, tranne HSTS che è dell'ingress, le mette il contenitore.

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  img-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self';
  form-action 'self'; frame-ancestors 'none'
Strict-Transport-Security: max-age=31536000
Referrer-Policy: same-origin
X-Content-Type-Options: nosniff
```

`worker-src blob:` serve all'esportazione Excel dei registri molto grandi. La build non inserisce il CSS critico
in linea (`inlineCritical`), che richiederebbe script in linea.

Per l'inoltro delle richieste:

- Il server che pubblica il front end e il proxy registrano le richieste senza query string e senza `Referer`: la
  query di `/api/users` (`q`) contiene nome, email o codice identificativo, e quella di `/auth/callback` il codice di accesso.
- Il proxy sovrascrive `X-Forwarded-For` con l'indirizzo del client, senza accodarlo a quello ricevuto: il back
  end ci basa i limiti ai tentativi (in 15 minuti 5 per rete e account, condivisi da accesso e primo accesso, e
  50 per rete).
- I parametri del redirect a `/auth/callback` vanno conservati: senza, l'accesso non si completa (dopo due giri
  a vuoto l'applicazione si ferma con un errore).
- Il rinvio a `index.html` non riguarda `/api`: quelle richieste, comprese le navigazioni verso
  `/api/oauth/authorize`, vanno al back end, e le sue risposte di errore (per esempio 404) restano tali.
- Il proxy verso il back end non riscrive l'header `Origin`: il back end lo usa contro il CSRF e rifiuta con
  403 le richieste `POST`, `PUT`, `PATCH` e `DELETE` di altra origine.

## Contenitore

> **Attenzione:** l'immagine non è ancora stata costruita né provata. Non va pubblicata né installata prima
> delle prove.

Il `Dockerfile` compila la build di produzione, mai la demo, e la serve con nginx (`nginx.conf`) sulla porta
8080, senza root. Le immagini di base (`node:26.15.1-trixie-slim` per compilare, `nginx:1.30.9-alpine-slim` per
servire) sono fissate con il digest nel `Dockerfile`.

```bash
docker build -t tirocinio-smart-fe .
docker run --rm --read-only --tmpfs /tmp -p 8088:8080 tirocinio-smart-fe
```

Il contenitore fa da sé:

- rinvia le rotte a `index.html` conservando la query, e risponde 404 ai file che non ci sono;
- invia `Content-Security-Policy`, `Referrer-Policy` e `X-Content-Type-Options` come sopra, `no-store` su
  `index.html`, cache di un anno sui soli file con l'impronta nel nome e `no-cache` sugli altri;
- scrive i log di accesso senza query string, `Referer` e identificativo del tirocinio; degli errori scrive solo
  quelli dei processi, perché quelli di una richiesta ne riporterebbero la riga (lo stato è nel log di accesso);
- risponde 200 a `/healthz`, senza interrogare il back end;
- scrive solo in `/tmp`, e con `SIGQUIT` termina le richieste in corso.

Non contiene indirizzi del back end e non inoltra `/api` (risponde 404). La `Content-Security-Policy` delle
pagine la mette solo lui: le risposte del back end hanno la propria. Spetta all'ingress:

- inoltrare al back end solo `/api`, senza riscrivere il percorso, e tutto il resto al front end, sullo stesso
  host, conservando `Host`;
- HTTPS, il rinvio da HTTP e `Strict-Transport-Security`;
- sovrascrivere `X-Forwarded-For` e non riscrivere `Origin`;
- registrare le richieste senza query string, `Referer` e identificativi nei percorsi;
- non aggiungere una seconda volta le intestazioni che il contenitore invia già.

Nei manifest servono la porta 8080, le sonde HTTP su `/healthz`, `runAsNonRoot` con l'utente 101,
`readOnlyRootFilesystem` con un `emptyDir` su `/tmp`, `allowPrivilegeEscalation: false` e
`capabilities.drop: [ALL]`, e `automountServiceAccountToken: false`, perché il contenitore non usa le API di
Kubernetes.

Né l’ingress né il back end devono registrare la query o il `Referer`.

Le sonde del back end sono `GET /health/live` e `GET /health/ready`: stanno fuori da `/api`, quindi dall'esterno
non ci si arriva e le interroga solo la piattaforma, direttamente. Quella del front end è `/healthz`.

`/branding/` viene dalla cartella montata e, file per file, dai valori dell'immagine. `/favicon.ico` e
`/apple-touch-icon.png`, che i browser chiedono da soli, danno `icon.png`.

Un file nuovo in `public/` va aggiunto anche a `.dockerignore`, altrimenti non entra nell'immagine.

## Changelog

`CHANGELOG.md` elenca tutti i commit, dal più recente. Non va modificato a mano: dopo ogni push su `master`
`.github/workflows/changelog.yml` lo ricostruisce con [git-cliff](https://git-cliff.org), configurato in
`.git-cliff/cliff.toml`, e ne fa il commit.

- Prima del push successivo serve `git pull --rebase` (con `--autostash` se ci sono modifiche non committate).
- Mostra titolo, autore e data dei commit: niente dati riservati nei titoli. Le date sono in UTC.
- Se `master` è protetto il push del workflow fallisce: non vanno aumentati i suoi permessi.
- Le modifiche a `.git-cliff/cliff.toml` vanno riviste come quelle al workflow, perché può far eseguire comandi.
  Il workflow lo impedisce con `--no-exec`, che va mantenuto.
