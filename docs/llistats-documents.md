# Llistats de factures, albarans i tiquets

**Utilitats → Llistats** inclou tres opcions noves: **Factures**, **Albarans** i
**Tiquets**, juntament amb Persones, Clients i Proveïdors.

- Factures: factures comptabilitzades de compra/venda, propostes de factura
  pendents i factures de compra sense factura comptabilitzada vinculada.
- Albarans: documents de venda i, amb permís de consulta de Compres, de compra.
- Tiquets: documents de venda. Es poden consultar documents històrics encara que
  el circuit de l’empresa estigui desactivat; les escriptures mantenen les regles
  existents del circuit i els permisos.

La cerca admet número/referència, nom del client/proveïdor, NIF, compte i data.
Els filtres inclouen interval de dates, compra/venda, estat i documents sense
data. Inicialment s’utilitzen les dates de l’exercici seleccionat. **Buscar**
aplica els canvis; mentre hi ha filtres pendents d’aplicar, les exportacions
queden desactivades per evitar que s’enviï un llistat diferent del que s’ha triat.

Clicar el número o **Obrir** mostra el component de gestió existent: detall de
factura comptabilitzada, proposta de factura, editor de Compres, editor d’albarà
de venda o editor de tiquet. Els esborranys s’editen amb els permisos corresponents;
els documents confirmats conserven les seves restriccions. Les factures de compra
ja comptabilitzades apareixen una sola vegada, a partir de la factura definitiva.

**Descarregar PDF del llistat** genera un document A4 apaïsat amb l’empresa,
els filtres i les files. **Preparar correu del llistat** descarrega un esborrany
`.eml` amb aquest PDF adjunt: l’usuari el revisa i l’envia des del seu programa
de correu. **Exportar CSV** conserva les mateixes files i utilitza la protecció
habitual de les exportacions del programa. Cada factura comptabilitzada també
ofereix el correu individual de factura ja existent.

El correu del llistat envia el PDF de les files filtrades. No adjunta tots els documents
individuals al mateix correu. Els imports d’albarans, tiquets i esborranys de
Compres sense total de capçalera es mostren amb un guió; es consulten dins del
document original.

Les consultes es limiten a l’empresa de la petició i els permisos de Compres
determinen si s’inclouen els seus esborranys i albarans. No es modifica cap document
per generar el llistat ni el correu. No cal cap migració.

Si hi ha més de 5.000 resultats s’indica que el llistat és parcial i es demana
acotar els filtres abans d’exportar. La descàrrega exigeix l’empremta de les files
consultades i la comprova abans i després de generar el PDF. Un canvi concurrent
obliga a actualitzar el llistat abans de descarregar-lo o preparar-ne el correu.

API: `GET /api/document-lists/:kind`, `GET /api/document-lists/:kind/pdf` i
`POST /api/document-lists/:kind/email-draft`, on `kind` és `factures`, `albarans`
o `tiquets`. El PDF rep els filtres i `fingerprint`; el correu rep `filters`,
`fingerprint`, `to`, `subject` i `message`. Preparar un esborrany de correu és una
operació de consulta i manté el permís de lectura de les dades incloses.

## Factures enviades i reenviaments

Només les factures tenen seguiment d’enviament. Per indicació de l’usuari, preparar
correctament la descàrrega del correu individual `.eml` la marca automàticament
com **Enviada**. És un registre de preparació/descàrrega del correu: el programa
no comprova l’enviament efectiu ni la recepció des del programa de correu extern.
El correu del llistat complet, els PDF sense correu, els pressupostos, els
albarans i els tiquets no marquen cap factura com enviada.

El llistat de factures mostra el nombre d’enviaments i la data de l’últim.
El filtre **Enviament** permet consultar totes, **Només factures enviades** o les
pendents. Dins del diàleg de correu es pot obrir **Consultar enviaments** per
veure data, destinatari informat, assumpte, missatge i si era el primer enviament
o una còpia.

Quan hi ha un enviament registrat, s’avisa abans de descarregar un altre correu
i cal marcar explícitament la confirmació de reenviament. El servidor comprova
també el comptador: un enviament concurrent obliga a revisar de nou l’historial.
Cada reenviament afegeix **Còpia de l’enviament** a l’assumpte i al missatge i
`copia-enviament-` al nom del correu i del PDF adjunt. Els bytes del PDF original
del proveïdor es conserven; la indicació de còpia identifica el reenviament.

El registre és per empresa i factura i conserva l’actor, el destinatari preparat,
l’ordre d’enviament i el correu generat. Els reintents de la mateixa petició
retornen el mateix fitxer i no dupliquen registres. No es modifica cap assentament
ni rebut. L’opció alternativa `mailto` de factures es retira del diàleg per
concentrar aquest seguiment en la descàrrega `.eml`; els pressupostos conserven
el seu circuit anterior.

Migració: `062_invoice_email_deliveries.sql`, central i bases d’empresa. El
seguiment comença a partir de l’activació: no s’infereixen correus antics enviats
fora d’aquest circuit. Les còpies per exercici o empresa inclouen els registres
i els correus amb els seus hashes; la recuperació remapa la factura conservant
els bytes. Esborrar explícitament una factura elimina també els seus enviaments;
la previsualització de l’esborrat detecta si se n’ha afegit un de nou.

API d’historial: `GET /api/invoices/:id/email-deliveries`. La descàrrega `.eml`
accepta `request_id`, `expected_send_count` i `confirm_resend`. Respon amb
`X-Invoice-Email-Count` perquè la pantalla actualitzi l’estat. La validació
integrada s’executa amb `node scripts/verify-purchase-mysql.mjs --invoice-sent`.

## Correu individual d’albarans i tiquets

Les files d’albarans de compra/venda i tiquets inclouen **PDF del document** i
**Correu del document**. El primer permet descarregar qualsevol estat amb marca
visible d’esborrany o cancel·lat; el correu només es prepara per documents
confirmats. Els circuits desactivats conserven l’accés de consulta històrica.

El destinatari inicial és el correu de la fitxa del client o proveïdor. Es pot
canviar juntament amb l’assumpte i el missatge. **Descarregar correu amb PDF**
prepara un `.eml` editable amb el PDF individual adjunt. No envia automàticament
el missatge ni modifica el document, els assentaments o els cobraments.

El PDF mostra referència, data, empresa, client/proveïdor, línies, quantitats,
preus, descomptes, IVA i totals decimals exactes. Les línies sense preu es marquen
amb un guió i el total queda pendent de valorar. El tiquet és un document de
gestió i no acredita el pagament ni substitueix una factura. El PDF de compra
s’identifica com a còpia de gestió: l’original correspon al proveïdor.

Aquests documents no disposen de còpia fiscal congelada en confirmar: el PDF
utilitza les fitxes actuals i ho indica al peu. La versió i l’empremta de les dades
impreses es comproven abans i després de generar-lo. Si canvien el document o
les dades fiscals, cal tornar a preparar el correu/PDF.

API: `GET /api/document-delivery/:kind/:id` retorna les dades de preparació;
`GET /api/document-delivery/:kind/:id/pdf` rep `version` i `fingerprint`;
`POST /api/document-delivery/:kind/:id/email-draft` rep també `to`, `subject`
i `message`. `kind` és `sale_note`, `purchase_note` o `ticket`. Les operacions
de compra exigeixen `purchases_read`; el correu és una descàrrega de consulta.

No cal cap migració. Validació amb empreses fictícies:
`node scripts/verify-purchase-mysql.mjs --document-delivery`.
