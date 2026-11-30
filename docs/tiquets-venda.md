# Tiquets de venda

Registre intern de vendes pendents de facturació: tiquet → albarà → factura.
El client és obligatori a cada tiquet. La pantalla és a **Facturació → Vendes →
Tiquets**, amb alta, consulta, confirmació, cancel·lació i selecció dels tiquets
per crear un albarà.

## Activació per empresa

A **Empreses → Actualitzar dades → Dades fiscals**, les opcions
`delivery_notes_enabled` (albarans de compra i venda) i `sales_tickets_enabled`
(tiquets de venda) determinen els accessos del menú. Els tiquets requereixen
tenir els albarans activats. Les empreses noves comencen amb les dues opcions
desactivades. La migració conserva activats els circuits que ja tenen documents.

Desactivar una opció conserva les dades i permet consultar els documents
existents en mode lectura. El servidor també impedeix crear o modificar documents
del circuit desactivat. La configuració es desa a la base de dades de cada empresa
i se sincronitza amb el catàleg central.

- Cada tiquet té referència única per empresa, data, client i entre 1 i 100 línies.
- Cada línia conserva article opcional, descripció, quantitat, preu sense IVA,
  descompte i tipus d’IVA. El preu és obligatori; zero és un valor vàlid.
- Els esborranys es poden editar. Per confirmar cal enviar la versió actual i
  `reviewed: true`. Els tiquets confirmats conserven les dades originals.
- La conversió agrupa tiquets confirmats del mateix client en un albarà
  esborrany, amb un màxim de 100 línies i una data igual o posterior a tots els
  tiquets seleccionats. Conserva els imports originals encara que canviï el catàleg.
- Cada tiquet es pot convertir una vegada. La cancel·lació de l’albarà conserva
  els vincles i no allibera els tiquets per tornar-los a convertir.
- L’albarà generat conserva les línies dels tiquets. Es pot confirmar i facturar
  amb el circuit existent; les factures admeten un màxim de 40 línies.
- El registre, la confirmació i la conversió no creen assentaments ni cobraments.
  La comptabilització continua al pas de factura. La gestió fiscal i la impressió
  de tiquets de TPV no formen part d’aquesta fase.

## API

Totes les operacions utilitzen l’empresa de `X-Company-Id`. Les escriptures
requereixen `accounting_write` i un `request_id` UUID. Els reintents amb la mateixa
petició retornen el resultat original; una petició diferent amb la mateixa clau falla.

- `GET /api/sales-tickets`: llistat amb filtres `from`, `to`, `status` i `customer_account_id`.
- `GET /api/sales-tickets/:id`: detall, totals i albarà vinculat.
- `POST /api/sales-tickets`: alta d’esborrany amb el format de línies dels albarans.
- `PATCH /api/sales-tickets/:id`: modificació d’esborrany amb `version`.
- `POST /api/sales-tickets/:id/confirm`: confirmació amb `version` i `reviewed`.
- `POST /api/sales-tickets/:id/cancel`: cancel·lació amb `version` i `reason`.
- `POST /api/sales-tickets/delivery-note`: conversió amb `tickets: [{id, version}]`,
  `reference`, `document_date`, `reviewed: true` i `request_id`.

La conversió crea l’albarà, els vincles, l’auditoria i les respostes de reintent
en una única transacció. Un error reverteix tots els canvis. Les còpies inclouen
els tiquets, les línies i l’ordre dels documents d’origen, amb identificadors
adaptats a l’empresa de destinació durant la restauració.

Migracions: `055_sales_tickets.sql` i `056_company_sales_features.sql`, mitjançant el procés habitual de migracions
central i per empresa. Validació aïllada: `node scripts/verify-purchase-mysql.mjs --sales-tickets`.
