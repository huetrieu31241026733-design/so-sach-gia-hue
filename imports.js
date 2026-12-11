export const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function money(value) {
  if(typeof value==='number') return value;
  const clean=String(value??'').trim().replace(/[^0-9.,()-]/g,'');
  if(!clean) return 0;
  if(/^[-(]?\d{1,3}([.,]\d{3})+\)?$/.test(clean)) return Number(clean.replace(/[.,()]/g,''))*(clean.startsWith('(')?-1:1);
  const decimal=clean.lastIndexOf('.')>clean.lastIndexOf(',')?'.':',';
  return Number(clean.replaceAll(decimal==='.'?',':'.','').replace(decimal,'.').replace(/[()]/g,''))*(clean.startsWith('(')?-1:1);
}
export function date(value) {
  if(value==null || value==='') return '';
  if(Number(value)>20000 && Number(value)<100000) return new Date(Date.UTC(1899,11,30)+Number(value)*86400000).toISOString().slice(0,10);
  const str=String(value).trim();
  const iso=str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const vn=str.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})(?!\d)/);
  const candidate=iso?iso[0]:vn?`${vn[3].length===2?'20':''}${vn[3]}-${vn[2].padStart(2,'0')}-${vn[1].padStart(2,'0')}`:'';
  const parsed=new Date(candidate);
  return candidate&&!isNaN(parsed)&&parsed.toISOString().slice(0,10)===candidate?candidate:'';
}
export function csv(text) {
  text=text.replace(/^\uFEFF/,'');
  const line=text.split(/\r?\n/)[0];
  const delimiter=[';',',','\t'].sort((a,b)=>line.split(b).length-line.split(a).length)[0];
  const rows=[]; let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const char=text[i];
    if(char==='"'){
      if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;
    }else if(!quoted&&char===delimiter){row.push(cell);cell='';}
    else if(!quoted&&(char==='\n'||char==='\r')){
      if(char==='\r'&&text[i+1]==='\n')i++;
      rows.push([...row,cell]);row=[];cell='';
    }else cell+=char;
  }
  if(quoted)throw Error('CSV có ô văn bản chưa đóng dấu ngoặc kép.');
  if(row.length||cell)rows.push([...row,cell]);
  return rows;
}
function xml(text){
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if(doc.getElementsByTagName('parsererror').length) throw Error('File XML không hợp lệ.');
  return doc;
}
const tags=(root,name)=>[...root.getElementsByTagNameNS('*',name)];
const val=(root,name)=>tags(root,name)[0]?.textContent?.trim()??'';
export function invoiceXml(text){
  const doc=xml(text), base=tags(doc,'DLHDon')[0]??doc;
  const seller=tags(base,'NBan')[0]??base,buyer=tags(base,'NMua')[0]??base;
  const lines=tags(base,'HHDVu').filter(n=>['','1','2','4'].includes(val(n,'TChat'))).map(n=>({
    label:val(n,'THHDVu'),qty:val(n,'SLuong')?Number(val(n,'SLuong')):1,price:Number(val(n,'DGia')||val(n,'ThTien')||0),amount:Number(val(n,'ThTien')||0),vatRate:val(n,'TSuat')
  })).filter(n=>n.label);
  return {number:val(base,'SHDon'),serial:val(base,'KHHDon'),date:date(val(base,'NLap')),seller:val(seller,'Ten'),buyer:val(buyer,'Ten'),sellerTax:val(seller,'MST'),buyerTax:val(buyer,'MST'),net:Number(val(base,'TgTCThue')||0),vat:Number(val(base,'TgTThue')||0),total:Number(val(base,'TgTTTBSo')||0),lines,note:lines.map(x=>x.label).join(' / ')};
}
export function invoiceText(text) {
  const clean=text.replace(/\s+/g,' ');
  const capture=re=>clean.match(re)?.[1]?.trim()??'';
  const d=clean.match(/(?:Ngày\s*(?:\(Date\))?\s*)(\d{1,2})\s*tháng\s*(?:\(month\))?\s*(\d{1,2})\s*năm\s*(?:\(year\))?\s*(\d{4})/i);
  const amount=label=>{const found=capture(label);return found?money(found):'';};
  let seller=capture(/Đơn vị bán hàng\s*(?:\(Seller\))?\s*:\s*(.*?)\s*Mã số thuế/i);
  let buyer=capture(/Tên đơn vị\s*(?:\([^)]*\))?\s*:\s*(.*?)\s*Mã số thuế/i);
  const tax=Array.from(clean.matchAll(/Mã số thuế\s*(?:\(Tax code\))?\s*:\s*((?:\d\s*){10,13})/gi),x=>x[1].replace(/\s/g,''));
  const rows=text.split('\n');
  const itemRows=[];
  for(let i=0;i<rows.length;i++){
    const match=rows[i].trim().match(/^(\d{1,3})\s+(.+?)\s+(Gói|Cái|Bộ|Chiếc|Tháng|Lần|Hộp|Kg)\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s*$/iu);
    if(!match)continue;
    let label=match[2];
    const previous=rows[i-1]?.trim()||'', next=rows[i+1]?.trim()||'';
    if(/\([^)]*$/.test(previous)&&!/[:=]/.test(previous)&&/^[\p{L}]/u.test(previous)&&next.endsWith(')')&&!next.includes(':')){
      label=[previous,label,next].join(' ');
    }
    itemRows.push({label,qty:money(match[4]),price:money(match[5]),amount:money(match[6])});
  }
  return {number:capture(/Số\s*\(No\.\)\s*:\s*(\d+)/i)||capture(/\bSố\s*:\s*(\d{2,})/i),serial:capture(/\b([12]C\d{2}[A-Z]{3})\b/i),date:d?date(`${d[1]}/${d[2]}/${d[3]}`):'',seller,buyer,sellerTax:tax[0]??'',buyerTax:tax[1]??'',net:amount(/(?:Cộng tiền hàng|Cộng tiền trước thuế)\s*(?:\([^)]*\))?\s*:\s*([\d.,]+)/i),vat:amount(/Tiền thuế GTGT\s*(?:\([^)]*\))?\s*:\s*([\d.,]+)/i),total:amount(/Tổng cộng tiền thanh toán\s*(?:\([^)]*\))?\s*:\s*([\d.,]+)/i),lines:itemRows,note:itemRows.map(x=>x.label).join(' / ')};
}
async function xlsx(file){
  const bytes=new Uint8Array(await file.arrayBuffer()), v=new DataView(bytes.buffer);
  let end=bytes.length-22;
  while(end>=Math.max(0,bytes.length-65557)&&v.getUint32(end,true)!==0x06054b50)end--;
  if(end<0||v.getUint32(end,true)!==0x06054b50)throw Error('Không đọc được file Excel.');
  let at=v.getUint32(end+16,true);
  const entries=new Map();
  for(let i=0;i<v.getUint16(end+10,true);i++){
    if(v.getUint32(at,true)!==0x02014b50)throw Error('File Excel bị lỗi.');
    const length=v.getUint16(at+28,true),name=new TextDecoder().decode(bytes.slice(at+46,at+46+length));
    entries.set(name,{method:v.getUint16(at+10,true),size:v.getUint32(at+20,true),offset:v.getUint32(at+42,true),expanded:v.getUint32(at+24,true)});
    at+=46+length+v.getUint16(at+30,true)+v.getUint16(at+32,true);
  }
  async function read(name){
    const en=entries.get(name);
    if(!en)return '';
    if(en.expanded>24_000_000)throw Error('Sheet Excel quá lớn.');
    const start=en.offset+30+v.getUint16(en.offset+26,true)+v.getUint16(en.offset+28,true),data=bytes.slice(start,start+en.size);
    if(en.method===0)return new TextDecoder().decode(data);
    if(en.method!==8)throw Error('Định dạng nén Excel chưa được hỗ trợ.');
    return await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  }
  const shared=await read('xl/sharedStrings.xml');
  const strings=shared?tags(xml(shared),'si').map(n=>tags(n,'t').map(t=>t.textContent).join('')):[];
  const book=await read('xl/workbook.xml'), relationships=await read('xl/_rels/workbook.xml.rels');
  if(!book||!relationships)throw Error('File Excel thiếu danh sách sheet.');
  const rels=new Map(tags(xml(relationships),'Relationship').map(n=>[n.getAttribute('Id'),n.getAttribute('Target')]));
  return Promise.all(tags(xml(book),'sheet').map(async sheet=>{
    const target=rels.get(sheet.getAttribute('r:id'));
    const data=target?await read(target.startsWith('/')?target.slice(1):'xl/'+target):'';
    const rows=data?tags(xml(data),'row').map(row=>{
      const cells=[];
      for(const c of tags(row,'c')){
        const ref=c.getAttribute('r')??'', idx=[...(ref.match(/^[A-Z]+/)?.[0]??'A')].reduce((n,x)=>n*26+x.charCodeAt(0)-64,0)-1;
        const type=c.getAttribute('t'), raw=val(c,'v');
        cells[idx]=type==='s'?strings[Number(raw)]:type==='inlineStr'?tags(c,'t').map(t=>t.textContent).join(''):type==='n'||!type?raw!==''?Number(raw):'':raw;
      }
      return cells;
    }):[];
    return {name:sheet.getAttribute('name'),rows};
  }));
}
function positionedText(items) {
  const rows=[];
  for(const item of items.filter(x=>x.str.trim()).sort((a,b)=>b.transform[5]-a.transform[5])){
    const y=item.transform[5];
    const row=rows.find(r=>Math.abs(y-r.y)<2.2);
    if(row)row.items.push(item);else rows.push({y,items:[item]});
  }
  return rows.map(row=>{
    let right=-1,text='';
    for(const item of row.items.sort((a,b)=>a.transform[4]-b.transform[4])){
      const x=item.transform[4];
      if(text&&x-right>0.8)text+=' ';
      text+=item.str;right=x+item.width;
    }
    return text;
  }).join('\n');
}
export async function readFile(file){
  if(file.size>15_000_000)throw Error('Chọn file nhỏ hơn 15 MB.');
  const ext=file.name.split('.').pop().toLowerCase();
  if(ext==='xml')return {invoice:invoiceXml(await file.text())};
  if(ext==='csv'||ext==='tsv')return {sheets:[{name:file.name,rows:csv(await file.text())}]};
  if(ext==='xlsx')return {sheets:await xlsx(file)};
  if(ext==='pdf'){
    const pdf=await import('./pdf.mjs');
    pdf.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.mjs',import.meta.url).href;
    const task=pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,standardFontDataUrl:new URL('./standard_fonts/',import.meta.url).href});
    try{
      const doc=await task.promise, pages=[];
      for(let i=1;i<=Math.min(doc.numPages,12);i++){
        const page=await doc.getPage(i);
        pages.push(positionedText((await page.getTextContent()).items));
      }
      return {invoice:invoiceText(pages.join(' '))};
    }finally{await task.destroy();}
  }
  throw Error('Chọn XML, PDF có văn bản, Excel .xlsx hoặc CSV.');
}
