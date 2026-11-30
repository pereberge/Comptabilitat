export function ledgerDefaultDates(bounds,today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date())){
 const to=today<bounds.from?bounds.from:today>bounds.to?bounds.to:today;
 const [year,month,day]=to.split('-').map(Number);
 const first=new Date(Date.UTC(year,month-7,1));
 const lastDay=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
 first.setUTCDate(Math.min(day,lastDay));
 const from=first.toISOString().slice(0,10);
 return {from:from<bounds.from?bounds.from:from,to};
}
