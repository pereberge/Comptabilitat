# Articles: IVA i importació CSV

**Facturació → Articles → Importar articles CSV** inclou plantilla, comprovació
de cada fila i revisió explícita abans de desar. Importa articles nous dins de
l’empresa seleccionada, sense substituir els existents.

Columnes de la plantilla:

| Camp | Contingut |
|---|---|
| Codi | Obligatori, únic a l’empresa; es conserven els zeros inicials |
| Descripció | Obligatòria, màxim 300 caràcters |
| Unitat | Codi d’una unitat existent; buit per utilitzar `u` |
| Preu venda sense IVA | Opcional, fins a sis decimals; buit significa sense preu |
| Tipus IVA | Obligatori, percentatge entre 0 i 100 amb fins a dos decimals |
| Actiu | `1` o `0`; buit significa actiu |
| Compte proveïdor | Subcompte complet de proveïdor de la mateixa empresa |
| Codi del proveïdor | Referència de l’article; requereix el compte de proveïdor |

CSV UTF-8, separat per punt i coma, coma o tabulador, amb capçalera i un màxim
de 250 articles i 500 KB. També s’accepten els noms tècnics: `code`,
`description`, `unit_code`, `sales_price`, `tax_rate`, `active`,
`supplier_account_code`, `supplier_code`. Preu i IVA accepten coma decimal si
el separador és punt i coma o el camp està entre cometes.

La previsualització comprova els codis repetits/existents, imports, unitats i
proveïdors. La importació és atòmica: si falla una fila, es desfà tot el lot.
Els reintents de la mateixa petició no dupliquen articles. Si canvia el catàleg,
cal tornar a comprovar el fitxer.

L’IVA es mostra al catàleg i es pot modificar al diàleg **Preu de venda**.
Canviar-lo exigeix que el preu i l’IVA anteriors encara coincideixin amb el
servidor. Seleccionar l’article proposa el seu IVA a factures simples de venda,
albarans de compra/venda, comandes, tiquets i pressupostos. Els documents
existents conserven les línies i no es recalculen en canviar el catàleg.

Migració controlada: `059_article_tax_rate.sql`, amb IVA inicial del 21 % per
conservar el comportament anterior. Cal revisar el catàleg i ajustar els articles
amb altres tipus. Les còpies noves conserven l’IVA; les antigues continuen
sent vàlides i utilitzen el valor predeterminat en restaurar.

API: `POST /api/items/import/preview` (`csv`) i `POST /api/items/import`
(`csv`, `source_hash`, `reviewed`, `request_id`). Les mateixes rutes sota
`/api/purchases/items` utilitzen els permisos d’escriptura de Compres. L’edició
de preu accepta `tax_rate` i `previous_tax_rate` quan es modifica també l’IVA.
