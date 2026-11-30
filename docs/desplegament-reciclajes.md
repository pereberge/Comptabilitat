# Producció: comptabilitat.reciclajesbajocinca.com

## Fase 1: preparació amb FileZilla i PuTTY

Es prepara una base **buida**, sense copiar les dades locals ni carregar la llavor
de demostració. Les plantilles són a `deploy/reciclajes/`; no substitueixen les
configuracions de l’altre domini a `deploy/`.

Abans d’instal·lar o activar res, executar a PuTTY:

```sh
cat /etc/os-release
node --version
npm --version
mysql --version
nginx -v
command -v pm2
ss -ltn
```

Cal identificar la distribució, els serveis existents i si el port 3000 ja està
ocupat. Les plantilles assumeixen MySQL 8 i un backend local al port 3000; si ja
hi ha una altra aplicació, triar un port lliure i ajustar `PORT` i **tots** els
`proxy_pass` del nou lloc. No aturar serveis ni modificar altres webs.

Fer servir SFTP a FileZilla, amb el mateix servidor i usuari de PuTTY. Pujar el
codi a un directori d’aplicació pendent de confirmar, incloent `shared/`,
`database/`, `package.json` i `package-lock.json`. Excloure `node_modules/`,
`.git/`, `.env`, `.local-backups/`, `.verification/` i els certificats locals.
No posar el codi en un directori públic servit directament per Nginx.

## Fase 2: base de dades i aplicació (pendent d’aplicar)

Amb MySQL 8 confirmat i com a administrador MySQL, executar
`deploy/reciclajes/create-database.sql`. Verificar abans que la base
`comptabilitat_reciclajes` no contingui dades d’una altra instal·lació.

Crear un usuari dedicat local. Aquestes ordres són per a **un usuari nou**;
si ja existeix, revisar-ne els permisos abans de continuar:

```sql
CREATE USER 'comptabilitat_reciclajes'@'127.0.0.1' IDENTIFIED BY RANDOM PASSWORD;
GRANT ALL PRIVILEGES ON comptabilitat_reciclajes.* TO 'comptabilitat_reciclajes'@'127.0.0.1';
```

MySQL mostra la contrasenya generada al terminal. Guardar-la directament al
servidor a `backend/.env`, amb permisos 600; no copiar-la al xat. Utilitzar
`deploy/reciclajes/production.env.example` com a plantilla, substituir
`REPLACE_ON_SERVER` i confirmar el port real de MySQL. El port 3307 del PC
local no determina el port de producció. L’aplicació no utilitza root de MySQL.

Des del directori del projecte, instal·lar les dependències amb `npm ci`,
compilar amb `npm run build` i aplicar `npm run db:migrate`. **No executar
`npm run db:seed`**: crea una empresa de demostració. Configurar el màster i
crear les empreses reals des de l’aplicació. Conservar
`COMPANY_DATABASES_ENABLED=false` per aquesta instal·lació nova; si es volen
bases físiques separades per empresa, preparar-ne l’activació abans de donar-hi
accés segons `bases-per-empresa.md`.

Reutilitzar `deploy/ecosystem.config.cjs` amb PM2 des del directori real del
projecte. Crear els directoris de còpies i PDF indicats a `.env`, accessibles
només a l’usuari del procés. No executar PM2 i systemd simultàniament per al
mateix backend. Cal Chrome/Chromium per generar PDF de factures.

## Fase 3: Nginx i HTTPS (pendent d’aplicar)

Crear el registre DNS A `comptabilitat.reciclajesbajocinca.com` amb la IP del
servidor. Revisar també qualsevol registre AAAA. Les plantilles escolten IPv4;
afegir listeners IPv6 si el DNS i el servidor en fan servir.

En Debian/Ubuntu, instal·lar el lloc amb un nom propi, per exemple
`/etc/nginx/sites-available/comptabilitat-reciclajes`. Primer utilitzar
`deploy/reciclajes/nginx-bootstrap.conf`, habilitar aquest lloc i comprovar
`nginx -t` abans de recarregar Nginx. Aquesta fase només serveix el repte ACME;
la resta retorna 503 fins a activar HTTPS.

Amb el DNS resolent al servidor, els ports 80/443 oberts i el directori
`/var/www/letsencrypt` preparat:

```sh
sudo certbot certonly --webroot -w /var/www/letsencrypt -d comptabilitat.reciclajesbajocinca.com
```

Crear la protecció HTTP addicional de la plantilla amb `htpasswd` interactiu
a `/etc/nginx/comptabilitat-reciclajes.htpasswd`, accessible al procés Nginx.
No sobreescriure un fitxer d’usuaris existent. Configurar el màster abans de
facilitar aquesta contrasenya HTTP a altres persones.

Després substituir només aquest nou lloc per `deploy/reciclajes/nginx.conf`,
comprovar `nginx -t` i recarregar. Programar la renovació del certificat amb
recarrega de Nginx, seguint `desplegament.md`. No publicar els ports del
backend ni de MySQL a Internet.

Comprovar HTTP → HTTPS, 401 sense autenticació HTTP i salut autenticada:

```sh
curl --fail http://127.0.0.1:3000/api/health
curl -I http://comptabilitat.reciclajesbajocinca.com
curl -I https://comptabilitat.reciclajesbajocinca.com
curl --user comptabilitat --fail https://comptabilitat.reciclajesbajocinca.com/api/health
```

L’última ordre demana la contrasenya HTTP. Verificar també inici de sessió,
cookie Secure, rutes internes, generació de PDF i còpies de seguretat.

**Estat:** preparació local. La base de dades, la configuració del servidor,
el DNS i el certificat encara no s’han creat ni verificat.
