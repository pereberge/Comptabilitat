# Pressupostos de venda

Circuit previst: pressupost → acceptació del client → preu proposat als albarans.

## Primera fase: dades i API

El pressupost té client obligatori (subcompte 430 o 440), referència única per
empresa, data, data final de validesa i entre 1 i 100 articles. Cada article
hi apareix una vegada, amb descripció, quantitat, preu sense IVA, descompte i IVA.
Els imports utilitzen el càlcul decimal exacte dels documents de venda existents.

Estats: `draft`, `confirmed`, `accepted`, `cancelled`.

- Un esborrany es pot editar amb la seva versió actual.
- Confirmar exigeix revisió explícita i un pressupost vigent. Conserva una còpia
  de les dades del client i l’empresa per preparar el document posteriorment.
- Acceptar exigeix confirmació prèvia, revisió i validesa en la data actual
  d’Europa/Madrid. La data final s’inclou en el període vàlid.
- Confirmar o acceptar un pressupost amb data futura o ja caducat es rebutja.
- La data d’acceptació la registra el servidor. Un pressupost acceptat conserva
  els preus encara que canviï el catàleg, i continua consultable quan caduca.
- Cancel·lar exigeix un motiu i conserva les línies, dades i acceptació anterior.
- Crear, confirmar o acceptar pressupostos no crea assentaments ni cobraments.

API amb l’empresa de `X-Company-Id`:

- `GET /api/sales-quotes`: filtres `status`, `customer_account_id`, `from`, `to`.
- `GET /api/sales-quotes/:id`: detall amb línies, totals i caducitat actual.
- `POST /api/sales-quotes`: alta d’esborrany.
- `PATCH /api/sales-quotes/:id`: modificació d’esborrany amb `version`.
- `POST /api/sales-quotes/:id/confirm`: `version`, `reviewed: true` i `request_id`.
- `POST /api/sales-quotes/:id/accept`: mateix contracte de revisió.
- `POST /api/sales-quotes/:id/cancel`: `version`, `reason` i `request_id`.

Les escriptures requereixen `accounting_write` i UUID de petició. Els reintents
no dupliquen documents. Capçalera, línies, auditoria i resposta es desen en una
transacció. Les còpies inclouen pressupostos i línies, validen dates i articles,
remapen els identificadors i bloquegen referències existents amb altres versions.

Migració: `058_sales_quotes.sql`. Validació aïllada:
`node scripts/verify-purchase-mysql.mjs --sales-quotes`.

## Segona fase: pantalla i documents

Disponible a **Utilitats → Pressupostos**, independentment que l’empresa utilitzi
tiquets o albarans. Inclou filtres de client, estat, dates, vigència i cerca per
referència, client o NIF. Els pressupostos pertanyen a l’empresa i poden superar
el canvi d’exercici.

L’editor reutilitza els articles i els preus del catàleg. Exigeix client, article
i data final de validesa; evita articles repetits. Després de confirmar, les línies
queden bloquejades. Registrar l’acceptació exigeix confirmar explícitament que el
client ha acceptat el pressupost.

- **Descarregar PDF** i **Imprimir** utilitzen les dades fiscals conservades en
  confirmar. Els esborranys, cancel·lats i caducats s’identifiquen al document.
- **Preparar correu** genera un esborrany `.eml` amb el PDF adjunt. L’usuari el
  revisa i l’envia des del seu programa de correu. També pot descarregar el PDF i
  obrir el correu amb un enllaç `mailto`, adjuntant el fitxer manualment.
- El correu només es prepara per pressupostos confirmats o acceptats i vigents.
  Confirmar o descarregar un esborrany no significa que s’hagi enviat un correu.
- Les descàrregues comproven la versió abans i després de generar el document;
  si el pressupost canvia durant la generació, cal tornar-lo a obrir.
- Els usuaris de consulta poden descarregar documents i preparar esborranys de
  correu, però no poden modificar ni acceptar pressupostos.

API de documents: `GET /api/sales-quotes/:id/pdf?version=...`,
`GET /api/sales-quotes/:id/print?version=...` i
`POST /api/sales-quotes/:id/email-draft` amb `version`, `to`, `subject`, `message`.
No requereix cap migració addicional a la `058`.

## Fase següent

Proposar el preu d’un pressupost acceptat i vigent quan s’afegeix un article
a l’albarà del client, conservant-ne la procedència i els imports. Aquesta
integració encara està pendent.
