# Taules a Utilitats

**Utilitats → Taules** reuneix quatre catàlegs compartits per totes les empreses:

- **Tipus de pagament:** codi, descripció i forma operativa dels rebuts
  (transferència, domiciliació, efectiu, targeta o altres).
- **Venciments:** codi, dies i descripció. S’admeten de 0 a 3650 dies enters;
  zero significa al comptat.
- **Bancs:** catàleg existent d’entitats amb SWIFT/BIC, utilitzat pels bancs de
  l’empresa. El compte IBAN i l’identificador de presentador continuen a la
  configuració de cada empresa i banc.
- **Poblacions i codis postals:** codi postal, població, província opcional i país.
  El codi postal és text i conserva els zeros inicials. Un mateix codi postal pot
  correspondre a diverses poblacions i països; la combinació país/codi/població
  és única.

Tots els usuaris autenticats poden consultar i cercar. El perfil Màster pot crear
i editar registres, seguint els permisos existents del catàleg de bancs. No hi ha
eliminació. Les edicions comproven la versió per impedir que una fitxa antiga
sobreescrigui un canvi concurrent.

Els codis de pagament i venciment tenen fins a 20 caràcters i s’emmagatzemen en
majúscules. S’hi admeten lletres, números, punts, guions i guions baixos. Els
venciments inicials són al comptat, 30, 60 i 90 dies; els tipus de pagament
inicials corresponen a les cinc categories existents del programa. La taula de
poblacions comença buida per introduir-hi les dades que es necessitin.

Les taules noves es creen només a la base central amb
`060_general_catalogs.sql`. S’exclouen de la còpia de dades i esquema per crear
bases d’empresa, com el catàleg de bancs existent. No depenen de l’exercici ni
del selector d’empresa.

API nova: `GET /api/general-tables/:kind`, `POST /api/general-tables/:kind` i
`PUT /api/general-tables/:kind/:id`, on `kind` és `payment-methods`,
`payment-terms` o `postal-codes`. Les actualitzacions inclouen `version`.
Les rutes existents `/api/general-tables/banks` es conserven.

## Connexió amb persones i rebuts

Les fitxes de persones i de subcomptes permeten seleccionar tipus de pagament i
venciments d’aquestes taules. En seleccionar-los, es copien codi, descripció,
forma de pagament i dies al perfil del compte. Canviar manualment la forma o els
dies elimina la selecció de taula corresponent. Les opcions ja desades mostren
els valors històrics; tornar a seleccionar un codi carrega la versió actual.

Cada compte de client o proveïdor conserva condicions independents, encara que
pertanyi a la mateixa persona. L’editor de persones inclou IBAN i el mandat SEPA
dels comptes de client. Només s’actualitzen les condicions editades, amb
comprovació del perfil anterior. Persona, comptes, condicions, mandat i auditoria
es desen en una transacció.

Els rebuts automàtics de factures utilitzen els dies, terminis i forma operativa
desats. Les factures conserven el seu perfil de pagament i els documents existents
no canvien quan s’edita una taula. Les remeses continuen utilitzant els comptes
bancaris de l’empresa i el SWIFT/BIC del catàleg de bancs. Importar o seleccionar
una domiciliació no equival a disposar d’un mandat signat: el circuit existent
comprova les dades del mandat abans de preparar la remesa.

La cerca de poblacions s’obre amb **Cercar població o codi postal**, a la fitxa
fiscal. Des de dos caràcters consulta un màxim de 100 coincidències. L’usuari
escull explícitament la població i es copien codi postal, població, província i
país. Si diverses poblacions comparteixen codi postal, no se’n tria cap de manera
automàtica. Els camps continuen sent editables manualment.

`061_payment_catalog_method.sql` afegeix la forma operativa al catàleg central.
Els cinc codis estàndard adopten la forma existent; els tipus personalitzats
parteixen d’«Altres» i el Màster pot assignar-los la forma adequada. No cal una
migració a les bases d’empresa: els perfils utilitzen els camps JSON existents.

La consulta postal utilitza `GET /api/general-tables/postal-codes?search=...`.
Validació integrada amb dades fictícies:
`node scripts/verify-purchase-mysql.mjs --reference-integration`.
