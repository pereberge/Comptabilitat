# Fitxa compartida de persona

**Utilitats → Llistats** conté les opcions Persones, Clients i Proveïdors,
totes amb consulta i exportació CSV. Amb permís d’escriptura comptable es poden
crear i editar persones des d’aquests llistats.

La persona desa una única fitxa fiscal i de contacte. Pot existir sense rol,
ser client, proveïdor o tots dos, també sense NIF. En afegir un rol es crea
automàticament el subcompte 4300 o 4000 mitjançant la numeració existent.
Els rols amb comptes vinculats es conserven; no s’eliminen comptes ni documents.

Les dades es comparteixen entre els comptes vinculats. Les condicions de
cobrament, pagament i els mandats SEPA continuen desats individualment a cada
compte. Les factures i altres documents històrics conserven les seves dades.

## Fitxes existents

La migració no uneix ni modifica automàticament cap fitxa antiga. El llistat
agrupa els comptes existents pel NIF normalitzat i avisa si tenen dades diferents.
En editar el grup es pot seleccionar una fitxa d’origen, revisar les dades i
confirmar l’actualització de tots els comptes afectats. Les fitxes sense NIF
continuen separades fins que tenen un vincle explícit a una persona.

Els comptes nous creats pels circuits habituals amb un NIF que ja té una persona
utilitzen la seva fitxa compartida. L’editor de comptes permet canviar dades de
pagament, però deriva els canvis del perfil compartit cap al llistat de persones.

## Integritat

- `GET /api/people`: persones i grups antics de l’empresa actual.
- `POST /api/people`: alta o adopció d’un grup mitjançant `anchor_account_id`.
- `PATCH /api/people/:id`: edició d’una fitxa compartida.
- Les escriptures exigeixen `accounting_write`, revisió explícita i UUID de petició.
- Les edicions comproven la versió i la signatura dels perfils originals, inclosos
  els comptes afectats. Els canvis concurrents obliguen a tornar a obrir la fitxa.
- Persona, comptes, vincles, auditoria i reintents es desen en una sola transacció.
- Les còpies conserven les fitxes i els vincles, remapen els identificadors i
  rebutgen perfils incompatibles amb els comptes del destí.

Migració: `057_people.sql`. Proves aïllades: `node scripts/verify-purchase-mysql.mjs --people`.
## Importació CSV de persones

A **Utilitats → Llistats → Persones**, **Importar persones CSV** permet
descarregar la plantilla, comprovar el fitxer i revisar les files abans d’importar.
La importació és única, des de Persones; Clients i Proveïdors hi enllacen.

La plantilla inclou nom, NIF, relació, adreça, codi postal, població, província,
país, persona de contacte, telèfon, correu electrònic, **compte bancari IBAN**,
**tipus de pagament**, dies de venciment, terminis, interval en mesos i dia fix.
Les columnes específiques Client/Proveïdor permeten condicions diferents; si són
buides, s’utilitzen les condicions generals. Els camps numèrics buits utilitzen
els valors existents del programa: 30 dies, un termini, un mes i sense dia fix.

Relació: `Persona`, `Client`, `Proveïdor` o `Client i proveïdor`. Una persona
sense relacions no pot tenir condicions de pagament. Tipus de pagament:
`transfer`, `direct_debit`, `cash`, `card`, `other` o buit per utilitzar el de
l’empresa. L’IBAN es valida; importar una domiciliació no crea un mandat SEPA.

Format: CSV UTF-8 amb capçalera, separat per punt i coma, coma o tabulador;
màxim 2.000 persones i 500 KB. S’accepten capçaleres de la plantilla o noms tècnics
(`name`, `roles`, `iban`, `payment_method`, etc.). Es conserven els zeros inicials
dels codis postals i els camps entre cometes.

La primera fase crea persones noves i els comptes necessaris dins de l’empresa
seleccionada. Els NIF existents o repetits bloquegen el fitxer. La importació
és completa o es desfà íntegrament si falla; els reintents amb la mateixa petició
no dupliquen registres. Si les dades canvien després de la previsualització,
cal tornar a comprovar el fitxer. Les fitxes actuals es conserven.

L’IBAN i les condicions de pagament es poden consultar a **Consultar fitxes**
i s’inclouen a les exportacions CSV, separats per relació. No cal cap migració
nova; s’utilitzen els perfils de pagament dels comptes existents.

## Condicions de pagament i ajuda de poblacions

L’editor de persones mostra les condicions de cada compte vinculat i les dels
comptes nous segons la relació triada. Permet seleccionar el tipus de pagament
i el venciment de les taules generals, editar IBAN i terminis i completar el
mandat SEPA dels comptes de client. Les condicions d’un compte no substitueixen
les dels altres. Si un altre usuari les modifica després d’obrir la fitxa, cal
tornar-la a obrir abans de desar.

La fitxa fiscal inclou cerca de població/codi postal amb elecció explícita.
El resultat completa població, codi postal, província i país; es poden ajustar
manualment. La cerca no modifica les fitxes desades per si mateixa.

Les exportacions i importacions CSV inclouen opcionalment `payment_code`,
`payment_description`, `term_code` i `term_description`, també per relació.
Aquests camps conserven la selecció històrica: s’informen en parelles de codi i
descripció juntament amb la forma operativa `payment_method` i els dies
`due_days`. No canvien automàticament les condicions d’una fila importada en
funció de modificacions posteriors al catàleg.


## Actius i reutilització de persones

La migració 063_people_active.sql afegeix l’estat actiu. Les fitxes existents queden actives per defecte. La plantilla i l’exportació de Persones comparteixen les 42 columnes, amb Actiu al final (Sí/No o 1/0; buit significa actiu). El llistat permet filtrar actius, inactius o tots. Les còpies conserven l’estat.

El selector de persona existent reutilitza el mateix registre, inclús sense NIF. Des de Clients o Proveïdors afegeix la relació corresponent i conserva les anteriors. Les dades fiscals i de contacte són compartides. Les condicions del compte existent es proposen per al nou rol i cal revisar-les abans de desar. Els mandats SEPA no es copien.

La importació continua sent una alta: no sobreescriu NIF existents. Els errors i les condicions diferents entre comptes del mateix rol requereixen revisió abans de reimportar.
