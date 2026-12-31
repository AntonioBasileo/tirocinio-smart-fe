# tirocinio-smart-fe

Front end per la gestione dei tirocini degli studenti dell'Università degli Studi di Salerno. Angular 22,
componenti standalone, signal forms, CSS semplice.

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

Nella demo si sceglie il ruolo (studente, professore, azienda o admin; sul telefono da un menu a tendina): email e
password si compilano e si entra premendo «Accedi». «Primo accesso» apre la pagina già compilata con un account
di prova, la cui password provvisoria è `demo-provvisoria`. I dati stanno in memoria: ricaricando la pagina
tornano quelli iniziali.

## Account e password

Gli account li crea solo un amministratore, e l'applicazione non invia email. Il sistema genera una password
provvisoria, mostrata una sola volta, che al primo accesso va sostituita con una propria: dalla pagina di accesso
con «Primo accesso», oppure accedendo con quella provvisoria. Chi l'ha dimenticata la chiede di nuovo a un
amministratore.

L'amministratore cerca un utente per nome, cognome, email o matricola.

## Grafica

- Colori, misure e stili comuni sono in `src/theme.css`; `src/styles.css` carica i caratteri e il tema.
- Titoli in Source Serif 4, testo in Inter, serviti dall'applicazione (nessuna CDN). Le licenze OFL sono in
  `public/licenses` e finiscono nella build.
- I pulsanti si fanno con `appButton` e `appIconButton` (`src/app/shared/button.ts`), salvo la crocetta che
  toglie una skill; le icone con `app-icon`.

## Struttura

- `src/styles.css` e `src/theme.css`: caratteri, token grafici e stili comuni
- `src/app/core`: accesso OAuth2, sessione, permessi, richieste al back end, notifiche
- `src/app/layout`: barra e menu (a scomparsa fino a 900 px di larghezza), avviso delle notifiche e cambio password
- `src/app/shared`: componenti e funzioni riusabili
- `src/app/features`: le pagine, caricate solo quando servono
- `src/demo`: back end finto, incluso solo nella configurazione `demo`

## Accesso e pubblicazione

L'accesso usa OAuth2 (Authorization Code con PKCE, client pubblico `tirocinio-smart-fe`) e richiede `https`
oppure `localhost`. Per `npm start` il back end deve avere registrato il redirect
`http://localhost:4200/auth/callback`.

Il server che pubblica il front end usa HTTPS, rinvia ogni rotta a `index.html`, sta sulla stessa origine delle
API (`/api`) e invia queste intestazioni, da provare sul server scelto:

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
  query di `/api/users` (`q`) contiene nome, email o matricola, e quella di `/auth/callback` il codice di accesso.
- Il proxy sovrascrive `X-Forwarded-For` con l'indirizzo del client, senza accodarlo a quello ricevuto: il back
  end ci basa i limiti ai tentativi (in 15 minuti 5 per rete e account, condivisi da accesso e primo accesso, e
  50 per rete).
- I parametri del redirect a `/auth/callback` vanno conservati: senza, l'accesso non si completa (dopo due giri
  a vuoto l'applicazione si ferma con un errore).
- Il rinvio a `index.html` non riguarda `/api`: quelle richieste, comprese le navigazioni verso
  `/api/oauth/authorize`, vanno al back end, e le sue risposte di errore (per esempio 404) restano tali.
- Il proxy verso il back end non riscrive l'header `Origin`: il back end lo usa contro il CSRF e rifiuta con
  403 le richieste `POST`, `PUT`, `PATCH` e `DELETE` di altra origine.

## Changelog

`CHANGELOG.md` elenca tutti i commit, dal più recente. Non va modificato a mano: dopo ogni push su `master`
`.github/workflows/changelog.yml` lo ricostruisce con [git-cliff](https://git-cliff.org), configurato in
`.git-cliff/cliff.toml`, e ne fa il commit.

- Prima del push successivo serve `git pull --rebase` (con `--autostash` se ci sono modifiche non committate).
- Mostra titolo, autore e data dei commit: niente dati riservati nei titoli. Le date sono in UTC.
- Se `master` è protetto il push del workflow fallisce: non vanno aumentati i suoi permessi.
- Le modifiche a `.git-cliff/cliff.toml` vanno riviste come quelle al workflow, perché può far eseguire comandi.
  Il workflow lo impedisce con `--no-exec`, che va mantenuto.
