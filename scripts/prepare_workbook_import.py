import json
from datetime import datetime, date
from pathlib import Path
from openpyxl import load_workbook

source = Path(__file__).resolve().parents[1] / 'Jurnal_Saham_IDX (1).xlsx'
out = Path(__file__).resolve().parents[1] / '.local' / 'workbook-import-data.json'
wb = load_workbook(source, data_only=True, read_only=False)
def iso(v):
    if isinstance(v, datetime): return v.isoformat(sep=' ')
    if isinstance(v, date): return datetime.combine(v, datetime.min.time()).isoformat(sep=' ')
    return None

def filled(sheet, ticker_col, headers):
    sh=wb[sheet]; data=[]
    for row in range(2,sh.max_row+1):
        if sh.cell(row,ticker_col).value in (None,''): continue
        data.append({'sourceRow':row, **{key:sh.cell(row,col).value for key,col in headers.items()}})
    return data

trades=[]
sh=wb['Transaksi']
for r in range(2,sh.max_row+1):
    ticker=sh.cell(r,3).value
    if not isinstance(ticker,str) or not ticker.strip(): continue
    side=str(sh.cell(r,4).value or '').strip().upper()
    if side not in ('BELI','JUAL'): raise ValueError(f'Invalid side at Transaksi row {r}')
    date_value=iso(sh.cell(r,1).value)
    lot=float(sh.cell(r,5).value)
    if not lot.is_integer() or lot <= 0: raise ValueError(f'Invalid lots at Transaksi row {r}')
    gross=float(sh.cell(r,7).value)
    fee=float(sh.cell(r,8).value)
    trades.append({'sourceRow':r,'occurredAtJakarta':date_value,'security':str(sh.cell(r,2).value).strip(),'ticker':ticker.strip().upper(),'side':'buy' if side=='BELI' else 'sell','lots':int(lot),'quantityShares':int(lot)*100,'unitPrice':str(sh.cell(r,6).value),'grossAmount':str(sh.cell(r,7).value),'totalFee':str(sh.cell(r,8).value),'netAmount':str(sh.cell(r,9).value),'note':sh.cell(r,10).value,'reasonCategory':sh.cell(r,14).value,'sourceHppOnSale':sh.cell(r,12).value})

cash=[]
sh=wb['Arus Dana']
for r in range(2,sh.max_row+1):
    broker=sh.cell(r,2).value; kind=sh.cell(r,3).value; amount=sh.cell(r,4).value
    if broker is None or amount is None: continue
    cash.append({'sourceRow':r,'dateJakarta':iso(sh.cell(r,1).value),'security':str(broker).strip(),'type':kind,'amount':str(amount),'note':sh.cell(r,5).value})

dividends=[]
sh=wb['Dividen']
for r in range(2,sh.max_row+1):
    if sh.cell(r,3).value in (None,''): continue
    dividends.append({'sourceRow':r,'dateJakarta':iso(sh.cell(r,1).value),'security':str(sh.cell(r,2).value).strip(),'ticker':str(sh.cell(r,3).value).strip().upper(),'netAmount':str(sh.cell(r,4).value),'note':sh.cell(r,5).value})

rights=[]
sh=wb['Transaksi RI']
for r in range(2,sh.max_row+1):
    if sh.cell(r,3).value in (None,''): continue
    rights.append({'sourceRow':r,'dateJakarta':iso(sh.cell(r,1).value),'security':str(sh.cell(r,2).value).strip(),'ticker':str(sh.cell(r,3).value).strip().upper(),'type':sh.cell(r,4).value,'quantity':str(sh.cell(r,5).value),'price':None if sh.cell(r,6).value is None else str(sh.cell(r,6).value),'cashOut':str(sh.cell(r,10).value),'cashInNet':str(sh.cell(r,11).value),'sharesIssued':str(sh.cell(r,15).value),'newShareBasis':str(sh.cell(r,16).value),'realizedPl':str(sh.cell(r,17).value)})

actions=[]
sh=wb['Aksi Korporasi']
for r in range(2,sh.max_row+1):
    if sh.cell(r,2).value in (None,''): continue
    actions.append({'sourceRow':r,'effectiveDate':iso(sh.cell(r,1).value),'ticker':str(sh.cell(r,2).value).strip().upper(),'type':sh.cell(r,3).value,'oldRatio':str(sh.cell(r,4).value),'newRatio':str(sh.cell(r,5).value),'shareFactor':str(sh.cell(r,6).value),'note':sh.cell(r,8).value})

out.parent.mkdir(parents=True,exist_ok=True)
out.write_text(json.dumps({'source':source.name,'trades':trades,'cashFlows':cash,'dividends':dividends,'rightsEvents':rights,'corporateActions':actions},ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'file':str(out),'trades':len(trades),'cashFlows':len(cash),'dividends':len(dividends),'rightsEvents':len(rights),'corporateActions':len(actions)},ensure_ascii=False))
