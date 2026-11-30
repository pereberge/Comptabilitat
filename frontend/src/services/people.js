import {api} from './accounting.js';
import {errorText} from '../locales/accounting.js';
export const peopleApi=(path='',options={})=>api('/people'+path,{timeoutMs:300000,...options});
const errors={
 PERSON_ACTIVE:'Actiu ha de ser Sí o No, 1 o 0.',
 PERSON_PAYMENT_CHANGED:'Les condicions de pagament o el mandat han canviat. Tanca la fitxa i torna-la a obrir abans de desar.',
 PEOPLE_CSV_INVALID:'El CSV no és vàlid. Utilitza la plantilla i comprova les cometes i el nombre de columnes.',
 PEOPLE_CSV_SIZE:'Utilitza un CSV UTF-8 de màxim 500 KB i 2.000 persones.',
 PEOPLE_CSV_HEADERS:'Revisa les capçaleres del CSV: nom i relació són obligatoris. Utilitza les columnes de la plantilla.',
 PEOPLE_CSV_ERRORS:'El fitxer conté errors. Torna a comprovar-lo abans d’importar.',
 PEOPLE_CSV_PAYMENT_ROLE:'Les condicions de pagament necessiten la relació Client o Proveïdor corresponent.',
 PERSON_CHANGED:'Les dades han canviat. Tanca la fitxa, actualitza el llistat i torna-la a obrir.',
 PERSON_DUPLICATE:'Ja hi ha una persona amb aquest NIF. Busca-la al llistat i edita la seva fitxa.',
 PERSON_NOT_FOUND:'No s’ha trobat la persona en aquesta empresa.',
 PERSON_ROLES:'Revisa si la persona és client, proveïdor o tots dos.',
 PERSON_KEEP_ROLES:'Cal conservar les relacions que ja tenen comptes vinculats.',
 PERSON_REVIEW_REQUIRED:'Revisa les dades i marca la confirmació abans de desar.',
 PERSON_SHARED_PROFILE:'Edita les dades compartides des de Llistats → Persones.',
};
export const peopleError=cause=>errors[cause?.code]||errorText(cause);
