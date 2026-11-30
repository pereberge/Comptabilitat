import {reconciliationSignedAmount as cents} from '../../../shared/reconciliation-proposals.js';
const words=value=>new Set(String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().split(/[^A-Z]+/).filter(word=>word.length>=4&&!['PAGO','PAGAMENT','COBRO','CARGO','TRANSFERENCIA','RECIBO','CUENTA'].includes(word)));
export function counterpartSuggestions(accounts,movement,proposal,bankCode){
 const tokens=words(movement.concept),value=cents(movement.amount),proposed=new Set((proposal?.lines||[]).filter(line=>line.code!==bankCode).map(line=>String(line.account_id)));
 const tax=/IMPUEST|TRIBUT|HACIENDA|AEAT/.test([...tokens].join(' '));
 return accounts.filter(account=>account.code!==bankCode).map(account=>{
  const reasons=[];let score=0;
  if(proposed.has(String(account.id))){score+=100;reasons.push(proposal.basis||'Contrapartida proposada en aquest moviment');}
  const overlap=[...words(account.description)].filter(word=>tokens.has(word)).length;
  if(overlap){score+=overlap*10;reasons.push('Coincidència amb el concepte');}
  if(tax&&/^(470|475)/.test(account.code)){score+=5;reasons.push('Compte d’Hisenda: cal revisar el tribut');}
  if(account.reconciliation_balance!=null&&value!==0n&&cents(account.reconciliation_balance)===value){score+=20;reasons.push('Saldo pendent igual a l’import i de sentit compensable');}
  return {account,reasons,score};
 }).filter(row=>row.score>0).sort((a,b)=>b.score-a.score||a.account.code.localeCompare(b.account.code)).slice(0,8);
}
