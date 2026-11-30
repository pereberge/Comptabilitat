const invalid=()=>{throw new Error('CSV_INVALID');};
export function csvTable(text,separator){
 const rows=[];let row=[],cell='',quoted=false,closed=false;
 for(let i=0;i<text.length;i++){
  const char=text[i];
  if(quoted){if(char==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=char;continue;}
  if(char==='"'){if(cell||closed)invalid();quoted=true;}
  else if(char===separator){row.push(cell);cell='';closed=false;}
  else if(char==='\n'||char==='\r'){if(char==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(value=>value.trim()))rows.push(row);row=[];cell='';closed=false;}
  else{if(closed)invalid();cell+=char;}
 }
 if(quoted)invalid();row.push(cell);if(row.some(value=>value.trim()))rows.push(row);return rows;
}
